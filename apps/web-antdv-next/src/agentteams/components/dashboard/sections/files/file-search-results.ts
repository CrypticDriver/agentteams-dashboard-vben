import type { HumanFileEntry } from '@/lib/human-files-api';

/**
 * 搜索结果行操作：目录只给「进入 / 详情」，文件给「详情 / 下载 / 删除」
 *（与插件同口径；重命名 / 移动在搜索态不提供，避免跨目录上下文歧义）。
 */
export interface SearchRowActions {
  onEnter: (_entry: HumanFileEntry) => void;
  onDetails: (_entry: HumanFileEntry) => void;
  onDownload: (_entry: HumanFileEntry) => void;
  onDelete: (_entry: HumanFileEntry) => void;
}
