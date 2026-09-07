use crate::{background, scheduler::SchedulerState};
use serde::Serialize;
use tauri::{AppHandle, State};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundStatus {
    autostart: bool,
    scheduler_paused: bool,
}

#[tauri::command]
pub async fn get_background_status(
    app: AppHandle,
    scheduler: State<'_, SchedulerState>,
) -> Result<BackgroundStatus, String> {
    Ok(BackgroundStatus {
        autostart: background::autostart_enabled(&app).unwrap_or(false),
        scheduler_paused: scheduler.is_paused(),
    })
}

#[tauri::command]
pub async fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    background::set_autostart(&app, enabled)
}

#[tauri::command]
pub async fn set_close_to_tray(
    state: State<'_, background::BackgroundState>,
    enabled: bool,
) -> Result<(), String> {
    background::set_close_to_tray(&state, enabled);
    Ok(())
}

#[tauri::command]
pub async fn set_notifications(
    state: State<'_, background::BackgroundState>,
    enabled: bool,
) -> Result<(), String> {
    background::set_notifications(&state, enabled);
    Ok(())
}

#[tauri::command]
pub async fn send_desktop_notification(
    app: AppHandle,
    title: String,
    body: String,
) -> Result<(), String> {
    background::notify(&app, &title, &body)
}
