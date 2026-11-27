import type { SyncTask } from "../../modules/tasks/types";
import { isTauriRuntime } from "../desktop/tauri";
import { readNativeTasks, writeNativeTasks } from "./native-state";

export interface TaskRepository {
  read(): SyncTask[] | null;
  write(tasks: SyncTask[]): void;
}

const storageKey = "syncraft.tasks.v1";

export class LocalStorageTaskRepository implements TaskRepository {
  read(): SyncTask[] | null {
    if (isTauriRuntime()) return readNativeTasks();
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("任务数据格式无效，请先恢复备份。");
    return parsed as SyncTask[];
  }

  write(tasks: SyncTask[]): void {
    if (isTauriRuntime()) {
      writeNativeTasks(tasks);
      return;
    }
    localStorage.setItem(storageKey, JSON.stringify(tasks));
  }
}
