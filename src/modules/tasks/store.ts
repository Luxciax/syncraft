import { isTauriRuntime } from "../../services/desktop/tauri";
import { LocalStorageTaskRepository } from "../../services/storage/task-repository";
import { mockTasks } from "./mock-data";
import type { SyncTask } from "./types";

class TaskStore {
  readonly #repository = new LocalStorageTaskRepository();

  getAll(): SyncTask[] {
    const stored = this.#repository.read();
    if (stored) return stored;
    return isTauriRuntime() ? [] : [...mockTasks];
  }

  add(task: SyncTask): void {
    this.#repository.write([...this.getAll(), task]);
  }

  getById(id: string): SyncTask | undefined {
    return this.getAll().find((task) => task.id === id);
  }

  update(id: string, changes: Partial<SyncTask>): SyncTask | undefined {
    let updated: SyncTask | undefined;
    const tasks = this.getAll().map((task) => {
      if (task.id !== id) return task;
      updated = { ...task, ...changes, updatedAt: new Date().toISOString() };
      return updated;
    });
    if (updated) this.#repository.write(tasks);
    return updated;
  }

  remove(id: string): boolean {
    const tasks = this.getAll();
    const next = tasks.filter((task) => task.id !== id);
    if (next.length === tasks.length) return false;
    this.#repository.write(next);
    return true;
  }

  recoverInterruptedRuns(): number {
    const tasks = this.getAll();
    let recovered = 0;
    const next = tasks.map((task) => {
      if (task.status !== "running" && !task.activeRunId) return task;
      recovered += 1;
      return {
        ...task,
        status: "warning" as const,
        progress: undefined,
        activeRunId: undefined,
        speedBytesPerSecond: undefined,
        etaSeconds: undefined,
        currentFile: undefined,
        modeDetail: "上次运行异常中断",
        updatedAt: new Date().toISOString(),
      };
    });
    if (recovered > 0) this.#repository.write(next);
    return recovered;
  }
}

export const taskStore = new TaskStore();
