mod background;
mod commands;
mod persistence;
mod rclone;
mod scheduler;

use std::sync::atomic::Ordering;
use tauri::{path::BaseDirectory, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let launched_from_login = std::env::args().any(|arg| arg == "--syncraft-autostart");
    tauri::Builder::default()
        .manage(rclone::RunnerState::default())
        .manage(background::BackgroundState::default())
        .manage(scheduler::SchedulerState::new(launched_from_login))
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .args(["--syncraft-autostart"])
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            if std::env::var_os("SYNCRAFT_RCLONE_PATH").is_none() {
                if let Ok(path) = app
                    .path()
                    .resolve("resources/rclone.exe", BaseDirectory::Resource)
                {
                    if path.is_file() {
                        std::env::set_var("SYNCRAFT_RCLONE_PATH", &path);
                        std::env::set_var("SYNCRAFT_RCLONE_BUNDLED", "1");
                    }
                }
            }
            background::setup_tray(app)?;
            let handle = app.handle().clone();
            let scheduler = app.state::<scheduler::SchedulerState>();
            scheduler::load_and_start(&handle, &scheduler);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let state = app.state::<background::BackgroundState>();
                if state.close_to_tray.load(Ordering::SeqCst)
                    && !state.quitting.load(Ordering::SeqCst)
                {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::rclone::get_rclone_environment,
            commands::rclone::list_rclone_remotes,
            commands::rclone::create_rclone_plan,
            commands::rclone::dry_run_rclone,
            commands::rclone::run_rclone,
            commands::rclone::start_rclone_run,
            commands::rclone::stop_rclone_run,
            commands::rclone::read_rclone_run_log,
            commands::rclone::list_backup_restore_points,
            commands::rclone::restore_backup_point,
            commands::rclone::preview_backup_cleanup,
            commands::rclone::cleanup_backup_retention,
            commands::scheduler::sync_scheduler_tasks,
            commands::scheduler::get_scheduler_status,
            commands::scheduler::set_scheduler_paused,
            commands::background::get_background_status,
            commands::background::set_autostart,
            commands::background::set_close_to_tray,
            commands::background::set_notifications,
            commands::background::send_desktop_notification,
            persistence::load_persistent_state,
            persistence::save_persistent_section,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Syncraft");
}
