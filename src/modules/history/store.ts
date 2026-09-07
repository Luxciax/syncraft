import { LocalStorageHistoryRepository } from "../../services/storage/history-repository";
import type { TaskRun } from "../tasks/types";

class HistoryStore {
  readonly #repository = new LocalStorageHistoryRepository();

  getAll(): TaskRun[] {
    return this.#repository.read() ?? [];
  }

  add(run: TaskRun): void {
    this.#repository.write([run, ...this.getAll()].slice(0, 500));
  }
}

export const historyStore = new HistoryStore();
