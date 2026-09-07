import { appModules } from "./modules";
import { ModuleRegistry } from "./module-registry/registry";
import { renderTaskCreateModal } from "../features/task-create/render-modal";
import { bindTaskCreateController } from "../features/task-create/controller";
import { renderBackupRestoreModal } from "../features/backup-restore/render-modal";
import { bindBackupRestoreController } from "../features/backup-restore/controller";
import { initializeNativeScheduler, refreshNativeScheduler } from "../features/scheduler/service";
import { initializeBackgroundPreferences } from "../features/background/service";
import { bindSettingsController } from "../modules/settings/controller";
import { bindRemotesController } from "../modules/remotes/controller";
import { bindHistoryController } from "../modules/history/controller";
import { taskStore } from "../modules/tasks/store";
import { runTask, stopTask } from "../features/task-run/service";
import { confirmTaskRemoval } from "../services/desktop/dialog";

const defaultRoute = "/tasks";

function renderNavigation(registry: ModuleRegistry, placement: "main" | "bottom", activeRoute: string): string {
  return registry.getNavigation()
    .filter((item) => (item.placement ?? "main") === placement)
    .map((item) => `<button class="nav-btn ${item.route === activeRoute ? "active" : ""}" type="button" data-route="${item.route}"><i data-lucide="${item.icon}"></i><span>${item.label}</span></button>`)
    .join("");
}

function renderShell(registry: ModuleRegistry, routePath: string): string {
  const route = registry.findRoute(routePath) ?? registry.findRoute(defaultRoute);
  if (!route) throw new Error("Syncraft has no enabled routes.");
  const tasksActive = route.path === "/tasks";

  return `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand"><div class="brand-mark"><i data-lucide="refresh-cw"></i></div><span>Syncraft</span></div>
        <nav class="nav">${renderNavigation(registry, "main", route.path)}</nav>
        <div class="nav-spacer"></div>
        <div class="sidebar-bottom">${renderNavigation(registry, "bottom", route.path)}<div class="version">Rclone · Tauri Adapter</div></div>
      </aside>
      <main class="main">
        <header class="topbar"><div class="page-title">${route.title}</div><div class="top-actions">${tasksActive ? `<button class="icon-btn" type="button" title="全部运行" data-run-all><i data-lucide="play"></i></button><button class="btn primary" type="button" data-new-task><i data-lucide="plus"></i>新建任务</button>` : ""}</div></header>
        <div class="content" data-route-content>${route.render()}</div>
      </main>
    </div>
    ${renderTaskCreateModal()}
    ${renderBackupRestoreModal()}
    <div class="popover" data-task-popover><button class="pop-item" type="button" data-task-action="run"><i data-lucide="play"></i>立即运行</button><button class="pop-item danger" type="button" data-task-action="stop" hidden><i data-lucide="square"></i>停止运行</button><button class="pop-item" type="button" data-task-action="edit"><i data-lucide="pencil"></i>编辑任务</button><button class="pop-item" type="button" data-task-action="toggle"><i data-lucide="power"></i><span data-task-toggle-label>禁用任务</span></button><button class="pop-item" type="button" data-task-action="restore" hidden><i data-lucide="archive-restore"></i>恢复备份</button><button class="pop-item" type="button" data-task-action="copy"><i data-lucide="copy"></i>复制任务</button><button class="pop-item" type="button" data-task-action="log"><i data-lucide="scroll-text"></i>查看日志</button><button class="pop-item danger" type="button" data-task-action="delete"><i data-lucide="trash-2"></i>删除任务</button></div>
    <div class="toast" data-toast><i data-lucide="check"></i><span data-toast-text>已完成</span></div>`;
}

export function createApplication(root: HTMLElement, refreshIcons: () => void): void {
  const registry = new ModuleRegistry();
  appModules.forEach((module) => registry.register(module));
  taskStore.recoverInterruptedRuns();

  let currentRoute = defaultRoute;
  let toastTimer: number | undefined;

  const showToast = (message: string) => {
    const toast = root.querySelector<HTMLElement>("[data-toast]");
    const text = root.querySelector<HTMLElement>("[data-toast-text]");
    if (!toast || !text) return;
    text.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("show"), 1800);
  };

  const bindGlobalControllers = () => {
    root.querySelectorAll<HTMLElement>("[data-route]").forEach((button) => {
      button.addEventListener("click", () => navigate(button.dataset.route ?? defaultRoute));
    });

    root.querySelectorAll<HTMLButtonElement>(".switch").forEach((button) => {
      button.addEventListener("click", () => {
        const enabled = !button.classList.contains("on");
        button.classList.toggle("on", enabled);
        button.setAttribute("aria-checked", String(enabled));
      });
    });

    root.querySelector("[data-run-all]")?.addEventListener("click", async () => {
      const tasks = taskStore.getAll().filter((task) => task.enabled && task.status !== "running" && !task.activeRunId);
      if (tasks.length === 0) {
        showToast("没有可运行的任务");
        return;
      }

      let completed = 0;
      let failed = 0;
      let skipped = 0;
      let lastProgressRender = 0;
      showToast(`开始运行 ${tasks.length} 个任务`);
      for (const task of tasks) {
        try {
          const result = await runTask(task, {
            onProgress: () => {
              const now = performance.now();
              if (currentRoute === "/tasks" && now - lastProgressRender > 900) {
                lastProgressRender = now;
                navigate("/tasks");
              }
            },
          });
          if (result.status === "failed") failed += 1;
          else if (result.status === "cancelled") skipped += 1;
          else completed += 1;
        } catch (error) {
          if (error instanceof Error && error.message === "已取消运行。") skipped += 1;
          else failed += 1;
        }
        if (currentRoute === "/tasks") navigate("/tasks");
      }
      showToast(`批量运行结束：${completed} 完成 · ${failed} 失败 · ${skipped} 跳过`);
    });

    const taskEditor = bindTaskCreateController({
      root,
      refreshIcons,
      showToast,
      onCreated: () => {
        void refreshNativeScheduler();
        navigate("/tasks");
      },
    });
    const backupRestore = bindBackupRestoreController({ root, refreshIcons, showToast });

    const popover = root.querySelector<HTMLElement>("[data-task-popover]");
    const hidePopover = () => popover?.classList.remove("show");
    root.querySelectorAll<HTMLElement>("[data-task-menu]").forEach((button) => {
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        if (!popover) return;
        const rect = button.getBoundingClientRect();
        const taskId = button.dataset.taskMenu ?? "";
        const task = taskStore.getById(taskId);
        popover.dataset.taskId = taskId;
        const running = task?.status === "running" || Boolean(task?.activeRunId);
        const runItem = popover.querySelector<HTMLElement>('[data-task-action="run"]');
        const stopItem = popover.querySelector<HTMLElement>('[data-task-action="stop"]');
        const restoreItem = popover.querySelector<HTMLElement>('[data-task-action="restore"]');
        if (runItem) runItem.hidden = running;
        if (stopItem) stopItem.hidden = !running;
        if (restoreItem) restoreItem.hidden = !task?.mode.endsWith("-backup");
        const toggleLabel = popover.querySelector<HTMLElement>("[data-task-toggle-label]");
        if (toggleLabel) toggleLabel.textContent = task?.enabled ? "禁用任务" : "启用任务";
        popover.style.left = `${Math.max(12, rect.right - 176)}px`;
        popover.style.top = `${Math.min(window.innerHeight - 190, rect.bottom + 6)}px`;
        popover.classList.add("show");
      });
    });
    root.querySelectorAll<HTMLElement>(".pop-item").forEach((item) => item.addEventListener("click", async (event) => {
      event.stopPropagation();
      const action = item.dataset.taskAction;
      const taskId = popover?.dataset.taskId;
      hidePopover();
      if (action === "run" && taskId) {
        const task = taskStore.getById(taskId);
        if (!task) {
          showToast("任务不存在");
          return;
        }

        let lastProgressRender = 0;
        const running = runTask(task, {
          onProgress: () => {
            const now = performance.now();
            if (currentRoute === "/tasks" && now - lastProgressRender > 900) {
              lastProgressRender = now;
              navigate("/tasks");
            }
          },
        });
        navigate("/tasks");
        showToast("任务已提交运行");
        try {
          const result = await running;
          await refreshNativeScheduler().catch(() => undefined);
          navigate("/tasks");
          if (result.status === "warning") showToast("任务完成，但存在警告");
          else if (result.status === "cancelled") showToast("任务已取消");
          else if (result.status === "failed") showToast(result.errorMessage ?? "任务运行失败");
          else showToast("任务运行完成");
        } catch (error) {
          navigate("/tasks");
          showToast(error instanceof Error ? error.message : String(error));
        }
        return;
      }

      if (action === "stop" && taskId) {
        try {
          await stopTask(taskId);
          navigate("/tasks");
          showToast("正在停止任务");
        } catch (error) {
          showToast(error instanceof Error ? error.message : String(error));
        }
        return;
      }

      if (action === "edit" && taskId) {
        taskEditor.openEdit(taskId);
        return;
      }

      if (action === "restore" && taskId) {
        await backupRestore.open(taskId);
        return;
      }

      if (action === "toggle" && taskId) {
        const task = taskStore.getById(taskId);
        if (!task) return;
        if (task.status === "running" || task.activeRunId) {
          showToast("运行中的任务不能禁用");
          return;
        }
        const enabled = !task.enabled;
        taskStore.update(task.id, { enabled, status: enabled ? "idle" : "disabled" });
        void refreshNativeScheduler();
        navigate("/tasks");
        showToast(enabled ? "任务已启用" : "任务已禁用");
        return;
      }

      if (action === "log") {
        navigate("/history");
        return;
      }
      if (action === "copy" && taskId) {
        const task = taskStore.getById(taskId);
        if (!task) {
          showToast("任务不存在");
          return;
        }
        const now = new Date().toISOString();
        taskStore.add({
          ...task,
          id: crypto.randomUUID(),
          name: `${task.name} 副本`,
          schedule: { type: "manual", label: "手动" },
          enabled: false,
          status: "disabled",
          automationSafetyKey: undefined,
          backupPolicy: task.backupPolicy
            ? {
                ...task.backupPolicy,
                cleanupApproved: false,
                cleanupSafetyKey: undefined,
              }
            : undefined,
          progress: undefined,
          activeRunId: undefined,
          transferredBytes: undefined,
          totalBytes: undefined,
          speedBytesPerSecond: undefined,
          etaSeconds: undefined,
          transferredFiles: undefined,
          totalFiles: undefined,
          currentFile: undefined,
          retryCount: undefined,
          createdAt: now,
          updatedAt: now,
          nextRunLabel: "手动运行",
        });
        void refreshNativeScheduler();
        navigate("/tasks");
        showToast("任务副本已创建");
        return;
      }
      if (action === "delete" && taskId) {
        const task = taskStore.getById(taskId);
        if (!task) {
          showToast("任务不存在");
          return;
        }
        if (task.status === "running" || task.activeRunId) {
          showToast("运行中的任务不能删除，请先停止");
          return;
        }
        const confirmed = await confirmTaskRemoval(task.name);
        if (!confirmed) return;
        taskStore.remove(task.id);
        void refreshNativeScheduler();
        navigate("/tasks");
        showToast("任务配置已删除，文件未受影响");
        return;
      }
      showToast("未知任务操作");
    }));

    bindSettingsController(root);
    bindRemotesController({ root, refreshIcons });
    bindHistoryController(root, refreshIcons);
  };

  const navigate = (path: string) => {
    if (!registry.findRoute(path)) return;
    currentRoute = path;
    root.innerHTML = renderShell(registry, currentRoute);
    bindGlobalControllers();
    refreshIcons();
  };

  document.addEventListener("click", () => {
    root.querySelector<HTMLElement>("[data-task-popover]")?.classList.remove("show");
  });

  root.innerHTML = renderShell(registry, currentRoute);
  bindGlobalControllers();
  void initializeBackgroundPreferences();
  void initializeNativeScheduler(() => {
    if (currentRoute === "/tasks") navigate("/tasks");
  });
}
