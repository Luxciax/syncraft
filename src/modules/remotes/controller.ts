import {
  isTauriRuntime,
  listNativeRcloneRemotes,
  type RcloneRemote,
} from "../../services/desktop/tauri";

export interface RemotesControllerOptions {
  root: HTMLElement;
  refreshIcons: () => void;
}

function createRemoteCard(remote: RcloneRemote): HTMLElement {
  const card = document.createElement("div");
  card.className = "storage-card";

  const head = document.createElement("div");
  head.className = "storage-head";
  head.innerHTML = '<div class="storage-icon"><i data-lucide="cloud"></i></div>';

  const title = document.createElement("div");
  title.className = "storage-title";
  title.textContent = remote.displayName;

  const meta = document.createElement("div");
  meta.className = "storage-meta";
  meta.textContent = `${remote.id}: · Rclone Remote`;

  const status = document.createElement("div");
  status.className = "storage-status";
  status.innerHTML = '<span class="dot"></span><span>已配置</span>';

  card.append(head, title, meta, status);
  return card;
}

export function bindRemotesController(options: RemotesControllerOptions): void {
  const { root, refreshIcons } = options;
  const container = root.querySelector<HTMLElement>("[data-remote-cards]");
  if (!container || !isTauriRuntime()) return;

  const load = async () => {
    container.replaceChildren();
    const loading = document.createElement("div");
    loading.className = "storage-empty";
    loading.textContent = "正在读取 Rclone Remote…";
    container.append(loading);

    try {
      const remotes = await listNativeRcloneRemotes();
      container.replaceChildren();
      if (remotes.length === 0) {
        const empty = document.createElement("div");
        empty.className = "storage-empty";
        empty.innerHTML = '<strong>还没有 Remote</strong><span>可以稍后通过“添加存储”创建，现有 rclone.conf 也会自动读取。</span>';
        container.append(empty);
        return;
      }

      remotes.forEach((remote) => container.append(createRemoteCard(remote)));
      refreshIcons();
    } catch (error) {
      container.replaceChildren();
      const failed = document.createElement("div");
      failed.className = "storage-empty danger-text";
      const title = document.createElement("strong");
      title.textContent = "读取 Remote 失败";
      const detail = document.createElement("span");
      detail.textContent = error instanceof Error ? error.message : String(error);
      failed.append(title, detail);
      container.append(failed);
    }
  };

  void load();
}
