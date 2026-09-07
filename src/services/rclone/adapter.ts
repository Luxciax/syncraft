import type { SyncTask, TaskRun } from "../../modules/tasks/types";

export interface DryRunSummary {
  addedFiles: number;
  updatedFiles: number;
  deletedFiles: number;
  skippedFiles: number;
  transferBytes: number;
  affectedPaths: string[];
  errorFiles?: number;
  warnings?: string[];
}

export interface RunProgress {
  runId: string;
  taskId: string;
  bytes: number;
  totalBytes: number;
  transferredFiles: number;
  totalFiles: number;
  checks: number;
  deletes: number;
  errors: number;
  speedBytesPerSecond: number;
  etaSeconds?: number;
  progress?: number;
  currentFile?: string;
  retryCount: number;
}

export interface RunOptions {
  destructiveConfirmed?: boolean;
  onStarted?: (runId: string) => void;
  onProgress?: (progress: RunProgress) => void;
}

export interface RcloneAdapter {
  getVersion(): Promise<string>;
  dryRun(task: SyncTask): Promise<DryRunSummary>;
  run(task: SyncTask, options?: RunOptions): Promise<TaskRun>;
  stop(runId: string): Promise<void>;
}
