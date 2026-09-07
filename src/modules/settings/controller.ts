import {
  getNativeBackgroundStatus,
  getNativeRcloneEnvironment,
  sendNativeNotification,
  setNativeAutostart,
  setNativeCloseToTray,
  setNativeNotifications,
  setNativeSchedulerPaused,
} from "../../services/desktop/tauri";
import {
  readBackgroundPreferences,
  writeBackgroundPreferences,
} from "../../features/background/service";

export function bindSettingsController(root: HTMLElement): void {
  const status = root.querySelector<HTMLElement>("[data-rclone-status]");
  const version = root.querySelector<HTMLElement>("[data-rclone-version]");
  const path = root.querySelector<HTMLElement>("[data-rclone-path]");
  const refresh = root.querySelector<HTMLButtonElement>("[data-refresh-rclone]");
  if (!status || !version || !path || !refresh) return;

  const local = readBackgroundPreferences();
  const setSwitch = (key: string, enabled: boolean) => {
    const button = root.querySelector<HTMLButtonElement>(`[data-setting="${key}"]`);
    if (!button) return;
    button.classList.toggle("on", enabled);
    button.setAttribute("aria-checked", String(enabled));
  };

  const applyBackground = async () => {
    try {
      const native = await getNativeBackgroundStatus();
      setSwitch("autostart", native.autostart);
      setSwitch("schedulerPaused", native.schedulerPaused);
    } catch {
      setSwitch("autostart", false);
    }
    setSwitch("closeToTray", local.closeToTray);
    setSwitch("notifications", local.notifications);
    await Promise.allSettled([
      setNativeCloseToTray(local.closeToTray),
      setNativeNotifications(local.notifications),
    ]);
  };

  root.querySelectorAll<HTMLButtonElement>("[data-setting]").forEach((button) => {
    button.addEventListener("click", async () => {
      const key = button.dataset.setting;
      const enabled = button.classList.contains("on");
      try {
        if (key === "autostart") await setNativeAutostart(enabled);
        if (key === "schedulerPaused") await setNativeSchedulerPaused(enabled);
        if (key === "closeToTray") {
          local.closeToTray = enabled;
          writeBackgroundPreferences(local);
          await setNativeCloseToTray(enabled);
        }
        if (key === "notifications") {
          local.notifications = enabled;
          writeBackgroundPreferences(local);
          await setNativeNotifications(enabled);
        }
      } catch {
        button.classList.toggle("on", !enabled);
        button.setAttribute("aria-checked", String(!enabled));
      }
    });
  });

  root.querySelector("[data-test-notification]")?.addEventListener("click", () => {
    void sendNativeNotification("Syncraft", "桌面通知通道工作正常。");
  });

  const update = async () => {
    status.className = "badge";
    status.textContent = "检测中";
    refresh.disabled = true;

    try {
      const environment = await getNativeRcloneEnvironment();
      if (environment.found) {
        status.className = "badge success";
        status.textContent = "已连接";
        version.textContent = environment.version ?? "Rclone 已找到";
        path.textContent = environment.executablePath
          ? `${environment.executablePath} · ${environment.source ?? "unknown"}`
          : environment.source ?? "已连接 Tauri 原生层";
      } else {
        status.className = "badge warn";
        status.textContent = "未找到";
        version.textContent = "尚未找到可用的 Rclone";
        path.textContent = environment.error ?? "可通过 SYNCRAFT_RCLONE_PATH 指定路径";
      }
    } catch (error) {
      status.className = "badge danger";
      status.textContent = "检测失败";
      version.textContent = "无法读取 Rclone 环境";
      path.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      refresh.disabled = false;
    }
  };

  refresh.addEventListener("click", update);
  void applyBackground();
  void update();
}
