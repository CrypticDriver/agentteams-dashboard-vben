// 工作区访问规则的「浏览…」目录树（对齐插件 WorkspacePathPicker 的只读版）：
// 根 = 工作区 files/，展开才拉子目录（懒加载），只列目录；点目录即把
// `files/<rel>` 填进当前路径输入行。根目录输出 `files/**`（裸 `files` 不是
// 合法规则路径）。403/404/端点失败 → 提示「目录列表不可用」，手动输入不受影响。

export const ROOT = '';

export interface DirNode {
  status: 'error' | 'loaded' | 'loading';
  dirs: string[];
}

export type DirMap = Record<string, DirNode>;

export interface PickerRow {
  /** 相对 files/ 的目录路径（'' = 根）。 */
  path: string;
  depth: number;
  expanded: boolean;
}

/** 可见行 = 根 + 已展开目录的子项（懒加载：未拉过的子目录也能显示行名）。 */
export function pickerRows(dirs: DirMap, expanded: string[]): PickerRow[] {
  const rows: PickerRow[] = [];
  const walk = (rel: string, depth: number) => {
    const open = expanded.includes(rel);
    rows.push({ path: rel, depth, expanded: open });
    const node = dirs[rel];
    const children = node?.status === 'loaded' ? node.dirs : [];
    if (!open) return;
    for (const child of children) walk(child, depth + 1);
  };
  walk(ROOT, 0);
  return rows;
}

/** 目录 → 规则路径：根 = files/**，其余 files/<rel>。 */
export function dirRulePath(rel: string): string {
  return rel ? `files/${rel}` : 'files/**';
}
