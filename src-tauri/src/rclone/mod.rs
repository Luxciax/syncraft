use serde::Serialize;
use std::{
    env,
    path::{Path, PathBuf},
    process::{Command, Output},
};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

pub mod backup;
pub mod bisync;
mod runner;
pub use runner::{
    read_log, start_run, stop_all_runs, stop_run, RcloneRunRequest, RcloneRunStart, RunnerState,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RcloneEnvironment {
    pub found: bool,
    pub executable_path: Option<String>,
    pub source: Option<String>,
    pub version: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RcloneRemote {
    pub id: String,
    pub display_name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RclonePlan {
    pub mode: String,
    pub supported: bool,
    pub command: Option<String>,
    pub arguments: Vec<String>,
    pub destructive: bool,
    pub requires_dry_run: bool,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RcloneDryRunSummary {
    pub added_files: u64,
    pub updated_files: u64,
    pub deleted_files: u64,
    pub skipped_files: u64,
    pub error_files: u64,
    pub transfer_bytes: u64,
    pub affected_paths: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RcloneRunResult {
    pub exit_code: Option<i32>,
    pub added_files: u64,
    pub updated_files: u64,
    pub deleted_files: u64,
    pub skipped_files: u64,
    pub error_files: u64,
    pub transfer_bytes: u64,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct ResolvedRclone {
    executable: PathBuf,
    source: String,
}

impl ResolvedRclone {
    pub fn executable(&self) -> &Path {
        &self.executable
    }

    pub fn source(&self) -> &str {
        &self.source
    }
}

pub(super) fn rclone_command(executable: &Path) -> Command {
    let mut command = Command::new(executable);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    command
}

fn run_output(executable: &Path, args: &[&str]) -> Result<Output, String> {
    rclone_command(executable)
        .args(args)
        .output()
        .map_err(|error| format!("failed to start rclone: {error}"))
}

fn command_is_rclone(executable: &Path) -> bool {
    run_output(executable, &["version"])
        .map(|output| output.status.success())
        .unwrap_or(false)
}

pub fn resolve_rclone() -> Result<ResolvedRclone, String> {
    if let Ok(custom) = env::var("SYNCRAFT_RCLONE_PATH") {
        let path = PathBuf::from(custom);
        if path.is_file() && command_is_rclone(&path) {
            return Ok(ResolvedRclone {
                executable: path,
                source: if env::var_os("SYNCRAFT_RCLONE_BUNDLED").is_some() {
                    "bundled".into()
                } else {
                    "environment".into()
                },
            });
        }
    }

    if let Ok(current_exe) = env::current_exe() {
        if let Some(directory) = current_exe.parent() {
            let bundled = directory.join(if cfg!(windows) {
                "rclone.exe"
            } else {
                "rclone"
            });
            if bundled.is_file() && command_is_rclone(&bundled) {
                return Ok(ResolvedRclone {
                    executable: bundled,
                    source: "bundled".into(),
                });
            }
        }
    }

    let path_command = PathBuf::from(if cfg!(windows) {
        "rclone.exe"
    } else {
        "rclone"
    });
    if command_is_rclone(&path_command) {
        return Ok(ResolvedRclone {
            executable: path_command,
            source: "path".into(),
        });
    }

    Err("rclone was not found in SYNCRAFT_RCLONE_PATH, beside the app, or on PATH".into())
}

fn parse_version(output: &Output) -> Option<String> {
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .find(|line| line.trim_start().starts_with("rclone v"))
        .map(|line| line.trim().to_string())
}

pub fn environment() -> RcloneEnvironment {
    match resolve_rclone() {
        Ok(resolved) => match run_output(resolved.executable(), &["version"]) {
            Ok(output) if output.status.success() => RcloneEnvironment {
                found: true,
                executable_path: Some(resolved.executable().to_string_lossy().to_string()),
                source: Some(resolved.source().to_string()),
                version: parse_version(&output),
                error: None,
            },
            Ok(output) => RcloneEnvironment {
                found: false,
                executable_path: Some(resolved.executable().to_string_lossy().to_string()),
                source: Some(resolved.source().to_string()),
                version: None,
                error: Some(String::from_utf8_lossy(&output.stderr).trim().to_string()),
            },
            Err(error) => RcloneEnvironment {
                found: false,
                executable_path: Some(resolved.executable().to_string_lossy().to_string()),
                source: Some(resolved.source().to_string()),
                version: None,
                error: Some(error),
            },
        },
        Err(error) => RcloneEnvironment {
            found: false,
            executable_path: None,
            source: None,
            version: None,
            error: Some(error),
        },
    }
}

pub fn list_remotes() -> Result<Vec<RcloneRemote>, String> {
    let resolved = resolve_rclone()?;
    let output = run_output(resolved.executable(), &["listremotes"])?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }

    Ok(String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(|line| {
            let id = line.trim_end_matches(':').to_string();
            RcloneRemote {
                display_name: id.clone(),
                id,
            }
        })
        .collect())
}

pub fn create_plan(mode: &str, source: &str, destination: &str, dry_run: bool) -> RclonePlan {
    let mut arguments = Vec::new();
    let (command, destructive, requires_dry_run, note) = match mode {
        "one-way" | "accumulate" => (Some("copy"), false, false, None),
        "update" => {
            arguments.push("--update".to_string());
            (Some("copy"), false, false, None)
        }
        "mirror" => (Some("sync"), true, true, None),
        "bisync" => (
            Some("bisync"),
            true,
            true,
            Some("首次运行还需要独立的基线与冲突策略。"),
        ),
        "move" => (Some("move"), true, true, Some("成功传输后会删除来源文件。")),
        "full-backup" => (
            None,
            false,
            false,
            Some("完全备份需要由 Backup Policy 生成时间点目标目录。"),
        ),
        "incremental-backup" => (
            None,
            false,
            false,
            Some("增量备份由独立 Backup Policy 管理链和保留策略。"),
        ),
        "versioned-backup" => (
            None,
            true,
            true,
            Some("版本备份必须由 Backup Policy 生成 Current / Versions 执行计划。"),
        ),
        _ => (None, false, false, Some("未知同步模式。")),
    };

    if let Some(command_name) = command {
        arguments.insert(0, destination.to_string());
        arguments.insert(0, source.to_string());
        if dry_run {
            arguments.push("--dry-run".into());
        }
        RclonePlan {
            mode: mode.to_string(),
            supported: true,
            command: Some(command_name.to_string()),
            arguments,
            destructive,
            requires_dry_run,
            note: note.map(str::to_string),
        }
    } else {
        RclonePlan {
            mode: mode.to_string(),
            supported: false,
            command: None,
            arguments,
            destructive,
            requires_dry_run,
            note: note.map(str::to_string),
        }
    }
}

pub(super) fn empty_summary() -> RcloneDryRunSummary {
    RcloneDryRunSummary {
        added_files: 0,
        updated_files: 0,
        deleted_files: 0,
        skipped_files: 0,
        error_files: 0,
        transfer_bytes: 0,
        affected_paths: Vec::new(),
        warnings: Vec::new(),
    }
}

pub(super) fn apply_combined_line(mode: &str, line: &str, summary: &mut RcloneDryRunSummary) {
    let line = line.trim_end();
    if line.len() < 2 {
        return;
    }

    let marker = line.as_bytes()[0] as char;
    let path = line.get(2..).unwrap_or_default().trim();
    match marker {
        '+' => summary.added_files += 1,
        '*' => summary.updated_files += 1,
        '-' if mode == "mirror" || mode == "versioned-backup" => summary.deleted_files += 1,
        '-' => summary.skipped_files += 1,
        '=' => {
            summary.skipped_files += 1;
            if mode == "move" {
                summary.deleted_files += 1;
            }
        }
        '!' => summary.error_files += 1,
        _ => return,
    }

    if marker != '=' && !path.is_empty() && summary.affected_paths.len() < 200 {
        summary.affected_paths.push(path.to_string());
    }
}

pub(super) fn finalize_combined_summary(mode: &str, summary: &mut RcloneDryRunSummary) {
    if mode == "move" {
        summary.deleted_files += summary.added_files + summary.updated_files;
        summary.warnings.push(
            "移动同步会删除成功迁移或已确认目标存在相同副本的来源文件；删除数量为预演报告估算。"
                .into(),
        );
    }

    if summary.error_files > 0 {
        summary.warnings.push(format!(
            "预演发现 {} 个读取或校验错误。",
            summary.error_files
        ));
    }
}

fn parse_combined_report(mode: &str, stdout: &[u8]) -> RcloneDryRunSummary {
    let mut summary = empty_summary();
    for line in String::from_utf8_lossy(stdout).lines() {
        apply_combined_line(mode, line, &mut summary);
    }
    finalize_combined_summary(mode, &mut summary);

    summary
}

pub fn dry_run(
    mode: &str,
    source: &str,
    destination: &str,
    include: &[String],
    exclude: &[String],
    transfers: Option<u32>,
    checkers: Option<u32>,
    bandwidth_limit: Option<&str>,
    retries: u32,
    low_level_retries: u32,
    bisync_options: Option<&bisync::BisyncOptions>,
) -> Result<RcloneDryRunSummary, String> {
    let plan = if mode == "bisync" {
        bisync::runtime_plan(source, destination, true, bisync_options)?
    } else {
        backup::runtime_plan(mode, source, destination, true)?
    };
    if !plan.supported {
        return Err(plan
            .note
            .unwrap_or_else(|| "该模式尚未接入预演执行层。".into()));
    }

    let command = plan
        .command
        .as_deref()
        .ok_or_else(|| "Rclone 执行计划缺少命令。".to_string())?;
    let resolved = resolve_rclone()?;
    let mut args = plan.arguments;
    for pattern in include
        .iter()
        .map(|item| item.trim())
        .filter(|item| !item.is_empty())
    {
        args.push("--include".into());
        args.push(pattern.to_string());
    }
    for pattern in exclude
        .iter()
        .map(|item| item.trim())
        .filter(|item| !item.is_empty())
    {
        args.push("--exclude".into());
        args.push(pattern.to_string());
    }
    if let Some(value) = transfers.filter(|value| *value > 0) {
        args.extend(["--transfers".into(), value.to_string()]);
    }
    if let Some(value) = checkers.filter(|value| *value > 0) {
        args.extend(["--checkers".into(), value.to_string()]);
    }
    if let Some(value) = bandwidth_limit
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        args.extend(["--bwlimit".into(), value.to_string()]);
    }
    let combined_enabled = mode != "incremental-backup" && mode != "bisync";
    if combined_enabled {
        args.extend(["--combined".to_string(), "-".to_string()]);
    }
    args.extend([
        "--retries".to_string(),
        retries.max(1).to_string(),
        "--low-level-retries".to_string(),
        low_level_retries.max(1).to_string(),
    ]);

    let output = rclone_command(resolved.executable())
        .arg(command)
        .args(&args)
        .output()
        .map_err(|error| format!("failed to start rclone dry run: {error}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("Rclone 预演失败，退出码 {:?}", output.status.code())
        } else {
            stderr
        });
    }

    if combined_enabled {
        Ok(parse_combined_report(mode, &output.stdout))
    } else if mode == "incremental-backup" {
        let mut summary = empty_summary();
        summary.warnings.push(
            "增量快照使用 copy-dest；预演只验证执行可行性，不提供逐文件 combined 统计。".into(),
        );
        Ok(summary)
    } else {
        let mut summary = empty_summary();
        summary.warnings.push(
            "Bisync 预演已通过；Rclone bisync 不提供 combined 逐文件报告，请结合运行日志检查基线/冲突提示。".into(),
        );
        Ok(summary)
    }
}

pub fn execute(
    mode: &str,
    source: &str,
    destination: &str,
    safety_confirmed: bool,
) -> Result<RcloneRunResult, String> {
    if mode == "bisync" {
        return Err("双向同步执行器尚未开放；需要先实现基线、冲突策略和 lockout 恢复流程。".into());
    }

    let plan = backup::runtime_plan(mode, source, destination, false)?;
    if !plan.supported {
        return Err(plan
            .note
            .unwrap_or_else(|| "该模式尚未接入正式执行层。".into()));
    }
    if plan.destructive && !safety_confirmed {
        return Err("危险同步未通过运行前安全确认，原生层拒绝执行。".into());
    }

    let command = plan
        .command
        .as_deref()
        .ok_or_else(|| "Rclone 执行计划缺少命令。".to_string())?;
    let resolved = resolve_rclone()?;
    let mut args = plan.arguments;
    // --combined 在高层重试时可能产生重复记录，因此当前统计链固定 retries=1。
    args.extend([
        "--combined".to_string(),
        "-".to_string(),
        "--retries".to_string(),
        "1".to_string(),
    ]);

    let output = rclone_command(resolved.executable())
        .arg(command)
        .args(&args)
        .output()
        .map_err(|error| format!("failed to start rclone: {error}"))?;
    let summary = parse_combined_report(mode, &output.stdout);

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("Rclone 执行失败，退出码 {:?}", output.status.code())
        } else {
            stderr
        });
    }

    Ok(RcloneRunResult {
        exit_code: output.status.code(),
        added_files: summary.added_files,
        updated_files: summary.updated_files,
        deleted_files: summary.deleted_files,
        skipped_files: summary.skipped_files,
        error_files: summary.error_files,
        transfer_bytes: summary.transfer_bytes,
        warnings: summary.warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::create_plan;

    #[test]
    fn accumulate_uses_copy_without_delete_semantics() {
        let plan = create_plan("accumulate", "C:\\Source", "remote:/backup", false);
        assert!(plan.supported);
        assert_eq!(plan.command.as_deref(), Some("copy"));
        assert!(!plan.destructive);
        assert_eq!(plan.arguments, ["C:\\Source", "remote:/backup"]);
    }

    #[test]
    fn update_adds_update_flag() {
        let plan = create_plan("update", "C:\\Source", "remote:/backup", true);
        assert_eq!(plan.command.as_deref(), Some("copy"));
        assert_eq!(
            plan.arguments,
            ["C:\\Source", "remote:/backup", "--update", "--dry-run"]
        );
    }

    #[test]
    fn mirror_is_marked_destructive_and_requires_dry_run() {
        let plan = create_plan("mirror", "C:\\Source", "remote:/backup", true);
        assert_eq!(plan.command.as_deref(), Some("sync"));
        assert!(plan.destructive);
        assert!(plan.requires_dry_run);
        assert!(plan.arguments.iter().any(|arg| arg == "--dry-run"));
    }

    #[test]
    fn backup_policy_modes_are_not_exposed_as_raw_commands_yet() {
        for mode in ["full-backup", "incremental-backup", "versioned-backup"] {
            let plan = create_plan(mode, "C:\\Source", "remote:/backup", true);
            assert!(!plan.supported, "{mode} should stay behind Backup Policy");
            assert!(plan.command.is_none());
            assert!(plan.note.is_some());
        }
    }
}
