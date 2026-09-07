use super::{
    apply_combined_line, backup, bisync, empty_summary, finalize_combined_summary, rclone_command,
    resolve_rclone, RcloneDryRunSummary,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet, VecDeque},
    fs::{self, File, OpenOptions},
    io::{BufRead, BufReader, Write},
    process::{Child, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Default)]
pub struct RunnerState {
    processes: Arc<Mutex<HashMap<String, Arc<Mutex<Child>>>>>,
    task_runs: Arc<Mutex<HashMap<String, String>>>,
    cancelled: Arc<Mutex<HashSet<String>>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RcloneRunRequest {
    pub run_id: String,
    pub task_id: String,
    pub mode: String,
    pub source: String,
    pub destination: String,
    pub safety_confirmed: bool,
    #[serde(default)]
    pub include: Vec<String>,
    #[serde(default)]
    pub exclude: Vec<String>,
    pub transfers: Option<u32>,
    pub checkers: Option<u32>,
    pub bandwidth_limit: Option<String>,
    pub retries: u32,
    pub low_level_retries: u32,
    pub bisync: Option<bisync::BisyncOptions>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RcloneRunStart {
    pub run_id: String,
    pub task_id: String,
    pub log_ref: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RcloneProgressEvent {
    pub run_id: String,
    pub task_id: String,
    pub bytes: u64,
    pub total_bytes: u64,
    pub transfers: u64,
    pub total_transfers: u64,
    pub checks: u64,
    pub deletes: u64,
    pub errors: u64,
    pub speed: f64,
    pub eta_seconds: Option<f64>,
    pub progress: Option<f64>,
    pub current_file: Option<String>,
    pub retry_count: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RcloneCompleteEvent {
    pub run_id: String,
    pub task_id: String,
    pub status: String,
    pub exit_code: Option<i32>,
    pub added_files: u64,
    pub updated_files: u64,
    pub deleted_files: u64,
    pub skipped_files: u64,
    pub error_files: u64,
    pub transfer_bytes: u64,
    pub retry_count: u32,
    pub log_ref: String,
    pub error: Option<String>,
}

fn valid_run_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 80
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
}

fn add_task_options(args: &mut Vec<String>, request: &RcloneRunRequest) {
    for pattern in request
        .include
        .iter()
        .map(|item| item.trim())
        .filter(|item| !item.is_empty())
    {
        args.push("--include".into());
        args.push(pattern.to_string());
    }
    for pattern in request
        .exclude
        .iter()
        .map(|item| item.trim())
        .filter(|item| !item.is_empty())
    {
        args.push("--exclude".into());
        args.push(pattern.to_string());
    }
    if let Some(transfers) = request.transfers.filter(|value| *value > 0) {
        args.push("--transfers".into());
        args.push(transfers.to_string());
    }
    if let Some(checkers) = request.checkers.filter(|value| *value > 0) {
        args.push("--checkers".into());
        args.push(checkers.to_string());
    }
    if let Some(limit) = request
        .bandwidth_limit
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        args.push("--bwlimit".into());
        args.push(limit.to_string());
    }
    args.extend([
        "--retries".into(),
        request.retries.max(1).to_string(),
        "--low-level-retries".into(),
        request.low_level_retries.max(1).to_string(),
    ]);
}

fn write_log(log: &Arc<Mutex<File>>, prefix: &str, line: &str) {
    if let Ok(mut file) = log.lock() {
        let _ = writeln!(file, "[{prefix}] {line}");
    }
}

fn value_u64(value: &Value, key: &str) -> u64 {
    value.get(key).and_then(Value::as_u64).unwrap_or_default()
}

fn value_f64(value: &Value, key: &str) -> f64 {
    value.get(key).and_then(Value::as_f64).unwrap_or_default()
}

fn progress_from_json(
    run_id: &str,
    task_id: &str,
    value: &Value,
    retry_count: u32,
) -> Option<RcloneProgressEvent> {
    let stats = value.get("stats")?;
    let bytes = value_u64(stats, "bytes");
    let total_bytes = value_u64(stats, "totalBytes");
    let progress =
        (total_bytes > 0).then(|| (bytes as f64 / total_bytes as f64 * 100.0).clamp(0.0, 100.0));
    let current_file = stats
        .get("transferring")
        .and_then(Value::as_array)
        .and_then(|items| items.first())
        .and_then(|item| item.get("name"))
        .and_then(Value::as_str)
        .map(str::to_string);

    Some(RcloneProgressEvent {
        run_id: run_id.to_string(),
        task_id: task_id.to_string(),
        bytes,
        total_bytes,
        transfers: value_u64(stats, "transfers"),
        total_transfers: value_u64(stats, "totalTransfers"),
        checks: value_u64(stats, "checks"),
        deletes: value_u64(stats, "deletes"),
        errors: value_u64(stats, "errors"),
        speed: value_f64(stats, "speed"),
        eta_seconds: stats.get("eta").and_then(Value::as_f64),
        progress,
        current_file,
        retry_count,
    })
}

fn exit_code_message(code: Option<i32>) -> String {
    match code {
        Some(1) => "Rclone 执行失败：未分类错误".into(),
        Some(2) => "Rclone 执行失败：参数或用法错误".into(),
        Some(3) => "Rclone 执行失败：目录不存在".into(),
        Some(4) => "Rclone 执行失败：文件不存在".into(),
        Some(5) => "Rclone 执行失败：临时错误，重试后仍未恢复".into(),
        Some(6) => "Rclone 执行失败：不可重试错误".into(),
        Some(7) => "Rclone 执行失败：致命错误".into(),
        Some(8) => "Rclone 已达到最大传输量限制".into(),
        Some(9) => "Rclone 操作成功，但没有文件被传输".into(),
        Some(10) => "Rclone 已达到最大运行时长限制".into(),
        Some(value) => format!("Rclone 执行失败，退出码 {value}"),
        None => "Rclone 执行异常结束".into(),
    }
}

pub fn start_run(
    app: AppHandle,
    state: &RunnerState,
    request: RcloneRunRequest,
) -> Result<RcloneRunStart, String> {
    if !valid_run_id(&request.run_id) {
        return Err("运行 ID 无效。".into());
    }
    let plan = if request.mode == "bisync" {
        bisync::runtime_plan(
            &request.source,
            &request.destination,
            false,
            request.bisync.as_ref(),
        )?
    } else {
        backup::runtime_plan(&request.mode, &request.source, &request.destination, false)?
    };
    if !plan.supported {
        return Err(plan
            .note
            .unwrap_or_else(|| "该模式尚未接入正式执行层。".into()));
    }
    if plan.destructive && !request.safety_confirmed {
        return Err("危险同步未通过运行前安全确认，原生层拒绝执行。".into());
    }

    let command_name = plan
        .command
        .as_deref()
        .ok_or_else(|| "Rclone 执行计划缺少命令。".to_string())?;
    let resolved = resolve_rclone()?;
    let mut args = plan.arguments;
    add_task_options(&mut args, &request);
    let combined_enabled = request.mode != "incremental-backup" && request.mode != "bisync";
    if combined_enabled {
        args.extend(["--combined".into(), "-".into()]);
    }
    args.extend([
        "--use-json-log".into(),
        "--log-level".into(),
        "INFO".into(),
        "--stats".into(),
        "500ms".into(),
        "--stats-log-level".into(),
        "INFO".into(),
    ]);

    let log_dir = app
        .path()
        .app_log_dir()
        .map_err(|error| format!("无法定位日志目录：{error}"))?
        .join("runs");
    fs::create_dir_all(&log_dir).map_err(|error| format!("无法创建日志目录：{error}"))?;
    let log_path = log_dir.join(format!("{}.log", request.run_id));
    let log_file = OpenOptions::new()
        .create(true)
        .truncate(true)
        .write(true)
        .open(&log_path)
        .map_err(|error| format!("无法创建运行日志：{error}"))?;
    let log_file = Arc::new(Mutex::new(log_file));

    let mut command = rclone_command(resolved.executable());
    command
        .arg(command_name)
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());

    {
        let mut task_runs = state.task_runs.lock().map_err(|_| "运行状态锁异常。")?;
        if task_runs.contains_key(&request.task_id) {
            return Err("该任务已经在运行中。".into());
        }
        task_runs.insert(request.task_id.clone(), request.run_id.clone());
    }

    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            if let Ok(mut task_runs) = state.task_runs.lock() {
                task_runs.remove(&request.task_id);
            }
            return Err(format!("无法启动 Rclone：{error}"));
        }
    };
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "无法读取 Rclone stdout。".to_string())?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "无法读取 Rclone stderr。".to_string())?;
    let child = Arc::new(Mutex::new(child));
    state
        .processes
        .lock()
        .map_err(|_| "运行状态锁异常。")?
        .insert(request.run_id.clone(), Arc::clone(&child));

    let summary = Arc::new(Mutex::new(empty_summary()));
    let retry_count = Arc::new(Mutex::new(0_u32));
    let last_error = Arc::new(Mutex::new(None::<String>));

    let stdout_summary = Arc::clone(&summary);
    let stdout_log = Arc::clone(&log_file);
    let mode = request.mode.clone();
    let stdout_thread = thread::spawn(move || {
        let mut combined_summary = empty_summary();
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            write_log(
                &stdout_log,
                if combined_enabled {
                    "combined"
                } else {
                    "stdout"
                },
                &line,
            );
            if combined_enabled {
                apply_combined_line(&mode, &line, &mut combined_summary);
            }
        }
        if combined_enabled {
            finalize_combined_summary(&mode, &mut combined_summary);
            if let Ok(mut target) = stdout_summary.lock() {
                let transfer_bytes = target.transfer_bytes;
                let error_files = target.error_files;
                *target = combined_summary;
                target.transfer_bytes = transfer_bytes;
                target.error_files = target.error_files.max(error_files);
            }
        }
    });

    let stderr_summary = Arc::clone(&summary);
    let stderr_log = Arc::clone(&log_file);
    let stderr_retry = Arc::clone(&retry_count);
    let stderr_error = Arc::clone(&last_error);
    let stderr_app = app.clone();
    let progress_run_id = request.run_id.clone();
    let progress_task_id = request.task_id.clone();
    let stderr_thread = thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            write_log(&stderr_log, "rclone", &line);
            let Ok(value) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if let Some(message) = value.get("msg").and_then(Value::as_str) {
                if value.get("level").and_then(Value::as_str) == Some("error") {
                    if let Ok(mut target) = stderr_error.lock() {
                        *target = Some(message.to_string());
                    }
                }
                if message.contains("Attempt ") && message.contains('/') {
                    if let Ok(mut count) = stderr_retry.lock() {
                        *count = count.saturating_add(1);
                    }
                }
            }
            let retries = stderr_retry.lock().map(|value| *value).unwrap_or_default();
            if let Some(event) =
                progress_from_json(&progress_run_id, &progress_task_id, &value, retries)
            {
                if let Ok(mut target) = stderr_summary.lock() {
                    target.transfer_bytes = event.bytes;
                    target.error_files = target.error_files.max(event.errors);
                }
                let _ = stderr_app.emit("syncraft://rclone-progress", event);
            }
        }
    });

    let complete_app = app.clone();
    let complete_processes = Arc::clone(&state.processes);
    let complete_task_runs = Arc::clone(&state.task_runs);
    let complete_cancelled = Arc::clone(&state.cancelled);
    let complete_summary = Arc::clone(&summary);
    let complete_retry = Arc::clone(&retry_count);
    let complete_error = Arc::clone(&last_error);
    let complete_run_id = request.run_id.clone();
    let complete_task_id = request.task_id.clone();
    thread::spawn(move || {
        let exit_status = loop {
            let result = child
                .lock()
                .ok()
                .and_then(|mut child| child.try_wait().ok())
                .flatten();
            if let Some(status) = result {
                break status;
            }
            thread::sleep(Duration::from_millis(120));
        };

        let _ = stdout_thread.join();
        let _ = stderr_thread.join();
        let summary = complete_summary
            .lock()
            .map(|value| value.clone())
            .unwrap_or(RcloneDryRunSummary {
                added_files: 0,
                updated_files: 0,
                deleted_files: 0,
                skipped_files: 0,
                error_files: 1,
                transfer_bytes: 0,
                affected_paths: Vec::new(),
                warnings: Vec::new(),
            });
        let retries = complete_retry
            .lock()
            .map(|value| *value)
            .unwrap_or_default();
        let cancelled = complete_cancelled
            .lock()
            .map(|mut values| values.remove(&complete_run_id))
            .unwrap_or(false);
        let status = if cancelled {
            "cancelled"
        } else if exit_status.success() && summary.error_files == 0 {
            "success"
        } else if exit_status.success() {
            "warning"
        } else {
            "failed"
        };
        let error = if status == "failed" {
            complete_error
                .lock()
                .ok()
                .and_then(|value| value.clone())
                .or_else(|| Some(exit_code_message(exit_status.code())))
        } else {
            None
        };

        if let Ok(mut processes) = complete_processes.lock() {
            processes.remove(&complete_run_id);
        }
        if let Ok(mut task_runs) = complete_task_runs.lock() {
            task_runs.remove(&complete_task_id);
        }
        let _ = complete_app.emit(
            "syncraft://rclone-complete",
            RcloneCompleteEvent {
                run_id: complete_run_id.clone(),
                task_id: complete_task_id,
                status: status.into(),
                exit_code: exit_status.code(),
                added_files: summary.added_files,
                updated_files: summary.updated_files,
                deleted_files: summary.deleted_files,
                skipped_files: summary.skipped_files,
                error_files: summary.error_files,
                transfer_bytes: summary.transfer_bytes,
                retry_count: retries,
                log_ref: complete_run_id,
                error,
            },
        );
    });

    Ok(RcloneRunStart {
        run_id: request.run_id.clone(),
        task_id: request.task_id,
        log_ref: request.run_id,
    })
}

pub fn stop_run(state: &RunnerState, run_id: &str) -> Result<(), String> {
    let process = state
        .processes
        .lock()
        .map_err(|_| "运行状态锁异常。")?
        .get(run_id)
        .cloned()
        .ok_or_else(|| "运行任务不存在或已经结束。".to_string())?;
    process
        .lock()
        .map_err(|_| "Rclone 进程锁异常。")?
        .kill()
        .map_err(|error| format!("停止 Rclone 失败：{error}"))?;
    state
        .cancelled
        .lock()
        .map_err(|_| "运行状态锁异常。")?
        .insert(run_id.to_string());
    Ok(())
}

pub fn stop_all_runs(state: &RunnerState) -> usize {
    let processes = state
        .processes
        .lock()
        .map(|items| {
            items
                .iter()
                .map(|(run_id, child)| (run_id.clone(), Arc::clone(child)))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    if let Ok(mut cancelled) = state.cancelled.lock() {
        cancelled.extend(processes.iter().map(|(run_id, _)| run_id.clone()));
    }
    let mut stopped = 0;
    for (_, child) in processes {
        if child
            .lock()
            .map(|mut process| process.kill().is_ok())
            .unwrap_or(false)
        {
            stopped += 1;
        }
    }
    stopped
}

pub fn read_log(app: &AppHandle, run_id: &str, max_lines: usize) -> Result<String, String> {
    if !valid_run_id(run_id) {
        return Err("运行 ID 无效。".into());
    }
    let path = app
        .path()
        .app_log_dir()
        .map_err(|error| format!("无法定位日志目录：{error}"))?
        .join("runs")
        .join(format!("{run_id}.log"));
    let file = File::open(path).map_err(|error| format!("无法读取运行日志：{error}"))?;
    let limit = max_lines.clamp(1, 5000);
    let mut lines = VecDeque::with_capacity(limit);
    for line in BufReader::new(file).lines().map_while(Result::ok) {
        if lines.len() == limit {
            lines.pop_front();
        }
        lines.push_back(line);
    }
    Ok(lines.into_iter().collect::<Vec<_>>().join("\n"))
}
