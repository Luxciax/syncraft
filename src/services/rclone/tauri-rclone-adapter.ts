import type { DryRunSummary, RcloneAdapter, RunOptions } from "./adapter";
import type { SyncTask, TaskRun } from "../../modules/tasks/types";
import {
  dryRunNativeRclone,
  getNativeRcloneEnvironment,
  onNativeRcloneComplete,
  onNativeRcloneProgress,
  startNativeRcloneRun,
  stopNativeRcloneRun,
} from "../desktop/tauri";

export class TauriRcloneAdapter implements RcloneAdapter {
  async getVersion(): Promise<string> {
    const environment = await getNativeRcloneEnvironment();
    if (!environment.found || !environment.version) {
      throw new Error(environment.error ?? "Rclone 未找到");
    }
    return environment.version;
  }

  async dryRun(task: SyncTask): Promise<DryRunSummary> {
    return dryRunNativeRclone({
      mode: task.mode,
      source: task.source.displayPath,
      destination: task.destination.displayPath,
      include: task.filter.include,
      exclude: task.filter.exclude,
      transfers: task.performance.transfers === "auto" ? undefined : task.performance.transfers,
      checkers: task.performance.checkers === "auto" ? undefined : task.performance.checkers,
      bandwidthLimit: task.performance.bandwidthLimit,
      retries: task.retry.retries,
      lowLevelRetries: task.retry.lowLevelRetries,
      bisync: task.bisyncPolicy ? {
        initialized: task.bisyncPolicy.initialized,
        resyncRequired: task.bisyncPolicy.resyncRequired,
        resyncMode: task.bisyncPolicy.resyncMode,
        conflictResolve: task.bisyncPolicy.conflictResolve,
        conflictLoser: task.bisyncPolicy.conflictLoser,
        resilient: task.bisyncPolicy.resilient,
        recover: task.bisyncPolicy.recover,
        maxLock: task.bisyncPolicy.maxLock,
      } : undefined,
    });
  }

  async run(task: SyncTask, options?: RunOptions): Promise<TaskRun> {
    const startedAt = new Date().toISOString();
    const runId = crypto.randomUUID();
    let unlistenProgress: () => void = () => undefined;
    let unlistenComplete: () => void = () => undefined;

    const completion = new Promise<TaskRun>(async (resolve, reject) => {
      unlistenProgress = await onNativeRcloneProgress((event) => {
        if (event.runId !== runId) return;
        options?.onProgress?.({
          runId,
          taskId: task.id,
          bytes: event.bytes,
          totalBytes: event.totalBytes,
          transferredFiles: event.transfers,
          totalFiles: event.totalTransfers,
          checks: event.checks,
          deletes: event.deletes,
          errors: event.errors,
          speedBytesPerSecond: event.speed,
          etaSeconds: event.etaSeconds,
          progress: event.progress,
          currentFile: event.currentFile,
          retryCount: event.retryCount,
        });
      });
      unlistenComplete = await onNativeRcloneComplete((event) => {
        if (event.runId !== runId) return;
        unlistenProgress();
        unlistenComplete();
        resolve({
          id: runId,
          taskId: task.id,
          status: event.status,
          startedAt,
          finishedAt: new Date().toISOString(),
          transferredBytes: event.transferBytes,
          transferredFiles: event.addedFiles + event.updatedFiles,
          addedFiles: event.addedFiles,
          updatedFiles: event.updatedFiles,
          deletedFiles: event.deletedFiles,
          errorCount: event.errorFiles,
          retryCount: event.retryCount,
          logRef: event.logRef,
          exitCode: event.exitCode,
          errorMessage: event.error,
        });
      });
    });

    try {
      await startNativeRcloneRun({
        runId,
        taskId: task.id,
        mode: task.mode,
        source: task.source.displayPath,
        destination: task.destination.displayPath,
        safetyConfirmed: options?.destructiveConfirmed ?? false,
        include: task.filter.include,
        exclude: task.filter.exclude,
        transfers: task.performance.transfers === "auto" ? undefined : task.performance.transfers,
        checkers: task.performance.checkers === "auto" ? undefined : task.performance.checkers,
        bandwidthLimit: task.performance.bandwidthLimit,
        retries: task.retry.retries,
        lowLevelRetries: task.retry.lowLevelRetries,
        bisync: task.bisyncPolicy ? {
          initialized: task.bisyncPolicy.initialized,
          resyncRequired: task.bisyncPolicy.resyncRequired,
          resyncMode: task.bisyncPolicy.resyncMode,
          conflictResolve: task.bisyncPolicy.conflictResolve,
          conflictLoser: task.bisyncPolicy.conflictLoser,
          resilient: task.bisyncPolicy.resilient,
          recover: task.bisyncPolicy.recover,
          maxLock: task.bisyncPolicy.maxLock,
        } : undefined,
      });
      options?.onStarted?.(runId);
      return await completion;
    } catch (error) {
      unlistenProgress();
      unlistenComplete();
      throw error;
    }
  }

  async stop(runId: string): Promise<void> {
    await stopNativeRcloneRun(runId);
  }
}
