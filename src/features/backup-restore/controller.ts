import { escapeHtml } from "../../components/ui/escape";
import { taskStore } from "../../modules/tasks/store";
import { confirmDangerousRun, pickLocalDirectory } from "../../services/desktop/dialog";
import {
  cleanupNativeBackupRetention,
  listNativeBackupRestorePoints,
  previewNativeBackupCleanup,
  restoreNativeBackupPoint,
  type NativeBackupRestorePoint,
} from "../../services/desktop/tauri";

export interface BackupRestoreControllerOptions {
  root: HTMLElement;
  refreshIcons: () => void;
  showToast: (message: string) => void;
}

export interface BackupRestoreController {
  open: (taskId: string) => Promise<void>;
}

export function bindBackupRestoreController(options: BackupRestoreControllerOptions): BackupRestoreController {
  const { root, refreshIcons, showToast } = options;
  const modal = root.querySelector<HTMLElement>("[data-backup-restore-modal]");
  const body = root.querySelector<HTMLElement>("[data-backup-restore-body]");
  let activeTaskId: string | null = null;
  if (!modal || !body) return { open: async () => undefined };

  const close = () => {
    modal.classList.remove("show");
    modal.setAttribute("aria-hidden", "true");
  };
  root.querySelectorAll("[data-close-backup-restore]").forEach((button) => button.addEventListener("click", close));
  modal.addEventListener("click", (event) => {
    if (event.target === modal) close();
  });

  const renderPoints = (points: NativeBackupRestorePoint[]) => {
    if (!points.length) {
      body.innerHTML = `<div class="history-empty">还没有恢复点。先运行一次备份任务。</div>`;
      return;
    }
    body.innerHTML = points.map((point) => `
      <div class="restore-point">
        <div class="restore-icon"><i data-lucide="${point.kind === "version-set" ? "history" : "archive-restore"}"></i></div>
        <div class="restore-main"><div class="restore-title">${escapeHtml(point.label)}</div><div class="restore-meta">${point.kind === "version-set" ? "版本集 · 仅包含本次被替换/删除的旧文件" : point.kind === "current" ? "当前完整备份" : "完整恢复点"}${point.createdAt ? ` · ${escapeHtml(point.createdAt)}` : ""}</div></div>
        <button class="btn" type="button" data-restore-point="${escapeHtml(point.id)}">恢复到…</button>
      </div>`).join("");

    body.querySelectorAll<HTMLButtonElement>("[data-restore-point]").forEach((button) => {
      button.addEventListener("click", async () => {
        const point = points.find((item) => item.id === button.dataset.restorePoint);
        if (!point) return;
        const destination = await pickLocalDirectory();
        if (!destination) return;
        const confirmed = await confirmDangerousRun(
          `恢复“${point.label}”到：\n${destination}\n\n恢复使用 copy，不会删除目标中的额外文件，但可能覆盖同名文件。确认继续吗？`,
        );
        if (!confirmed) return;
        button.disabled = true;
        try {
          await restoreNativeBackupPoint(point.path, destination);
          showToast("恢复完成");
        } catch (error) {
          showToast(error instanceof Error ? error.message : String(error));
        } finally {
          button.disabled = false;
        }
      });
    });
    refreshIcons();
  };

  root.querySelector("[data-preview-retention]")?.addEventListener("click", async () => {
    if (!activeTaskId) return;
    const task = taskStore.getById(activeTaskId);
    const policy = task?.backupPolicy;
    if (!task || !policy) return;
    try {
      const preview = await previewNativeBackupCleanup({
        mode: task.mode,
        destination: task.destination.path,
        retentionDays: policy.retentionDays,
        keepLast: policy.keepLast,
      });
      if (!preview.candidates.length) {
        showToast("当前没有符合清理条件的恢复点");
        return;
      }
      const names = preview.candidates.slice(0, 10).map((point) => `• ${point.label}`).join("\n");
      const more = preview.candidates.length > 10 ? `\n…另有 ${preview.candidates.length - 10} 个` : "";
      const confirmed = await confirmDangerousRun(
        `保留策略将永久删除 ${preview.candidates.length} 个旧恢复点：\n\n${names}${more}\n\n确认现在清理吗？`,
      );
      if (!confirmed) return;
      const removed = await cleanupNativeBackupRetention({
        mode: task.mode,
        destination: task.destination.path,
        retentionDays: policy.retentionDays,
        keepLast: policy.keepLast,
        confirmed: true,
      });
      showToast(`已清理 ${removed} 个旧恢复点`);
      await open(task.id);
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error));
    }
  });

  const open = async (taskId: string) => {
    const task = taskStore.getById(taskId);
    if (!task || !task.mode.endsWith("-backup")) {
      showToast("该任务不是备份任务");
      return;
    }
    activeTaskId = task.id;
    const title = root.querySelector<HTMLElement>("[data-backup-restore-title]");
    if (title) title.textContent = `${task.name} · 恢复`;
    body.innerHTML = `<div class="history-empty">正在读取恢复点…</div>`;
    modal.classList.add("show");
    modal.setAttribute("aria-hidden", "false");
    refreshIcons();
    try {
      renderPoints(await listNativeBackupRestorePoints(task.mode, task.destination.path));
    } catch (error) {
      body.innerHTML = `<div class="history-empty danger-text">${escapeHtml(error instanceof Error ? error.message : String(error))}</div>`;
    }
  };

  return { open };
}
