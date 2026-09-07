use crate::scheduler::{self, SchedulerState, SchedulerStatus, SchedulerTask};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn sync_scheduler_tasks(
    app: AppHandle,
    state: State<'_, SchedulerState>,
    tasks: Vec<SchedulerTask>,
) -> Result<SchedulerStatus, String> {
    scheduler::sync_tasks(&app, &state, tasks)
}

#[tauri::command]
pub async fn get_scheduler_status(
    state: State<'_, SchedulerState>,
) -> Result<SchedulerStatus, String> {
    scheduler::status(&state)
}

#[tauri::command]
pub async fn set_scheduler_paused(
    app: AppHandle,
    state: State<'_, SchedulerState>,
    paused: bool,
) -> Result<(), String> {
    scheduler::set_paused(&app, &state, paused)
}
