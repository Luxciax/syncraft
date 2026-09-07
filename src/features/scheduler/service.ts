import { taskStore } from "../../modules/tasks/store";
import type { SyncTask } from "../../modules/tasks/types";
import {
  isTauriRuntime,
  onNativeRcloneComplete,
  onNativeScheduleDue,
  syncNativeSchedulerTasks,
  type NativeSchedulerTask,
} from "../../services/desktop/tauri";
import { runTask } from "../task-run/service";
import { bisyncBaselineKey } from "../task-run/safety";

const scheduledQueue: string[] = [];
const queuedTaskIds = new Set<string>();
let queueRunning = false;
let queueChanged: (() => void) | undefined;

function toNativeTask(task: SyncTask): NativeSchedulerTask {
  const legacyInterval = task.schedule.expression?.match(/^(\d+)([mh])$/);
  const legacySeconds = legacyInterval
    ? Number(legacyInterval[1]) * (legacyInterval[2] === "h" ? 3600 : 60)
    : undefined;
  const bisyncReady = task.mode !== "bisync" || Boolean(
    task.bisyncPolicy?.initialized
    && !task.bisyncPolicy.resyncRequired
    && task.bisyncPolicy.baselineKey === bisyncBaselineKey(task)
  );
  return {
    taskId: task.id,
    name: task.name,
    enabled: task.enabled && bisyncReady,
    runMissed: task.conditions.runMissed,
    pauseOnBattery: task.conditions.pauseOnBattery,
    schedule: {
      kind: task.schedule.type,
      intervalSeconds: task.schedule.intervalSeconds ?? legacySeconds,
      time: task.schedule.time,
      weekdays: task.schedule.weekdays ?? [],
      dayOfMonth: task.schedule.dayOfMonth,
      cron: task.schedule.cron ?? (task.schedule.type === "cron" ? task.schedule.expression : undefined),
    },
  };
}

function applyNextRuns(entries: Array<{ taskId: string; nextRunAt?: string }>): void {
  const byTask = new Map(entries.map((entry) => [entry.taskId, entry.nextRunAt]));
  for (const task of taskStore.getAll()) {
    const next = byTask.get(task.id);
    let label = task.schedule.label;
    if (task.schedule.type === "manual") label = "手动运行";
    else if (task.mode === "bisync" && !toNativeTask(task).enabled && task.enabled) label = "等待 Bisync 基线";
    else if (next) label = `下次 ${new Date(next).toLocaleString()}`;
    taskStore.update(task.id, { nextRunLabel: label });
  }
}

export async function refreshNativeScheduler(): Promise<void> {
  if (!isTauriRuntime()) return;
  const status = await syncNativeSchedulerTasks(taskStore.getAll().map(toNativeTask));
  applyNextRuns(status.entries);
}

function enqueueScheduledTask(task: SyncTask): void {
  if (queuedTaskIds.has(task.id)) return;
  queuedTaskIds.add(task.id);
  scheduledQueue.push(task.id);
  if (task.status !== "running" && !task.activeRunId) {
    taskStore.update(task.id, { status: "queued", modeDetail: "等待计划队列" });
  } else {
    taskStore.update(task.id, { modeDetail: "运行中 · 已排队下一次" });
  }
}

async function processScheduledQueue(): Promise<void> {
  if (queueRunning) return;
  queueRunning = true;
  try {
    while (scheduledQueue.length) {
      const taskId = scheduledQueue[0];
      const task = taskStore.getById(taskId);
      if (!task || !task.enabled) {
        scheduledQueue.shift();
        queuedTaskIds.delete(taskId);
        continue;
      }
      if (task.status === "running" || task.activeRunId) {
        // A manual run is still active. Keep exactly one pending scheduled run;
        // the native completion event will resume this queue.
        return;
      }

      scheduledQueue.shift();
      queuedTaskIds.delete(taskId);
      try {
        await runTask(task, { scheduled: true });
      } catch {
        // runTask records failures and notification policy.
      } finally {
        await refreshNativeScheduler().catch(() => undefined);
        queueChanged?.();
      }
    }
  } finally {
    queueRunning = false;
  }
}

export async function initializeNativeScheduler(
  onChanged?: () => void,
): Promise<() => void> {
  if (!isTauriRuntime()) return () => undefined;
  queueChanged = onChanged;
  const unlistenDue = await onNativeScheduleDue((event) => {
    const task = taskStore.getById(event.taskId);
    if (!task || !task.enabled) return;
    if ((task.status === "running" || task.activeRunId) && task.conditions.skipIfRunning) {
      return;
    }
    enqueueScheduledTask(task);
    onChanged?.();
    void processScheduledQueue();
  });
  const unlistenComplete = await onNativeRcloneComplete(() => {
    void processScheduledQueue();
  });
  await refreshNativeScheduler();
  return () => {
    unlistenDue();
    unlistenComplete();
  };
}
