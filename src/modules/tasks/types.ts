export type SyncMode =
  | "one-way"
  | "update"
  | "accumulate"
  | "mirror"
  | "bisync"
  | "move"
  | "full-backup"
  | "incremental-backup"
  | "versioned-backup";

export type RunStatus =
  | "idle"
  | "queued"
  | "running"
  | "success"
  | "warning"
  | "failed"
  | "paused"
  | "cancelled"
  | "disabled";

export interface LocationRef {
  kind: "local" | "remote";
  storageId: string;
  path: string;
  displayPath: string;
}

export interface ScheduleConfig {
  type: "manual" | "interval" | "daily" | "weekly" | "monthly" | "startup" | "login" | "resume" | "cron";
  expression?: string;
  intervalSeconds?: number;
  time?: string;
  weekdays?: number[];
  dayOfMonth?: number;
  cron?: string;
  label: string;
}

export interface RunConditions {
  skipIfRunning: boolean;
  pauseOnBattery: boolean;
  waitForNetwork: boolean;
  runMissed: boolean;
  notifyOnFailure: boolean;
}

export interface FilterConfig {
  include: string[];
  exclude: string[];
}

export interface PerformanceConfig {
  transfers: "auto" | number;
  checkers: "auto" | number;
  bandwidthLimit?: string;
}

export interface RetryConfig {
  retries: number;
  lowLevelRetries: number;
}

export interface BisyncPolicy {
  initialized: boolean;
  resyncRequired: boolean;
  baselineKey?: string;
  resyncMode: "path1" | "path2" | "newer" | "older" | "larger" | "smaller";
  conflictResolve: "none" | "path1" | "path2" | "newer" | "older" | "larger" | "smaller";
  conflictLoser: "num" | "pathname" | "delete";
  resilient: boolean;
  recover: boolean;
  maxLock: string;
}

export interface BackupPolicy {
  retentionEnabled: boolean;
  retentionDays: number;
  keepLast: number;
  cleanupApproved: boolean;
  cleanupSafetyKey?: string;
}

export interface SyncTask {
  id: string;
  name: string;
  source: LocationRef;
  destination: LocationRef;
  mode: SyncMode;
  schedule: ScheduleConfig;
  conditions: RunConditions;
  filter: FilterConfig;
  performance: PerformanceConfig;
  retry: RetryConfig;
  bisyncPolicy?: BisyncPolicy;
  backupPolicy?: BackupPolicy;
  automationSafetyKey?: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  status: RunStatus;
  progress?: number;
  activeRunId?: string;
  transferredBytes?: number;
  totalBytes?: number;
  speedBytesPerSecond?: number;
  etaSeconds?: number;
  transferredFiles?: number;
  totalFiles?: number;
  currentFile?: string;
  retryCount?: number;
  nextRunLabel?: string;
  modeDetail?: string;
}

export interface TaskRun {
  id: string;
  taskId: string;
  status: RunStatus;
  startedAt: string;
  finishedAt?: string;
  transferredBytes: number;
  transferredFiles: number;
  addedFiles: number;
  updatedFiles: number;
  deletedFiles: number;
  errorCount: number;
  retryCount: number;
  logRef?: string;
  exitCode?: number;
  errorMessage?: string;
}
