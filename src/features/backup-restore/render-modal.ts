export function renderBackupRestoreModal(): string {
  return `
    <div class="overlay" data-backup-restore-modal aria-hidden="true">
      <div class="modal backup-modal" role="dialog" aria-modal="true" aria-labelledby="backup-restore-title">
        <div class="modal-head ch-teal">
          <div><div class="modal-title" id="backup-restore-title" data-backup-restore-title>备份恢复</div><div class="modal-sub" data-backup-restore-sub>选择恢复点并恢复到新的本地目录</div></div>
          <button class="modal-close" type="button" data-close-backup-restore aria-label="关闭"><i data-lucide="x"></i></button>
        </div>
        <div class="backup-restore-body" data-backup-restore-body><div class="history-empty">正在读取恢复点…</div></div>
        <div class="modal-foot"><div class="foot-note">恢复使用 copy，不会删除恢复目标中的额外文件。</div><div class="button-row"><button class="btn" type="button" data-preview-retention>检查保留策略</button><button class="btn" type="button" data-close-backup-restore>关闭</button></div></div>
      </div>
    </div>`;
}

