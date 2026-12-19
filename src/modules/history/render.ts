import { escapeHtml } from "../../components/ui/escape";
import { formatBytes } from "../../components/ui/format";
import { taskStore } from "../tasks/store";
import type { RunStatus, TaskRun } from "../tasks/types";
import { historyStore } from "./store";

const resultView: Partial<Record<RunStatus, { label: string; className: string }>> = {
  running: { label: "运行中", className: "running" },
  success: { label: "已完成", className: "success" },
  warning: { label: "有警告", className: "warn" },
  failed: { label: "失败", className: "danger" },
  cancelled: { label: "已取消", className: "" },
};

function formatDuration(run: TaskRun): string {
  if (!run.finishedAt) return "—";
  const seconds = Math.max(0, Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function renderHistoryPage(): string {
  const runs = historyStore.getAll();
  const tasks = new Map(taskStore.getAll().map((task) => [task.id, task]));
  const rows = runs.length
    ? runs.map((run) => {
        const result = resultView[run.status] ?? { label: run.status, className: "" };
        const taskName = tasks.get(run.taskId)?.name ?? "已删除任务";
        const detail = run.errorMessage
          ? `<div class="history-error" title="${escapeHtml(run.errorMessage)}">${escapeHtml(run.errorMessage)}</div>`
          : run.retryCount > 0
            ? `<div class="history-error">重试 ${run.retryCount} 次</div>`
            : "";
        return `<div class="history-row">
          <div class="mono">${new Date(run.startedAt).toLocaleString()}</div>
          <div><strong>${escapeHtml(taskName)}</strong></div>
          <div><span class="badge ${result.className}"><span class="dot"></span>${result.label}</span>${detail}</div>
          <div>${run.addedFiles}</div>
          <div>${formatBytes(run.transferredBytes)}</div>
          <div class="mono">${formatDuration(run)}</div>
          <div>${run.logRef ? `<button class="text-action" type="button" data-run-log="${escapeHtml(run.logRef)}">查看日志</button>` : "—"}</div>
        </div>`;
      }).join("")
    : `<div class="history-empty">还没有运行记录。</div>`;

  return `
    <section class="page" data-page="history">
      <div class="hero-row"><div><h1>运行历史</h1><p class="sub">记录每次任务结果、变更数量、传输量、耗时与原始日志。</p></div></div>
      <div class="authmcp-panel">
        <div class="card-header ch-blue">
          <div class="card-header-title"><i data-lucide="scroll-text"></i><span>执行审计记录</span></div>
          <span class="card-header-meta">共 ${runs.length} 条记录</span>
        </div>
        <div class="history-table">
          <div class="history-row header"><div>时间</div><div>任务</div><div>结果</div><div>新增</div><div>传输</div><div>耗时</div><div>日志</div></div>
          ${rows}
        </div>
      </div>
      <div class="log-viewer" data-log-viewer hidden>
        <div class="log-viewer-head"><div><strong>运行日志</strong><span data-log-title></span></div><button class="icon-btn" type="button" data-close-log aria-label="关闭日志"><i data-lucide="x"></i></button></div>
        <pre class="log-content" data-log-content>正在读取…</pre>
      </div>
    </section>`;
}
