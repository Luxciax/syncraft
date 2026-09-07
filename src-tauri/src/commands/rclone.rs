use crate::rclone::{
    self, RcloneDryRunSummary, RcloneEnvironment, RclonePlan, RcloneRemote, RcloneRunRequest,
    RcloneRunResult, RcloneRunStart, RunnerState,
};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn get_rclone_environment() -> RcloneEnvironment {
    rclone::environment()
}

#[tauri::command]
pub async fn list_rclone_remotes() -> Result<Vec<RcloneRemote>, String> {
    rclone::list_remotes()
}

#[tauri::command]
pub async fn create_rclone_plan(
    mode: String,
    source: String,
    destination: String,
    dry_run: bool,
) -> Result<RclonePlan, String> {
    rclone::backup::runtime_plan(&mode, &source, &destination, dry_run)
}

#[tauri::command]
pub async fn dry_run_rclone(
    mode: String,
    source: String,
    destination: String,
    include: Vec<String>,
    exclude: Vec<String>,
    transfers: Option<u32>,
    checkers: Option<u32>,
    bandwidth_limit: Option<String>,
    retries: u32,
    low_level_retries: u32,
    bisync: Option<rclone::bisync::BisyncOptions>,
) -> Result<RcloneDryRunSummary, String> {
    tauri::async_runtime::spawn_blocking(move || {
        rclone::dry_run(
            &mode,
            &source,
            &destination,
            &include,
            &exclude,
            transfers,
            checkers,
            bandwidth_limit.as_deref(),
            retries,
            low_level_retries,
            bisync.as_ref(),
        )
    })
    .await
    .map_err(|error| format!("Rclone 预演线程失败: {error}"))?
}

#[tauri::command]
pub async fn run_rclone(
    mode: String,
    source: String,
    destination: String,
    safety_confirmed: bool,
) -> Result<RcloneRunResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        rclone::execute(&mode, &source, &destination, safety_confirmed)
    })
    .await
    .map_err(|error| format!("Rclone 执行线程失败: {error}"))?
}

#[tauri::command]
pub async fn start_rclone_run(
    app: AppHandle,
    state: State<'_, RunnerState>,
    request: RcloneRunRequest,
) -> Result<RcloneRunStart, String> {
    rclone::start_run(app, state.inner(), request)
}

#[tauri::command]
pub async fn stop_rclone_run(state: State<'_, RunnerState>, run_id: String) -> Result<(), String> {
    rclone::stop_run(state.inner(), &run_id)
}

#[tauri::command]
pub async fn read_rclone_run_log(
    app: AppHandle,
    run_id: String,
    max_lines: Option<usize>,
) -> Result<String, String> {
    rclone::read_log(&app, &run_id, max_lines.unwrap_or(1000))
}

#[tauri::command]
pub async fn list_backup_restore_points(
    mode: String,
    destination: String,
) -> Result<Vec<rclone::backup::BackupRestorePoint>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        rclone::backup::list_restore_points(&mode, &destination)
    })
    .await
    .map_err(|error| format!("读取恢复点线程失败: {error}"))?
}

#[tauri::command]
pub async fn restore_backup_point(source: String, destination: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        rclone::backup::restore_point(&source, &destination)
    })
    .await
    .map_err(|error| format!("恢复线程失败: {error}"))?
}

#[tauri::command]
pub async fn preview_backup_cleanup(
    mode: String,
    destination: String,
    retention_days: u32,
    keep_last: u32,
) -> Result<rclone::backup::BackupCleanupPreview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        rclone::backup::preview_cleanup(&mode, &destination, retention_days, keep_last)
    })
    .await
    .map_err(|error| format!("备份清理预览线程失败: {error}"))?
}

#[tauri::command]
pub async fn cleanup_backup_retention(
    mode: String,
    destination: String,
    retention_days: u32,
    keep_last: u32,
    confirmed: bool,
) -> Result<u32, String> {
    tauri::async_runtime::spawn_blocking(move || {
        rclone::backup::cleanup_retention(&mode, &destination, retention_days, keep_last, confirmed)
    })
    .await
    .map_err(|error| format!("备份清理线程失败: {error}"))?
}
