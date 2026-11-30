export { assembleGraph } from './knowledge/graph';
// 拆分后公开面保持不变（测试与外部消费者兼容）。主 section 组件在
// knowledge-section.vue（默认导出）。
export { default as KnowledgeGraph } from './knowledge/graph-2d.vue';
export type { GNode } from './knowledge/types';
export {
  chipWidth,
  clampZoomView,
  clusterGridLayout,
  focusView,
  KB2D,
} from './knowledge/view2d';
