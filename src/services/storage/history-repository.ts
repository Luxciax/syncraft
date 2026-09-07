import type { TaskRun } from "../../modules/tasks/types";
import { isTauriRuntime } from "../desktop/tauri";
import { readNativeHistory, writeNativeHistory } from "./native-state";

export interface HistoryRepository {
  read(): TaskRun[] | null;
  write(runs: TaskRun[]): void;
}

const storageKey = "syncraft.history.v1";

export class LocalStorageHistoryRepository implements HistoryRepository {
  read(): TaskRun[] | null {
    if (isTauriRuntime()) return readNativeHistory();
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as TaskRun[]) : null;
    } catch {
      return null;
    }
  }

  write(runs: TaskRun[]): void {
    if (isTauriRuntime()) {
      writeNativeHistory(runs);
      return;
    }
    localStorage.setItem(storageKey, JSON.stringify(runs));
  }
}
