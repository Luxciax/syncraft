use super::RclonePlan;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BisyncOptions {
    pub initialized: bool,
    pub resync_required: bool,
    pub resync_mode: String,
    pub conflict_resolve: String,
    pub conflict_loser: String,
    pub resilient: bool,
    pub recover: bool,
    pub max_lock: String,
}

fn valid_choice(value: &str) -> bool {
    matches!(
        value,
        "path1" | "path2" | "newer" | "older" | "larger" | "smaller"
    )
}

pub fn runtime_plan(
    source: &str,
    destination: &str,
    dry_run: bool,
    options: Option<&BisyncOptions>,
) -> Result<RclonePlan, String> {
    let options = options.ok_or_else(|| "Bisync 缺少安全策略配置。".to_string())?;
    if !valid_choice(&options.resync_mode) {
        return Err("Bisync resyncMode 无效。".into());
    }
    if options.conflict_resolve != "none" && !valid_choice(&options.conflict_resolve) {
        return Err("Bisync conflictResolve 无效。".into());
    }
    if !matches!(
        options.conflict_loser.as_str(),
        "num" | "pathname" | "delete"
    ) {
        return Err("Bisync conflictLoser 无效。".into());
    }

    let baseline = !options.initialized || options.resync_required;
    let mut arguments = vec![source.to_string(), destination.to_string()];
    if baseline {
        arguments.extend(["--resync-mode".into(), options.resync_mode.clone()]);
    }
    arguments.extend([
        "--conflict-resolve".into(),
        options.conflict_resolve.clone(),
        "--conflict-loser".into(),
        options.conflict_loser.clone(),
    ]);
    if options.resilient {
        arguments.push("--resilient".into());
    }
    if options.recover {
        arguments.push("--recover".into());
    }
    let max_lock = if options.max_lock.trim().is_empty() {
        "2m"
    } else {
        options.max_lock.trim()
    };
    arguments.extend(["--max-lock".into(), max_lock.to_string()]);
    if dry_run {
        arguments.push("--dry-run".into());
    }

    Ok(RclonePlan {
        mode: "bisync".into(),
        supported: true,
        command: Some("bisync".into()),
        arguments,
        destructive: true,
        requires_dry_run: baseline,
        note: Some(if baseline {
            "Bisync 将执行首次/恢复基线；正式运行前必须检查预演结果。".into()
        } else {
            "Bisync 正常模式启用 resilient/recover，并保留冲突版本。".into()
        }),
    })
}

#[cfg(test)]
mod tests {
    use super::{runtime_plan, BisyncOptions};

    fn options(initialized: bool) -> BisyncOptions {
        BisyncOptions {
            initialized,
            resync_required: false,
            resync_mode: "newer".into(),
            conflict_resolve: "newer".into(),
            conflict_loser: "num".into(),
            resilient: true,
            recover: true,
            max_lock: "2m".into(),
        }
    }

    #[test]
    fn first_run_includes_resync_mode_and_safety_flags() {
        let plan = runtime_plan("C:\\A", "C:\\B", true, Some(&options(false))).unwrap();
        assert_eq!(plan.command.as_deref(), Some("bisync"));
        assert!(plan
            .arguments
            .windows(2)
            .any(|pair| pair == ["--resync-mode", "newer"]));
        assert!(plan.arguments.iter().any(|arg| arg == "--resilient"));
        assert!(plan.arguments.iter().any(|arg| arg == "--recover"));
        assert!(plan
            .arguments
            .windows(2)
            .any(|pair| pair == ["--max-lock", "2m"]));
        assert!(plan.arguments.iter().any(|arg| arg == "--dry-run"));
    }

    #[test]
    fn normal_run_never_reuses_resync_mode() {
        let plan = runtime_plan("C:\\A", "C:\\B", false, Some(&options(true))).unwrap();
        assert!(!plan.arguments.iter().any(|arg| arg == "--resync-mode"));
        assert!(plan
            .arguments
            .windows(2)
            .any(|pair| pair == ["--conflict-resolve", "newer"]));
        assert!(plan
            .arguments
            .windows(2)
            .any(|pair| pair == ["--conflict-loser", "num"]));
    }

    #[test]
    fn lockout_recovery_reenables_resync_mode() {
        let mut value = options(true);
        value.resync_required = true;
        let plan = runtime_plan("C:\\A", "C:\\B", false, Some(&value)).unwrap();
        assert!(plan
            .arguments
            .windows(2)
            .any(|pair| pair == ["--resync-mode", "newer"]));
    }
}
