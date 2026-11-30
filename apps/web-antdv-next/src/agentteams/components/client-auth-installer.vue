<script lang="ts">
import { defineComponent, onMounted } from 'vue';

import { getSessionAdapter } from '@/core/session';

/**
 * Installs the client-side credential injection patch (F7) exactly once per
 * page load. Renders nothing. Safe in both deployment shapes — inert in
 * stateful mode (server credentials always win server-side).
 *
 * 转写后不再改写 `window.fetch`（原版 `installClientAuthFetch()`）：所有请求走
 * `atFetch`，凭据由会话适配器注入、401 也由它处理。这里只保证缺省适配器已
 * 安装（`getSessionAdapter()` 幂等；宿主先行 `setSessionAdapter()` 时保持宿主
 * 的）。`installAgentTeams()` 与应用级运行时启动时也会做同一件事，本组件留给
 * 两者都不经过的宿主页面使用。
 */
export default defineComponent({
  name: 'ClientAuthInstaller',
  setup() {
    onMounted(() => {
      getSessionAdapter();
    });
    // 原版 `return null`：不渲染任何东西，所以没有 <template>。
    return () => null;
  },
});
</script>
