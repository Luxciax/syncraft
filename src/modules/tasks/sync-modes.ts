import type { SyncMode } from "./types";

export interface SyncModeDefinition {
  id: SyncMode;
  group: "sync" | "backup";
  name: string;
  description: string;
  icon: string;
  risk?: string;
  requiresFirstDryRun?: boolean;
}

export const syncModes: SyncModeDefinition[] = [
  {
    id: "one-way",
    group: "sync",
    name: "单向同步",
    description: "将来源变化同步到目标，不反向写回。",
    icon: "arrow-right",
  },
  {
    id: "update",
    group: "sync",
    name: "更新同步",
    description: "只用较新的来源文件更新目标。",
    icon: "refresh-cw",
  },
  {
    id: "accumulate",
    group: "sync",
    name: "累加同步",
    description: "新增和修改会复制，来源删除不会让目标文件消失。",
    icon: "copy",
  },
  {
    id: "mirror",
    group: "sync",
    name: "镜像同步",
    description: "目标最终与来源保持一致。",
    icon: "copy-check",
    risk: "该模式可能删除目标中的文件。首次运行建议先执行预演。",
    requiresFirstDryRun: true,
  },
  {
    id: "bisync",
    group: "sync",
    name: "双向同步",
    description: "两端变化互相同步，冲突会单独处理。",
    icon: "arrow-left-right",
    risk: "双向同步会传播两端变化和删除。首次建立基线前应先预演并检查冲突。",
    requiresFirstDryRun: true,
  },
  {
    id: "move",
    group: "sync",
    name: "移动同步",
    description: "成功传输后清理来源文件，适合归档。",
    icon: "package-open",
    risk: "传输成功后会删除来源文件。该模式适合归档，不适合作为普通备份。",
    requiresFirstDryRun: true,
  },
  {
    id: "full-backup",
    group: "backup",
    name: "完全备份",
    description: "每次创建一份可独立恢复的完整备份。",
    icon: "archive",
  },
  {
    id: "incremental-backup",
    group: "backup",
    name: "增量备份",
    description: "复用上一恢复点的数据，生成新的独立恢复快照。",
    icon: "blocks",
  },
  {
    id: "versioned-backup",
    group: "backup",
    name: "版本备份",
    description: "当前版本保持干净，旧版本进入历史目录并按策略清理。",
    icon: "history",
    risk: "Current 会镜像来源；被替换或删除的旧文件会转移到 Versions。首次自动运行前必须预演授权。",
    requiresFirstDryRun: true,
  },
];

export const defaultSyncMode: SyncMode = "accumulate";

export function getSyncModeDefinition(mode: SyncMode): SyncModeDefinition {
  const definition = syncModes.find((item) => item.id === mode);
  if (!definition) throw new Error(`Unknown sync mode: ${mode}`);
  return definition;
}
