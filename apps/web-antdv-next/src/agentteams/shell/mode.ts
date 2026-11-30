/**
 * 独立运行模式（`VITE_AT_STANDALONE=true`）：外层是 `standalone-layout.vue`
 * （Vben 的布局骨架 + 路由生成的菜单），不接宿主的登录与菜单接口。
 */
export function isStandaloneMode(): boolean {
  return import.meta.env.VITE_AT_STANDALONE === 'true';
}
