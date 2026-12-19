function toggleRow(key: string, title: string, description: string, enabled = true): string {
  return `<div class="setting-row"><div><div class="setting-title">${title}</div><div class="setting-desc">${description}</div></div><button class="switch ${enabled ? "on" : ""}" type="button" role="switch" aria-checked="${enabled}" data-setting="${key}"></button></div>`;
}

export function renderSettingsPage(): string {
  return `
    <section class="page" data-page="settings">
      <div class="hero-row"><div><h1>系统设置</h1><p class="sub">桌面行为、Rclone 运行环境与默认同步安全策略。</p></div></div>
      <div class="settings-card"><div class="settings-head"><i data-lucide="sliders-horizontal"></i><span>常规与桌面集成</span></div>${toggleRow("autostart", "开机启动", "登录 Windows 后自动启动 Syncraft", false)}${toggleRow("closeToTray", "关闭后驻留托盘", "关闭主窗口时后台任务继续运行")}${toggleRow("notifications", "桌面通知", "失败、警告和需要操作时显示 Windows 通知")}<div class="setting-row"><div><div class="setting-title">通知测试</div><div class="setting-desc">验证 Windows 通知通道是否可用</div></div><button class="btn" type="button" data-test-notification>发送测试</button></div></div>
      <div class="settings-card">
        <div class="settings-head ch-teal"><i data-lucide="shield-check"></i><span>调度与安全护栏</span></div>
        ${toggleRow("schedulerPaused", "暂停所有计划任务", "手动运行仍可使用；原生调度器停止触发自动任务", false)}
        <div class="setting-row"><div><div class="setting-title">默认任务模式</div><div class="setting-desc">新建任务时默认选择的同步方式</div></div><select class="select"><option>累加同步</option><option>版本备份</option><option>镜像同步</option></select></div>
        <div class="setting-row"><div><div class="setting-title">危险任务安全链</div><div class="setting-desc">危险计划任务每次执行前都会重新预演；关键配置变更后无人值守授权自动失效</div></div><span class="badge success"><span class="dot"></span>强制开启</span></div>
      </div>
      <div class="settings-card"><div class="settings-head ch-cyan"><i data-lucide="terminal"></i><span>Rclone 引擎</span></div><div class="setting-row"><div><div class="setting-title">运行环境</div><div class="setting-desc" data-rclone-version>正在探测 Tauri / Rclone 环境</div></div><button class="btn" type="button" data-refresh-rclone>刷新探测</button></div><div class="setting-row"><div><div class="setting-title">原生连接</div><div class="setting-desc" data-rclone-path>UI 只通过 RcloneAdapter 调度，不直接拼接命令</div></div><span class="badge" data-rclone-status>检测中</span></div></div>
      <div class="settings-card"><div class="settings-head ch-purple"><i data-lucide="blocks"></i><span>扩展模块</span></div><div class="setting-row"><div><div class="setting-title">扩展模块框架</div><div class="setting-desc">Explorer / Mount / Serve / Crypt 后续通过 Module Registry 注册</div></div><span class="badge">预留</span></div></div>
    </section>`;
}
