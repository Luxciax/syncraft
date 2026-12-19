export function renderRemotesPage(): string {
  const previewCards = [
    ["cloud", "OneDrive Personal", "onedrive: · 812 GB 可用", "连接正常"],
    ["server", "Home NAS", "nas: · SFTP", "连接正常"],
    ["network", "WebDAV", "webdav: · Notes", "连接正常"],
    ["boxes", "Archive S3", "s3: · S3 compatible", "连接正常"],
  ];

  return `
    <section class="page" data-page="remotes">
      <div class="hero-row">
        <div><h1>远程存储</h1><p class="sub">管理本地位置与 Rclone Remote，任务只引用存储配置，不直接保存凭据。</p></div>
        <button class="btn primary" type="button"><i data-lucide="plus"></i>添加存储</button>
      </div>
      <div class="authmcp-panel">
        <div class="card-header ch-teal">
          <div class="card-header-title"><i data-lucide="cloud"></i><span>已配置存储节点</span></div>
          <span class="card-header-meta">本机文件系统 + Rclone Remotes</span>
        </div>
        <div class="storage-grid">
          <div class="storage-card local-card">
            <div class="storage-head"><div class="storage-icon"><i data-lucide="hard-drive"></i></div></div>
            <div class="storage-title">本机</div><div class="storage-meta">Local filesystem</div>
            <div class="storage-status"><span class="dot"></span>可用</div>
          </div>
          <div data-remote-cards class="storage-grid-contents">
          ${previewCards.map(([icon, title, meta, status]) => `
            <div class="storage-card">
              <div class="storage-head"><div class="storage-icon"><i data-lucide="${icon}"></i></div><button class="task-menu" type="button"><i data-lucide="ellipsis"></i></button></div>
              <div class="storage-title">${title}</div><div class="storage-meta">${meta}</div>
              <div class="storage-status"><span class="dot"></span>${status}</div>
            </div>`).join("")}
          </div>
        </div>
      </div>
    </section>`;
}
