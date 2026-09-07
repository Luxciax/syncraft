use super::{create_plan, rclone_command, resolve_rclone, RclonePlan};
use chrono::{Duration, Local, NaiveDateTime};
use serde::Serialize;
use serde_json::Value;

const SNAPSHOT_FORMAT: &str = "%Y%m%d-%H%M%S";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRestorePoint {
    pub id: String,
    pub label: String,
    pub path: String,
    pub kind: String,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupCleanupPreview {
    pub candidates: Vec<BackupRestorePoint>,
}

fn join_path(root: &str, child: &str) -> String {
    let root = root.trim_end_matches(['/', '\\']);
    if root.ends_with(':') {
        format!("{root}{child}")
    } else {
        format!("{root}/{child}")
    }
}

fn timestamp_name() -> String {
    Local::now().format(SNAPSHOT_FORMAT).to_string()
}

fn snapshot_time(name: &str) -> Option<NaiveDateTime> {
    NaiveDateTime::parse_from_str(name.trim_matches('/'), SNAPSHOT_FORMAT).ok()
}

fn list_directories(path: &str) -> Result<Vec<String>, String> {
    let resolved = resolve_rclone()?;
    let output = rclone_command(resolved.executable())
        .args(["lsf", path, "--dirs-only", "--format", "p"])
        .output()
        .map_err(|error| format!("无法读取备份目录：{error}"))?;
    if !output.status.success() {
        let error = String::from_utf8_lossy(&output.stderr).trim().to_string();
        if error.contains("directory not found") || error.contains("not found") {
            return Ok(Vec::new());
        }
        return Err(if error.is_empty() {
            "Rclone 无法读取备份目录。".into()
        } else {
            error
        });
    }
    let mut dirs = String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(|line| line.trim().trim_end_matches('/').to_string())
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>();
    dirs.sort();
    Ok(dirs)
}

fn latest_snapshot(root: &str) -> Result<Option<String>, String> {
    Ok(list_directories(root)?.into_iter().max())
}

fn supports_server_side_copy(path: &str) -> bool {
    let Ok(resolved) = resolve_rclone() else {
        return false;
    };
    let Ok(output) = rclone_command(resolved.executable())
        .args(["backend", "features", path, "--json"])
        .output()
    else {
        return false;
    };
    if !output.status.success() {
        return false;
    }
    serde_json::from_slice::<Value>(&output.stdout)
        .ok()
        .and_then(|value| value.get("Features")?.get("Copy")?.as_bool())
        .unwrap_or(false)
}

pub fn runtime_plan(
    mode: &str,
    source: &str,
    destination: &str,
    dry_run: bool,
) -> Result<RclonePlan, String> {
    let timestamp = timestamp_name();
    let (command, target, destructive, requires_dry_run, mut extra, note) = match mode {
        "full-backup" => {
            let target = join_path(&join_path(destination, "Full"), &timestamp);
            (
                "copy",
                target,
                false,
                false,
                vec!["--ignore-times".to_string()],
                Some("每次生成独立全量恢复点。".to_string()),
            )
        }
        "incremental-backup" => {
            let root = join_path(destination, "Incremental");
            let target = join_path(&root, &timestamp);
            let mut extra = Vec::new();
            let note = if let Some(previous) = latest_snapshot(&root)? {
                if supports_server_side_copy(destination) {
                    extra.extend(["--copy-dest".to_string(), join_path(&root, &previous)]);
                    "后端支持 server-side copy；复用上一恢复点生成独立快照。"
                } else {
                    "后端不支持 server-side copy；本次安全退化为完整恢复点。"
                }
            } else {
                "首次增量备份会创建完整恢复点。"
            };
            ("copy", target, false, false, extra, Some(note.to_string()))
        }
        "versioned-backup" => {
            let current = join_path(destination, "Current");
            let versions = join_path(&join_path(destination, "Versions"), &timestamp);
            (
                "sync",
                current,
                true,
                true,
                vec!["--backup-dir".to_string(), versions],
                Some("Current 保持当前状态；被覆盖或删除的旧文件进入 Versions。".to_string()),
            )
        }
        _ => return Ok(create_plan(mode, source, destination, dry_run)),
    };

    let mut arguments = vec![source.to_string(), target];
    arguments.append(&mut extra);
    if dry_run {
        arguments.push("--dry-run".into());
    }
    Ok(RclonePlan {
        mode: mode.to_string(),
        supported: true,
        command: Some(command.to_string()),
        arguments,
        destructive,
        requires_dry_run,
        note,
    })
}

fn points_for_root(root: &str, kind: &str) -> Result<Vec<BackupRestorePoint>, String> {
    let mut points = list_directories(root)?
        .into_iter()
        .map(|name| BackupRestorePoint {
            id: name.clone(),
            label: name.clone(),
            path: join_path(root, &name),
            kind: kind.to_string(),
            created_at: snapshot_time(&name)
                .map(|value| value.format("%Y-%m-%d %H:%M:%S").to_string()),
        })
        .collect::<Vec<_>>();
    points.sort_by(|a, b| b.id.cmp(&a.id));
    Ok(points)
}

pub fn list_restore_points(
    mode: &str,
    destination: &str,
) -> Result<Vec<BackupRestorePoint>, String> {
    match mode {
        "full-backup" => points_for_root(&join_path(destination, "Full"), "snapshot"),
        "incremental-backup" => points_for_root(&join_path(destination, "Incremental"), "snapshot"),
        "versioned-backup" => {
            let mut points = vec![BackupRestorePoint {
                id: "current".into(),
                label: "Current · 当前备份".into(),
                path: join_path(destination, "Current"),
                kind: "current".into(),
                created_at: None,
            }];
            points.extend(points_for_root(
                &join_path(destination, "Versions"),
                "version-set",
            )?);
            Ok(points)
        }
        _ => Err("该任务不是 Backup Policy 任务。".into()),
    }
}

pub fn restore_point(source: &str, destination: &str) -> Result<(), String> {
    let resolved = resolve_rclone()?;
    let output = rclone_command(resolved.executable())
        .args(["copy", source, destination, "--retries", "3"])
        .output()
        .map_err(|error| format!("无法启动恢复任务：{error}"))?;
    if output.status.success() {
        Ok(())
    } else {
        let error = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(if error.is_empty() {
            format!("恢复失败，退出码 {:?}", output.status.code())
        } else {
            error
        })
    }
}

pub fn preview_cleanup(
    mode: &str,
    destination: &str,
    retention_days: u32,
    keep_last: u32,
) -> Result<BackupCleanupPreview, String> {
    let mut points = list_restore_points(mode, destination)?
        .into_iter()
        .filter(|point| point.kind != "current")
        .collect::<Vec<_>>();
    points.sort_by(|a, b| b.id.cmp(&a.id));
    let cutoff = Local::now().naive_local() - Duration::days(retention_days.max(1) as i64);
    let candidates = points
        .into_iter()
        .enumerate()
        .filter_map(|(index, point)| {
            if index < keep_last as usize {
                return None;
            }
            snapshot_time(&point.id)
                .filter(|created| *created < cutoff)
                .map(|_| point)
        })
        .collect();
    Ok(BackupCleanupPreview { candidates })
}

pub fn cleanup_retention(
    mode: &str,
    destination: &str,
    retention_days: u32,
    keep_last: u32,
    confirmed: bool,
) -> Result<u32, String> {
    if !confirmed {
        return Err("备份清理未获得确认，原生层拒绝删除恢复点。".into());
    }
    let preview = preview_cleanup(mode, destination, retention_days, keep_last)?;
    let resolved = resolve_rclone()?;
    let mut removed = 0_u32;
    for point in preview.candidates {
        let output = rclone_command(resolved.executable())
            .args(["purge", &point.path])
            .output()
            .map_err(|error| format!("无法启动备份清理：{error}"))?;
        if !output.status.success() {
            let error = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if error.is_empty() {
                format!("清理恢复点 {} 失败。", point.label)
            } else {
                error
            });
        }
        removed += 1;
    }
    Ok(removed)
}
