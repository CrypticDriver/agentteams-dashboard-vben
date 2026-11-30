// knowledge-graph3d.vue 的非组件导出。这里不引 three / 3d-force-graph，
// 页面静态引入本文件不会把 3D 引擎拉进主包；组件本体按需加载：
// defineAsyncComponent(() => import('@/components/dashboard/knowledge-graph3d.vue'))
export { useGraph3DPalette } from './knowledge-graph3d/palette';
export type { G3DPalette } from './knowledge-graph3d/palette';
export type {
  G3DGraph,
  G3DLinkInput,
  G3DNodeInput,
} from './knowledge-graph3d/types';
