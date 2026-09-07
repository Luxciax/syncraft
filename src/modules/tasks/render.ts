import { getSyncModeDefinition } from "./sync-modes";
import { escapeHtml } from "../../components/ui/escape";
import { isTauriRuntime } from "../../services/desktop/tauri";
import { historyStore } from "../history/store";
import { taskStore } from "./store";
import type { RunStatus, SyncTask } from "./types";
import { formatBytes, formatEta, formatSpeed } from "../../components/ui/format";

const statusView: Record<RunStatus, { label: string; className: string }> = {
  idle: { label: "等待", className: "" },
  queued: { label: "排队中", className: "running" },
  running: { label: "运行中", className: "running" },
  success: { label: "已完成", className: "success" },
  warning: { label: "有警告", className: "warn" },
  failed: { label: "失败", className: "danger" },
  paused: { label: "已暂停", className: "warn" },
  cancelled: { label: "已取消", className: "" },
  disabled: { label: "已禁用", className: "" },
};

function renderTask(task: SyncTask): string {
  const mode = getSyncModeDefinition(task.mode);
  const status = statusView[task.status];
  const directionIcon = task.mode === "bisync" ? "arrow-left-right" : "arrow-right";
  const statusText = task.status === "running" && task.progress != null
    ? `${status.label} · ${Math.round(task.progress)}%`
    : status.label;
  const runtimeText = task.status === "running"
    ? [
        `${formatBytes(task.transferredBytes ?? 0)}${task.totalBytes ? ` / ${formatBytes(task.totalBytes)}` : ""}`,
        formatSpeed(task.speedBytesPerSecond ?? 0),
        `ETA ${formatEta(task.etaSeconds)}`,
        task.retryCount ? `重试 ${task.retryCount}` : "",
      ].filter(Boolean).join(" · ")
    : "";

  return `
    <div class="task" data-task-id="${task.id}">
      <div class="task-name">
        <div class="task-icon"><i data-lucide="${mode.icon}"></i></div>
        <div class="truncate">
          <div class="task-title">${escapeHtml(task.name)}</div>
          <div class="task-small">${mode.name}${task.modeDetail ? ` · ${escapeHtml(task.modeDetail)}` : ""}</div>
        </div>
      </div>
      <div class="flow">
        <div class="flow-line">
          <span>${escapeHtml(task.source.displayPath)}</span>
          <i data-lucide="${directionIcon}"></i>
          <span>${escapeHtml(task.destination.displayPath)}</span>
        </div>
        ${task.status === "running" && task.progress != null
          ? `<div class="progress-wrap"><div class="progress" style="width:${Math.min(100, Math.max(0, task.progress))}%"></div></div>`
          : ""}
        ${runtimeText ? `<div class="runtime-meta">${runtimeText}</div>` : ""}
        ${task.status === "running" && task.currentFile ? `<div class="runtime-file" title="${escapeHtml(task.currentFile)}">${escapeHtml(task.currentFile)}</div>` : ""}
      </div>
      <div><span class="badge ${status.className}"><span class="dot"></span>${statusText}</span></div>
      <div class="schedule">${task.schedule.label}<small>${task.nextRunLabel ?? ""}</small></div>
      <button class="task-menu" type="button" aria-label="任务菜单" data-task-menu="${task.id}"><i data-lucide="ellipsis"></i></button>
    </div>`;
}

export function renderTasksPage(): string {
  const tasks = taskStore.getAll();
  const isDesktop = isTauriRuntime();
  const today = new Date();
  const runsToday = historyStore.getAll().filter((run) => {
    const date = new Date(run.startedAt);
    return date.getFullYear() === today.getFullYear()
      && date.getMonth() === today.getMonth()
      && date.getDate() === today.getDate();
  });
  const transferredToday = runsToday.reduce((sum, run) => sum + run.transferredBytes, 0);
  const formatBytes = (bytes: number) => {
    if (!bytes) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
    return `${value >= 10 || unit === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
  };
  const running = tasks.filter((task) => task.status === "running").length;
  const abnormal = tasks.filter((task) => task.status === "failed" || task.status === "warning").length;
  const taskList = tasks.length > 0
    ? `<div class="task-list">${tasks.map(renderTask).join("")}</div>`
    : `<div class="empty-state"><strong>还没有同步任务</strong><span>创建一个任务后，Syncraft 会按计划在后台自动运行。</span><button class="btn" type="button" data-new-task-inline><i data-lucide="plus"></i>新建任务</button></div>`;

  return `
    <section class="page" data-page="tasks">
      <div class="hero-row">
        <div>
          <h1>备份与同步</h1>
          <p class="sub">${tasks.length === 0 ? "创建第一个同步或备份任务。" : `${tasks.length} 个任务正在被管理。`}</p>
        </div>
      </div>

      <div class="stats">
        <div class="stat"><div class="stat-top"><span>今日运行</span><i data-lucide="activity"></i></div><div class="stat-value">${isDesktop ? String(runsToday.length) : "12"}</div><div class="stat-note">${isDesktop ? `${runsToday.filter((run) => run.status === "success").length} 成功 · ${runsToday.filter((run) => run.status === "failed").length} 失败` : "11 成功 · 1 运行中"}</div></div>
        <div class="stat"><div class="stat-top"><span>今日传输</span><i data-lucide="arrow-up-down"></i></div><div class="stat-value">${isDesktop ? formatBytes(transferredToday) : "18.6 GB"}</div><div class="stat-note">${isDesktop ? `${runsToday.reduce((sum, run) => sum + run.transferredFiles, 0)} 个文件` : "4,823 个文件"}</div></div>
        <div class="stat"><div class="stat-top"><span>活动任务</span><i data-lucide="timer"></i></div><div class="stat-value">${tasks.filter((task) => task.enabled).length}</div><div class="stat-note">${running} 个任务正在运行</div></div>
        <div class="stat"><div class="stat-top"><span>异常</span><i data-lucide="circle-alert"></i></div><div class="stat-value">${abnormal}</div><div class="stat-note">${abnormal === 0 ? "当前无失败或警告" : "需要检查任务状态"}</div></div>
      </div>

      <div class="section-head"><div class="section-title">同步任务</div><div class="section-meta">按最近运行排序</div></div>
      ${taskList}

      <div class="section-head"><div class="section-title">最近活动</div><button class="text-action" type="button" data-route="/history">查看全部历史</button></div>
      <div class="empty-mini">${isDesktop ? "暂无新的运行活动。" : "Documents Backup 正在上传 1.7 GB，共 326 个文件。当前速度 41.8 MB/s。"}</div>
    </section>`;
}
