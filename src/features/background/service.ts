import {
  isTauriRuntime,
  setNativeCloseToTray,
  setNativeNotifications,
} from "../../services/desktop/tauri";
import { readNativeSettings, writeNativeSettings } from "../../services/storage/native-state";

export const BACKGROUND_SETTINGS_KEY = "syncraft.background.v1";

export interface BackgroundPreferences {
  closeToTray: boolean;
  notifications: boolean;
}

export function readBackgroundPreferences(): BackgroundPreferences {
  if (isTauriRuntime()) {
    const settings = readNativeSettings();
    const source = settings?.background && typeof settings.background === "object"
      ? settings.background as Partial<BackgroundPreferences>
      : settings as Partial<BackgroundPreferences> | null;
    return {
      closeToTray: source?.closeToTray ?? true,
      notifications: source?.notifications ?? true,
    };
  }
  try {
    const value = localStorage.getItem(BACKGROUND_SETTINGS_KEY);
    if (value) {
      return {
        closeToTray: true,
        notifications: true,
        ...JSON.parse(value),
      };
    }
  } catch {
    // Ignore malformed legacy values and use safe defaults.
  }
  return { closeToTray: true, notifications: true };
}

export function writeBackgroundPreferences(preferences: BackgroundPreferences): void {
  if (isTauriRuntime()) {
    const settings = readNativeSettings() ?? {};
    writeNativeSettings({ ...settings, background: preferences });
    return;
  }
  localStorage.setItem(BACKGROUND_SETTINGS_KEY, JSON.stringify(preferences));
}

export async function initializeBackgroundPreferences(): Promise<void> {
  if (!isTauriRuntime()) return;
  const preferences = readBackgroundPreferences();
  await Promise.allSettled([
    setNativeCloseToTray(preferences.closeToTray),
    setNativeNotifications(preferences.notifications),
  ]);
}

