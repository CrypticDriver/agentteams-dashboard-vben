# 06 · lib / hooks 拆分与迁移映射（A2 产出）

范围：源 `dashboard/src/lib/**`、`dashboard/src/hooks/**` 中的纯导出、以及 lib 依赖的少量 `components/**/*.ts` 类型。目标根：`apps/web-antdv-next/src/agentteams/`（下文记作 `M`，别名 `@/*` → `M/*`）。分类依据：同目录 `06-lib-hooks-classification.md / .json`。

数量总览（非测试文件）：

| 源分类 | 源文件数 | 迁移到 `M/lib` | 说明 |
| --- | --: | --: | --- |
| lib `pure` | 123（含 6 个 preset JSON） | 122 同路径 | `client-auth-fetch.ts` 不迁（由 `@/core/request` 的 `atFetch` 取代） |
| lib `store` | 13 | 13 同路径 | creator 函数体原样；见 §4 |
| lib `mixed` | 4 | 3 同路径 | `motion.ts` 无生产引用，不迁 |
| lib `react` | 7 | 5（4 同路径 + `search-context.tsx` → `.ts`） | `a2ui/catalog.tsx`、`query-provider.tsx` 不迁，见 §2.2 |
| lib `server` | 30 | 0 | 服务端代码，由 mock server / 真实后端承担 |
| hooks `mixed` | 6 | 纯导出拆到 7 个新 lib 文件 | hook 部分留给 B1，见 §1 |
| components `*.ts` | 3 处类型/纯函数 | 3 个新 lib 文件 | lib 不反向依赖 components，见 §1 |
| 新增 | — | 3 | `app-version.ts`、`use-external-store.ts`、`plugins/bundled.ts` |

`M/lib` 现有非测试 `.ts` 150 个 + 6 个 JSON；测试 107 个 + 1 个快照。

---

## 1. 拆分表：源文件:导出 → 目标文件

### 1.1 从 hooks 的 mixed 文件拆出的纯导出

hook 本体留在 `M/hooks/<同名>.ts`（B1 负责）。**B1 需在 hook 文件里从下列目标文件 re-export 同名符号**，这样页面里 `from '@/hooks/use-matrix'` 之类的 import 不用改。

| 源文件:导出 | 目标文件 | 备注 |
| --- | --- | --- |
| `hooks/use-matrix.ts`:`useTypingStore` | `lib/matrix-ephemeral-stores.ts` | store id `matrix-typing` |
| `hooks/use-matrix.ts`:`TypingUser`（源里未导出的 interface） | `lib/matrix-ephemeral-stores.ts` | 改为导出（`useTypingStore` 的状态类型要用） |
| `hooks/use-matrix.ts`:`ReadReceiptEntry` | `lib/matrix-ephemeral-stores.ts` |  |
| `hooks/use-matrix.ts`:`useReceiptStore` | `lib/matrix-ephemeral-stores.ts` | store id `matrix-receipts` |
| `hooks/use-matrix.ts`:`RoomMeta` | `lib/matrix-ephemeral-stores.ts` |  |
| `hooks/use-matrix.ts`:`useRoomMetaStore` | `lib/matrix-ephemeral-stores.ts` | store id `matrix-room-meta`；`UNREAD_GRACE_MS` 等私有常量随行 |
| `hooks/use-matrix.ts`:`isMessageReadByOthers` | `lib/matrix-events.ts` |  |
| `hooks/use-matrix.ts`:`mergeRawEventsInto` | `lib/matrix-events.ts` |  |
| `hooks/use-matrix.ts`:`mergeTimelineEvents` | `lib/matrix-events.ts` | 形参类型 `ReturnType<typeof useQueryClient>` → `QueryClient`（`@tanstack/vue-query`） |
| `hooks/use-matrix.ts`:`RoomMember` | `lib/matrix-events.ts` |  |
| `hooks/use-matrix.ts`:`DisplayMessage` | `lib/matrix-events.ts` |  |
| `hooks/use-matrix.ts`:`formatMatrixEvent` | `lib/matrix-events.ts` |  |
| `hooks/use-matrix.ts`:`isMatrixAgentStatus` | `lib/matrix-events.ts` |  |
| `hooks/use-matrix.ts`:`mergeAnswerFragments` | `lib/matrix-events.ts` |  |
| `hooks/use-matrix.ts`:`formatMatrixEvents` | `lib/matrix-events.ts` | 相关私有辅助函数随行 |
| `hooks/use-task-board.ts`:`PlanItem` `PhasePlan` `TaskStatus` `ProjectStatus` `TaskOutcome` `BoardTask` `BoardProject` `TeamTasksResponse` | `lib/task-board-types.ts` |  |
| `hooks/use-task-board.ts`:`boardTaskToEntry` | `lib/task-board-types.ts` |  |
| `hooks/use-projects.ts`:`workflowToBoard` | `lib/project-board.ts` | 私有 `workflowStatusToTaskStatus`、`resultStatusToOutcome` 随行 |
| `hooks/use-projects.ts`:`projectActivityTs`（源里未导出） | `lib/project-board.ts` | 改为导出 |
| `hooks/use-mcp-catalog.ts`:`MCPWorkerRef` `MCPCatalogServer` `MCPCatalogState` | `lib/mcp-catalog-types.ts` |  |
| `hooks/use-mcp-catalog.ts`:`trustedCatalogServerNames` | `lib/mcp-catalog-types.ts` |  |
| `hooks/use-worker-approval.ts`:`APPROVAL_LEVELS` `ApprovalLevel` `APPROVAL_LEVEL_LABELS` | `lib/worker-approval-levels.ts` |  |
| `hooks/use-agentteams-mutations.ts`:`maskApiKey` | `lib/api-key-mask.ts` | 源里只有测试引用 |

留在 hooks（未拆、B1 负责）的导出：

- `hooks/use-matrix.ts`：`useRoomMeta`、`useMatrixReadReceipts`、`useMatrixRoomSearch`、`useMatrixMessageSearch`、`useMatrixRoomMessages`、`useMatrixRoomMembers`、`useMatrixRoomState`、`useMatrixSendMessage`、`useMatrixThreadMessages`、`useMatrixReadMarker`、`useMatrixSetReadMarker`、`useMatrixSendReadReceipt`、`useMatrixEditMessage`、`useMatrixRedactMessage`、`useMatrixUploadMedia`、`useTypingNotification`、`useMatrixTypingUsers`、`useMatrixLogin`
- `hooks/use-task-board.ts`：`useTaskBoard`、`useInvalidateTaskBoard`、`useLogTaskBoardScan`、`useMergedTaskBoard`
- `hooks/use-projects.ts`：`useProjects`、`useProjectWorkflow`、`usePauseProject`、`useResumeProject`、`useReplanProject`、`useCancelProjectTask`、`useApiTaskBoard`
- `hooks/use-mcp-catalog.ts`：`useMcpCatalog`
- `hooks/use-worker-approval.ts`：`WorkerApprovalState`、`useWorkerApproval`
- `hooks/use-agentteams-mutations.ts`：18 个 `use*` mutation

### 1.2 从 components 移入 lib 的类型 / 纯函数

lib 不能 import `@/components/**`，这三处移到 lib；**对应的 components 文件（页面任务负责）需 re-export**。

| 源文件:导出 | 目标文件 | lib 内引用方 |
| --- | --- | --- |
| `components/dashboard/sections/chat/room-info.ts`:`RoomInfo` | `lib/room-info.ts` | `lib/assistant-task-notes.ts`（及其测试） |
| `components/dashboard/nav-items.ts`:`DeploymentMode` | `lib/deployment-mode.ts` | `lib/insights-engine.ts` |
| `components/dashboard/sections/chat/room-builders.ts`:`extractMessagePreview` | `lib/message-preview.ts` | lib 内无引用；供 `hooks/use-global-matrix-sync.ts` 使用，免得 hooks 依赖 components |

### 1.3 lib 内部的导入改向

| 源文件 | 源 import | 目标 import |
| --- | --- | --- |
| `lib/project-dag.ts`、`lib/status-colors.ts`、`lib/project-dag.test.ts` | `@/hooks/use-task-board` | `@/lib/task-board-types` |
| `lib/chat-ir/assemble.ts`、`lib/replay/assemble-replay.ts`、`lib/chat-ir/assemble.test.ts`、`lib/a2ui/normalize-runtime-matrix.test.ts` | `@/hooks/use-matrix` | `@/lib/matrix-events` |
| `lib/assistant-task-notes.ts`（及测试） | `@/components/dashboard/sections/chat/room-info` | `@/lib/room-info` |
| `lib/insights-engine.ts` | `@/components/dashboard/nav-items` | `@/lib/deployment-mode` |
| `lib/dashboard-runtime.ts`、`lib/plugins/api.ts`（及测试） | `package.json` 的 `version` | `@/lib/app-version` 的 `APP_VERSION` |
| `lib/plugins/manager.ts` | `@/plugins` 的 `BUNDLED_PLUGINS` | `@/lib/plugins/bundled` 的 `getBundledPlugins()` |
| `lib/plugins/api.ts` | `sonner` 的 `toast` | `@/core/toast` 的 `toast` |
| 13 个 store 文件 + `plugins/sandbox.ts` | `zustand`、`zustand/middleware`、`zustand/vanilla` | `@/core/zstore` |
| 20 个发请求的文件（`agentteams-api`、`agentteams-projects-api`、`agentteams-store`、`api-base`、`capability-probe`、`conditional-fetch`、`configure-manager-model`、`higress-api`、`hitl-audit`、`human-files-api`、`matrix-api`、`matrix-write`、`member-config-api`、`meta-api`、`plugins/api`、`plugins/loader`、`plugins/manager`、`qwenpaw-loops`、`qwenpaw-runtime-config`、`worker-config-apply`） | 裸 `fetch(` | `@/core/request` 的 `atFetch(` |

### 1.4 新增文件（源里没有对应文件）

| 目标文件 | 导出 | 作用 |
| --- | --- | --- | --- | --- |
| `lib/app-version.ts` | `APP_VERSION` | `process.env.NEXT_PUBLIC_APP_VERSION |  | '1.4.1'`，代替 import `package.json` |
| `lib/use-external-store.ts` | `useExternalStore(subscribe, getSnapshot)` | `useSyncExternalStore` 的 Vue 对应物，返回只读 `ShallowRef` |
| `lib/plugins/bundled.ts` | `BundledPluginSource`、`registerBundledPlugins`、`getBundledPlugins`、`clearBundledPluginsForTests` | 把 "lib 依赖 plugins 目录" 反转成注册式 |

### 1.5 同路径迁移但含 React → Vue 改写的文件

| 文件 | 源形态 | 目标形态 |
| --- | --- | --- |
| `lib/intervention-timeout.ts` | `useInterventionTimeoutMs()` 用 `useSyncExternalStore` 返回 `number` | 返回 `Readonly<ShallowRef<number>>`；其余纯导出原样 |
| `lib/matrix-sync-buffer.ts` | `useSyncDiagnostics()` 返回快照对象 | 返回 `Readonly<ShallowRef<SyncDiagnostics>>`；其余原样 |
| `lib/plugins/extension-store.ts` | `usePluginMenuItems/Routes/Widgets/DetailBlocks/ToolbarButtons` 用 `useMemo` 返回数组 | 返回 `ComputedRef<ContributionRecord<…>[]>`；`usePluginDetailBlocks(entity)` 的参数接受 `MaybeRefOrGetter` |
| `lib/runtime-meta.ts` | `icon: LucideIcon`（`lucide-react`） | `icon: Component`（`@lucide/vue` 同名图标） |
| `lib/plugins/types.ts` | `ComponentType`（react） | `Component`（vue） |
| `lib/interaction-states.ts` | `React.KeyboardEvent<HTMLElement>` | DOM `KeyboardEvent` |
| `lib/use-copy-to-clipboard.ts` | `{ copied: boolean, copy }` | `{ copied: Ref<boolean>, copy }`；计时器随 effect scope 清理 |
| `lib/use-persistent-state.ts` | `[value, set]`，挂载后才读存储 | `[Ref<T>, set]`，创建时即读存储（无 SSR） |
| `lib/use-view-mode.ts` | `{ viewMode, setViewMode, handleViewModeChange }` | 同名三项，`viewMode` 为 `Ref<ViewMode>`，创建时即读存储 |
| `lib/search-context.tsx` → `lib/search-context.ts` | `<SearchProvider>` + `useSearch()` | `provideSearch()` + `useSearch()`；`searchQuery` 为 `Ref<string>`；无 provider 时与 React context 默认值一致（空串 + 空操作） |
| `lib/plugins/host.ts` | 宿主对象暴露 `React`、`ReactDOM` | 暴露 `Vue`（`import * as Vue from 'vue'`）；`version`、`pluginApiVersion: 1`、`events` 不变。现有 React 插件不能直接加载 |
| `lib/agentteams-store.ts` | 模块顶层 `subscribe` + `startAutoReconnect()` | 收进导出的 `initAgentTeamsStoreEffects()`，见 §5 |

---

## 2. 未迁移文件及原因

### 2.1 服务端代码（`class=server`，30 个）

Next 服务端路由 / 中间件专用，浏览器端不会用到；接口由 mock server（A3）或真实后端提供。

`address-probe.ts`、`agentloop-server.ts`、`agentspec-fetcher.ts`、`api-auth.ts`、`approval-docker.ts`、`audit-log.ts`、`audit-normalize.ts`、`backend-config.ts`、`backend-url-resolve.ts`、`build-id.ts`、`dashboard-session.ts`、`homeserver-allowlist.ts`、`hotfix.ts`、`minio-client.ts`、`model-probe-url.ts`、`nacos-fetcher.ts`、`nacos-sync-engine.ts`、`observability-config.ts`、`observability-controller.ts`、`plugins/server-package.ts`、`server-auth.ts`、`skill-center-config.ts`、`skill-center-storage.ts`、`speech-config.ts`、`static-identity.ts`、`static-mode.ts`、`tracing-access.ts`、`tracing-error.ts`、`tracing-scope.ts`、`worker-restart.ts`

（lib 之外的 `src/instrumentation.ts`、`src/middleware.ts` 同理，不在本任务范围。）

### 2.2 其它未迁移的源文件

| 源文件 | 原因 |
| --- | --- |
| `lib/client-auth-fetch.ts` | 按约定不迁：它给全局 `fetch` 打补丁加鉴权头，这件事由 `@/core/request` 的 `atFetch` 承担 |
| `lib/motion.ts` | 无生产引用（只有 `motion.test.ts` 引用），且类型依赖 `framer-motion` |
| `lib/a2ui/catalog.tsx` | 用 `@a2ui/react` 注册 6 个 React 组件，是组件实现而非 lib 逻辑；需随聊天组件按 Vue 重写（页面任务）。`lib/a2ui/parser.ts` 对 `@a2ui/web_core/v0_9` 的类型引用保留 |
| `lib/query-provider.tsx` | React 的 `QueryClientProvider` 包装；QueryClient 默认项（`staleTime 10000`、`retry 1`、`refetchOnWindowFocus false`）归 A1 的 `@/core/query-client` |
| `lib/search-context.tsx` | 已改写为 `lib/search-context.ts`（见 §1.5），原 `.tsx` 不保留 |

### 2.3 未迁移 / 延后的测试

| 源测试 | 处理 | 原因 |
| --- | --- | --- |
| 24 个 `skip-server` 测试：`address-probe`、`agentloop-server`、`agentspec-fetcher`、`api-auth`、`audit-log`、`audit-normalize`、`backend-config`、`backend-url-resolve`、`build-id`、`dashboard-session`、`homeserver-allowlist`、`hotfix`、`minio-client`、`model-probe-url`、`observability-config`、`observability-controller`、`plugins/server-package`、`server-auth`、`skill-center-storage`、`static-identity`、`static-mode`、`tracing-access`、`tracing-scope`、`worker-restart`（均为 `lib/<名>.test.ts`） | 不迁 | 被测源是服务端代码，未迁移 |
| `lib/client-auth-fetch.test.ts` | 不迁 | 被测源不迁移 |
| `lib/motion.test.ts` | 不迁 | 被测源不迁移 |
| `lib/ux-adapt.test.ts` | 延后 | 用 `node:fs` 读 `components/**` 的源码文本做断言；组件尚未移植，路径与内容都不存在。组件落地后由页面任务按新路径重写 |
| `lib/theme/contrast.test.ts` | 延后 | 用 `node:fs` 读 `app/globals.css` 的主题 token 做对比度断言；token 样式文件在本仓的位置由 A4/主控确定后再接回 |
| `hooks/use-nacos-events.test.ts` | 不迁 | 被测 hook 无生产引用，随源丢弃（B1 范围） |
| hooks 下 7 个 `rewrite-vue-test-utils` 测试（`use-admin-resource-queries.test.tsx`、`use-agentteams-worker-skills.test.tsx`、`use-chat-room-access.test.tsx`、`use-global-matrix-sync.test.tsx`、`use-model-selection.test.tsx`、`use-update-check.test.ts`、`use-worker-session-state.test.tsx`） | 留给 B1 | 需要渲染 hook，随 hook 的 Vue 版一起重写 |

---

## 3. 测试迁移明细

目标：`M/lib` 下 107 个测试文件 + `M/core/zstore.test.ts`，共 108 个文件、1252 个用例，全部通过。

| 类别 | 文件数 | 说明 |
| --- | --: | --- |
| lib 测试同路径迁移，断言语义不变 | 99 | 仅改 import 路径（§1.3）与 lint 要求的写法（如 `.toThrow()` → `.toThrow(Error)`、`new Response(JSON.stringify(x))` → `Response.json(x)`、14 个自然语言标题首字母小写）；`agentteams-store.test.ts` 新增 3 个用例覆盖 `initAgentTeamsStoreEffects()` |
| lib 测试按 Vue 重写 | 4 | `use-copy-to-clipboard.test.ts`（6 → 7 例）、`use-persistent-state.test.tsx` → `.test.ts`（8 → 9 例）、`use-view-mode.test.ts`（7 例）、`plugins/host.test.ts`（3 例）；原用 `@testing-library/react` 的 `renderHook` |
| hooks 测试的纯函数部分迁入 lib | 3 | `hooks/use-matrix.test.ts` → `lib/matrix-events.test.ts`（39 例）；`hooks/use-projects.test.ts` → `lib/project-board.test.ts`（7 例）；`hooks/use-agentteams-mutations.test.ts` → `lib/api-key-mask.test.ts`（2 例）。**B1 不要再迁这三个** |
| 新增 | 1 + 1 | `lib/search-context.test.ts`（2 例）；`core/zstore.test.ts`（41 例） |
| 快照 | 1 | `lib/a2ui/__snapshots__/normalize-runtime-matrix.test.ts.snap` 原样复制（相对位置不变，35 条全部命中） |

测试里的环境适配：`lib/plugins/{host,manager,manager-url}.test.ts` 加了 `vi.mock('@/core/toast', …)`（原因见交付说明：`vitest.config.ts` 未对 antdv-next 做 deps inline，真实 toast 模块在 jsdom 下解析 `dayjs/plugin/*` 失败）；`lib/plugins/api.test.ts` 原本 mock `sonner`，改为 mock `@/core/toast`。

---

## 4. Store 清单：id 与持久化 key

store id 即 Pinia store id（`useXStore.$id`，`useXStore.pinia()` 懒注册）。带持久化的 store，id 取 persist 的 `name`，localStorage 的 key 也是它，信封格式与 zustand 一致：`{"state":{…},"version":N}`。无持久化的 store 通过 `create()(creator, '<id>')` 的第二个参数显式指定 id。

| 文件 | 导出 | store id | localStorage key | version | 落盘字段（partialize） |
| --- | --- | --- | --- | --: | --- |
| `lib/agentteams-store.ts` | `useAgentTeamsStore` | `agentteams-store` | `agentteams-store` | 4 | `controllerUrl` `autoReconnect` `reconnectInterval` `lastConnectedAt` `taskBoardVisible` `classicNavigation`（带 `migrate`） |
| `lib/audit-store.ts` | `useAuditStore` | `agentteams-audit` | `agentteams-audit` | 1 | `events`（截断到 `PERSIST_MAX`） |
| `lib/matrix-store.ts` | `useMatrixStore` | `matrix-store` | `matrix-store` | 0 | `homeserver` `accessToken` `userId` `deviceId` `isLoggedIn` `syncToken` |
| `lib/notification-store.ts` | `useNotificationStore` | `agentteams-notifications` | `agentteams-notifications` | 1 | `notifications`（截断到 `PERSIST_MAX`） |
| `lib/hitl-inbox.ts` | `useHitlInboxStore` | `agentteams-hitl-inbox` | `agentteams-hitl-inbox` | 1 | `confirmations` `resolutions` |
| `lib/plugins/registry.ts` | `usePluginRegistry` | `agentteams-plugins` | `agentteams-plugins`（`PLUGIN_REGISTRY_STORAGE_KEY`） | 0 | `installedUrls` `disabledIds` |
| `lib/theme/theme-store.ts` | `useThemeStore` | `agentteams-theme` | `agentteams-theme`（`THEME_STORAGE_KEY`） | 0 | `themeId` `customThemes`（自定义 `merge`）；`theme/init-script.ts` 的首屏内联脚本直接解析这个信封 |
| `lib/capability-probe.ts` | `useCapabilityStore` | `agentteams-capability` | — | — | 不持久化 |
| `lib/matrix-invite-store.ts` | `useInviteStore` | `matrix-invites` | — | — | 不持久化 |
| `lib/plugins/extension-store.ts` | `useExtensionStore` | `agentteams-plugin-extensions` | — | — | 不持久化 |
| `lib/section-store.ts` | `useSectionStore` | `agentteams-section` | — | — | 不持久化 |
| `lib/task-store.ts` | `useTaskStore` | `agentteams-tasks` | — | — | 不持久化 |
| `lib/matrix-ephemeral-stores.ts` | `useTypingStore` | `matrix-typing` | — | — | 不持久化（拆自 `hooks/use-matrix.ts`） |
| `lib/matrix-ephemeral-stores.ts` | `useReceiptStore` | `matrix-receipts` | — | — | 不持久化 |
| `lib/matrix-ephemeral-stores.ts` | `useRoomMetaStore` | `matrix-room-meta` | — | — | 不持久化 |
| `lib/plugins/sandbox.ts` | `createPluginStore(pluginId, initial)` | 不进 Pinia（`createStore` vanilla，每个插件一份隔离实例） | `agentteams-plugin-state:${pluginId}` | 0 | 整个 state |

其它直接读写 localStorage 的模块级状态（非 store，原样迁移）：`lib/intervention-timeout.ts`（key `agentteams:intervention-timeout-ms`）；`usePersistentState` / `useViewMode` 的 key 由调用方传入。

---

## 5. 需要显式 init 的副作用

源工程靠 "import 即生效" 或 React Provider 的地方，迁移后都要有人显式调用。

| 调用 | 所在文件 | 源里的形态 | 调用方 / 时机 |
| --- | --- | --- | --- |
| `initAgentTeamsStoreEffects()` | `lib/agentteams-store.ts` | 模块顶层：`useAgentTeamsStore.subscribe(…)` 驱动自动重连 + 首次 `startAutoReconnect()` | B2 的单例运行时，启动时调用一次，须在 `configureRequest()` 之后（重连循环经 `atFetch` 发健康检查）。幂等；非浏览器环境直接返回 |
| `registerBundledPlugins(list)` | `lib/plugins/bundled.ts` | `lib/plugins/manager.ts` 直接 import `@/plugins` 的 `BUNDLED_PLUGINS` | `M/plugins/index.ts`（B2）在 `pluginManager.init()` 之前调用；同 id 重复注册为覆盖 |
| `pluginManager.init()` | `lib/plugins/manager.ts` | `hooks/use-plugin-system.ts` 的 effect 里 `void pluginManager.init()` | 对应 hook（B1）或 B2 壳层启动时调用，须在 `registerBundledPlugins()` 之后；内部会调 `installPluginHost()`（把宿主对象挂到 `window.__AGENTTEAMS_DASHBOARD_HOST__`）并读取 `getBundledPlugins()` |
| `provideSearch()` | `lib/search-context.ts` | `<SearchProvider>` 包住 dashboard | B2 壳层根组件的 `setup` 里调用一次 |
| `useXStore.pinia()` | `core/zstore.ts` | — | 可选：需要在 devtools / 宿主 Pinia 里看到某个 store 时调用；不调用不影响功能 |
| 主题首屏脚本 `buildThemeInitScript(THEME_STORAGE_KEY)` | `lib/theme/init-script.ts` | `app/layout.tsx` 里内联 `<script>` | B2 / 主控把生成的脚本注入 `index.html`（或启动最早处执行），否则首屏会闪默认主题 |

持久化 store 的 hydrate 不需要显式调用：与 zustand 一样，同步存储在 store 创建时同步完成。
