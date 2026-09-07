use crate::scheduler::SchedulerState;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Manager,
};
use tauri_plugin_autostart::ManagerExt as AutostartExt;
use tauri_plugin_notification::NotificationExt;

pub struct BackgroundState {
    pub close_to_tray: AtomicBool,
    pub quitting: AtomicBool,
    pub notifications: AtomicBool,
}

impl Default for BackgroundState {
    fn default() -> Self {
        Self {
            close_to_tray: AtomicBool::new(true),
            quitting: AtomicBool::new(false),
            notifications: AtomicBool::new(true),
        }
    }
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn setup_tray(app: &mut App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "打开 Syncraft", true, None::<&str>)?;
    let pause = MenuItem::with_id(app, "pause", "暂停调度", true, None::<&str>)?;
    let resume = MenuItem::with_id(app, "resume", "恢复调度", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出 Syncraft", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &pause, &resume, &quit])?;

    let mut tray = TrayIconBuilder::new()
        .tooltip("Syncraft")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main_window(app),
            "pause" => {
                let scheduler = app.state::<SchedulerState>();
                let _ = crate::scheduler::set_paused(app, &scheduler, true);
            }
            "resume" => {
                let scheduler = app.state::<SchedulerState>();
                let _ = crate::scheduler::set_paused(app, &scheduler, false);
            }
            "quit" => {
                app.state::<BackgroundState>()
                    .quitting
                    .store(true, Ordering::SeqCst);
                let runner = app.state::<crate::rclone::RunnerState>();
                crate::rclone::stop_all_runs(&runner);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

pub fn set_close_to_tray(state: &BackgroundState, enabled: bool) {
    state.close_to_tray.store(enabled, Ordering::SeqCst);
}

pub fn set_notifications(state: &BackgroundState, enabled: bool) {
    state.notifications.store(enabled, Ordering::SeqCst);
}

pub fn notifications_enabled(state: &BackgroundState) -> bool {
    state.notifications.load(Ordering::SeqCst)
}

pub fn set_autostart(app: &AppHandle, enabled: bool) -> Result<(), String> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable().map_err(|error| error.to_string())
    } else {
        manager.disable().map_err(|error| error.to_string())
    }
}

pub fn autostart_enabled(app: &AppHandle) -> Result<bool, String> {
    app.autolaunch()
        .is_enabled()
        .map_err(|error| error.to_string())
}

pub fn notify(app: &AppHandle, title: &str, body: &str) -> Result<(), String> {
    let state = app.state::<BackgroundState>();
    if !notifications_enabled(&state) {
        return Ok(());
    }
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|error| error.to_string())
}
