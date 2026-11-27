import type { TaskRun } from "../../modules/tasks/types";
import type { SyncTask } from "../../modules/tasks/types";
import {
  isTauriRuntime,
  loadNativePersistentState,
  saveNativePersistentSection,
} from "../desktop/tauri";

type Section = "tasks" | "history" | "settings";

interface PersistentCache {
  tasks: SyncTask[] | null;
  history: TaskRun[] | null;
  settings: Record<string, unknown> | null;
}

const cache: PersistentCache = {
  tasks: null,
  history: null,
  settings: null,
};

const writeQueues = new Map<Section, Promise<void>>();

function parseLegacy(key: string): unknown {
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : undefined;
}

function queueNativeWrite(section: Section, value: unknown): void {
  if (!isTauriRuntime()) return;
  const previous = writeQueues.get(section) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(() => saveNativePersistentSection(section, value));
  writeQueues.set(section, next);
}

export async function initializePersistentState(): Promise<void> {
  if (!isTauriRuntime()) return;
  const native = await loadNativePersistentState();

  const legacyTasks = native.tasks === undefined ? parseLegacy("syncraft.tasks.v1") : undefined;
  const legacyHistory = native.history === undefined ? parseLegacy("syncraft.history.v1") : undefined;
  const legacySettings = native.settings === undefined ? parseLegacy("syncraft.background.v1") : undefined;

  cache.tasks = Array.isArray(native.tasks)
    ? native.tasks as SyncTask[]
    : Array.isArray(legacyTasks) ? legacyTasks as SyncTask[] : [];
  cache.history = Array.isArray(native.history)
    ? native.history as TaskRun[]
    : Array.isArray(legacyHistory) ? legacyHistory as TaskRun[] : [];
  cache.settings = native.settings && typeof native.settings === "object" && !Array.isArray(native.settings)
    ? native.settings as Record<string, unknown>
    : legacySettings && typeof legacySettings === "object" && !Array.isArray(legacySettings)
      ? legacySettings as Record<string, unknown>
      : {};

  if (native.tasks === undefined && cache.tasks.length) queueNativeWrite("tasks", cache.tasks);
  if (native.history === undefined && cache.history.length) queueNativeWrite("history", cache.history);
  if (native.settings === undefined && Object.keys(cache.settings).length) queueNativeWrite("settings", cache.settings);
}

export function readNativeTasks(): SyncTask[] | null {
  return cache.tasks ? structuredClone(cache.tasks) : null;
}

export function writeNativeTasks(tasks: SyncTask[]): void {
  cache.tasks = structuredClone(tasks);
  queueNativeWrite("tasks", cache.tasks);
}

export function readNativeHistory(): TaskRun[] | null {
  return cache.history ? structuredClone(cache.history) : null;
}

export function writeNativeHistory(history: TaskRun[]): void {
  cache.history = structuredClone(history);
  queueNativeWrite("history", cache.history);
}

export function readNativeSettings(): Record<string, unknown> | null {
  return cache.settings ? structuredClone(cache.settings) : null;
}

export function writeNativeSettings(settings: Record<string, unknown>): void {
  cache.settings = structuredClone(settings);
  queueNativeWrite("settings", cache.settings);
}

export async function flushPersistentWrites(): Promise<void> {
  await Promise.all([...writeQueues.values()].map((value) => value.catch(() => undefined)));
}

