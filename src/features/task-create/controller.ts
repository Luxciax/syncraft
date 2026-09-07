import { defaultSyncMode, getSyncModeDefinition, type SyncModeDefinition } from "../../modules/tasks/sync-modes";
import { taskStore } from "../../modules/tasks/store";
import type { ScheduleConfig, SyncMode, SyncTask } from "../../modules/tasks/types";
import { confirmDangerousRun, pickLocalDirectory } from "../../services/desktop/dialog";
import {
  isTauriRuntime,
  listNativeRcloneRemotes,
  setNativeAutostart,
} from "../../services/desktop/tauri";
import { TauriRcloneAdapter } from "../../services/rclone/tauri-rclone-adapter";
import {
  backupCleanupSafetyKey,
  bisyncBaselineKey,
  taskSafetyKey,
  taskUsesAutomation,
} from "../task-run/safety";

export interface TaskCreateControllerOptions {
  root: HTMLElement;
  refreshIcons: () => void;
  showToast: (message: string) => void;
  onCreated: (task: SyncTask) => void;
}

export interface TaskEditorController {
  openCreate: () => void;
  openEdit: (taskId: string) => void;
}

function parseLines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function readTaskFromForm(root: HTMLElement, existing?: SyncTask): SyncTask | null {
  const name = root.querySelector<HTMLInputElement>("#task-name")?.value.trim() ?? "";
  const source = root.querySelector<HTMLInputElement>('[data-path-value="source"]')?.value.trim() ?? "";
  const destination = root.querySelector<HTMLInputElement>('[data-path-value="destination"]')?.value.trim() ?? "";
  const selectedMode = root.querySelector<HTMLButtonElement>("[data-sync-mode].active")?.dataset.syncMode as SyncMode | undefined;
  if (!name || !source || !destination || !selectedMode) return null;

  const scheduleButton = root.querySelector<HTMLButtonElement>("[data-schedule].active");
  const scheduleType = (scheduleButton?.dataset.schedule ?? "manual") as ScheduleConfig["type"];
  const interval = Math.max(1, Number(root.querySelector<HTMLInputElement>("[data-interval-value]")?.value ?? 30));
  const intervalUnit = root.querySelector<HTMLSelectElement>("[data-interval-unit]")?.value ?? "minutes";
  const intervalSeconds = interval * (intervalUnit === "hours" ? 3600 : 60);
  const dailyTime = root.querySelector<HTMLInputElement>('[data-schedule-time="daily"]')?.value || "09:00";
  const weeklyTime = root.querySelector<HTMLInputElement>('[data-schedule-time="weekly"]')?.value || "09:00";
  const weekday = Number(root.querySelector<HTMLSelectElement>("[data-schedule-weekday]")?.value ?? 1);
  const monthlyTime = root.querySelector<HTMLInputElement>('[data-schedule-time="monthly"]')?.value || "09:00";
  const dayOfMonth = Math.min(31, Math.max(1, Number(root.querySelector<HTMLInputElement>("[data-schedule-day]")?.value ?? 1)));
  const cron = root.querySelector<HTMLInputElement>("[data-schedule-cron]")?.value.trim() ?? "";
  let schedule: ScheduleConfig;
  switch (scheduleType) {
    case "interval":
      schedule = {
        type: "interval",
        intervalSeconds,
        expression: `${interval}${intervalUnit === "hours" ? "h" : "m"}`,
        label: `每 ${interval} ${intervalUnit === "hours" ? "小时" : "分钟"}`,
      };
      break;
    case "daily":
      schedule = { type: "daily", time: dailyTime, label: `每天 ${dailyTime}` };
      break;
    case "weekly":
      schedule = { type: "weekly", time: weeklyTime, weekdays: [weekday], label: `每周 ${weeklyTime}` };
      break;
    case "monthly":
      schedule = { type: "monthly", time: monthlyTime, dayOfMonth, label: `每月 ${dayOfMonth} 日 ${monthlyTime}` };
      break;
    case "startup":
      schedule = { type: "startup", label: "应用启动时" };
      break;
    case "login":
      schedule = { type: "login", label: "Windows 登录后" };
      break;
    case "resume":
      schedule = { type: "resume", label: "系统恢复后" };
      break;
    case "cron":
      schedule = { type: "cron", cron, expression: cron, label: cron ? `Cron ${cron}` : "Cron" };
      break;
    default:
      schedule = { type: "manual", label: "手动" };
  }

  const conditionEnabled = (condition: string, fallback: boolean) => {
    const control = root.querySelector<HTMLButtonElement>(`[data-condition="${condition}"]`);
    return control ? control.classList.contains("on") : fallback;
  };
  const include = parseLines(root.querySelector<HTMLTextAreaElement>('[data-filter="include"]')?.value ?? "");
  const exclude = parseLines(root.querySelector<HTMLTextAreaElement>('[data-filter="exclude"]')?.value ?? "");
  const transfersValue = root.querySelector<HTMLSelectElement>('[data-performance="transfers"]')?.value ?? "auto";
  const checkersValue = root.querySelector<HTMLSelectElement>('[data-performance="checkers"]')?.value ?? "auto";
  const bandwidthLimit = root.querySelector<HTMLInputElement>('[data-performance="bandwidthLimit"]')?.value.trim() || undefined;
  const retries = Math.max(1, Number(root.querySelector<HTMLInputElement>('[data-retry="retries"]')?.value ?? 3));
  const lowLevelRetries = Math.max(1, Number(root.querySelector<HTMLInputElement>('[data-retry="lowLevelRetries"]')?.value ?? 10));
  const enabled = conditionEnabled("enabled", true);
  const isBackup = selectedMode.endsWith("-backup");
  const retentionEnabled = conditionEnabled("backupRetention", false);
  const retentionDays = Math.max(1, Number(root.querySelector<HTMLInputElement>("[data-backup-retention-days]")?.value ?? 30));
  const keepLast = Math.max(1, Number(root.querySelector<HTMLInputElement>("[data-backup-keep-last]")?.value ?? 5));
  const isBisync = selectedMode === "bisync";
  const resyncMode = (root.querySelector<HTMLSelectElement>("[data-bisync-resync-mode]")?.value ?? "newer") as NonNullable<SyncTask["bisyncPolicy"]>["resyncMode"];
  const conflictResolve = (root.querySelector<HTMLSelectElement>("[data-bisync-conflict-resolve]")?.value ?? "newer") as NonNullable<SyncTask["bisyncPolicy"]>["conflictResolve"];
  const conflictLoser = (root.querySelector<HTMLSelectElement>("[data-bisync-conflict-loser]")?.value ?? "num") as NonNullable<SyncTask["bisyncPolicy"]>["conflictLoser"];
  const isLocal = (path: string) => /^[A-Za-z]:[\\/]/.test(path) || path.startsWith("/");
  const now = new Date().toISOString();

  return {
    ...existing,
    id: existing?.id ?? crypto.randomUUID(),
    name,
    source: {
      kind: isLocal(source) ? "local" : "remote",
      storageId: isLocal(source) ? "local" : source.split(":", 1)[0],
      path: source,
      displayPath: source,
    },
    destination: {
      kind: isLocal(destination) ? "local" : "remote",
      storageId: isLocal(destination) ? "local" : destination.split(":", 1)[0],
      path: destination,
      displayPath: destination,
    },
    mode: selectedMode,
    schedule,
    conditions: {
      skipIfRunning: conditionEnabled("skipIfRunning", true),
      pauseOnBattery: conditionEnabled("pauseOnBattery", false),
      waitForNetwork: true,
      runMissed: conditionEnabled("runMissed", true),
      notifyOnFailure: conditionEnabled("notifyOnFailure", true),
    },
    filter: { include, exclude },
    performance: {
      transfers: transfersValue === "auto" ? "auto" : Number(transfersValue),
      checkers: checkersValue === "auto" ? "auto" : Number(checkersValue),
      bandwidthLimit,
    },
    retry: {
      retries,
      lowLevelRetries,
    },
    bisyncPolicy: isBisync
      ? {
          initialized: existing?.mode === "bisync" ? existing.bisyncPolicy?.initialized ?? false : false,
          resyncRequired: existing?.mode === "bisync" ? existing.bisyncPolicy?.resyncRequired ?? false : false,
          baselineKey: existing?.mode === "bisync" ? existing.bisyncPolicy?.baselineKey : undefined,
          resyncMode,
          conflictResolve,
          conflictLoser,
          resilient: true,
          recover: true,
          maxLock: "2m",
        }
      : undefined,
    backupPolicy: isBackup
      ? {
          retentionEnabled,
          retentionDays,
          keepLast,
          cleanupApproved: existing?.backupPolicy?.cleanupApproved ?? false,
          cleanupSafetyKey: existing?.backupPolicy?.cleanupSafetyKey,
        }
      : undefined,
    enabled,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    status: enabled
      ? existing?.status === "disabled" ? "idle" : existing?.status ?? "idle"
      : "disabled",
    nextRunLabel: schedule.type === "manual" ? "手动运行" : "等待调度",
  };
}

function validateLocations(task: SyncTask): string | null {
  const normalize = (value: string) => value
    .replaceAll("/", "\\")
    .replace(/\\+$/, "")
    .toLowerCase();
  const source = normalize(task.source.path);
  const destination = normalize(task.destination.path);
  if (source === destination) return "来源和目标不能是同一个位置";

  if (task.source.storageId === task.destination.storageId) {
    if (destination.startsWith(`${source}\\`) || source.startsWith(`${destination}\\`)) {
      return "来源和目标目录不能互相包含，请选择两个独立位置";
    }
  }
  if (task.mode === "bisync" && task.source.path.length + task.destination.path.length > 160) {
    return "Bisync 两端根路径过长，Windows 下 Rclone 的 listing 文件名可能超过路径限制；请缩短来源或目标根目录。";
  }
  return null;
}

export function bindTaskCreateController(options: TaskCreateControllerOptions): TaskEditorController {
  const { root, refreshIcons, showToast, onCreated } = options;
  const modal = root.querySelector<HTMLElement>("[data-task-modal]");
  const riskBox = root.querySelector<HTMLElement>("[data-risk-box]");
  if (!modal || !riskBox) return { openCreate: () => undefined, openEdit: () => undefined };
  const adapter = new TauriRcloneAdapter();
  let lastSuccessfulDryRun: string | null = null;
  let editingTaskId: string | null = null;

  const close = () => {
    modal.classList.remove("show");
    modal.setAttribute("aria-hidden", "true");
  };

  const openModal = () => {
    modal.classList.add("show");
    modal.setAttribute("aria-hidden", "false");
    refreshIcons();
  };

  root.querySelector("[data-close-task-modal]")?.addEventListener("click", close);
  root.querySelector<HTMLFormElement>("[data-task-form]")?.addEventListener("submit", (event) => event.preventDefault());
  modal.addEventListener("click", (event) => {
    if (event.target === modal) close();
  });

  root.querySelectorAll<HTMLButtonElement>("[data-pick-path]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!isTauriRuntime()) {
        showToast("浏览器预览不支持系统目录选择");
        return;
      }

      const role = button.dataset.pickPath;
      if (role !== "source" && role !== "destination") return;
      const value = root.querySelector<HTMLInputElement>(`[data-path-value="${role}"]`);
      if (!value) return;

      const current = value.value.trim();
      const selected = await pickLocalDirectory(/^[A-Za-z]:[\\/]/.test(current) ? current : undefined);
      if (selected) {
        value.value = selected;
        lastSuccessfulDryRun = null;
      }
    });
  });

  root.querySelectorAll<HTMLInputElement>("[data-path-value]").forEach((input) => {
    input.addEventListener("input", () => {
      lastSuccessfulDryRun = null;
    });
  });

  root.querySelectorAll<HTMLTextAreaElement>("[data-filter]").forEach((input) => {
    input.addEventListener("input", () => {
      lastSuccessfulDryRun = null;
    });
  });

  const showRisk = (definition: SyncModeDefinition) => {
    if (!definition.risk) {
      riskBox.textContent = "";
      riskBox.classList.remove("show");
      return;
    }
    riskBox.textContent = definition.risk;
    riskBox.classList.add("show");
  };

  const setSwitch = (name: string, enabled: boolean) => {
    const control = root.querySelector<HTMLButtonElement>(`[data-condition="${name}"]`);
    if (!control) return;
    control.classList.toggle("on", enabled);
    control.setAttribute("aria-checked", String(enabled));
  };

  const selectMode = (mode: SyncMode) => {
    root.querySelectorAll<HTMLButtonElement>("[data-sync-mode]").forEach((item) => {
      const active = item.dataset.syncMode === mode;
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    const definition = getSyncModeDefinition(mode);
    showRisk(definition);
    const bisync = root.querySelector<HTMLElement>("[data-bisync-policy]");
    if (bisync) bisync.hidden = mode !== "bisync";
    const backup = root.querySelector<HTMLElement>("[data-backup-policy]");
    if (backup) backup.hidden = definition.group !== "backup";
    const description = root.querySelector<HTMLElement>("[data-backup-policy-desc]");
    if (description) {
      description.textContent = mode === "full-backup"
        ? "每次创建独立全量恢复点"
        : mode === "incremental-backup"
          ? "复用上一恢复点，保留独立可恢复快照"
          : "Current 保存当前状态，旧版本进入 Versions";
    }
  };

  const selectSchedule = (type: ScheduleConfig["type"]) => {
    const supportedTypes: ScheduleConfig["type"][] = [
      "manual", "interval", "daily", "weekly", "monthly", "startup", "login", "resume", "cron",
    ];
    const supported = supportedTypes.includes(type) ? type : "manual";
    root.querySelectorAll<HTMLButtonElement>("[data-schedule]").forEach((item) => {
      item.classList.toggle("active", item.dataset.schedule === supported);
    });
    root.querySelectorAll<HTMLElement>("[data-schedule-detail]").forEach((detail) => {
      detail.hidden = detail.dataset.scheduleDetail !== supported;
    });
  };

  const resetDryRunResult = () => {
    root.querySelector<HTMLElement>("[data-dry-run-result]")?.setAttribute("hidden", "");
    const warning = root.querySelector<HTMLElement>("[data-dry-run-warning]");
    if (warning) {
      warning.textContent = "";
      warning.setAttribute("hidden", "");
    }
    const paths = root.querySelector<HTMLElement>("[data-dry-run-paths]");
    if (paths) paths.textContent = "";
  };

  let remotesLoaded = false;
  const loadRemotePickers = async () => {
    if (!isTauriRuntime() || remotesLoaded) return;
    try {
      const remotes = await listNativeRcloneRemotes();
      root.querySelectorAll<HTMLSelectElement>("[data-remote-picker]").forEach((select) => {
        select.querySelectorAll("option:not(:first-child)").forEach((option) => option.remove());
        for (const remote of remotes) {
          const option = document.createElement("option");
          option.value = remote.id;
          option.textContent = remote.displayName;
          select.append(option);
        }
      });
      remotesLoaded = true;
    } catch {
      remotesLoaded = false;
    }
  };

  const openCreate = () => {
    editingTaskId = null;
    lastSuccessfulDryRun = null;
    root.querySelector<HTMLFormElement>("[data-task-form]")?.reset();
    const title = root.querySelector<HTMLElement>("[data-task-modal-title]");
    const subtitle = root.querySelector<HTMLElement>("[data-task-modal-sub]");
    const save = root.querySelector<HTMLButtonElement>("[data-save-task]");
    if (title) title.textContent = "新建同步任务";
    if (subtitle) subtitle.textContent = "设置来源、目标、同步方式与运行计划";
    if (save) save.textContent = "创建任务";
    selectMode(defaultSyncMode);
    selectSchedule("interval");
    setSwitch("enabled", true);
    setSwitch("skipIfRunning", true);
    setSwitch("runMissed", true);
    setSwitch("pauseOnBattery", false);
    setSwitch("notifyOnFailure", true);
    setSwitch("backupRetention", false);
    const bisyncState = root.querySelector<HTMLElement>("[data-bisync-state]");
    if (bisyncState) bisyncState.textContent = "首次运行前必须建立基线";
    const retentionDays = root.querySelector<HTMLInputElement>("[data-backup-retention-days]");
    const keepLast = root.querySelector<HTMLInputElement>("[data-backup-keep-last]");
    if (retentionDays) retentionDays.value = "30";
    if (keepLast) keepLast.value = "5";
    resetDryRunResult();
    void loadRemotePickers();
    openModal();
  };

  const openEdit = (taskId: string) => {
    const task = taskStore.getById(taskId);
    if (!task) {
      showToast("任务不存在");
      return;
    }
    if (task.status === "running" || task.activeRunId) {
      showToast("任务运行中，停止后才能编辑");
      return;
    }
    editingTaskId = task.id;
    lastSuccessfulDryRun = taskSafetyKey(task);
    const setValue = (selector: string, value: string) => {
      const input = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector);
      if (input) input.value = value;
    };
    setValue("#task-name", task.name);
    setValue('[data-path-value="source"]', task.source.path);
    setValue('[data-path-value="destination"]', task.destination.path);
    setValue('[data-filter="include"]', task.filter.include.join("\n"));
    setValue('[data-filter="exclude"]', task.filter.exclude.join("\n"));
    setValue('[data-performance="transfers"]', String(task.performance.transfers));
    setValue('[data-performance="checkers"]', String(task.performance.checkers));
    setValue('[data-performance="bandwidthLimit"]', task.performance.bandwidthLimit ?? "");
    setValue('[data-retry="retries"]', String(task.retry.retries));
    setValue('[data-retry="lowLevelRetries"]', String(task.retry.lowLevelRetries));
    selectMode(task.mode);
    selectSchedule(task.schedule.type);
    if (task.schedule.type === "interval") {
      const match = task.schedule.expression?.match(/^(\d+)([mh])$/);
      if (match) {
        setValue("[data-interval-value]", match[1]);
        setValue("[data-interval-unit]", match[2] === "h" ? "hours" : "minutes");
      } else if (task.schedule.intervalSeconds) {
        const hours = task.schedule.intervalSeconds % 3600 === 0;
        setValue("[data-interval-value]", String(task.schedule.intervalSeconds / (hours ? 3600 : 60)));
        setValue("[data-interval-unit]", hours ? "hours" : "minutes");
      }
    }
    if (task.schedule.type === "daily" && task.schedule.time) setValue('[data-schedule-time="daily"]', task.schedule.time);
    if (task.schedule.type === "weekly") {
      setValue('[data-schedule-time="weekly"]', task.schedule.time ?? "09:00");
      setValue("[data-schedule-weekday]", String(task.schedule.weekdays?.[0] ?? 1));
    }
    if (task.schedule.type === "monthly") {
      setValue('[data-schedule-time="monthly"]', task.schedule.time ?? "09:00");
      setValue("[data-schedule-day]", String(task.schedule.dayOfMonth ?? 1));
    }
    if (task.schedule.type === "cron") setValue("[data-schedule-cron]", task.schedule.cron ?? task.schedule.expression ?? "");
    if (task.backupPolicy) {
      setValue("[data-backup-retention-days]", String(task.backupPolicy.retentionDays));
      setValue("[data-backup-keep-last]", String(task.backupPolicy.keepLast));
      setSwitch("backupRetention", task.backupPolicy.retentionEnabled);
    } else {
      setSwitch("backupRetention", false);
    }
    if (task.mode === "bisync") {
      setValue("[data-bisync-resync-mode]", task.bisyncPolicy?.resyncMode ?? "newer");
      setValue("[data-bisync-conflict-resolve]", task.bisyncPolicy?.conflictResolve ?? "newer");
      setValue("[data-bisync-conflict-loser]", task.bisyncPolicy?.conflictLoser ?? "num");
      const state = root.querySelector<HTMLElement>("[data-bisync-state]");
      if (state) state.textContent = task.bisyncPolicy?.resyncRequired
        ? "上次运行进入 lockout，需要重新建立基线"
        : task.bisyncPolicy?.initialized
          ? "基线已建立，正常运行不会使用 --resync"
          : "首次运行前必须建立基线";
    }
    setSwitch("enabled", task.enabled);
    setSwitch("skipIfRunning", task.conditions.skipIfRunning);
    setSwitch("runMissed", task.conditions.runMissed);
    setSwitch("pauseOnBattery", task.conditions.pauseOnBattery);
    setSwitch("notifyOnFailure", task.conditions.notifyOnFailure);
    const title = root.querySelector<HTMLElement>("[data-task-modal-title]");
    const subtitle = root.querySelector<HTMLElement>("[data-task-modal-sub]");
    const save = root.querySelector<HTMLButtonElement>("[data-save-task]");
    if (title) title.textContent = "编辑任务";
    if (subtitle) subtitle.textContent = "修改任务配置；不会影响已有运行历史";
    if (save) save.textContent = "保存修改";
    resetDryRunResult();
    void loadRemotePickers();
    openModal();
  };

  root.querySelectorAll("[data-new-task], [data-new-task-inline]").forEach((button) => {
    button.addEventListener("click", openCreate);
  });

  root.querySelectorAll<HTMLSelectElement>("[data-remote-picker]").forEach((select) => {
    select.addEventListener("change", () => {
      const role = select.dataset.remotePicker;
      if ((role !== "source" && role !== "destination") || !select.value) return;
      const input = root.querySelector<HTMLInputElement>(`[data-path-value="${role}"]`);
      if (input) input.value = `${select.value}:/`;
      select.value = "";
      lastSuccessfulDryRun = null;
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-sync-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      selectMode(button.dataset.syncMode as SyncMode);
      lastSuccessfulDryRun = null;
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-schedule]").forEach((button) => {
    button.addEventListener("click", () => {
      selectSchedule(button.dataset.schedule as ScheduleConfig["type"]);
    });
  });

  root.querySelector("[data-dry-run]")?.addEventListener("click", async () => {
    const existing = editingTaskId ? taskStore.getById(editingTaskId) : undefined;
    const task = readTaskFromForm(root, existing);
    if (!task) {
      showToast("请先填写任务名称、来源、目标和同步方式");
      return;
    }
    const locationError = validateLocations(task);
    if (locationError) {
      showToast(locationError);
      return;
    }
    if (!isTauriRuntime()) {
      showToast("浏览器预览不执行真实 Rclone 预演");
      return;
    }

    const result = root.querySelector<HTMLElement>("[data-dry-run-result]");
    const status = root.querySelector<HTMLElement>("[data-dry-run-status]");
    const button = root.querySelector<HTMLButtonElement>("[data-dry-run]");
    result?.removeAttribute("hidden");
    if (status) status.textContent = "正在扫描变化，不会修改文件…";
    if (button) button.disabled = true;
    lastSuccessfulDryRun = null;

    try {
      const summary = await adapter.dryRun(task);
      root.querySelector<HTMLElement>("[data-dry-run-added]")!.textContent = String(summary.addedFiles);
      root.querySelector<HTMLElement>("[data-dry-run-updated]")!.textContent = String(summary.updatedFiles);
      root.querySelector<HTMLElement>("[data-dry-run-deleted]")!.textContent = String(summary.deletedFiles);
      root.querySelector<HTMLElement>("[data-dry-run-errors]")!.textContent = String(summary.errorFiles ?? 0);
      if (status) status.textContent = summary.errorFiles ? "预演完成，但存在错误" : "预演完成，未修改任何文件";

      const warning = root.querySelector<HTMLElement>("[data-dry-run-warning]");
      const warningText = [
        ...(summary.warnings ?? []),
        ...(summary.deletedFiles > 0 ? [`正式运行将删除 ${summary.deletedFiles} 个文件。`] : []),
      ].join(" ");
      if (warning) {
        warning.textContent = warningText;
        warning.toggleAttribute("hidden", !warningText);
      }
      const paths = root.querySelector<HTMLElement>("[data-dry-run-paths]");
      if (paths) paths.textContent = summary.affectedPaths.slice(0, 20).join("\n");

      if (!(summary.errorFiles ?? 0)) lastSuccessfulDryRun = taskSafetyKey(task);
      refreshIcons();
    } catch (error) {
      if (status) status.textContent = "预演失败";
      const warning = root.querySelector<HTMLElement>("[data-dry-run-warning]");
      if (warning) {
        warning.textContent = error instanceof Error ? error.message : String(error);
        warning.removeAttribute("hidden");
      }
    } finally {
      if (button) button.disabled = false;
    }
  });
  root.querySelector("[data-create-task]")?.addEventListener("click", async () => {
    const existing = editingTaskId ? taskStore.getById(editingTaskId) : undefined;
    const task = readTaskFromForm(root, existing);
    if (!task) {
      showToast("请填写任务名称、来源、目标和同步方式");
      return;
    }
    const locationError = validateLocations(task);
    if (locationError) {
      showToast(locationError);
      return;
    }
    if (task.schedule.type === "cron") {
      const fields = task.schedule.cron?.split(/\s+/).filter(Boolean) ?? [];
      if (fields.length !== 5) {
        showToast("Cron 需要 5 个字段：分 时 日 月 周");
        return;
      }
    }
    const definition = getSyncModeDefinition(task.mode);
    const safetyKey = taskSafetyKey(task);
    if (task.mode === "bisync" && task.bisyncPolicy) {
      const baselineKey = bisyncBaselineKey(task);
      const previousBaseline = existing?.mode === "bisync" ? existing.bisyncPolicy?.baselineKey : undefined;
      if (previousBaseline && previousBaseline !== baselineKey) {
        task.bisyncPolicy.initialized = false;
        task.bisyncPolicy.resyncRequired = true;
        task.bisyncPolicy.baselineKey = undefined;
        task.automationSafetyKey = undefined;
      }
    }
    if (definition.requiresFirstDryRun && lastSuccessfulDryRun !== safetyKey) {
      showToast("危险模式在当前路径或过滤规则变更后必须重新预演");
      return;
    }

    if (definition.requiresFirstDryRun && taskUsesAutomation(task)) {
      if (existing?.automationSafetyKey !== safetyKey) {
        const approved = await confirmDangerousRun(
          `${task.name}\n\n该任务将按计划无人值守运行。每次正式执行前仍会重新预演并在发现错误时阻止执行，但不会每次弹出确认。\n\n允许以后自动执行这个危险任务吗？`,
        );
        if (!approved) {
          showToast("未授权无人值守危险任务");
          return;
        }
      }
      task.automationSafetyKey = safetyKey;
    } else if (!taskUsesAutomation(task)) {
      task.automationSafetyKey = undefined;
    }

    const cleanupKey = backupCleanupSafetyKey(task);
    if (cleanupKey && task.backupPolicy) {
      if (existing?.backupPolicy?.cleanupSafetyKey !== cleanupKey) {
        const approved = await confirmDangerousRun(
          `${task.name}\n\n自动保留策略会永久删除超过 ${task.backupPolicy.retentionDays} 天、且不属于最新 ${task.backupPolicy.keepLast} 个恢复点的旧备份。\n\n允许 Syncraft 在备份成功后自动清理这些恢复点吗？`,
        );
        if (!approved) {
          showToast("未授权自动清理恢复点");
          return;
        }
      }
      task.backupPolicy.cleanupApproved = true;
      task.backupPolicy.cleanupSafetyKey = cleanupKey;
    } else if (task.backupPolicy) {
      task.backupPolicy.cleanupApproved = false;
      task.backupPolicy.cleanupSafetyKey = undefined;
    }

    if (task.schedule.type === "login") {
      try {
        await setNativeAutostart(true);
      } catch (error) {
        showToast(`Windows 登录计划需要开机启动：${error instanceof Error ? error.message : String(error)}`);
        return;
      }
    }

    if (existing) taskStore.update(task.id, task);
    else taskStore.add(task);
    close();
    onCreated(task);
    showToast(existing ? "任务已更新" : "任务已创建");
  });
  return { openCreate, openEdit };
}
