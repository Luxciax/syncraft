import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface RcloneEnvironment {
  found: boolean;
  executablePath?: string;
  source?: "environment" | "bundled" | "path" | string;
  version?: string;
  error?: string;
}

export interface RcloneRemote {
  id: string;
  displayName: string;
}

export interface RclonePlan {
  mode: string;
  supported: boolean;
  command?: string;
  arguments: string[];
  destructive: boolean;
  requiresDryRun: boolean;
  note?: string;
}

export interface NativeDryRunSummary {
  addedFiles: number;
  updatedFiles: number;
  deletedFiles: number;
  skippedFiles: number;
  errorFiles: number;
  transferBytes: number;
  affectedPaths: string[];
  warnings: string[];
}

export interface NativeRunResult {
  exitCode?: number;
  addedFiles: number;
  updatedFiles: number;
  deletedFiles: number;
  skippedFiles: number;
  errorFiles: number;
  transferBytes: number;
  warnings: string[];
}

export interface NativeRunRequest {
  runId: string;
  taskId: string;
  mode: string;
  source: string;
  destination: string;
  safetyConfirmed: boolean;
  include: string[];
  exclude: string[];
  transfers?: number;
  checkers?: number;
  bandwidthLimit?: string;
  retries: number;
  lowLevelRetries: number;
  bisync?: {
    initialized: boolean;
    resyncRequired: boolean;
    resyncMode: string;
    conflictResolve: string;
    conflictLoser: string;
    resilient: boolean;
    recover: boolean;
    maxLock: string;
  };
}

export interface NativeRunStart {
  runId: string;
  taskId: string;
  logRef: string;
}

export interface NativeRunProgress {
  runId: string;
  taskId: string;
  bytes: number;
  totalBytes: number;
  transfers: number;
  totalTransfers: number;
  checks: number;
  deletes: number;
  errors: number;
  speed: number;
  etaSeconds?: number;
  progress?: number;
  currentFile?: string;
  retryCount: number;
}

export interface NativeRunComplete {
  runId: string;
  taskId: string;
  status: "success" | "warning" | "failed" | "cancelled";
  exitCode?: number;
  addedFiles: number;
  updatedFiles: number;
  deletedFiles: number;
  skippedFiles: number;
  errorFiles: number;
  transferBytes: number;
  retryCount: number;
  logRef: string;
  error?: string;
}

export interface NativeSchedulerSchedule {
  kind: string;
  intervalSeconds?: number;
  time?: string;
  weekdays: number[];
  dayOfMonth?: number;
  cron?: string;
}

export interface NativeSchedulerTask {
  taskId: string;
  name: string;
  enabled: boolean;
  runMissed: boolean;
  pauseOnBattery: boolean;
  schedule: NativeSchedulerSchedule;
}

export interface NativeSchedulerStatus {
  paused: boolean;
  entries: Array<{ taskId: string; nextRunAt?: string }>;
}

export interface NativeScheduleDue {
  taskId: string;
  reason: "schedule" | "startup" | "login" | "resume" | string;
  scheduledAt: string;
}

export interface NativeBackgroundStatus {
  autostart: boolean;
  schedulerPaused: boolean;
}

export interface NativeBackupRestorePoint {
  id: string;
  label: string;
  path: string;
  kind: "snapshot" | "current" | "version-set" | string;
  createdAt?: string;
}

export interface NativeBackupCleanupPreview {
  candidates: NativeBackupRestorePoint[];
}

export interface NativePersistentState {
  tasks?: unknown;
  history?: unknown;
  settings?: unknown;
}

export function isTauriRuntime(): boolean {
  return "__TAURI_INTERNALS__" in window;
}

export async function loadNativePersistentState(): Promise<NativePersistentState> {
  if (!isTauriRuntime()) return {};
  return invoke<NativePersistentState>("load_persistent_state");
}

export async function saveNativePersistentSection(
  section: "tasks" | "history" | "settings",
  value: unknown,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("save_persistent_section", { section, value });
}

export async function getNativeRcloneEnvironment(): Promise<RcloneEnvironment> {
  if (!isTauriRuntime()) {
    return {
      found: false,
      source: "browser",
      error: "当前运行在浏览器预览中，未连接 Tauri 原生层。",
    };
  }
  return invoke<RcloneEnvironment>("get_rclone_environment");
}

export async function listNativeRcloneRemotes(): Promise<RcloneRemote[]> {
  if (!isTauriRuntime()) return [];
  return invoke<RcloneRemote[]>("list_rclone_remotes");
}

export async function createNativeRclonePlan(input: {
  mode: string;
  source: string;
  destination: string;
  dryRun: boolean;
}): Promise<RclonePlan> {
  if (!isTauriRuntime()) {
    throw new Error("Rclone 执行计划只能在 Tauri 桌面运行时生成。");
  }
  return invoke<RclonePlan>("create_rclone_plan", input);
}

export async function dryRunNativeRclone(input: {
  mode: string;
  source: string;
  destination: string;
  include: string[];
  exclude: string[];
  transfers?: number;
  checkers?: number;
  bandwidthLimit?: string;
  retries: number;
  lowLevelRetries: number;
  bisync?: NativeRunRequest["bisync"];
}): Promise<NativeDryRunSummary> {
  if (!isTauriRuntime()) {
    throw new Error("Rclone 预演只能在 Tauri 桌面运行时执行。");
  }
  return invoke<NativeDryRunSummary>("dry_run_rclone", input);
}

export async function runNativeRclone(input: {
  mode: string;
  source: string;
  destination: string;
  safetyConfirmed: boolean;
}): Promise<NativeRunResult> {
  if (!isTauriRuntime()) {
    throw new Error("Rclone 正式任务只能在 Tauri 桌面运行时执行。");
  }
  return invoke<NativeRunResult>("run_rclone", input);
}

export async function startNativeRcloneRun(request: NativeRunRequest): Promise<NativeRunStart> {
  if (!isTauriRuntime()) throw new Error("Rclone 正式任务只能在 Tauri 桌面运行时执行。");
  return invoke<NativeRunStart>("start_rclone_run", { request });
}

export async function stopNativeRcloneRun(runId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("stop_rclone_run", { runId });
}

export async function readNativeRcloneRunLog(runId: string, maxLines = 1000): Promise<string> {
  if (!isTauriRuntime()) return "";
  return invoke<string>("read_rclone_run_log", { runId, maxLines });
}

export async function onNativeRcloneProgress(
  handler: (event: NativeRunProgress) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => undefined;
  return listen<NativeRunProgress>("syncraft://rclone-progress", (event) => handler(event.payload));
}

export async function onNativeRcloneComplete(
  handler: (event: NativeRunComplete) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => undefined;
  return listen<NativeRunComplete>("syncraft://rclone-complete", (event) => handler(event.payload));
}

export async function syncNativeSchedulerTasks(
  tasks: NativeSchedulerTask[],
): Promise<NativeSchedulerStatus> {
  if (!isTauriRuntime()) return { paused: false, entries: [] };
  return invoke<NativeSchedulerStatus>("sync_scheduler_tasks", { tasks });
}

export async function getNativeSchedulerStatus(): Promise<NativeSchedulerStatus> {
  if (!isTauriRuntime()) return { paused: false, entries: [] };
  return invoke<NativeSchedulerStatus>("get_scheduler_status");
}

export async function setNativeSchedulerPaused(paused: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_scheduler_paused", { paused });
}

export async function onNativeScheduleDue(
  handler: (event: NativeScheduleDue) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => undefined;
  return listen<NativeScheduleDue>("syncraft-schedule-due", (event) => handler(event.payload));
}

export async function getNativeBackgroundStatus(): Promise<NativeBackgroundStatus> {
  if (!isTauriRuntime()) return { autostart: false, schedulerPaused: false };
  return invoke<NativeBackgroundStatus>("get_background_status");
}

export async function setNativeAutostart(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_autostart", { enabled });
}

export async function setNativeCloseToTray(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_close_to_tray", { enabled });
}

export async function setNativeNotifications(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_notifications", { enabled });
}

export async function sendNativeNotification(title: string, body: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("send_desktop_notification", { title, body });
}

export async function listNativeBackupRestorePoints(
  mode: string,
  destination: string,
): Promise<NativeBackupRestorePoint[]> {
  if (!isTauriRuntime()) return [];
  return invoke<NativeBackupRestorePoint[]>("list_backup_restore_points", { mode, destination });
}

export async function restoreNativeBackupPoint(source: string, destination: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("restore_backup_point", { source, destination });
}

export async function previewNativeBackupCleanup(input: {
  mode: string;
  destination: string;
  retentionDays: number;
  keepLast: number;
}): Promise<NativeBackupCleanupPreview> {
  if (!isTauriRuntime()) return { candidates: [] };
  return invoke<NativeBackupCleanupPreview>("preview_backup_cleanup", input);
}

export async function cleanupNativeBackupRetention(input: {
  mode: string;
  destination: string;
  retentionDays: number;
  keepLast: number;
  confirmed: boolean;
}): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>("cleanup_backup_retention", input);
}
