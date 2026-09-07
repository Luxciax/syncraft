import { readNativeRcloneRunLog } from "../../services/desktop/tauri";

export function bindHistoryController(root: HTMLElement, refreshIcons: () => void): void {
  const viewer = root.querySelector<HTMLElement>("[data-log-viewer]");
  const content = root.querySelector<HTMLElement>("[data-log-content]");
  const title = root.querySelector<HTMLElement>("[data-log-title]");
  if (!viewer || !content) return;

  const close = () => viewer.setAttribute("hidden", "");
  root.querySelector("[data-close-log]")?.addEventListener("click", close);

  root.querySelectorAll<HTMLButtonElement>("[data-run-log]").forEach((button) => {
    button.addEventListener("click", async () => {
      const runId = button.dataset.runLog;
      if (!runId) return;
      viewer.removeAttribute("hidden");
      content.textContent = "正在读取…";
      if (title) title.textContent = runId;
      refreshIcons();
      try {
        const log = await readNativeRcloneRunLog(runId, 2000);
        content.textContent = log || "该次运行没有日志输出。";
      } catch (error) {
        content.textContent = error instanceof Error ? error.message : String(error);
      }
    });
  });
}
