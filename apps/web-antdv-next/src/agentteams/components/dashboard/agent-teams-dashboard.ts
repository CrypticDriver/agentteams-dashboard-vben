import { SECTION_FILES } from '@/shell/section-registry';

/**
 * section id → 页面入口文件（相对 `shell/`）。原版 `sectionMap` 的值是组件本身；
 * 这里页面组件由 `@/shell/section-registry` 懒加载，所以值换成入口文件路径，
 * 键集合与原版一致。
 */
export const sectionMap: Readonly<Record<string, string>> = SECTION_FILES;
