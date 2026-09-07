import { defaultSyncMode, syncModes } from "../../modules/tasks/sync-modes";

function renderModeGroup(group: "sync" | "backup", title: string): string {
  return `
    <div class="mode-group-title">${title}</div>
    ${syncModes.filter((mode) => mode.group === group).map((mode) => `
      <button class="mode-card ${mode.id === defaultSyncMode ? "active" : ""}" type="button" data-sync-mode="${mode.id}" aria-pressed="${mode.id === defaultSyncMode}">
        <div class="mode-icon"><i data-lucide="${mode.icon}"></i></div>
        <div class="mode-name">${mode.name}</div>
        <div class="mode-desc">${mode.description}</div>
      </button>`).join("")}`;
}

export function renderTaskCreateModal(): string {
  return `
    <div class="overlay" data-task-modal aria-hidden="true">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="task-modal-title">
        <div class="modal-head"><div><div class="modal-title" id="task-modal-title" data-task-modal-title>新建同步任务</div><div class="modal-sub" data-task-modal-sub>设置来源、目标、同步方式与运行计划</div></div><button class="modal-close" type="button" data-close-task-modal aria-label="关闭"><i data-lucide="x"></i></button></div>
        <div class="modal-body">
          <div class="steps">
            <div class="step active"><span class="step-num">1</span><span>基本信息</span></div>
            <div class="step"><span class="step-num">2</span><span>同步方式</span></div>
            <div class="step"><span class="step-num">3</span><span>运行计划</span></div>
            <div class="step"><span class="step-num">4</span><span>高级选项</span></div>
          </div>
          <form class="form" data-task-form>
            <div class="form-section"><label class="form-label" for="task-name">任务名称</label><input class="input" id="task-name" name="name" placeholder="例如 Documents Backup" autocomplete="off" /></div>
            <div class="form-section"><div class="form-label">同步位置</div><div class="path-grid"><div class="path-box"><span class="path-kicker">来源</span><input class="path-value" data-path-value="source" placeholder="本地目录或 Remote:/path" spellcheck="false" /><div class="path-actions"><button class="path-action" type="button" data-pick-path="source"><i data-lucide="folder-open"></i>本地目录</button><select class="path-remote-select" data-remote-picker="source" aria-label="选择来源 Remote"><option value="">Remote…</option></select></div></div><div class="path-arrow"><i data-lucide="arrow-right"></i></div><div class="path-box"><span class="path-kicker">目标</span><input class="path-value" data-path-value="destination" placeholder="本地目录或 Remote:/path" spellcheck="false" /><div class="path-actions"><button class="path-action" type="button" data-pick-path="destination"><i data-lucide="folder-open"></i>本地目录</button><select class="path-remote-select" data-remote-picker="destination" aria-label="选择目标 Remote"><option value="">Remote…</option></select></div></div></div><div class="path-note">Remote 选中后会填入 Remote:/，可以继续手动补子目录。</div></div>
            <div class="form-section">
              <div class="form-label">同步方式</div>
              <div class="mode-grid">${renderModeGroup("sync", "同步")}${renderModeGroup("backup", "备份")}</div>
              <div class="risk" data-risk-box></div>
              <div class="backup-policy" data-bisync-policy hidden>
                <div class="backup-policy-head"><div><div class="option-title">Bisync 安全策略</div><div class="option-sub" data-bisync-state>首次运行前必须建立基线</div></div><i data-lucide="arrow-left-right"></i></div>
                <div class="advanced-grid">
                  <label>首次 / 恢复基线优先<select class="select" data-bisync-resync-mode><option value="path1">来源 Path1</option><option value="path2">目标 Path2</option><option value="newer" selected>较新文件</option><option value="older">较旧文件</option><option value="larger">较大文件</option><option value="smaller">较小文件</option></select></label>
                  <label>正常冲突处理<select class="select" data-bisync-conflict-resolve><option value="none">都保留并重命名</option><option value="newer" selected>较新文件优先</option><option value="path1">来源 Path1 优先</option><option value="path2">目标 Path2 优先</option><option value="older">较旧文件优先</option><option value="larger">较大文件优先</option><option value="smaller">较小文件优先</option></select></label>
                  <label>冲突 loser<select class="select" data-bisync-conflict-loser><option value="num" selected>编号保留</option><option value="pathname">按端保留</option><option value="delete">删除 loser（高风险）</option></select></label>
                </div>
                <div class="path-note">正常运行固定启用 resilient + recover + max-lock 2m。首次基线或 lockout 恢复只允许手动执行。</div>
              </div>
              <div class="backup-policy" data-backup-policy hidden>
                <div class="backup-policy-head"><div><div class="option-title">Backup Policy</div><div class="option-sub" data-backup-policy-desc>恢复点与保留策略</div></div><i data-lucide="archive-restore"></i></div>
                <div class="advanced-grid">
                  <label>保留天数<input class="input" data-backup-retention-days type="number" min="1" max="3650" value="30" /></label>
                  <label>至少保留恢复点<input class="input" data-backup-keep-last type="number" min="1" max="1000" value="5" /></label>
                </div>
                <div class="option-row backup-cleanup-row"><div><div class="option-title">自动清理过期恢复点</div><div class="option-sub">关闭时只创建备份，不会自动删除任何历史恢复点</div></div><button class="switch" type="button" role="switch" aria-checked="false" data-condition="backupRetention"></button></div>
              </div>
            </div>
            <div class="dry-run-result" data-dry-run-result hidden>
              <div class="dry-run-head"><div><div class="option-title">预演结果</div><div class="option-sub" data-dry-run-status>尚未执行</div></div><i data-lucide="scan-search"></i></div>
              <div class="dry-run-stats">
                <div><strong data-dry-run-added>0</strong><span>新增</span></div>
                <div><strong data-dry-run-updated>0</strong><span>更新</span></div>
                <div><strong data-dry-run-deleted>0</strong><span>删除</span></div>
                <div><strong data-dry-run-errors>0</strong><span>错误</span></div>
              </div>
              <div class="dry-run-warning" data-dry-run-warning hidden></div>
              <div class="dry-run-paths" data-dry-run-paths></div>
            </div>
            <div class="form-section">
              <div class="form-label">运行方式</div>
              <div class="schedule-grid schedule-grid-wide">
                <button class="choice" type="button" data-schedule="manual">手动</button>
                <button class="choice active" type="button" data-schedule="interval">间隔</button>
                <button class="choice" type="button" data-schedule="daily">每日</button>
                <button class="choice" type="button" data-schedule="weekly">每周</button>
                <button class="choice" type="button" data-schedule="monthly">每月</button>
                <button class="choice" type="button" data-schedule="startup">应用启动</button>
                <button class="choice" type="button" data-schedule="login">Windows 登录</button>
                <button class="choice" type="button" data-schedule="resume">系统恢复</button>
                <button class="choice" type="button" data-schedule="cron">Cron</button>
              </div>
              <div class="schedule-details">
                <div class="schedule-detail" data-schedule-detail="interval"><span>每</span><input class="input compact" data-interval-value type="number" value="30" min="1" /><select class="select" data-interval-unit><option value="minutes">分钟</option><option value="hours">小时</option></select></div>
                <div class="schedule-detail" data-schedule-detail="daily" hidden><span>每天</span><input class="input time-input" data-schedule-time="daily" type="time" value="09:00" /></div>
                <div class="schedule-detail" data-schedule-detail="weekly" hidden><span>每周</span><select class="select" data-schedule-weekday><option value="1">周一</option><option value="2">周二</option><option value="3">周三</option><option value="4">周四</option><option value="5">周五</option><option value="6">周六</option><option value="0">周日</option></select><input class="input time-input" data-schedule-time="weekly" type="time" value="09:00" /></div>
                <div class="schedule-detail" data-schedule-detail="monthly" hidden><span>每月</span><input class="input compact" data-schedule-day type="number" min="1" max="31" value="1" /><span>日</span><input class="input time-input" data-schedule-time="monthly" type="time" value="09:00" /></div>
                <div class="schedule-detail cron-detail" data-schedule-detail="cron" hidden><input class="input" data-schedule-cron placeholder="0 3 * * *" /><span class="field-hint">5 字段：分 时 日 月 周</span></div>
              </div>
            </div>
            <div class="form-section"><div class="form-label">运行条件</div><div class="options"><div class="option-row"><div><div class="option-title">启用任务</div><div class="option-sub">关闭后保留配置，但不会被手动或计划运行</div></div><button class="switch on" type="button" role="switch" aria-checked="true" data-condition="enabled"></button></div><div class="option-row"><div><div class="option-title">上次未结束则跳过</div><div class="option-sub">避免相同任务重叠运行</div></div><button class="switch on" type="button" role="switch" aria-checked="true" data-condition="skipIfRunning"></button></div><div class="option-row"><div><div class="option-title">错过计划后补跑</div><div class="option-sub">休眠或关机导致错过时，恢复后补执行一次</div></div><button class="switch on" type="button" role="switch" aria-checked="true" data-condition="runMissed"></button></div><div class="option-row"><div><div class="option-title">使用电池时暂停</div><div class="option-sub">计划任务仅在接通电源时触发</div></div><button class="switch" type="button" role="switch" aria-checked="false" data-condition="pauseOnBattery"></button></div><div class="option-row"><div><div class="option-title">失败时通知</div><div class="option-sub">显示 Windows 通知</div></div><button class="switch on" type="button" role="switch" aria-checked="true" data-condition="notifyOnFailure"></button></div></div></div>
            <details class="advanced"><summary>高级选项</summary><div class="advanced-grid"><label>Include <span class="field-hint">每行一个规则</span><textarea class="input textarea" data-filter="include" placeholder="*.md&#10;Photos/**"></textarea></label><label>Exclude <span class="field-hint">每行一个规则</span><textarea class="input textarea" data-filter="exclude" placeholder="node_modules/**&#10;.git/**"></textarea></label><label>Transfers<select class="select" data-performance="transfers"><option value="auto">自动</option><option value="1">1</option><option value="2">2</option><option value="4">4</option><option value="8">8</option><option value="16">16</option></select></label><label>Checkers<select class="select" data-performance="checkers"><option value="auto">自动</option><option value="2">2</option><option value="4">4</option><option value="8">8</option><option value="16">16</option><option value="32">32</option></select></label><label>带宽限制<input class="input" data-performance="bandwidthLimit" placeholder="例如 20M；留空表示不限速" /></label><label>失败重试次数<input class="input" data-retry="retries" type="number" min="1" max="20" value="3" /></label><label>低级重试次数<input class="input" data-retry="lowLevelRetries" type="number" min="1" max="100" value="10" /></label></div></details>
          </form>
        </div>
        <div class="modal-foot"><div class="foot-note">过滤、并发、带宽与重试参数会同时应用到预演和正式运行。</div><div class="button-row"><button class="btn" type="button" data-dry-run><i data-lucide="scan-search"></i>预演</button><button class="btn primary" type="button" data-create-task data-save-task>创建任务</button></div></div>
      </div>
    </div>`;
}
