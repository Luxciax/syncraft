import type { SyncTask } from "../../modules/tasks/types";

export function taskSafetyKey(task: SyncTask): string {
  return JSON.stringify({
    mode: task.mode,
    source: task.source.path,
    destination: task.destination.path,
    include: task.filter.include,
    exclude: task.filter.exclude,
    bisync: task.mode === "bisync" ? {
      resyncMode: task.bisyncPolicy?.resyncMode,
      conflictResolve: task.bisyncPolicy?.conflictResolve,
      conflictLoser: task.bisyncPolicy?.conflictLoser,
    } : undefined,
  });
}

export function bisyncBaselineKey(task: SyncTask): string | null {
  if (task.mode !== "bisync") return null;
  return JSON.stringify({
    source: task.source.path,
    destination: task.destination.path,
    include: task.filter.include,
    exclude: task.filter.exclude,
    resyncMode: task.bisyncPolicy?.resyncMode ?? "newer",
  });
}

export function taskUsesAutomation(task: SyncTask): boolean {
  return task.schedule.type !== "manual";
}

export function backupCleanupSafetyKey(task: SyncTask): string | null {
  if (!task.backupPolicy?.retentionEnabled) return null;
  return JSON.stringify({
    mode: task.mode,
    destination: task.destination.path,
    retentionDays: task.backupPolicy.retentionDays,
    keepLast: task.backupPolicy.keepLast,
  });
}

