import type { RcloneAdapter, DryRunSummary, RunOptions } from "./adapter";
import type { SyncTask, TaskRun } from "../../modules/tasks/types";

export class MockRcloneAdapter implements RcloneAdapter {
  async getVersion(): Promise<string> {
    return "mock";
  }

  async dryRun(task: SyncTask): Promise<DryRunSummary> {
    return {
      addedFiles: 312,
      updatedFiles: 42,
      deletedFiles: task.mode === "mirror" || task.mode === "move" ? 7 : 0,
      skippedFiles: 181,
      transferBytes: 3_400_000_000,
      affectedPaths: [],
    };
  }

  async run(task: SyncTask, options?: RunOptions): Promise<TaskRun> {
    const runId = crypto.randomUUID();
    options?.onStarted?.(runId);
    options?.onProgress?.({
      runId,
      taskId: task.id,
      bytes: 50,
      totalBytes: 100,
      transferredFiles: 1,
      totalFiles: 2,
      checks: 0,
      deletes: 0,
      errors: 0,
      speedBytesPerSecond: 10,
      etaSeconds: 5,
      progress: 50,
      retryCount: 0,
    });
    return {
      id: runId,
      taskId: task.id,
      status: "queued",
      startedAt: new Date().toISOString(),
      transferredBytes: 0,
      transferredFiles: 0,
      addedFiles: 0,
      updatedFiles: 0,
      deletedFiles: 0,
      errorCount: 0,
      retryCount: 0,
    };
  }

  async stop(_runId: string): Promise<void> {
    return;
  }
}
