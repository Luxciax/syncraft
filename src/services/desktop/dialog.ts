import { confirm, open } from "@tauri-apps/plugin-dialog";
import { isTauriRuntime } from "./tauri";

export async function pickLocalDirectory(defaultPath?: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;

  const selected = await open({
    directory: true,
    multiple: false,
    defaultPath,
  });

  return typeof selected === "string" ? selected : null;
}

export async function confirmDangerousRun(message: string): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return confirm(message, { title: "Syncraft", kind: "warning" });
}

export async function confirmTaskRemoval(taskName: string): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return confirm(
    `确定删除任务“${taskName}”吗？\n\n只会删除 Syncraft 中的任务配置和调度，不会删除来源、目标或备份文件。`,
    { title: "删除任务", kind: "warning" },
  );
}
