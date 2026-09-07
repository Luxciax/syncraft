import { historyStore } from "../../modules/history/store";
import { getSyncModeDefinition } from "../../modules/tasks/sync-modes";
import { taskStore } from "../../modules/tasks/store";
import type { SyncTask, TaskRun } from "../../modules/tasks/types";
import { confirmDangerousRun } from "../../services/desktop/dialog";
import {
  cleanupNativeBackupRetention,
  isTauriRuntime,
  sendNativeNotification,
} from "../../services/desktop/tauri";
import { TauriRcloneAdapter } from "../../services/rclone/tauri-rclone-adapter";
import type { RunProgress } from "../../services/rclone/adapter";
import { backupCleanupSafetyKey, bisyncBaselineKey, taskSafetyKey } from "./safety";

const adapter = new TauriRcloneAdapter();
const activeRuns = new Map<string, string>();

export interface RunTaskOptions {
  onProgress?: (progress: RunProgress) => void;
  scheduled?: boolean;
}

export function getActiveRunId(taskId: string): string | undefined {
  return activeRuns.get(taskId) ?? taskStore.getById(taskId)?.activeRunId;
}

export async function stopTask(taskId: string): Promise<void> {
  const runId = getActiveRunId(taskId);
  if (!runId) throw new Error("该任务当前没有正在运行的 Rclone 进程。");
  taskStore.update(taskId, { modeDetail: "正在停止" });
  await adapter.stop(runId);
}

export async function runTask(task: SyncTask, options: RunTaskOptions = {}): Promise<TaskRun> {
  if (!isTauriRuntime()) throw new Error("真实任务只能在 Tauri 桌面运行时执行。");
  if (!task.enabled) throw new Error("任务已禁用。");
  if (task.status === "running" || getActiveRunId(task.id)) throw new Error("任务已经在运行中。");

  const definition = getSyncModeDefinition(task.mode);
  const bisyncNeedsBaseline = task.mode === "bisync" && (
    !task.bisyncPolicy?.initialized
    || task.bisyncPolicy.resyncRequired
    || task.bisyncPolicy.baselineKey !== bisyncBaselineKey(task)
  );
  if (options.scheduled && bisyncNeedsBaseline) {
    taskStore.update(task.id, { status: "warning", modeDetail: "Bisync 等待手动建立基线" });
    throw new Error("Bisync 首次运行或 lockout 恢复必须手动预演并建立基线。");
  }
  let destructiveConfirmed = false;

  if (definition.requiresFirstDryRun) {
    const preview = await adapter.dryRun(task);
    if ((preview.errorFiles ?? 0) > 0) {
      throw new Error(`预演发现 ${preview.errorFiles} 个错误，已阻止正式运行。`);
    }
    if (options.scheduled) {
      if (task.automationSafetyKey !== taskSafetyKey(task)) {
        throw new Error("该危险任务的无人值守授权已失效，请编辑任务并重新预演授权。");
      }
      destructiveConfirmed = true;
    } else {
      const deleteText = preview.deletedFiles > 0
        ? `\n预计删除：${preview.deletedFiles} 个文件。`
        : "\n当前预演未发现删除项。";
      destructiveConfirmed = await confirmDangerousRun(
        `${task.name}\n\n${definition.name}属于危险操作。Syncraft 已重新完成预演。${deleteText}\n\n确认执行正式任务吗？`,
      );
      if (!destructiveConfirmed) throw new Error("已取消运行。");
    }
  }

  taskStore.update(task.id, {
    status: "running",
    progress: 0,
    transferredBytes: 0,
    totalBytes: 0,
    speedBytesPerSecond: 0,
    etaSeconds: undefined,
    transferredFiles: 0,
    totalFiles: 0,
    currentFile: undefined,
    retryCount: 0,
    modeDetail: undefined,
  });
  try {
    const run = await adapter.run(task, {
      destructiveConfirmed,
      onStarted: (runId) => {
        activeRuns.set(task.id, runId);
        taskStore.update(task.id, { activeRunId: runId });
      },
      onProgress: (progress) => {
        taskStore.update(task.id, {
          status: "running",
          progress: progress.progress,
          transferredBytes: progress.bytes,
          totalBytes: progress.totalBytes,
          speedBytesPerSecond: progress.speedBytesPerSecond,
          etaSeconds: progress.etaSeconds,
          transferredFiles: progress.transferredFiles,
          totalFiles: progress.totalFiles,
          currentFile: progress.currentFile,
          retryCount: progress.retryCount,
        });
        options.onProgress?.(progress);
      },
    });
    historyStore.add(run);
    activeRuns.delete(task.id);
    let bisyncModeDetail: string | undefined;
    if (task.mode === "bisync" && task.bisyncPolicy) {
      const errorText = run.errorMessage?.toLowerCase() ?? "";
      const lockout = run.status === "failed" && (
        errorText.includes("--resync")
        || errorText.includes("resync required")
        || errorText.includes("lockout")
        || errorText.includes("locked out")
      );
      if (run.status === "success" && bisyncNeedsBaseline) {
        taskStore.update(task.id, {
          bisyncPolicy: {
            ...task.bisyncPolicy,
            initialized: true,
            resyncRequired: false,
            baselineKey: bisyncBaselineKey(task) ?? undefined,
          },
        });
        bisyncModeDetail = "Bisync 基线已建立";
      } else if (lockout) {
        taskStore.update(task.id, {
          bisyncPolicy: {
            ...task.bisyncPolicy,
            initialized: false,
            resyncRequired: true,
            baselineKey: undefined,
          },
        });
        bisyncModeDetail = "Bisync 需要重新基线";
      }
    }
    taskStore.update(task.id, {
      status: run.status,
      progress: undefined,
      activeRunId: undefined,
      speedBytesPerSecond: undefined,
      etaSeconds: undefined,
      currentFile: undefined,
      modeDetail: bisyncModeDetail,
    });
    if (
      run.status === "success"
      && task.backupPolicy?.retentionEnabled
      && task.backupPolicy.cleanupApproved
      && task.backupPolicy.cleanupSafetyKey === backupCleanupSafetyKey(task)
    ) {
      try {
        await cleanupNativeBackupRetention({
          mode: task.mode,
          destination: task.destination.path,
          retentionDays: task.backupPolicy.retentionDays,
          keepLast: task.backupPolicy.keepLast,
          confirmed: true,
        });
      } catch (error) {
        if (task.conditions.notifyOnFailure) {
          void sendNativeNotification(
            "Syncraft · 备份清理失败",
            `${task.name}：${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }
    if (run.status === "warning" && task.conditions.notifyOnFailure) {
      void sendNativeNotification("Syncraft · 任务警告", `${task.name} 已完成，但存在警告。`);
    }
    return run;
  } catch (error) {
    activeRuns.delete(task.id);
    const latest = taskStore.getById(task.id);
    if (latest?.status === "cancelled") throw error;
    const now = new Date().toISOString();
    const alreadyRecorded = historyStore.getAll().some((run) => run.id === latest?.activeRunId);
    if (!alreadyRecorded) {
      historyStore.add({
        id: latest?.activeRunId ?? crypto.randomUUID(),
        taskId: task.id,
        status: "failed",
        startedAt: now,
        finishedAt: now,
        transferredBytes: latest?.transferredBytes ?? 0,
        transferredFiles: latest?.transferredFiles ?? 0,
        addedFiles: 0,
        updatedFiles: 0,
        deletedFiles: 0,
        errorCount: 1,
        retryCount: latest?.retryCount ?? 0,
        logRef: latest?.activeRunId,
        errorMessage: error instanceof Error ? error.message : String(error),
      });
    }
    taskStore.update(task.id, {
      status: "failed",
      progress: undefined,
      activeRunId: undefined,
      speedBytesPerSecond: undefined,
      etaSeconds: undefined,
      currentFile: undefined,
      modeDetail: undefined,
    });
    if (task.conditions.notifyOnFailure) {
      void sendNativeNotification(
        "Syncraft · 任务失败",
        `${task.name}：${error instanceof Error ? error.message : String(error)}`,
      );
    }
    throw error;
  }
}
