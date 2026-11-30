# 06 · src/lib 与 src/hooks 分类清单（移植依据）

源：AgentTeams Dashboard v1.4.1（`ref/dashboard`，React 19 / Next.js 16）。本文只读分析，没有改动源仓库。配套的机器可读文件是同目录的 `06-lib-hooks-classification.json`（366 条，每个范围内文件一条）。

## 0. 范围、方法与口径

**范围**：`src/lib/**` 与 `src/hooks/**` 下的全部文件 364 个（347 个 .ts、10 个 .tsx、6 个 .json、1 个 .snap；lib 309、hooks 55），外加 `src/middleware.ts` 与 `src/instrumentation.ts`，合计 **366** 个。`src/middleware.test.ts` 与 `src/middleware.auth-disabled.test.ts` 不在任务范围内，只在这里提一句：它们测的是 server 类的 middleware，不移植。

**方法**：用 node 脚本解析每个文件的 import（区分 `import type`、动态 import）、JSX、`fetch(` 次数、`process.env.*`、`vi.mock`/`vi.stubEnv`、文件头指令，建出全仓 1189 个 ts/tsx 文件的 import 图；再从 Next 的入口出发做可达性分析；然后按下面的规则顺序机械分类，最后对 store、react、mixed 三类的全部文件以及有疑点的 pure 文件逐个读源码核对。

**分类规则（按顺序命中即止）**：

1. `*.test.ts(x)`、`.snap` → `test`
2. 人工确认"一个文件里既有纯导出又有 React hook"的 10 个文件 → `mixed`
3. `middleware.ts`、`instrumentation.ts` → `server`
4. 运行时只从服务端入口（`src/app/api/**`、middleware、instrumentation、服务端组件）可达，浏览器入口不可达 → `server`（即使文件本身没有 Node/Next import）
5. 调用了 zustand 的 `create`/`createStore` → `store`
6. import 了 react、含 JSX、或位于 `src/hooks/` → `react`
7. 其余 → `pure`（6 个 JSON 预设文件也归这里）

**reach 口径**（JSON 里的 `reach` 字段）：`client` = 从带 `'use client'` 的页面/组件沿运行时 import 可达；`client+server` = 浏览器与服务端都引用；`rsc` = 只有服务端组件引用；`type-only` = 浏览器代码只做类型导入；`test-only` = 只有测试引用；`unreferenced` = 全仓没有引用。

**"直接 fetch 次数"**是源码里 `fetch(` 调用点的个数（含 `window.fetch`、传入的 `fetchImpl` 不计）。**"store 命令式调用"**指在组件之外写 `useXxxStore.getState()/.setState()/.subscribe()`。

## 1. 结论速览

| class | 文件数 | 其中 lib | 其中 hooks | 代码行 | 含义 |
|---|---|---|---|---|---|
| pure | 123 | 123 | 0 | 22366 | 框架无关 TS（含 6 个 JSON 数据文件） |
| store | 13 | 13 | 0 | 1710 | zustand store，改写为 Pinia |
| react | 45 | 7 | 38 | 3195 | React hook / 组件 / Provider，改写为 composable 或 Vue 组件 |
| mixed | 10 | 4 | 6 | 2943 | 纯导出与 hook 同文件，需拆 |
| server | 32 | 30 | 0 | 5869 | 仅 Node/Next 服务端（另含 middleware.ts、instrumentation.ts），不移植 |
| test | 143 | 132 | 11 | 21155 | vitest 测试 142 个 + 1 个快照文件 |
| 合计 | 366 |  |  |  |  |

pure 的 123 个文件按"能否原样复制"再分：

| copyMode | 文件数 | 含义 |
|---|---|---|
| verbatim | 97 | 零改动复制（含 6 个 JSON） |
| verbatim-if-store-facade | 9 | 只有一个障碍：直接或间接调用 zustand store 的 getState()；Pinia 版 store 提供同名门面即可零改动 |
| verbatim+env-shim | 3 | 只有一个障碍：读 process.env.NEXT_PUBLIC_*；用 Vite define 垫上即可零改动 |
| rewrite-imports | 12 | 逻辑不动，但 import 要改（指向 hook 文件、components、package.json、React 生态包） |
| verbatim-or-replace | 1 | client-auth-fetch.ts：可原样用，但与 Vben 请求拦截器职责重叠，需二选一 |
| verbatim-if-envelope-kept | 1 | theme/init-script.ts：依赖 zustand persist 的 localStorage 信封格式 |

**原样复制的主要障碍**（细节见第 2、3 节）：

1. **纯代码住在 hook 文件里**。`hooks/use-matrix.ts` 导出的 `formatMatrixEvents` 与类型 `DisplayMessage` 被 `lib/chat-ir/assemble.ts`（类型）、`lib/replay/assemble-replay.ts`（运行时）以及 2 个 lib 测试 import；`hooks/use-task-board.ts` 的类型 `BoardTask` / `TaskStatus` 被 `lib/project-dag.ts`、`lib/status-colors.ts` 以及 1 个 lib 测试 import。其余 mixed 文件里的纯函数（如 `hooks/use-projects.ts` 的 `workflowToBoard`）只被自己的测试直接 import。这些纯导出需要先拆出去，涉及 4 个 pure 文件和 9 个测试（portability = adapt-imports）的 import 路径。
2. **13 个 pure 文件依赖 zustand store 的 `getState()`**（7 个直接、6 个间接，核心是 `conditional-fetch.ts` → `agentteams-api.ts` 这条链）。测试里还有大量 `useXxxStore.getState()/setState()`。
3. **`process.env.NEXT_PUBLIC_*` / `NODE_ENV`**：浏览器侧共 8 个变量、7 个文件（见 2.1.3）。
4. **URL 约定**：`apiUrl()` 拼 basePath 并强制补尾斜杠；另有 9 处裸 `/api/...` fetch 不经 `apiUrl`，靠 `client-auth-fetch.ts` 给 `window.fetch` 打的补丁带上凭证。
5. **`package.json` 的 JSON import**（`dashboard-runtime.ts`、`plugins/api.ts`）。
6. **本应无框架的 lib 文件里有 React 生态 import**：`runtime-meta.ts`（lucide-react 图标组件）、`plugins/api.ts`（sonner）、`plugins/types.ts`（`ComponentType`）、`interaction-states.ts`（全局 `React.KeyboardEvent` 类型）、`plugins/host.ts`（把 React/ReactDOM 挂到 `window.__AGENTTEAMS_DASHBOARD_HOST__` 作为插件 ABI）。
7. **lib/hooks 反向依赖 components 与 src/plugins**：`use-global-matrix-sync.ts` 运行时 import `components/.../chat/room-builders.ts`；`nav-items.ts`、`room-info.ts` 被类型导入；`plugins/manager.ts` 运行时 import `src/plugins/index.ts`（内置 React 插件）。
8. **A2UI 渲染器是 React 实现**（`lib/a2ui/catalog.tsx` + `@a2ui/react`）。
9. **测试**：12 个依赖 `@testing-library/react`；2 个用 `fast-check`；2 个从磁盘读源码或 `globals.css`。
10. **localStorage 兼容**：8 个 persist 键是 zustand 信封格式（`{state, version}`），`theme/init-script.ts` 在首屏内联脚本里直接解析它。
11. **未在 package.json 声明却被 import 的包**：`zod`、`@radix-ui/react-dialog`、`hast-util-sanitize`（靠传递依赖解析）。

## 2. 逐文件分类（Job 1）

### 2.1 pure（123）

#### 2.1.1 不能零改动复制的 pure 文件（26）

| 文件 | 行 | copyMode | 障碍（blockers） | 测试 | 说明 |
|---|---|---|---|---|---|
| `lib/assistant-task-notes.ts` | 98 | rewrite-imports | import:components/dashboard/sections/chat/room-info.ts[outside](type) | assistant-task-notes.test.ts | 类型 import 自 components/dashboard/sections/chat/room-info.ts，该类型需要一起搬到 lib。 |
| `lib/chat-ir/assemble.ts` | 793 | rewrite-imports | import:hooks/use-matrix.ts[mixed](type) | chat-ir/assemble.test.ts | 类型 import 自 hooks/use-matrix.ts（DisplayMessage），拆分后改 import 路径。 |
| `lib/dashboard-runtime.ts` | 15 | rewrite-imports | json:package.json | - | import 了仓库根的 ../../package.json 取 version；新工程里相对路径会变，需要改成构建期注入或调整路径。 |
| `lib/hitl-audit.ts` | 38 | rewrite-imports | bare-fetch:1 | - | fetch(/api/agentteams/hitl/audit) 用裸路径，未经 apiUrl。 |
| `lib/insights-engine.ts` | 165 | rewrite-imports | import:components/dashboard/nav-items.ts[outside](type) | - | 类型 import 自 components/dashboard/nav-items.ts，该类型需要一起搬到 lib。 |
| `lib/interaction-states.ts` | 86 | rewrite-imports | global:React(type namespace, no import) | interaction-states.test.ts | 没有 import react，但第 79 行用了全局类型 React.KeyboardEvent<HTMLElement>；没有 @types/react 的工程里类型检查会失败，把该类型换成 DOM 的 KeyboardEvent 即可。 |
| `lib/plugins/api.ts` | 162 | rewrite-imports | json:package.json; third:sonner; store:direct | plugins/api.test.ts | createPluginApi：不含 React，但 import 了 sonner 的 toast、../../../package.json(DASHBOARD_VERSION)，并通过 useSectionStore/useExtensionStore 的 getState() 与 createPluginStore 工作；3 处 fetch。toast 换成 antdv 的 message/notification，package.json 路径要改。 |
| `lib/plugins/manager.ts` | 432 | rewrite-imports | env:NEXT_PUBLIC_PLUGIN_DEV_URLS; env:NODE_ENV; import:plugins/index.ts[outside](runtime); import:lib/plugins/host.ts[react](runtime); store:direct | plugins/manager.test.ts (+1) | PluginManager 单例：usePluginRegistry.getState() ×26、useExtensionStore.getState() ×1；运行时 import plugins/host.ts(React 宿主) 和 src/plugins/index.ts(BUNDLED_PLUGINS，内置的 React 插件)；读 NEXT_PUBLIC_PLUGIN_DEV_URLS 和 NODE_ENV；3 处 fetch。插件体系整体要随宿主契约一起重做。 |
| `lib/plugins/types.ts` | 268 | rewrite-imports | third:react(type) | - | 类型 import react 的 ComponentType（路由/小部件/详情块贡献点的 component 字段），换成 Vue 的 Component 类型。 |
| `lib/project-dag.ts` | 349 | rewrite-imports | import:hooks/use-task-board.ts[mixed](type) | project-dag.test.ts | 类型 import 自 hooks/use-task-board.ts（BoardTask 等），拆分后改 import 路径。 |
| `lib/replay/assemble-replay.ts` | 60 | rewrite-imports | import:hooks/use-matrix.ts[mixed](runtime); store:direct | replay/assemble-replay.test.ts | 运行时 import hooks/use-matrix.ts 的 formatMatrixEvents，是唯一一个运行时依赖 hook 文件的纯文件；use-matrix 拆分后改 import 路径。 |
| `lib/status-colors.ts` | 30 | rewrite-imports | import:hooks/use-task-board.ts[mixed](type) | - | 类型 import 自 hooks/use-task-board.ts（TaskStatus 等），拆分后改 import 路径。 |
| `lib/theme/init-script.ts` | 44 | verbatim-if-envelope-kept |  | theme/init-script.test.ts | buildThemeInitScript(storageKey) 返回一段内联 IIFE 字符串，原应用由 RSC 的 layout.tsx 注入 <head> 防首屏闪烁；它直接解析 zustand persist 的信封格式。Vben 里要放进 index.html，并与新的持久化格式保持一致。只被服务端渲染的 layout 引用，但内容是浏览器脚本。 |
| `lib/agentteams-api.ts` | 2219 | verbatim-if-store-facade | store:transitive | agentteams-api.test.ts (+1) | 控制面客户端(agentteamsApi 对象 + 全部请求/响应类型)，22 处直接 fetch，路径经 apiUrl；运行时经 conditional-fetch 间接依赖 useAgentTeamsStore/useMatrixStore 的 getState()。 |
| `lib/artifact-comment.ts` | 259 | verbatim-if-store-facade | store:transitive | artifact-comment.test.ts | 导出: ARTIFACT_COMMENT_CONTENT_KEY, COMMENT_DISPATCH_CONTENT_KEY, ArtifactCoordinate, ArtifactComment, parseArtifactComments, resolveCommentThreads, commentAnchorLabel, groupCommentsByArtifact 等共 12 项； |
| `lib/conditional-fetch.ts` | 75 | verbatim-if-store-facade | store:direct | conditional-fetch.test.ts | ETag/304 内存缓存（最多 64 条）。缓存作用域由 useAgentTeamsStore.getState()、useMatrixStore.getState()、loadClientConfig() 拼成，请求途中作用域变了就抛 ApiError(409)；只缓存 /api/agentteams/(version\|skills\|mcps) 和 /api/agentteams/workers?fields=spec，任何非 GET 请求清空缓存。 |
| `lib/configure-manager-model.ts` | 48 | verbatim-if-store-facade | store:transitive | configure-manager-model.test.ts | 导出: configureManagerModel； |
| `lib/manager-detail.ts` | 44 | verbatim-if-store-facade | store:transitive | - | 导出: fetchManagerFull, invalidateManagerDetail, __resetManagerDetailCacheForTests； |
| `lib/matrix-write.ts` | 62 | verbatim-if-store-facade | store:direct | matrix-write.test.ts | 导出: MatrixAuth, currentMatrixAuth, matrixProxyUrl, matrixProxyFetch； |
| `lib/open-chat-room.ts` | 20 | verbatim-if-store-facade | store:direct | open-chat-room.test.ts | 导出: openChatRoom； |
| `lib/release-record.ts` | 151 | verbatim-if-store-facade | store:transitive | - | 导出: RELEASE_STATE_EVENT, SPACE_STATE_EVENT, ReleaseRecord, SpaceConfigRecord, extractStateRecords, parseReleaseRecords, parseSpaceConfig, latestReleaseForTask 等共 12 项； |
| `lib/worker-detail.ts` | 40 | verbatim-if-store-facade | store:transitive | - | 导出: fetchWorkerDetail, invalidateWorkerDetail, __resetWorkerDetailCacheForTests； |
| `lib/client-auth-fetch.ts` | 274 | verbatim-or-replace | store:direct | client-auth-fetch.test.ts | installClientAuthFetch() 给 window.fetch 打补丁：同源且以字面量 /api/agentteams/ 或 /api/auth/ 开头的请求自动加 Authorization: Bearer(at_cfg.controller_token 优先，其次 Matrix accessToken) 和 x-agentteams-homeserver；/api/agentteams/ 返回 401 且经 /api/auth/session 确认会话失效后，登出并跳转 /?reason=unauthorized&from=data401（sessionStorage 键 at_auth_bounce_at 防 10s 内重复跳转）。前缀判断不含 basePath。若干 hook 直接 fetch 裸 /api/… 路径正是依赖这个补丁。与 Vben 的请求拦截器和登录跳转职责重叠，需要二选一。 |
| `lib/api-base.ts` | 86 | verbatim+env-shim | env:NEXT_PUBLIC_BASE_PATH | api-base.test.ts | apiUrl(path) = NEXT_PUBLIC_BASE_PATH + path，并强制补尾斜杠(保留 query)；requestJson 拒绝 text/html 响应并抛 ApiError/NetworkError。尾斜杠是 next.config 的 trailingSlash:true 约定，mock server 必须接受带尾斜杠的路径。服务端代码也引用本文件。 |
| `lib/human-files-api.ts` | 737 | verbatim+env-shim | env:NEXT_PUBLIC_BASE_PATH | human-files-api.test.ts | 14 处直接 fetch；除 apiUrl 外还有 4 处自己拼 NEXT_PUBLIC_BASE_PATH。 |
| `lib/preview-limit.ts` | 23 | verbatim+env-shim | env:NEXT_PUBLIC_ARTIFACT_PREVIEW_MAX_BYTES | preview-limit.test.ts | 读 NEXT_PUBLIC_ARTIFACT_PREVIEW_MAX_BYTES。 |

#### 2.1.2 可零改动复制的 pure 文件（97）

"层"是第 3 节的复制层级（L0 没有任何本地依赖）。"reach" 为 `client+server` 的文件服务端路由也在用，mock server 如果用 TS 写可以共用同一份。

| 文件 | 行 | 层 | reach | fetch | 第三方 | 测试 | 说明 |
|---|---|---|---|---|---|---|---|
| `lib/a2ui/agent-repr.ts` | 397 | L1 | client |  |  | a2ui/agent-repr.test.ts | 导出: AgentReprMessage, parseAgentRepr, AgentReprBlocks, agentReprToBlocks, tryParseAgentReprBlocks。 |
| `lib/a2ui/intervention-heuristic.ts` | 567 | L0 | client |  |  | a2ui/intervention-heuristic.test.ts | 导出: HeuristicQuestion, HeuristicIntervention, parseInterventionHeuristic, heuristicToInterventionPayload。 |
| `lib/a2ui/normalize.ts` | 220 | L2 | client |  |  | a2ui/normalize.test.ts (+3) | 导出: NormalizeInput, isAgentPlaceholderBody, normalizeToBlocks。 |
| `lib/a2ui/parser.ts` | 697 | L1 | client |  |  | a2ui/parser-agent-run.test.ts (+1) | 仅类型 import @a2ui/web_core/v0_9 的 A2uiMessage；与 a2ui/agent-repr.ts 互相引用(一侧仅类型)。 |
| `lib/a2ui/protocol.ts` | 370 | L0 | client |  |  | a2ui/protocol-intervention.test.ts (+1) | 导出: RUNTIME_BLOCK_PROTOCOL_VERSION, RUNTIME_BLOCK_PROTOCOL_LEGACY, RuntimeProtocolVersion, RuntimeToolCallStatus, RuntimeRunEndingKind, RuntimeTextBlock, RuntimeThinkingBlock, RuntimeToolCallBlock 等共 25 项。 |
| `lib/a2ui/workflow.ts` | 33 | L0 | client |  |  | - | 导出: WorkflowItem, WorkflowPayload, isWorkflowPayload。 |
| `lib/agent-health.ts` | 97 | L6 | client |  |  | - | 导出: AgentHealthScore, computeAgentHealth, healthScoreStrokeColor。 |
| `lib/agentteams-projects-api.ts` | 761 | L2 | client | 1 |  | agentteams-projects-api.test.ts | 导出: ProjectStatus, WorkflowNodeStatus, ProjectSummary, WorkflowNode, WorkflowEdge, WorkflowInterrupt, InterruptActionRequest, InterruptConfig 等共 45 项；使用 window/localStorage 等浏览器全局。 |
| `lib/api-error.ts` | 121 | L0 | client+server |  |  | api-error.test.ts | 导出: ApiError, NetworkError, isUnsupportedEndpointError, formatErrorMessage, shortErrorMessage, loadErrorMessage, describeWorkerDeleteError；浏览器与服务端共用。 |
| `lib/artifact-state.ts` | 80 | L0 | client |  |  | artifact-state.test.ts | 导出: ArtifactState, ArtifactStateInfo, artifactStateFromTask, ARTIFACT_STATE_LABELS。 |
| `lib/backend-names.ts` | 46 | L0 | client+server |  |  | - | 导出: BackendName, BACKEND_NAMES, REQUIRED_BACKENDS, EMBEDDED_DEFAULTS, BACKEND_LABELS；浏览器与服务端共用。 |
| `lib/channel-field-templates.ts` | 308 | L0 | client |  |  | - | 导出: ChannelFieldType, ChannelFieldSpec, IS_BUILTIN_KEY, inferFieldType, isSecretName, buildChannelFields, humanizeFieldName。 |
| `lib/chat-ir/profiles.ts` | 55 | L1 | client |  |  | - | 导出: RuntimeProfileRules, resolveRuntimeProfile, rulesFor。 |
| `lib/chat-ir/types.ts` | 36 | L0 | type-only |  |  | - | 纯类型文件（只被类型 import）。 |
| `lib/chat-lifecycle-notice.ts` | 47 | L0 | client |  |  | chat-lifecycle-notice.test.ts | 导出: WorkerLifecycleKind, WorkerLifecycleNotice, parseWorkerLifecycleNotice, isManagerSender。 |
| `lib/chat-workflow-live.ts` | 103 | L3 | client |  |  | - | 导出: ChatWorkflowLive, workflowLiveFromProject, isProjectMiss。 |
| `lib/client-config-store.ts` | 149 | L0 | client |  |  | client-config-store.test.ts | 不是 zustand，是 localStorage 模块（键 at_cfg）：loadClientConfig/saveClientConfig/updateClientConfig/clearClientConfig/validateClientAddress。 |
| `lib/coding-cli-presets/index.ts` | 36 | L1 | client+server |  |  | - | 运行时 import 同目录 6 个 p-*.json 预设；Vite 原生支持 JSON import，需确认 tsconfig 的 resolveJsonModule。 |
| `lib/coding-cli-presets/p-android.json` | 36 | L0 | client+server |  |  | - | 静态 JSON 预设数据，由 src/lib/coding-cli-presets/index.ts 以 import 方式加载(该 index 同时被浏览器组件 worker-coding-cli-panel.tsx 与服务端路由 coding-cli/[...rest]/route.ts 引用)。原样复制；Vite 原生支持 JSON import。 |
| `lib/coding-cli-presets/p-embedded.json` | 43 | L0 | client+server |  |  | - | 静态 JSON 预设数据，由 src/lib/coding-cli-presets/index.ts 以 import 方式加载(该 index 同时被浏览器组件 worker-coding-cli-panel.tsx 与服务端路由 coding-cli/[...rest]/route.ts 引用)。原样复制；Vite 原生支持 JSON import。 |
| `lib/coding-cli-presets/p-gencode.json` | 30 | L0 | client+server |  |  | - | 静态 JSON 预设数据，由 src/lib/coding-cli-presets/index.ts 以 import 方式加载(该 index 同时被浏览器组件 worker-coding-cli-panel.tsx 与服务端路由 coding-cli/[...rest]/route.ts 引用)。原样复制；Vite 原生支持 JSON import。 |
| `lib/coding-cli-presets/p-harmony.json` | 51 | L0 | client+server |  |  | - | 静态 JSON 预设数据，由 src/lib/coding-cli-presets/index.ts 以 import 方式加载(该 index 同时被浏览器组件 worker-coding-cli-panel.tsx 与服务端路由 coding-cli/[...rest]/route.ts 引用)。原样复制；Vite 原生支持 JSON import。 |
| `lib/coding-cli-presets/p-ios.json` | 39 | L0 | client+server |  |  | - | 静态 JSON 预设数据，由 src/lib/coding-cli-presets/index.ts 以 import 方式加载(该 index 同时被浏览器组件 worker-coding-cli-panel.tsx 与服务端路由 coding-cli/[...rest]/route.ts 引用)。原样复制；Vite 原生支持 JSON import。 |
| `lib/coding-cli-presets/p-web.json` | 36 | L0 | client+server |  |  | - | 静态 JSON 预设数据，由 src/lib/coding-cli-presets/index.ts 以 import 方式加载(该 index 同时被浏览器组件 worker-coding-cli-panel.tsx 与服务端路由 coding-cli/[...rest]/route.ts 引用)。原样复制；Vite 原生支持 JSON import。 |
| `lib/coding-cli-presets/types.ts` | 84 | L0 | client+server |  |  | - | 导出: CODING_CLI_IDS, CodingCliId, isCodingCliId, Localized, Redacted, SettingsValue, SettingsObject, CodingCliProbeItem 等共 14 项；浏览器与服务端共用。 |
| `lib/coding-runs.ts` | 45 | L6 | client |  |  | coding-runs.test.ts | 导出: parseCodingRunTime, formatCodingRunInstant, CODING_RUN_STATUS_META, formatBytes。 |
| `lib/demo-space-fixtures.ts` | 81 | L1 | client |  |  | - | 导出: DEMO_WORKFLOW_PAYLOAD, DEMO_REVIEW_PAYLOAD, DEMO_INTERVENTION_PAYLOAD。 |
| `lib/file-refs.ts` | 102 | L0 | client |  |  | file-refs.test.ts | 导出: FILE_REFS_CONTENT_KEY, FileRef, FileRefsPayload, parseFileRefs, withFileReferences, fileReferenceDisplayBody, fileReferencesFromBody。 |
| `lib/files-drop.ts` | 205 | L0 | client |  |  | - | 导出: DROP_MAX_FILES, DROP_MAX_BYTES, DropFileLike, DropEntryLike, DataTransferLike, DropSnapshot, DroppedFile, dragHasFiles 等共 11 项。 |
| `lib/files-model.ts` | 949 | L3 | client |  |  | files-model.test.ts (+1) | 导出: TOUCH, fmtBytes, fmtTs, filesErrorText, extOf, fileTypeLabel, sizeCell, maskEtag 等共 110 项；使用 window/localStorage 等浏览器全局。 |
| `lib/files-refresh.ts` | 155 | L3 | client |  |  | files-refresh.test.ts | 导出: FILES_STALE_MS, FILES_GC_MS, TRASH_STALE_MS, SEARCH_STALE_MS, VISIBLE_REFRESH_AFTER_MS, MIN_REFETCH_GAP_MS, shouldBackgroundRefresh, PrunedSelection 等共 14 项。 |
| `lib/files-search.ts` | 188 | L4 | client |  |  | files-search.test.ts | 导出: SEARCH_MIN_CHARS, SEARCH_RESULT_CAP, SEARCH_FETCH_LIMIT, SEARCH_DEBOUNCE_MS, SearchQuery, parseSearchQuery, SearchRank, RankedSearch 等共 15 项；使用 window/localStorage 等浏览器全局。 |
| `lib/files-transfer.ts` | 122 | L0 | client |  |  | files-transfer.test.ts | 导出: PRESIGN_THRESHOLD_BYTES, shouldPresign, FileEtagCache, ContentRange, parseContentRange, DownloadDecision, decideDownloadResponse, resumeHeaders 等共 10 项。 |
| `lib/format-timestamp.ts` | 36 | L0 | client |  |  | format-timestamp.test.ts | 导出: nanoToMs, formatNanoTimestamp。 |
| `lib/higress-api.ts` | 533 | L2 | client+server | 1 |  | higress-api.test.ts (+2) | 导出: FallbackConfig, LlmProvider, LlmProviderResponse, AiRouteAuthConfig, CreateLlmProviderRequest, UpdateLlmProviderRequest, AiRoute, CreateAiRouteRequest 等共 28 项；浏览器与服务端共用。 |
| `lib/human-sync.ts` | 64 | L6 | client |  |  | human-sync.test.ts | 导出: HumanSyncEmptyReason, HumanSyncView, classifyHumanSyncError, mapHumanSyncStatus, humanSyncEtagLabel。 |
| `lib/llm-tuning.ts` | 111 | L0 | client |  |  | llm-tuning.test.ts | 导出: LlmTuningGroup, LlmTuningKey, LlmTuningField, LLM_TUNING_GROUP_LABELS, LLM_TUNING_FIELDS, LlmTuningValues, LlmTuningRecord, validateLlmTuningValue 等共 12 项。 |
| `lib/loop-definition.ts` | 341 | L0 | client |  |  | loop-definition.test.ts | 导出: LoopNodeType, LoopNode, LoopEdge, LoopDefinition, LOOP_STATE_EVENT, LOOP_TEMPLATES, templateToDraft, isValidLoopDefinition 等共 13 项。 |
| `lib/manager-logs.ts` | 80 | L1 | client+server |  |  | manager-logs.test.ts | 导出: MANAGER_LOG_TAIL, MANAGER_LOG_TAIL_MAX, managerContainerName, clampLogTail, formatManagerLogLines, parseManagerLogText, ManagerLogErrorKind, classifyManagerLogError；使用 window/localStorage 等浏览器全局；浏览器与服务端共用。 |
| `lib/matrix-api.ts` | 521 | L2 | client | 17 |  | matrix-api.test.ts | Matrix 代理客户端(matrixApi)，17 处直接 fetch，路径 /api/matrix/…；与 matrix-search.ts 互相引用(一侧仅类型)。 |
| `lib/matrix-capabilities.ts` | 139 | L1 | client |  |  | - | 导出: MatrixCapabilityState, MatrixCapabilityRow, MATRIX_CAPABILITY_PRESENTATION, SearchProbe, recordSearchProbe, getSearchProbe, resetSearchProbeForTests, probeTimeText 等共 9 项。 |
| `lib/matrix-media.ts` | 48 | L2 | client |  |  | - | 导出: MxcUrlOptions, mxcToDownloadUrl。 |
| `lib/matrix-search.ts` | 197 | L2 | client+server |  |  | matrix-search.test.ts | 导出: RoomSearchHit, RoomSearchResult, buildRoomSearchFilter, searchErrorMessage, detectSearchUnsupported, parseRoomSearchResponse, buildSearchProxyPath, searchableBody 等共 10 项；浏览器与服务端共用。 |
| `lib/member-config-api.ts` | 107 | L2 | client | 1 |  | - | 导出: MemberConfigError, fetchRuntimeSurface, fetchMemberConfig, putMemberConfig, rollbackMemberConfig。 |
| `lib/member-config-errors.ts` | 97 | L3 | client |  |  | member-config-errors.test.ts | 导出: WriteErrorKind, LoadErrorKind, classifyWriteError, classifyLoadError。 |
| `lib/meta-api.ts` | 212 | L2 | client | 1 |  | meta-api.test.ts | 导出: META_MAX_BYTES, MetaApiError, MetaErrorKind, classifyMetaError, isMetaEndpointUnavailable, MetaValidationError, validateMetaJson, buildMetaHeaders 等共 14 项。 |
| `lib/model-access.ts` | 291 | L0 | client |  |  | model-access.test.ts | 导出: ModelAccessPair, ModelAccessSurfaceDraft, ModelAccessCliDraft, ModelAccessScopeDraft, ModelAccessDraft, ModelAccessCapability, ModelAccessCapabilities, MODEL_ACCESS_ROLES 等共 17 项；使用 window/localStorage 等浏览器全局。 |
| `lib/model-bindings.ts` | 289 | L6 | client+server |  |  | model-bindings.test.ts (+1) | 导出: AgentTeamsModelBinding, buildModelBindings, hasUnavailableModelAliases, listAvailableRequestModelAliases；浏览器与服务端共用。 |
| `lib/model-catalog.ts` | 157 | L7 | client |  |  | model-catalog.test.ts (+1) | 导出: BUILTIN_MODEL_ALIASES, ModelSelectionOption, ModelRouteAuthorization, describeRouteAuthorization, ModelCandidateCatalog, buildModelCandidateCatalog, modelOptionsForProvider, buildModelSelectionOptions。 |
| `lib/model-verdict.ts` | 51 | L0 | client |  |  | model-verdict.test.ts | 导出: ModelVerdict, isPathLikeModel, validateModelValue, modelVerdictText。 |
| `lib/module-updates.ts` | 187 | L1 | client |  |  | module-updates.test.ts | 导出: MillforgeArtifact, MillforgeVersion, MillforgeModuleEntry, MillforgeIndex, IndexModule, ModuleUpdateState, indexModules, compareModuleVersions 等共 14 项。 |
| `lib/nav-hash.ts` | 307 | L0 | client |  |  | nav-hash.test.ts | 导出: NavArea, ResolvedHash, RESOURCE_TABS, ResourceTabId, TEAM_AGENTS_TABS, TeamAgentsTab, isLayeredHash, hashForSection 等共 18 项；使用 window/localStorage 等浏览器全局。 |
| `lib/notification-nav.ts` | 32 | L1 | client |  |  | - | 导出: openNotificationTarget, hasNotificationTarget；使用 window/localStorage 等浏览器全局。 |
| `lib/phase-colors.ts` | 102 | L0 | client |  |  | - | 导出: WORKER_PHASE_COLORS, WORKER_PHASE_LABELS, TEAM_PHASE_LABELS, MANAGER_PHASE_LABELS, HUMAN_PHASE_LABELS, RUNTIME_LABELS, WORKER_PHASE_BADGE_CLASSES, TEAM_PHASE_BADGE_CLASSES 等共 10 项。 |
| `lib/plugins/event-bus.ts` | 42 | L0 | client |  | mitt | plugins/event-bus.test.ts | 导出: PluginEventHandler, HOST_EVENTS, PluginEventBus, pluginEventBus；第三方: mitt。 |
| `lib/plugins/loader.ts` | 78 | L1 | client | 1 |  | plugins/loader.test.ts | 用 new Function('url','return import(url)') 做运行时动态 import（绕过打包器），fetchManifestJson 带 credentials:'omit'。Vite 下可原样工作，但 CSP 若禁 unsafe-eval 会失败。 |
| `lib/plugins/manifest.ts` | 142 | L1 | client+server |  |  | plugins/manifest.test.ts | 导出: PluginManifestError, ValidateManifestOptions, validatePluginManifest, validateContributionId；浏览器与服务端共用。 |
| `lib/plugins/semver.ts` | 158 | L0 | client+server |  |  | plugins/semver.test.ts | 导出: SemVer, parseSemVer, satisfies, compareSemVer；浏览器与服务端共用。 |
| `lib/project-room-ts.ts` | 35 | L3 | client |  |  | project-room-ts.test.ts | 导出: fetchProjectRoomTs。 |
| `lib/project-time.ts` | 28 | L0 | client |  |  | project-time.test.ts | 导出: projectTs。 |
| `lib/quota-edit.ts` | 143 | L0 | client |  |  | quota-edit.test.ts | 导出: QuotaUnit, QUOTA_UNIT_BYTES, QuotaForm, QuotaLike, QuotaView, quotaInputNumber, quotaFormValid, quotaValueToBytes 等共 15 项；使用 window/localStorage 等浏览器全局。 |
| `lib/qwen-code-bridge.ts` | 364 | L6 | client |  |  | qwen-code-bridge.test.ts | 导出: BRIDGE_MODULE_KEY, BRIDGE_PLUGIN_ID, isCodingCliBridgeModule, BRIDGE_SOURCE, BRIDGE_REPO, BRIDGE_REF, BRIDGE_CHANNELS, BridgeChannel 等共 29 项。 |
| `lib/qwenpaw-loops.ts` | 222 | L2 | client | 1 |  | - | 导出: WorkerLoopModeInfo, WorkerLoopGate, WorkerLoopCustomMode, fetchWorkerLoopModes, fetchWorkerLoopCustoms, createWorkerLoopCustom, updateWorkerLoopCustom, deleteWorkerLoopCustom 等共 12 项。 |
| `lib/qwenpaw-runtime-config-model.ts` | 497 | L0 | client |  |  | qwenpaw-runtime-config-model.test.ts | 导出: Rc, EditValue, EditMap, LoopGates, DoomStageDraft, num, isPosInt, isPosNum 等共 12 项。 |
| `lib/qwenpaw-runtime-config.ts` | 122 | L2 | client | 2 |  | - | 导出: QwenpawRuntimeConfigSnapshot, fetchQwenpawRuntimeConfig, putQwenpawRuntimeConfig, STALE_CONFIG_STATUSES, isStaleConfigError, describeQwenpawLoadError, describeQwenpawWriteError。 |
| `lib/rbac-engine.ts` | 143 | L6 | client+server |  |  | rbac-engine.test.ts | 导出: Permission, RBACRule, checkPermissionByLevel, checkPermission, getAccessSummary；浏览器与服务端共用。 |
| `lib/replay/audit-ref.ts` | 57 | L0 | client+server |  |  | replay/audit-ref.test.ts | 导出: ParsedAuditRef, parseAuditRef；浏览器与服务端共用。 |
| `lib/replay/parse-replay.ts` | 74 | L3 | client |  |  | - | 导出: ExportedJsonlRecord, reconstructMatrixEvent, parseReplayJsonl。 |
| `lib/resource-name.ts` | 24 | L0 | client |  |  | resource-name.test.ts | 导出: WORKER_NAME_MIN_LENGTH, WORKER_NAME_MAX_LENGTH, workerNameError。 |
| `lib/runtime-labels.ts` | 144 | L0 | client |  |  | - | 导出: runtimeLabel, faceLabel, fieldLabel, SUB_SECTION_LABELS。 |
| `lib/runtime-options.ts` | 38 | L6 | client |  |  | runtime-options.test.ts | 导出: CREATABLE_WORKER_RUNTIMES, CREATABLE_MANAGER_RUNTIMES, COPAW_MIGRATION_HINT, isLegacyCopaw, isLegacyRuntime, creatableWorkerRuntimeValues, rejectCopawCreate。 |
| `lib/runtime-section-model.ts` | 309 | L1 | client |  |  | runtime-section-model.test.ts | 导出: PanelField, SectionId, SubSection, Section, SECTION_ORDER, CONFIG_SUB_ORDER, fieldGroup, prefixBucket 等共 19 项；使用 window/localStorage 等浏览器全局。 |
| `lib/runtime-surface-patch.ts` | 61 | L1 | client |  |  | - | 导出: getPath, setPath, SensitiveParseResult, applySensitiveObjectText。 |
| `lib/runtime-surface.ts` | 268 | L0 | client |  |  | runtime-surface.test.ts | 导出: SurfaceFieldType, SurfaceField, SurfaceFace, RuntimeSurface, ConfigState, ConfigWriteResult, resolvePath, isReadOnlyField 等共 17 项；使用 window/localStorage 等浏览器全局。 |
| `lib/sensitive-files.ts` | 46 | L0 | client+server |  |  | sensitive-files.test.ts | 导出: SENSITIVE_PATTERNS, isSensitiveFileName, isSensitiveObjectKey；浏览器与服务端共用。 |
| `lib/skill-center-types.ts` | 63 | L0 | client+server |  |  | - | 导出: SkillEntry, SkillListResponse, SkillCreateResponse, NacosConfig, NacosConfigResponse, NacosSyncResponse, SkillDetailResponse, SKILL_NAME_PATTERN 等共 13 项；浏览器与服务端共用。 |
| `lib/skill-package.ts` | 238 | L0 | client+server |  | fflate | skill-package.test.ts | 用 fflate 在浏览器里打/解 zip；服务端也引用。 |
| `lib/spawns.ts` | 158 | L3 | client |  |  | spawns.test.ts | 导出: SpawnRowModel, SPAWN_MESSAGE_FOLD_LINES, buildSpawnForest, flattenSpawnTree, countSpawnNodes, spawnDescendantCount, spawnRowName, spawnHasMoreCount 等共 10 项。 |
| `lib/speech-audio.ts` | 58 | L0 | client+server |  |  | speech-audio.test.ts | 导出: SPEECH_SAMPLE_RATE, MAX_SPEECH_SECONDS, MAX_SPEECH_BYTES, encodeSpeechWav, validateSpeechWav, decodeSpeechRecording；浏览器与服务端共用。 |
| `lib/speech-transcript.ts` | 10 | L0 | client |  | opencc-js | speech-transcript.test.ts | 动态 import opencc-js/t2cn 做繁转简。 |
| `lib/status-tokens.ts` | 45 | L0 | client |  |  | - | 导出: STATUS_TOKENS, StatusToken, statusBadgeClass, statusTextClass, statusDotClass, PHASE_STATUS_TOKEN。 |
| `lib/task-actors.ts` | 73 | L6 | client |  |  | - | 导出: managerRoomIds, teamRoomIds, workerRoomIds, ActorLookup, actorFromManager, actorFromWorker, actorFromTeam, actorAsLeader。 |
| `lib/team-analytics.ts` | 65 | L7 | client |  |  | - | 导出: TeamAnalytics, computeTeamAnalytics。 |
| `lib/theme/apply.ts` | 195 | L1 | client |  |  | theme/apply.test.ts | applyTheme(theme)：在 <html> 上切换 class dark / high-contrast / warm、写 data-theme、color-scheme、内联 CSS 变量(--radius、--spacing 及主题自带变量)、font-size/font-family；在 <body> 上切换 animate-none/slow/fast、bg-gradient/bg-mesh/bg-noise/bg-particles、glass-surfaces，并写 data-bg-type、data-surface-transparency 等属性。直接操作 document，与 Vben 自己的主题/暗色切换(也写 <html> 的 class 和 CSS 变量)会互相覆盖，需要定谁说了算。 |
| `lib/theme/config.ts` | 250 | L1 | client+server |  |  | theme/config.test.ts | 导出: ThemeConfigError, normalizeThemeDefinition, parseExportedTheme, exportTheme, slugifyThemeId；浏览器与服务端共用。 |
| `lib/theme/themes.ts` | 54 | L1 | client |  |  | theme/themes.test.ts | 导出: BUILTIN_THEMES, DEFAULT_THEME_ID, findBuiltinTheme, isBuiltinThemeId。 |
| `lib/theme/types.ts` | 225 | L0 | client+server |  |  | - | 主题类型与常量：THEME_STORAGE_KEY = 'agentteams-theme'、SYSTEM_THEME_ID = 'system'、FONT_FAMILY_STACKS(引用 --font-geist-sans / --font-geist-mono)。服务端与 RSC 也引用。 |
| `lib/tool-call-counter.ts` | 158 | L0 | client |  |  | tool-call-counter.test.ts (+1) | 不是 zustand，是 localStorage 模块（键 agentteams:toolcall-ledger:v1）：24h 窗口的工具调用计数。 |
| `lib/tracing-types.ts` | 131 | L0 | client |  |  | tracing-types.test.ts | 导出: TraceSummary, TraceObservation, TraceDetail, TraceList, TraceScope, summarizeTrace, diagnoseTrace, traceRows。 |
| `lib/utils.ts` | 42 | L0 | client |  | clsx, isomorphic-dompurify, tailwind-merge | utils.test.ts | cn() = twMerge(clsx())；escapeHtml；sanitizeHtml 用 isomorphic-dompurify 按 Matrix 白名单清洗并给 <a> 补 rel/target。Vben 自带 cn，注意别出现两份。 |
| `lib/version.ts` | 15 | L0 | client+server |  |  | - | 导出: compareSemver；浏览器与服务端共用。 |
| `lib/worker-activity.ts` | 102 | L6 | client |  |  | worker-activity.test.ts | 导出: NO_DATA, formatDurationZh, formatAgoZh, truncateCell, healthTierLabel, failureSummary, buildStatusNarrative。 |
| `lib/worker-config-apply.ts` | 103 | L2 | client | 2 |  | worker-config-apply.test.ts | 导出: ConfigAppliedState, MemberConfigState, RestartWorkerResult, fetchMemberConfig, restartRequired, pendingRestartKeys, restartWorkerForConfig, describeRestartError。 |
| `lib/worker-mcp.ts` | 219 | L0 | client+server |  |  | worker-mcp.test.ts | 导出: WorkerMcpItem, WorkerMcpResult, DeclaredMcpServer, MergedWorkerMcpRow, tildeMcpPath, redactMcpUrl, normalizeWorkerMcpItems, mergeWorkerMcpRows 等共 10 项；浏览器与服务端共用。 |
| `lib/worker-session-state-types.ts` | 13 | L0 | type-only |  |  | - | 纯类型文件（只被 worker-session-state.ts 类型 import）。 |
| `lib/worker-session-state.ts` | 166 | L1 | client |  |  | worker-session-state.test.ts | 导出: WorkerAgentStatusInfo, DONE_DECAY_MS, INACTIVE_PHASES, deriveWorkerSessionState, DONE_WINDOW_MS, TICK_MS, workerSessionState, roomWorkerState 等共 11 项；使用 window/localStorage 等浏览器全局。 |
| `lib/workspace-access.ts` | 219 | L0 | client |  |  | workspace-access.test.ts | 导出: AccessMode, WorkspaceAccessRule, WorkspaceAccess, MAX_RULES_PER_LIST, MAX_PATHS_PER_RULE, validateAccessPath, AccessIssue, validateAccess 等共 11 项；使用 window/localStorage 等浏览器全局。 |

#### 2.1.3 浏览器侧环境变量（pure / store / react / mixed 合计）

| 变量 | 读取文件 | 备注 |
|---|---|---|
| `NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL` | `lib/agentteams-store.ts` [store] | controllerUrl 的默认值。 |
| `NEXT_PUBLIC_APP_VERSION` | `hooks/use-update-check.ts` [react] | next.config.ts 的 env 块在构建时注入（package.json 的 version）。 |
| `NEXT_PUBLIC_ARTIFACT_PREVIEW_MAX_BYTES` | `lib/preview-limit.ts` [pure] | 产物预览大小上限。 |
| `NEXT_PUBLIC_BASE_PATH` | `lib/api-base.ts` [pure]、`lib/human-files-api.ts` [pure] | next.config.ts 的 basePath 同源；Vite 侧对应 base。 |
| `NEXT_PUBLIC_BUILD_ID` | `hooks/use-update-check.ts` [react] | next.config.ts 的 env 块在构建时注入（resolveBuildId()）。 |
| `NEXT_PUBLIC_BUILT_AT` | `hooks/use-update-check.ts` [react] | next.config.ts 的 env 块在构建时注入（构建时刻 ISO 字符串）。 |
| `NEXT_PUBLIC_PLUGIN_DEV_URLS` | `lib/plugins/manager.ts` [pure] | 开发期插件 manifest 地址列表。 |
| `NODE_ENV` | `hooks/use-task-board.ts` [mixed]、`lib/plugins/manager.ts` [pure] | 建议与 NEXT_PUBLIC_* 一并用 define 处理；Vite 对应用源码里 process.env.NODE_ENV 的默认处理本次没有验证。 |

建议（方案，非源码事实）：在 Vite 配置里用 `define` 把 `process.env.NEXT_PUBLIC_*` 映射到对应值，源文件与 `vi.stubEnv` 类测试都不用改。

#### 2.1.4 直接调用 fetch 的浏览器侧文件（31 个文件，92 处）

| 文件 | class | fetch 处数 | 其中裸 /api 路径（不经 apiUrl） |
|---|---|---|---|
| `lib/agentteams-api.ts` | pure | 22 |  |
| `lib/matrix-api.ts` | pure | 17 |  |
| `lib/human-files-api.ts` | pure | 14 |  |
| `hooks/use-update-check.ts` | react | 3 | 2 |
| `lib/conditional-fetch.ts` | pure | 3 |  |
| `lib/plugins/api.ts` | pure | 3 |  |
| `lib/plugins/manager.ts` | pure | 3 |  |
| `hooks/use-worker-approval.ts` | mixed | 2 | 2 |
| `lib/qwenpaw-runtime-config.ts` | pure | 2 |  |
| `lib/worker-config-apply.ts` | pure | 2 |  |
| `hooks/use-agentteams-models.ts` | react | 1 | 1 |
| `hooks/use-audit-events.ts` | react | 1 | 1 |
| `hooks/use-dashboard-runtime.ts` | react | 1 |  |
| `hooks/use-deployment-mode.ts` | react | 1 |  |
| `hooks/use-gateway-route-catalog.ts` | react | 1 | 1 |
| `hooks/use-higress-console-access.ts` | react | 1 |  |
| `hooks/use-latest-versions.ts` | react | 1 |  |
| `hooks/use-mcp-catalog.ts` | mixed | 1 | 1 |
| `hooks/use-task-board.ts` | mixed | 1 |  |
| `lib/agentteams-projects-api.ts` | pure | 1 |  |
| `lib/agentteams-store.ts` | store | 1 |  |
| `lib/api-base.ts` | pure | 1 |  |
| `lib/capability-probe.ts` | store | 1 |  |
| `lib/configure-manager-model.ts` | pure | 1 |  |
| `lib/higress-api.ts` | pure | 1 |  |
| `lib/hitl-audit.ts` | pure | 1 | 1 |
| `lib/matrix-write.ts` | pure | 1 |  |
| `lib/member-config-api.ts` | pure | 1 |  |
| `lib/meta-api.ts` | pure | 1 |  |
| `lib/plugins/loader.ts` | pure | 1 |  |
| `lib/qwenpaw-loops.ts` | pure | 1 |  |

裸 `/api/...` 共 9 处：`lib/hitl-audit.ts:22`、`hooks/use-agentteams-models.ts:90`、`hooks/use-update-check.ts:177/197`、`hooks/use-audit-events.ts:64`、`hooks/use-gateway-route-catalog.ts:51`、`hooks/use-mcp-catalog.ts:51`、`hooks/use-worker-approval.ts:82/151`。它们不带 basePath、不补尾斜杠；`client-auth-fetch.ts` 的补丁用 `isDataPlaneUrl(url)` 判断是否注入 `Authorization: Bearer` 与 `x-agentteams-homeserver` 头，条件是同源且 URL 以字面量 `/api/agentteams/` 或 `/api/auth/` 开头；`/api/agentteams/` 返回 401 且会话确认失效时清凭证并 `window.location.replace('/?reason=unauthorized&from=data401')`。按这段代码的字面逻辑，`NEXT_PUBLIC_BASE_PATH` 非空时 `apiUrl()` 产出的 `${base}/api/agentteams/...` 不满足这个前缀判断（只读代码得出，没有实际运行验证）。上面 9 处裸 fetch 中 `/api/self-update`、`/api/dashboard-build` 两处不在这个前缀范围内。

#### 2.1.5 浏览器存储键

| 键 | 存储 | 写入方 | 格式 |
|---|---|---|---|
| `agentteams-store` | localStorage | `lib/agentteams-store.ts` [store] | zustand persist 信封，version 4，带 migrate；持久化 controllerUrl、autoReconnect、reconnectInterval、lastConnectedAt、taskBoardVisible、classicNavigation |
| `agentteams-audit` | localStorage | `lib/audit-store.ts` [store] | zustand persist，version 1；events 前 200 条 |
| `matrix-store` | localStorage | `lib/matrix-store.ts` [store] | zustand persist；homeserver、accessToken、userId、deviceId、isLoggedIn、syncToken |
| `agentteams-notifications` | localStorage | `lib/notification-store.ts` [store] | zustand persist，version 1；notifications 前 20 条 |
| `agentteams-hitl-inbox` | localStorage | `lib/hitl-inbox.ts` [store] | zustand persist，version 1；confirmations、resolutions |
| `agentteams-plugins` | localStorage | `lib/plugins/registry.ts` [store] | zustand persist；installedUrls、disabledIds |
| `agentteams-plugin-state:${pluginId}` | localStorage | `lib/plugins/sandbox.ts` [store] | zustand/vanilla persist，每个插件一个键 |
| `agentteams-theme` | localStorage | `lib/theme/theme-store.ts` [store]；`lib/theme/init-script.ts` 读 | zustand persist；themeId、customThemes；自定义 merge 把旧值 scheduled 映射为默认主题 |
| `at_cfg` | localStorage | `lib/client-config-store.ts` [pure] | 自管 JSON（CLIENT_CONFIG_KEY） |
| `agentteams:toolcall-ledger:v1` | localStorage | `lib/tool-call-counter.ts` [pure] | 自管 JSON：events、perWorker、structuredKeys |
| `agentteams:intervention-timeout-ms` | localStorage | `lib/intervention-timeout.ts` [mixed] | 数字字符串，默认 30 分钟 |
| `agentteams_reduced_motion` | localStorage | `lib/motion.ts` [mixed，无生产引用] |  |
| `agentteams:workers-view-mode` | localStorage | `lib/use-view-mode.ts` [react] 的调用方传入 | 'card' / 'table' / 'compact' |
| `at_auth_bounce_at` | sessionStorage | `lib/client-auth-fetch.ts` [pure] | 时间戳，10 秒内防重复跳转 |

`lib/files-model.ts` 还导出了两个键名常量 `FILE_SORT_STORAGE_KEY = 'dashboard.filesSort'`、`FILES_VIEW_STORAGE_KEY = 'dashboard.filesView'`，读写发生在组件里（经 `usePersistentState`），不在 lib 内。

### 2.2 store（13）

全部用 zustand 5（`create`；`plugins/sandbox.ts` 用 `zustand/vanilla` 的 `createStore`）。另有 3 个 store（`useTypingStore`、`useReceiptStore`、`useRoomMetaStore`）定义在 mixed 文件 `hooks/use-matrix.ts` 里，见 2.4。

| 文件 | store | state 字段 / action 数 | persist（键 / version） | 组件外命令式调用（非测试） | 测试中的命令式调用 | 组件内 hook 调用 | 测试 |
|---|---|---|---|---|---|---|---|
| `lib/agentteams-store.ts` | `useAgentTeamsStore` | 14 / 11 | `agentteams-store` / v4 | getState×12 + subscribe×1 / 7 文件 | 39 处 / 14 文件 | 42 处 / 27 文件 | agentteams-store.test.ts (+1) |
| `lib/audit-store.ts` | `useAuditStore` | 1 / 2 | `agentteams-audit` / v1 | getState×1 / 1 文件（本文件 auditMutation） | 0 | 0 | - |
| `lib/capability-probe.ts` | `useCapabilityStore` | 4 / 2 | 无 | getState×1 / 1 文件 | 10 处 / 1 文件 | 2 处 / 1 文件 | capability-probe.test.ts |
| `lib/hitl-inbox.ts` | `useHitlInboxStore` | 4 / 11 | `agentteams-hitl-inbox` / v1 | getState×18 + setState×2 / 13 文件 | 101 处 / 19 文件 | 11 处 / 9 文件 | hitl-inbox.test.ts (+1) |
| `lib/matrix-invite-store.ts` | `useInviteStore` | 2 / 6 | 无 | getState×4 / 2 文件 | 4 处 / 2 文件 | 6 处 / 5 文件 | - |
| `lib/matrix-store.ts` | `useMatrixStore` | 10 / 7 | `matrix-store` | getState×7 / 4 文件 | 39 处 / 9 文件 | 34 处 / 25 文件 | worker-list-compat.test.ts |
| `lib/notification-store.ts` | `useNotificationStore` | 1 / 5 | `agentteams-notifications` / v1 | getState×1 / 1 文件 | 4 处 / 1 文件 | 6 处 / 6 文件 | - |
| `lib/plugins/extension-store.ts` | `useExtensionStore` | 5 / 4 | 无 | getState×3 / 2 文件 | 90 处 / 14 文件 | 8 处 / 2 文件 | plugins/extension-store.test.ts |
| `lib/plugins/registry.ts` | `usePluginRegistry` | 4 / 7 | `agentteams-plugins` | getState×27 / 2 文件 | 48 处 / 4 文件 | 8 处 / 6 文件 | plugins/registry.test.ts |
| `lib/plugins/sandbox.ts` | `createPluginStore(pluginId, initialState)` | 动态 / 动态 | `agentteams-plugin-state:${pluginId}` | 工厂函数，返回 zustand/vanilla store 给插件 | - | - | plugins/sandbox.test.ts |
| `lib/section-store.ts` | `useSectionStore` | 1 / 1 | 无 | getState×19 / 13 文件 | 27 处 / 11 文件 | 5 处 / 5 文件 | - |
| `lib/task-store.ts` | `useTaskStore` | 1 / 2 | 无 | getState×1 / 1 文件 | 29 处 / 5 文件 | 7 处 / 6 文件 | task-store.test.ts |
| `lib/theme/theme-store.ts` | `useThemeStore` | 6 / 5 | `agentteams-theme` | 0 | 49 处 / 3 文件 | 12 处 / 2 文件 | theme/theme-store.test.ts |

逐个说明：

- `lib/agentteams-store.ts`（280 行）：连接/会话全局 store。state: controllerUrl, isConnected, connectionError, isChecking, settingsOpen, autoReconnect, reconnectInterval(15000), lastConnectedAt, connectionLatency, connectionHistory, taskBoardVisible, classicNavigation, userLevel(3), sessionUser。checkConnection 走 apiUrl(/api/agentteams/healthz/[?controllerUrl=]) 期望文本 ok。模块顶层有副作用：浏览器环境下 import 即 useAgentTeamsStore.subscribe(...) + startAutoReconnect() 定时器，Pinia 版需挪到显式 init。读 NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL。
- `lib/audit-store.ts`（86 行）：events 列表上限 500；另导出纯函数 auditMutation()（内部 getState），被 hooks/use-agentteams-mutations.ts 调用。
- `lib/capability-probe.ts`（72 行）：probeLoops 请求 apiUrl(/api/agentteams/loops/status)，404/405 判定能力缺失。无持久化。
- `lib/hitl-inbox.ts`（409 行）：人工介入收件箱。除 store 外导出大量纯函数（selectPendingTally、ingestHitlTimelineEvents 等，后者内部 getState/setState）。测试对 getState/setState 的依赖是全仓最重的。
- `lib/matrix-invite-store.ts`（68 行）：Matrix 邀请列表；由 hooks/use-global-matrix-sync.ts 在 /sync 循环里命令式写入。
- `lib/matrix-store.ts`（125 行）：Matrix 登录态。state: homeserver, accessToken, userId, deviceId, isLoggedIn, isLoggingIn, loginError, syncToken, isSyncing, syncGeneration。client-auth-fetch / conditional-fetch / matrix-write 以 getState() 读取令牌，logout() 递增 syncGeneration 使在途 /sync 失效。accessToken 明文持久化到 localStorage，与 Vben 的 accessStore 需要定一个主次。
- `lib/notification-store.ts`（86 行）：内存上限 50 条；id 用 uuid v4。
- `lib/plugins/extension-store.ts`（151 行）：5 个贡献点列表 + 4 个 action。文件后半段是 React useMemo 选择器 hook（usePluginMenuItems/Routes/Widgets/DetailBlocks/ToolbarButtons），需改写为 Pinia getter 或 computed；纯导出 EXTENSION_POINT_TO_LIST、sortContributions 可保留。
- `lib/plugins/registry.ts`（126 行）：插件注册表；几乎全由 plugins/manager.ts 以 getState() 命令式驱动。
- `lib/plugins/sandbox.ts`（44 行）：createPluginStore(pluginId, initialState)：每次调用用 zustand/vanilla 的 createStore + persist 新建一个隔离 store，只向插件暴露 getState / setState / subscribe；另导出 pluginStorageKey、purgePluginState。zustand/vanilla 不依赖 React，如果愿意保留 zustand 这一个依赖，本文件可以原样用；否则按同样三方法接口重写。
- `lib/section-store.ts`（22 行）：activeSection(默认 overview) + setActiveSection。原应用的"路由"就是这个字段，命令式调用点多于 hook 调用点；在 Vben 里需决定是映射到 vue-router 还是保留为 store。
- `lib/task-store.ts`（111 行）：tasks + upsertTask/clearTasks。同文件还有与 store 无关的模块级去重集合 markEventSeen()（上限 500）和纯选择器 selectTaskList/selectTasksBySender/selectTasksByRooms，可原样保留。
- `lib/theme/theme-store.ts`（130 行）：state: themeId, customThemes, enterpriseThemes, enterpriseDefaultTheme, enterpriseLocked, enterpriseLoaded。纯导出 selectAvailableThemes、resolveTheme 可保留。持久化信封 {"state":{...},"version":N} 被 theme/init-script.ts 的首屏内联脚本直接解析，换 Pinia 持久化插件后格式必须兼容或同步改脚本。

**组件外使用 store 是普遍现象**：按 `useXxxStore.getState(/setState(/subscribe(`（含 `usePluginRegistry`）对整个 `src` 做 grep：非测试代码 110 处、35 个文件（getState 107、setState 2、subscribe 1；按 store 分：usePluginRegistry 27、useHitlInboxStore 20、useSectionStore 19、useAgentTeamsStore 13、useRoomMetaStore 10、useMatrixStore 7、useInviteStore 4、useExtensionStore 3、useTypingStore 2、useReceiptStore 2、useTaskStore 1、useCapabilityStore 1、useAuditStore 1），测试代码 480 处、57 个文件。建议（方案，非源码事实）：Pinia 版每个 store 额外导出一个与 zustand 同形的门面 `{ getState(), setState(partial), subscribe(listener) }`，这样 13 个 pure 文件和 8 个测试可以不改；否则这些调用点要逐个改成 `useXxxStore()` 并在测试里 `setActivePinia`。

### 2.3 react（45 = lib 7 + hooks 38）

hooks 的 38 个文件按性质分：useMemo 派生（无 effect） 3，薄封装：TanStack Query 24，薄封装 + 多步编排 1，有实质 effect 逻辑 9，有实质 effect 逻辑（重） 1。全局 Query 默认值在 `lib/query-provider.tsx`：`staleTime: 10000`、`retry: 1`、`refetchOnWindowFocus: false`。

#### 2.3.1 lib 下的 react 文件（7）

| 文件 | 行 | 性质 | 测试 | 说明 |
|---|---|---|---|---|
| `lib/a2ui/catalog.tsx` | 350 | React 组件集合 | - | 用 @a2ui/react/v0_9 的 createComponentImplementation 把 6 个 React 组件注册成目录 agentteams-chat(v0.9)：ThinkingBlock、ToolCallBlock、StreamingText、MarkdownBlock、CollapsibleBlock、StatusBadge，并并入 basicCatalog 的 18 个基础组件。prop schema 用 zod 写（zod 不在 package.json 的 dependencies 里，是 @a2ui 的传递依赖）。MarkdownBlock 用 react-markdown + remark-gfm + rehype-highlight。schema 部分可保留，组件实现需按 Vue 重写。 |
| `lib/plugins/host.ts` | 53 | 插件宿主 ABI | plugins/host.test.ts | installPluginHost() 把 { version, pluginApiVersion: 1, React, ReactDOM, events } 挂到 window.__AGENTTEAMS_DASHBOARD_HOST__ 供 URL 插件共用宿主的 React 实例，插件 ABI 与 React 绑定。Vue 版需要重新定义宿主契约，现有 React 插件不能直接加载。 |
| `lib/query-provider.tsx` | 24 | Provider | - | QueryClient 默认项：staleTime 10000、retry 1、refetchOnWindowFocus false。在 Vue 侧对应 VueQueryPlugin 的 queryClientConfig，三个值照抄即可。 |
| `lib/search-context.tsx` | 32 | Context | - | React Context，只有 { searchQuery, setSearchQuery }；改成 provide/inject 或一个小 Pinia store。 |
| `lib/use-copy-to-clipboard.ts` | 72 | 有实质 effect 逻辑 | use-copy-to-clipboard.test.ts | useCopyToClipboard({ resetMs = 2000, onCopy }) 返回复制状态；模块内私有函数 writeClipboardText 先试 navigator.clipboard，非安全上下文（内网 http）回退 textarea + document.execCommand。回退逻辑与框架无关，可原样保留。 |
| `lib/use-persistent-state.ts` | 80 | 有实质 effect 逻辑 | use-persistent-state.test.tsx | useState + localStorage(JSON) 且带 validate 守卫；挂载后才恢复，挂载前的 set 优先。Vue 侧可用 VueUse 的 useStorage 加校验实现同等语义。 |
| `lib/use-view-mode.ts` | 57 | 有实质 effect 逻辑 | use-view-mode.test.ts | ViewMode = 'card' \| 'table' \| 'compact'，可选 localStorage 键。 |

#### 2.3.2 薄封装 hook（TanStack Query 直通，25）

说明列写明 query key、调用的接口、refetchInterval、enabled 条件、mutation 及其失效的 key。

| 文件 | 行 | fetch | 用到的 store | 测试 | 说明 |
|---|---|---|---|---|---|
| `hooks/use-agentteams-cluster-status.ts` | 17 |  |  | - | useClusterStatus：[agentteams-cluster-status] → agentteamsApi.getStatus()，refetchInterval 15000，retry 1。 |
| `hooks/use-agentteams-consumers.ts` | 30 |  |  | - | useConsumers：[agentteams-consumers]，refetchInterval 30000；后端不支持列表接口时（isUnsupportedEndpointError，注释写的是 405）不重试并把结果改写成空数组 + listUnsupported=true，其余错误重试 1 次；placeholderData 保留上一份数据。 |
| `hooks/use-agentteams-humans.ts` | 18 |  | useAgentTeamsStore | use-admin-resource-queries.test.tsx | useHumans：[agentteams-humans] → agentteamsApi.listHumans()，15000，retry 1，enabled = userLevel >= 3（读 useAgentTeamsStore）。 |
| `hooks/use-agentteams-infrastructure.ts` | 15 |  |  | - | useInfrastructure：[agentteams-infrastructure] → agentteamsApi.getInfrastructure()，30000，retry 1。 |
| `hooks/use-agentteams-logs.ts` | 19 |  |  | - | 【无生产引用，可不搬】useLogs：[agentteams-logs, component, options]，enabled=!!component，refetchInterval 5000，retry 1。全仓没有任何文件引用它，可以不搬。 |
| `hooks/use-agentteams-managers.ts` | 18 |  | useAgentTeamsStore | use-admin-resource-queries.test.tsx | useManagers：[agentteams-managers] → agentteamsApi.listManagers()，15000，retry 1，enabled = userLevel >= 3（读 useAgentTeamsStore）。 |
| `hooks/use-agentteams-mcps.ts` | 66 |  |  | - | useMcpServers [agentteams-mcps]、useMcpServer [agentteams-mcp, name] enabled=!!name；create/update/delete 失效 [agentteams-mcps]；useTestMcpServer 不失效。 |
| `hooks/use-agentteams-models.ts` | 145 | 1 |  | - | useModels [agentteams-models] 30000；useAiRoutes [agentteams-ai-routes] 30000；useSglangModels [agentteams-sglang-models] → fetch(/api/agentteams/sglang-models)（未经 apiUrl）60000，非 2xx 返回 {enabled:true, models:[]}；provider 的增删改失效 models + ai-routes + [agentteams-model-bindings]，route 的增删改失效 ai-routes + model-bindings。三个查询都带 enabled 参数和 retry 1。 |
| `hooks/use-agentteams-status.ts` | 18 |  | useAgentTeamsStore | - | useAgentTeamsStatus：[agentteams-health] → agentteamsApi.checkHealth(useAgentTeamsStore.getState().controllerUrl)，15000，retry 1。 |
| `hooks/use-agentteams-storage.ts` | 147 |  |  | - | useBuckets [agentteams-buckets]；useObjects [agentteams-objects, bucket, prefix] enabled=!!bucket；useWorkerFiles [agentteams-worker-files, workerName, prefix ?? ""]；useTeamFiles [agentteams-team-files, teamName, prefix ?? ""]；useBucketStats [agentteams-bucket-stats, bucket] 30000。mutation 失效：上传 team/worker 文件 → 对应 files 键；delete/upload object → [agentteams-objects, bucket]；create/delete bucket → [agentteams-buckets]；bulk delete → objects + bucket-stats；useDownloadObjectUrl 只是把同步取 URL 包成 mutation。 |
| `hooks/use-agentteams-teams.ts` | 15 |  |  | - | useTeams：[agentteams-teams] → agentteamsApi.listTeams()，15000，retry 1。 |
| `hooks/use-agentteams-version.ts` | 15 |  |  | - | useVersion：[agentteams-version] → agentteamsApi.getVersion()，300000，retry 1。 |
| `hooks/use-agentteams-worker-skills.ts` | 142 |  |  | use-agentteams-worker-skills.test.tsx | useWorkerSkills：[agentteams-worker-skills, workerName, runtime ?? unknown]，enabled=!!workerName，retry 1。useUploadWorkerSkill 的 mutationFn 是三步编排：uploadWorkerSkill(restart:false) → 重新 getWorker 后把技能名并进 spec.skills（updateWorker）→ 前两步都成功才 restartWorker（可用 reloadAfterSpec=false 关掉）；完成后失效 [agentteams-worker-skills, workerName] + [agentteams-workers]。 |
| `hooks/use-agentteams-workers.ts` | 15 |  |  | - | useWorkers：[agentteams-workers] → agentteamsApi.listWorkerSummaries()，15000，retry 1。 |
| `hooks/use-assistant-task-feed.ts` | 32 |  |  | - | useProjects + useQueries：每项目 [agentteams-project-workflow, team_id ?? any, project_id]，未完成时 15000 轮询、完成后停止，staleTime 15000；refresh() 失效 [agentteams-project-workflow]。类型 RoomInfo 从 components/…/chat/room-info.ts 引入。 |
| `hooks/use-audit-events.ts` | 88 | 1 |  | - | useAuditEvents(query, {enabled, refetchInterval})：[audit-events, query] → fetch(/api/agentteams/audit?…)（未经 apiUrl），403 不抛错而是放进返回值；refetchInterval 默认 15000，staleTime 10000，enabled 默认 true。 |
| `hooks/use-chat-room-access.ts` | 20 |  | useMatrixStore | use-chat-room-access.test.tsx | useChatRoomAccess：[chat-room-access, homeserver, userId, syncGeneration] → matrixApi.getJoinedRooms，enabled = isLoggedIn && homeserver && accessToken && userId，staleTime 15000，refetchInterval 15000，retry 1；返回 state（disconnected / error / joined / checking）。类型 RoomInfo 从 components/dashboard/sections/chat/room-info.ts 引入。 |
| `hooks/use-coding-runs.ts` | 14 |  |  | - | useCodingRuns：[agentteams-coding-runs] → agentteamsApi.listCodingRuns()，30000，retry 1。 |
| `hooks/use-dashboard-runtime.ts` | 24 | 1 |  | - | 【无生产引用，可不搬】useDashboardRuntime：[dashboard-runtime] → fetch(apiUrl(/api/dashboard/runtime))，60000，retry 1。全仓没有任何文件引用它，可以不搬。 |
| `hooks/use-deployment-mode.ts` | 57 | 1 |  | - | useDeploymentMode：组合 useVersion + useClusterStatus，再查 [agentteams-mode] → fetch(apiUrl(/api/agentteams/mode))（refetchInterval false，retry 1）。优先级：source=env 的模式 > Controller 的 kubeMode > 文件系统兜底。类型 DeploymentMode 从 components/dashboard/nav-items.ts 引入。 |
| `hooks/use-higress-console-access.ts` | 29 | 1 |  | - | useHigressConsoleAccess：[higress-console-session] → fetch(apiUrl(/api/auth/session), credentials same-origin)，30000，retry false。 |
| `hooks/use-latest-versions.ts` | 34 | 1 |  | - | useLatestVersions：[dashboard-latest-versions] → fetch(apiUrl(/api/dashboard/latest-versions))，refetchInterval 3600000，staleTime 1800000，retry 1。 |
| `hooks/use-nacos-config.ts` | 33 |  |  | - | useNacosConfig [agentteams-nacos-config]；useUpdateNacosConfig 失效该键；useNacosSync 失效该键 + [agentteams-skills]。 |
| `hooks/use-project-room-ts.ts` | 49 |  | useMatrixStore | - | useProjectRoomTimestamps：useQueries，[project-room-ts, roomId]，enabled 取决于 Matrix 登录态，staleTime 60000，retry 0。 |
| `hooks/use-skill-center.ts` | 62 |  |  | - | useSkills [agentteams-skills, queryString]；useSkill [agentteams-skill, name] enabled=!!name；create/update/delete 失效 [agentteams-skills]。 |

#### 2.3.3 有实质逻辑的 hook（13）

| 文件 | 行 | 性质 | fetch | 用到的 store | 测试 | 说明 |
|---|---|---|---|---|---|---|
| `hooks/use-agent-health.ts` | 18 | useMemo 派生（无 effect） |  |  | - | useMemo 包一层 computeAgentHealth(worker)；改成 computed 即可。 |
| `hooks/use-counter.ts` | 39 | 有实质 effect 逻辑 |  |  | - | requestAnimationFrame 数字滚动动画(三次缓出)，useState + useRef。 |
| `hooks/use-gateway-route-catalog.ts` | 89 | 有实质 effect 逻辑 | 1 |  | - | useState/useEffect 挂载时拉一次 fetch(/api/agentteams/gateway/ai-routes)（未经 apiUrl），不走 react-query；404 → off（隐藏面板），403 → noAccess（显示提示）。 |
| `hooks/use-global-matrix-sync.ts` | 475 | 有实质 effect 逻辑（重） |  | useHitlInboxStore, useInviteStore, useMatrixStore, useReceiptStore, useRoomMetaStore, useTaskStore, useTypingStore | use-global-matrix-sync.test.tsx | 全局唯一的 Matrix /sync 长轮询循环，整个放在一个 useEffect 里(依赖 homeserver/accessToken/isLoggedIn/userId/queryClient)：25s 长轮询、1s→5s 退避、M_UNKNOWN 时去掉 filter 重试、用 syncGeneration 防旧循环；首次加载补 10 个房间×30 条历史并以并发 6 探测房间名；把 typing/回执/房间元数据/工作流任务/HITL/邀请分别写进各 store；时间线合并进 [matrix-messages, roomId] 缓存或暂存到 sync buffer；失效 [matrix-state]、[matrix-thread]、[chat-room-access]、[agentteams-teams]、[agentteams-workers]、[agentteams-humans]。运行时 import 了组件目录下的 components/dashboard/sections/chat/room-builders.ts(extractMessagePreview)。这是移植里逻辑最重的一个 hook。 |
| `hooks/use-model-selection.ts` | 73 | useMemo 派生（无 effect） |  |  | use-model-selection.test.tsx | 组合 useModels/useAiRoutes/useSglangModels 三个查询，用 useMemo 派生可选模型列表；无自有请求。 |
| `hooks/use-nacos-events.ts` | 59 | 有实质 effect 逻辑 |  |  | use-nacos-events.test.ts | 【无生产引用，可不搬】useNacosEvents：EventSource('/api/agentteams/skills/nacos/events') 订阅 Nacos 同步事件。应用内没有引用，只有测试引用；它 import 的 SyncEvent 来自服务端文件 lib/nacos-sync-engine.ts。可以不搬。 |
| `hooks/use-now-tick.ts` | 27 | 有实质 effect 逻辑 |  |  | - | 定时返回 Date.now()（默认 30s），页面重新可见时立即补一拍。 |
| `hooks/use-pending-tally.ts` | 28 | useMemo 派生（无 effect） |  | useHitlInboxStore, useInviteStore, useRoomMetaStore | - | 从 useHitlInboxStore、useInviteStore、useRoomMetaStore 取值后 useMemo 调纯函数 selectPendingTally；改成 computed 即可。 |
| `hooks/use-phase-watcher.ts` | 123 | 有实质 effect 逻辑 |  | useNotificationStore | - | 读取 useWorkers/useTeams/useManagers 数据并用 useRef 保存上一轮；首次 effect 运行被 initializedRef 跳过，之后对 worker 与 team 的变化调用 useNotificationStore 的 addNotification(origin: system, actionUrl: resourceHash(workers\|teams))；managers 只存 ref，所读代码中没有 manager 通知。 |
| `hooks/use-plugin-system.ts` | 16 | 有实质 effect 逻辑 |  |  | - | 挂载时调用一次 pluginManager.init()。 |
| `hooks/use-status-colors.ts` | 61 | 有实质 effect 逻辑 |  |  | - | 用 MutationObserver 监听主题切换，读取 CSS 变量 --status-{running,waiting,blocked,done,failed,info} 的计算值供图表使用。 |
| `hooks/use-update-check.ts` | 228 | 有实质 effect 逻辑 | 3 |  | use-update-check.test.ts | 自更新状态机（idle / checking / error / uptodate / update-available / upstream-available / updating），不走 react-query。check() 并行请求 /api/dashboard-build 和 GitHub releases/latest（各 10s 超时）；updateContainer() POST /api/self-update 后每 2s 轮询 /api/dashboard-build 的 version，最长 5 分钟，变了就带 ?_b=时间戳 整页刷新。三处同源请求都是裸路径，未经 apiUrl。读 NEXT_PUBLIC_BUILD_ID / BUILT_AT / APP_VERSION。re-export compareSemver。 |
| `hooks/use-worker-session-state.ts` | 169 | 有实质 effect 逻辑 |  | useRoomMetaStore, useTypingStore | use-worker-session-state.test.tsx | 模块级共享时钟（订阅者计数的 setInterval，周期 TICK_MS）经 useSyncExternalStore 暴露为 useSessionTick；useWorkerAgentStatusMap 从 useWorkers 派生；useWorkerSessionState / useRoomSessionState / useRoomRunningState / useChatRoomSessionState 是对 useTypingStore、useRoomMetaStore 的选择器 + 纯函数 workerSessionState / roomWorkerState。 |

无生产引用的 hook：`hooks/use-agentteams-logs.ts`、`hooks/use-dashboard-runtime.ts`（全仓无引用），`hooks/use-nacos-events.ts`（只有自己的测试引用，且 import 了服务端文件 `lib/nacos-sync-engine.ts` 的 `SyncEvent` 接口）。

### 2.4 mixed（10）

| 文件 | 行 | fetch | 用到的 store | 测试 | 拆分说明 |
|---|---|---|---|---|---|
| `hooks/use-agentteams-mutations.ts` | 429 |  | useNotificationStore | use-agentteams-mutations.test.ts | 18 个 useMutation 包装（worker 6、team 3、human 3、manager 3、consumer 3）+ 1 个纯函数 maskApiKey（只有测试引用）。每个 mutation 除失效查询外还弹 sonner toast、往 useNotificationStore 追加通知（带 resourceHash 跳转链接）；worker 的 create/delete/wake/sleep、team 与 manager 的 create/delete 另调 auditMutation 记审计。失效键：worker 类 → [agentteams-workers] + [agentteams-cluster-status]（update 另加 [agentteams-worker-detail, name]）；useWakeWorker / useSleepWorker 有乐观更新（onMutate 取消查询、把该 worker 的 phase 置 Pending，出错回滚）；team → [agentteams-teams]（create/delete 另加 cluster-status），useDeleteTeam 先 setQueryData 过滤再失效；human → [agentteams-humans]（create/delete 另加 cluster-status）；manager → [agentteams-managers]（create/delete 另加 cluster-status）；consumer → [agentteams-consumers]。 |
| `hooks/use-matrix.ts` | 1173 |  | useMatrixStore | use-matrix.test.ts | 四种东西混在一个文件里。(a) 3 个未持久化的 zustand store：useTypingStore(typingUsers, expiryMap；15s 过期)、useReceiptStore(receipts)、useRoomMetaStore(meta, activeRoomId；30s 未读宽限 UNREAD_GRACE_MS)；非测试命令式调用 useRoomMetaStore.getState×10/7 文件、useTypingStore×2/2 文件、useReceiptStore×2/1 文件。(b) react-query hook：useMatrixRoomSearch [matrix-room-search, roomId, term]（limit 100，staleTime 30000）；useMatrixMessageSearch [matrix-message-search, term]（limit 20，staleTime 30000）；useMatrixRoomMessages 是 useInfiniteQuery [matrix-messages, roomId]（dir=b、limit=50、getNextPageParam=lastPage.end，首页回放 consumeBufferedEvents，staleTime 5000）；useMatrixRoomMembers [matrix-members, roomId] staleTime 30000；useMatrixRoomState [matrix-state, roomId] 60000；useMatrixThreadMessages [matrix-thread, roomId, threadId] limit 50、5000；useMatrixReadMarker [matrix-read-marker, roomId] 30000。这些查询的 enabled 都是 isLoggedIn && roomId && homeserver && accessToken（read-marker 另加 userId），没有 refetchInterval，刷新靠 /sync 循环写缓存。mutation：useMatrixSendMessage（失效 [matrix-messages, roomId]，线程回复时另失效 [matrix-thread, roomId, 根事件]）、useMatrixSetReadMarker（失效 [matrix-read-marker, roomId]）、useMatrixSendReadReceipt、useMatrixEditMessage / useMatrixRedactMessage（失效 [matrix-messages, roomId] + [matrix-thread, roomId]）、useMatrixUploadMedia、useMatrixLogin。(c) effect hook：useTypingNotification（空闲/节流定时器 + ref）、useMatrixTypingUsers（每 5s 清过期）、useRoomMeta、useMatrixReadReceipts。(d) 纯导出：类型 DisplayMessage / RoomMember / RoomMeta / ReadReceiptEntry，函数 formatMatrixEvent、formatMatrixEvents、mergeAnswerFragments、isMatrixAgentStatus、isMessageReadByOthers、mergeRawEventsInto、mergeTimelineEvents(queryClient, …)（最后一个直接写 query 缓存）。lib/chat-ir/assemble.ts（类型）、lib/replay/assemble-replay.ts（运行时）和 2 个 lib 测试从这里取 (d)。拆法：(d) 搬成纯模块，(a) 改 3 个 Pinia store，(b)(c) 改 composable。 |
| `hooks/use-mcp-catalog.ts` | 94 | 1 |  | - | useMcpCatalog 用 useState/useEffect 挂载时拉一次 fetch(/api/agentteams/mcp-catalog)（未经 apiUrl），不走 react-query；404 → off。纯函数 trustedCatalogServerNames 被组件引用，可单独抽出。 |
| `hooks/use-projects.ts` | 384 |  |  | use-projects.test.ts | 纯函数 workflowToBoard（及其私有辅助）与 react-query hook 同文件；use-projects.test.ts 在 node 环境只测纯函数。hook：useProjects(enabled=true) [agentteams-projects] 15000、retry 1；useProjectWorkflow [agentteams-project-workflow, teamId ?? any, projectId ?? none]，enabled=!!projectId，15000，retry 1；usePauseProject / useResumeProject / useReplanProject / useCancelProjectTask 先 setQueryData 写回详情，再失效该 workflow 键与 [agentteams-projects]；useApiTaskBoard = useProjects + useQueries（取前 20 个项目，每个一条 workflow 查询，staleTime 15000，retry 1）。拆法：workflowToBoard 搬成纯模块，其余改 composable。 |
| `hooks/use-task-board.ts` | 217 | 1 | useTaskStore | - | 看板类型 PlanItem / PhasePlan / TaskStatus / ProjectStatus / TaskOutcome / BoardTask / BoardProject / TeamTasksResponse 定义在这里，被 lib/project-dag.ts、lib/status-colors.ts 和其它 hook 引用；纯函数 boardTaskToEntry 也在这里。hook：useTaskBoard [team-tasks] → fetch(apiUrl(/api/agentteams/team-tasks/))，refetchInterval 默认 8000，retry 1，非 2xx 不抛错而是返回带 error 的空载荷；useInvalidateTaskBoard；useLogTaskBoardScan（仅 NODE_ENV=development 时打日志）；useMergedTaskBoard（与 useTaskStore 的实时任务合并）。拆法：类型 + boardTaskToEntry 搬成纯模块，其余改 composable。 |
| `hooks/use-worker-approval.ts` | 199 | 2 |  | - | useState/useEffect 状态机，不走 react-query：GET/PUT /api/agentteams/workers/{name}/approval（未经 apiUrl；404 → 关闭，403 → 提示需 L2，PUT 返回 verified=null 时 800ms 后重读）。纯常量 APPROVAL_LEVELS、APPROVAL_LEVEL_LABELS 被组件引用，可单独抽出。 |
| `lib/intervention-timeout.ts` | 148 |  |  | intervention-timeout.test.ts | 模块级外部 store（localStorage 键 agentteams:intervention-timeout-ms，默认 30 分钟）+ 一个 hook useInterventionTimeoutMs（useSyncExternalStore + useEffect）。其余全是纯导出：DEFAULT_INTERVENTION_TIMEOUT_MS、INTERVENTION_TIMEOUT_PRESETS、INTERVENTION_TIMEOUT_STORAGE_KEY、get/setInterventionTimeoutMs、formatInterventionTimeout、isAgedPending、partitionByAge。拆法：只把那一个 hook 改成 composable，其余原样。 |
| `lib/matrix-sync-buffer.ts` | 130 |  |  | - | /sync 事件缓冲（每房间 200 条、TTL 10 分钟）和同步诊断计数都是纯代码：bufferSyncEvents、consumeBufferedEvents、resetSyncBufferForTests、recordSyncSuccess、recordSyncFailure、syncStatusOf。只有 useSyncDiagnostics 一个 hook 用了 useSyncExternalStore。拆法：只改这一个 hook。 |
| `lib/motion.ts` | 114 |  |  | motion.test.ts | 【无生产引用，可不搬】动效常量 MOTION_BUDGET_MS(200)、MOTION_BUDGET_SEC、MOTION_EASE_OUT、MOTION_PRESETS、getSafeTransition + hook useAppReducedMotion（localStorage 键 agentteams_reduced_motion）；类型引用 framer-motion 的 Transition。应用内没有任何文件引用它，只有 motion.test.ts 引用，可以不搬。 |
| `lib/runtime-meta.ts` | 55 |  |  | runtime-meta.test.ts | 没有 import react，但 RUNTIME_META 表里的 icon 字段直接放了 lucide-react 的组件(Boxes, CircleUser, MessageSquare, PawPrint, Sparkles, Workflow)，类型是 LucideIcon。标签和 badgeClass 字符串可原样保留，icon 字段要换成 Vue 侧图标(组件或图标名)。键：openclaw, copaw, hermes, openhuman, qwenpaw, deepseek-harness。 |

### 2.5 server（32，不移植）

判定依据是引用方：运行时只从 `src/app/api/**`、middleware、instrumentation 或服务端组件可达。其中没有任何 Node/Next import、纯靠引用方判定的文件在说明里注明。有 2 个文件被浏览器代码做了类型导入（`lib/audit-log.ts`、`lib/observability-config.ts`），移植时需要把那几个类型抄到共享类型文件。

| 文件 | 行 | reach | 测试 | 说明 |
|---|---|---|---|---|
| `instrumentation.ts` | 40 | server | - | Next instrumentation register() 钩子：服务启动时动态 import backend-config/dashboard-session/address-probe 做 bootstrap 与地址探测；读取服务端环境变量 4 个；导出: register。不移植(mock server 覆盖其接口)。 |
| `lib/address-probe.ts` | 123 | server | address-probe.test.ts | 自身没有 Node/Next 导入，但运行时只被服务端代码引用，按引用方判为 server；引用方(文件数): other×1 test×1；导出: probeKinds, nextIntervalMs, stopAddressProbe, startAddressProbe, __resetAddressProbeForTests。不移植(mock server 覆盖其接口)。 |
| `lib/agentloop-server.ts` | 167 | server | agentloop-server.test.ts | 服务端依赖: node:crypto, @alicloud/credentials；引用方(文件数): api×3 test×1；读取服务端环境变量 1 个；导出: listTraces, getTrace, testAgentLoopConnection。不移植(mock server 覆盖其接口)。 |
| `lib/agentspec-fetcher.ts` | 176 | server | agentspec-fetcher.test.ts | 自身没有 Node/Next 导入，但运行时只被服务端代码引用，按引用方判为 server；引用方(文件数): api×1 test×1；导出: AgentSpecWorkerHint, AgentSpecContent, AgentSpecResource, AgentSpecMapping, sanitizeWorkerName, mapAgentSpecToWorker, AgentSpecFetchResult, fetchAgentSpec。不移植(mock server 覆盖其接口)。 |
| `lib/api-auth.ts` | 161 | server | api-auth.test.ts | 服务端依赖: next/server；引用方(文件数): test×2 api×3；导出: SessionUser, hasHigressSessionCookie, SessionValidation, validateHigressCookieString, validateHigressSession。不移植(mock server 覆盖其接口)。 |
| `lib/approval-docker.ts` | 325 | server | - | 自身没有 Node/Next 导入，但运行时只被服务端代码引用，按引用方判为 server；引用方(文件数): api×1；导出: APPROVAL_LEVELS, ApprovalLevel, DOCKER_API_VERSION, ApprovalPlaneError, resolveAgentJsonPath, readApprovalDocker, writeApprovalDocker。不移植(mock server 覆盖其接口)。 |
| `lib/audit-log.ts` | 257 | rsc+server | audit-log.test.ts | 服务端依赖: node:fs, node:path；引用方(文件数): test×5 api×11 app×1 app(T)×1 lib(T)×1 lib×1；另被服务端组件(RSC)引用；浏览器侧仅有类型导入: app/replay/[id]/replay-timeline.tsx；移植时把所需类型挪到共享类型文件；读取服务端环境变量 2 个；导出: AuditSeverity, AuditEventInput, AuditEventRecord, AuditQuery, appendRawLine, appendAuditEvent, listAuditEvents, resetAuditLogForTests 等共 9 项。不移植(mock server 覆盖其接口)。 |
| `lib/audit-normalize.ts` | 118 | server | audit-normalize.test.ts | 自身没有 Node/Next 导入，但运行时只被服务端代码引用，按引用方判为 server；引用方(文件数): api×1 test×1；导出: ControllerAuditEvent, ControllerAuditResponse, NormalizedAuditEvent, kindToEntityType, normalizeControllerEvent, normalizeControllerEvents。不移植(mock server 覆盖其接口)。 |
| `lib/backend-config.ts` | 1084 | server | backend-config.test.ts | 服务端依赖: node:fs, node:path, node:crypto, node:net, node:dns；引用方(文件数): api×9 test×10 test(T)×2 other×2 lib×7；读取服务端环境变量 5 个；导出: BACKEND_NAMES, EMBEDDED_DEFAULTS, REQUIRED_BACKENDS, BackendName, BackendAuth, AddressEntry, REDACTED_SECRET, BackendAddrs 等共 52 项。不移植(mock server 覆盖其接口)。 |
| `lib/backend-url-resolve.ts` | 138 | server | backend-url-resolve.test.ts | 自身没有 Node/Next 导入，但运行时只被服务端代码引用，按引用方判为 server；引用方(文件数): test×3 api×2；导出: ResolvedScheme, ResolvedBackendUrl, __resetBackendUrlResolutionForTests, isAddressLike, resolveBackendUrl。不移植(mock server 覆盖其接口)。 |
| `lib/build-id.ts` | 53 | server | build-id.test.ts | 服务端依赖: node:fs, node:path；引用方(文件数): api×1 test×1；读取服务端环境变量 1 个；导出: getServerBuildId, getServerBuiltAt, resetBuildIdCacheForTests。不移植(mock server 覆盖其接口)。 |
| `lib/dashboard-session.ts` | 324 | server | dashboard-session.test.ts | 服务端依赖: node:crypto, node:fs, node:path；引用方(文件数): test×15 api×18 test(T)×2 other×2 lib×1；读取服务端环境变量 5 个；导出: SESSION_COOKIE_NAME, ControllerCredential, DashboardSession, bootstrapSessionSecret, mapCrLevelToDashLevel, CreateSessionInput, createSession, validateSessionToken 等共 15 项。不移植(mock server 覆盖其接口)。 |
| `lib/homeserver-allowlist.ts` | 166 | rsc+server | homeserver-allowlist.test.ts | 自身没有 Node/Next 导入，但运行时只被服务端代码引用，按引用方判为 server；引用方(文件数): api×10 test×1 lib×1；另被服务端组件(RSC)引用；读取服务端环境变量 3 个；导出: allowPrivateNetworkFromEnv, ValidateHomeserverOptions, HomeserverValidationError, validateHomeserverUrl。不移植(mock server 覆盖其接口)。 |
| `lib/hotfix.ts` | 214 | server | hotfix.test.ts | 服务端依赖: node:child_process, node:crypto, node:fs, node:fs/promises, node:os, node:path, node:stream/promises, node:util, node:stream；引用方(文件数): test(T)×1 test×2 api×1；导出: HOTFIX_MAX_BYTES, claimHotfixRun, releaseHotfixRun, resetHotfixStateForTests, HotfixRelease, selectHotfixAssets, sha256File, downloadTo 等共 12 项。不移植(mock server 覆盖其接口)。 |
| `lib/minio-client.ts` | 94 | server | minio-client.test.ts | 服务端依赖: minio；引用方(文件数): test×7 api×24 lib×3；读取服务端环境变量 10 个；导出: MinioConfig, getMinioConfigFromEnv, getMinioBucket, createMinioClient。不移植(mock server 覆盖其接口)。 |
| `lib/model-probe-url.ts` | 99 | server | model-probe-url.test.ts | 自身没有 Node/Next 导入，但运行时只被服务端代码引用，按引用方判为 server；引用方(文件数): api×1 test×1；读取服务端环境变量 2 个；导出: ModelProbeUrlError, validateModelProbeBaseUrl。不移植(mock server 覆盖其接口)。 |
| `lib/nacos-fetcher.ts` | 376 | server | - | 服务端依赖: fflate；引用方(文件数): api×3 api(T)×2 lib×2；导出: NacosZipResult, NacosFetchDiagnostics, cacheSkillContent, getNacosAccessToken, fetchNacosSkillZip。不移植(mock server 覆盖其接口)。 |
| `lib/nacos-sync-engine.ts` | 161 | server | - | 服务端依赖: fflate；引用方(文件数): api×3 hooks×1；导出: SyncEvent, nacosSyncEngine。不移植(mock server 覆盖其接口)。 |
| `lib/observability-config.ts` | 40 | server | observability-config.test.ts | 自身没有 Node/Next 导入，但运行时只被服务端代码引用，按引用方判为 server；引用方(文件数): api(T)×1 comp(T)×1 test(T)×1 lib×1 test×1 lib(T)×1；浏览器侧仅有类型导入: components/dashboard/sections/tracing-settings-dialog.tsx；移植时把所需类型挪到共享类型文件；导出: ObservabilityConfig, ObservabilityView, observabilityUrl, validateAgentLoopConfig。不移植(mock server 覆盖其接口)。 |
| `lib/observability-controller.ts` | 20 | server | observability-controller.test.ts | 服务端依赖: next/server；引用方(文件数): test×4 api×3；导出: observabilityController, controllerObservabilityConfig。不移植(mock server 覆盖其接口)。 |
| `lib/plugins/server-package.ts` | 202 | server | plugins/server-package.test.ts | 服务端依赖: node:fs/promises, node:path, adm-zip；引用方(文件数): api×2 test×1；读取服务端环境变量 1 个；导出: MAX_ZIP_BYTES, MAX_EXPANDED_BYTES, installPluginPackage, removePluginPackage。不移植(mock server 覆盖其接口)。 |
| `lib/server-auth.ts` | 170 | rsc+server | server-auth.test.ts | 服务端依赖: next/server；引用方(文件数): api×78 test×7 test(T)×1 lib×1；另被服务端组件(RSC)引用；读取服务端环境变量 1 个；导出: SERVER_USER_HEADER, SERVER_USER_LEVEL_HEADER, SERVER_USER_IP_HEADER, ServerIdentity, readServerIdentity, RbacEnforcementInput, RbacEnforcementResult, evaluateServerSideRbac 等共 10 项。不移植(mock server 覆盖其接口)。 |
| `lib/skill-center-config.ts` | 88 | server | - | 自身没有 Node/Next 导入，但运行时只被服务端代码引用，按引用方判为 server；引用方(文件数): test×4 api×7 test(T)×1 api(T)×1 lib×3；导出: NACOS_PASSWORD_MASK, isNacosPasswordMask, maskNacosConfig, NacosConfig, SkillCenterConfigData, getNacosConfig, setNacosConfig, clearNacosConfig。不移植(mock server 覆盖其接口)。 |
| `lib/skill-center-storage.ts` | 445 | server | skill-center-storage.test.ts | 自身没有 Node/Next 导入，但运行时只被服务端代码引用，按引用方判为 server；引用方(文件数): api×3 test(T)×1 test×2；导出: SKILLS_BUCKET, SKILLS_METADATA_PREFIX, SKILL_NAME_PATTERN, GLOBAL_SKILLS_PREFIX, CUSTOM_SKILL_MARKER, SkillObjectListItem, SkillListStream, SkillReadStream 等共 21 项。不移植(mock server 覆盖其接口)。 |
| `lib/speech-config.ts` | 40 | server | - | 服务端依赖: node:fs/promises, node:path, node:crypto；引用方(文件数): api×2；读取服务端环境变量 3 个；导出: SpeechConfig, readSpeechConfig, writeSpeechConfig。不移植(mock server 覆盖其接口)。 |
| `lib/static-identity.ts` | 317 | server | static-identity.test.ts | 服务端依赖: node:crypto, next/server；引用方(文件数): api×3 test×2 other×1；读取服务端环境变量 3 个；导出: StaticIdentity, StaticIdentityResult, __resetStaticIdentityCacheForTests, serverHomeserverCandidates, resolveStaticIdentity。不移植(mock server 覆盖其接口)。 |
| `lib/static-mode.ts` | 82 | server | static-mode.test.ts | 服务端依赖: next/server；引用方(文件数): api×5 test×1 lib×1 other×1；读取服务端环境变量 3 个；导出: StaticCapability, isStatelessAuthMode, statelessDegradedResponse。不移植(mock server 覆盖其接口)。 |
| `lib/tracing-access.ts` | 46 | server | tracing-access.test.ts | 服务端依赖: next/server；引用方(文件数): test×3 api×2；读取服务端环境变量 3 个；导出: getTraceScope。不移植(mock server 覆盖其接口)。 |
| `lib/tracing-error.ts` | 5 | server | - | 自身没有 Node/Next 导入，但运行时只被服务端代码引用，按引用方判为 server；引用方(文件数): api×3 test×1 lib×4；导出: TracingError。不移植(mock server 覆盖其接口)。 |
| `lib/tracing-scope.ts` | 16 | server | tracing-scope.test.ts | 自身没有 Node/Next 导入，但运行时只被服务端代码引用，按引用方判为 server；引用方(文件数): lib×1 test×1；导出: traceInScope。不移植(mock server 覆盖其接口)。 |
| `lib/worker-restart.ts` | 160 | server | worker-restart.test.ts | 服务端依赖: next/server；引用方(文件数): api×2 test×1；读取服务端环境变量 2 个；导出: RestartWorkerOptions, restartWorkerForSkillReload。不移植(mock server 覆盖其接口)。 |
| `middleware.ts` | 162 | server | - | Next middleware(runtime nodejs)，matcher: /dashboard, /dashboard/:path*, /api/agentteams/:path*；依赖 dashboard-session/static-mode/static-identity；服务端依赖: next/server；引用方(文件数): test×2；读取服务端环境变量 3 个；导出: runtime, middleware, config。不移植(mock server 覆盖其接口)。 |

### 2.6 test（143）

| 移植结论（portability） | 数量 | 含义 |
|---|---|---|
| unchanged | 75 | 对原样复制的源可直接运行 |
| unchanged-if-store-facade | 8 | 源可原样复制；测试直接或间接操作 zustand store，Pinia 版保留 getState()/setState() 门面则不用改 |
| adapt-store | 10 | 被测源是 store，随 Pinia 改写适配（保留门面则断言基本不动） |
| adapt-imports | 9 | 断言不变；import 指向 hook/mixed 文件或 lib 之外，随纯函数迁出而改路径 |
| adapt-mocks | 1 | 逻辑不变；mock 了 React 生态包（sonner），随源替换后改 mock 目标 |
| adapt-paths | 2 | 从磁盘读源码/CSS，需改路径或重写扫描对象 |
| rewrite-vue-test-utils | 10 | 依赖 @testing-library/react（renderHook/render/act），需用 Vue 测试工具重写 |
| rewrite-with-source | 1 | 被测源是 React 插件宿主，随源重写 |
| drop-with-source | 2 | 被测源无生产引用，随源丢弃 |
| skip-server | 24 | 被测源是 server 类，不移植 |
| follows-test | 1 | 快照文件，跟随所属测试 |

环境：vitest 默认 jsdom；23 个测试用文件头 `// @vitest-environment node` 切到 node，1 个（`lib/agentteams-store.test.ts`）显式写了 jsdom。没有开 globals，测试都显式 `import { describe, it, expect, vi } from 'vitest'`。依赖 `@testing-library/react` 的测试 12 个；用 `fast-check` 的 2 个（`lib/higress-api.property.test.ts`、`lib/theme/contrast.test.ts`）；`lib/skill-package.test.ts` 直接用 `fflate`。

`unchanged` 的 75 个里，71 个的被测源全部是可零改动（或只需 env 垫片）复制的 pure 文件；其余 4 个的测试文件本身不用改，但被测源另有前提（store 门面、React 类型引用或持久化信封格式，见 2.1.1）：`lib/artifact-comment.test.ts`、`lib/configure-manager-model.test.ts`、`lib/interaction-states.test.ts`、`lib/theme/init-script.test.ts`。

没有同名源文件的测试：`hooks/use-admin-resource-queries.test.tsx`（测 use-agentteams-managers 与 use-agentteams-humans）、`lib/a2ui/review-report.test.ts`（protocol.ts）、`lib/a2ui/team-admin-selection.test.ts`（parser.ts、normalize.ts、hitl-inbox.ts）、`lib/model-equal-predicates.test.ts`（higress-api.ts、model-bindings.ts、model-catalog.ts）、`lib/theme/contrast.test.ts`（读 `src/app/globals.css` 断言对比度）、`lib/ux-adapt.test.ts`（files-model.ts，并用 fs 扫描组件源码）、`lib/worker-list-compat.test.ts`（agentteams-api.ts、agentteams-store.ts、matrix-store.ts）。

#### unchanged（75）

| 测试文件 | 行 | 被测源 | env | 第三方 / Node 依赖 | mock / stub | store 命令式调用 |
|---|---|---|---|---|---|---|
| `lib/a2ui/agent-repr.test.ts` | 266 | lib/a2ui/agent-repr.ts[pure] | jsdom |  |  |  |
| `lib/a2ui/intervention-heuristic.test.ts` | 417 | lib/a2ui/intervention-heuristic.ts[pure] | jsdom |  |  |  |
| `lib/a2ui/normalize-runtime.test.ts` | 124 | lib/a2ui/normalize.ts[pure] | jsdom |  |  |  |
| `lib/a2ui/normalize.test.ts` | 572 | lib/a2ui/normalize.ts[pure] | jsdom |  |  |  |
| `lib/a2ui/parser-agent-run.test.ts` | 140 | lib/a2ui/parser.ts[pure] | jsdom |  |  |  |
| `lib/a2ui/protocol-intervention.test.ts` | 101 | lib/a2ui/protocol.ts[pure] | jsdom |  |  |  |
| `lib/a2ui/review-report.test.ts` | 39 | lib/a2ui/protocol.ts[pure] | jsdom |  |  |  |
| `lib/agentteams-projects-api.test.ts` | 455 | lib/agentteams-projects-api.ts[pure] | node |  |  |  |
| `lib/api-base.test.ts` | 11 | lib/api-base.ts[pure] | jsdom |  |  |  |
| `lib/api-error.test.ts` | 117 | lib/api-error.ts[pure] | jsdom |  |  |  |
| `lib/artifact-comment.test.ts` | 220 | lib/artifact-comment.ts[pure] | jsdom |  | mock:./matrix-write |  |
| `lib/artifact-state.test.ts` | 89 | lib/artifact-state.ts[pure] | jsdom |  |  |  |
| `lib/chat-lifecycle-notice.test.ts` | 45 | lib/chat-lifecycle-notice.ts[pure] | jsdom |  |  |  |
| `lib/client-config-store.test.ts` | 113 | lib/client-config-store.ts[pure] | jsdom |  |  |  |
| `lib/coding-runs.test.ts` | 49 | lib/coding-runs.ts[pure] | jsdom |  |  |  |
| `lib/configure-manager-model.test.ts` | 65 | lib/configure-manager-model.ts[pure] | jsdom |  | mock:./agentteams-api, mock:./higress-api, stubGlobal:fetch |  |
| `lib/file-refs.test.ts` | 66 | lib/file-refs.ts[pure] | jsdom |  |  |  |
| `lib/files-model.test.ts` | 353 | lib/files-model.ts[pure] | jsdom |  |  |  |
| `lib/files-refresh.test.ts` | 178 | lib/files-refresh.ts[pure] | jsdom |  |  |  |
| `lib/files-search.test.ts` | 168 | lib/files-search.ts[pure] | jsdom |  |  |  |
| `lib/files-transfer.test.ts` | 116 | lib/files-transfer.ts[pure] | jsdom |  |  |  |
| `lib/format-timestamp.test.ts` | 44 | lib/format-timestamp.ts[pure] | node |  |  |  |
| `lib/higress-api.property.test.ts` | 81 | lib/higress-api.ts[pure] | jsdom | fast-check |  |  |
| `lib/higress-api.test.ts` | 207 | lib/higress-api.ts[pure] | jsdom |  |  |  |
| `lib/human-files-api.test.ts` | 113 | lib/human-files-api.ts[pure] | jsdom |  | stubEnv:NEXT_PUBLIC_BASE_PATH |  |
| `lib/human-sync.test.ts` | 68 | lib/human-sync.ts[pure] | jsdom |  |  |  |
| `lib/interaction-states.test.ts` | 75 | lib/interaction-states.ts[pure] | jsdom | react |  |  |
| `lib/llm-tuning.test.ts` | 66 | lib/llm-tuning.ts[pure] | jsdom |  |  |  |
| `lib/loop-definition.test.ts` | 98 | lib/loop-definition.ts[pure] | jsdom |  |  |  |
| `lib/manager-logs.test.ts` | 78 | lib/manager-logs.ts[pure] | jsdom |  |  |  |
| `lib/matrix-api.test.ts` | 115 | lib/matrix-api.ts[pure] | jsdom |  |  |  |
| `lib/matrix-search.test.ts` | 174 | lib/matrix-search.ts[pure] | jsdom |  |  |  |
| `lib/member-config-errors.test.ts` | 51 | lib/member-config-errors.ts[pure] | jsdom |  |  |  |
| `lib/meta-api.test.ts` | 197 | lib/meta-api.ts[pure] | jsdom |  | stubGlobal:fetch |  |
| `lib/model-access.test.ts` | 85 | lib/model-access.ts[pure] | jsdom |  |  |  |
| `lib/model-bindings.test.ts` | 586 | lib/model-bindings.ts[pure] | jsdom |  |  |  |
| `lib/model-catalog.test.ts` | 175 | lib/model-catalog.ts[pure] | jsdom |  |  |  |
| `lib/model-equal-predicates.test.ts` | 56 | lib/higress-api.ts[pure], lib/model-bindings.ts[pure], lib/model-catalog.ts[pure] | jsdom |  |  |  |
| `lib/model-verdict.test.ts` | 76 | lib/model-verdict.ts[pure] | jsdom |  |  |  |
| `lib/module-updates.test.ts` | 144 | lib/module-updates.ts[pure] | jsdom |  |  |  |
| `lib/nav-hash.test.ts` | 285 | lib/nav-hash.ts[pure] | jsdom |  |  |  |
| `lib/plugins/event-bus.test.ts` | 57 | lib/plugins/event-bus.ts[pure] | node |  |  |  |
| `lib/plugins/loader.test.ts` | 56 | lib/plugins/loader.ts[pure] | node |  | stubGlobal:fetch |  |
| `lib/plugins/manifest.test.ts` | 110 | lib/plugins/manifest.ts[pure] | node |  |  |  |
| `lib/plugins/semver.test.ts` | 152 | lib/plugins/semver.ts[pure] | node |  |  |  |
| `lib/preview-limit.test.ts` | 32 | lib/preview-limit.ts[pure] | jsdom |  |  |  |
| `lib/project-room-ts.test.ts` | 59 | lib/project-room-ts.ts[pure] | jsdom |  | mock:@/lib/matrix-api |  |
| `lib/project-time.test.ts` | 29 | lib/project-time.ts[pure] | jsdom |  |  |  |
| `lib/quota-edit.test.ts` | 66 | lib/quota-edit.ts[pure] | jsdom |  |  |  |
| `lib/qwen-code-bridge.test.ts` | 297 | lib/qwen-code-bridge.ts[pure] | jsdom |  |  |  |
| `lib/qwenpaw-runtime-config-model.test.ts` | 102 | lib/qwenpaw-runtime-config-model.ts[pure] | jsdom |  |  |  |
| `lib/rbac-engine.test.ts` | 201 | lib/rbac-engine.ts[pure] | jsdom |  |  |  |
| `lib/replay/audit-ref.test.ts` | 60 | lib/replay/audit-ref.ts[pure] | jsdom |  |  |  |
| `lib/resource-name.test.ts` | 25 | lib/resource-name.ts[pure] | jsdom |  |  |  |
| `lib/runtime-options.test.ts` | 36 | lib/runtime-options.ts[pure] | jsdom |  |  |  |
| `lib/runtime-section-model.test.ts` | 92 | lib/runtime-section-model.ts[pure] | jsdom |  |  |  |
| `lib/runtime-surface.test.ts` | 114 | lib/runtime-surface.ts[pure] | jsdom |  |  |  |
| `lib/sensitive-files.test.ts` | 72 | lib/sensitive-files.ts[pure] | jsdom |  |  |  |
| `lib/skill-package.test.ts` | 184 | lib/skill-package.ts[pure] | jsdom | fflate |  |  |
| `lib/spawns.test.ts` | 167 | lib/spawns.ts[pure] | node |  |  |  |
| `lib/speech-audio.test.ts` | 20 | lib/speech-audio.ts[pure] | jsdom |  |  |  |
| `lib/speech-transcript.test.ts` | 19 | lib/speech-transcript.ts[pure] | jsdom |  |  |  |
| `lib/theme/apply.test.ts` | 155 | lib/theme/apply.ts[pure] | jsdom |  |  |  |
| `lib/theme/config.test.ts` | 245 | lib/theme/config.ts[pure] | node |  |  |  |
| `lib/theme/init-script.test.ts` | 165 | lib/theme/init-script.ts[pure] | jsdom |  |  |  |
| `lib/theme/themes.test.ts` | 37 | lib/theme/themes.ts[pure] | node |  |  |  |
| `lib/tool-call-counter.structured.test.ts` | 59 | lib/tool-call-counter.ts[pure] | jsdom |  |  |  |
| `lib/tool-call-counter.test.ts` | 41 | lib/tool-call-counter.ts[pure] | jsdom |  |  |  |
| `lib/tracing-types.test.ts` | 51 | lib/tracing-types.ts[pure] | jsdom |  |  |  |
| `lib/utils.test.ts` | 77 | lib/utils.ts[pure] | jsdom |  |  |  |
| `lib/worker-activity.test.ts` | 114 | lib/worker-activity.ts[pure] | jsdom |  |  |  |
| `lib/worker-config-apply.test.ts` | 104 | lib/worker-config-apply.ts[pure] | jsdom |  | stubGlobal:fetch |  |
| `lib/worker-mcp.test.ts` | 113 | lib/worker-mcp.ts[pure] | jsdom |  |  |  |
| `lib/worker-session-state.test.ts` | 215 | lib/worker-session-state.ts[pure] | jsdom |  |  |  |
| `lib/workspace-access.test.ts` | 90 | lib/workspace-access.ts[pure] | jsdom |  |  |  |

#### unchanged-if-store-facade（8）

| 测试文件 | 行 | 被测源 | env | 第三方 / Node 依赖 | mock / stub | store 命令式调用 |
|---|---|---|---|---|---|---|
| `lib/agentteams-api.test.ts` | 123 | lib/agentteams-api.ts[pure] | jsdom |  |  |  |
| `lib/client-auth-fetch.test.ts` | 257 | lib/client-auth-fetch.ts[pure] | jsdom |  |  | 18 |
| `lib/conditional-fetch.test.ts` | 76 | lib/conditional-fetch.ts[pure] | jsdom |  | stubGlobal:fetch | 7 |
| `lib/matrix-write.test.ts` | 68 | lib/matrix-write.ts[pure] | jsdom |  |  | 3 |
| `lib/open-chat-room.test.ts` | 38 | lib/open-chat-room.ts[pure] | jsdom |  |  | 10 |
| `lib/plugins/manager-url.test.ts` | 149 | lib/plugins/manager.ts[pure] | node |  | mock:./loader, stubGlobal:fetch | 17 |
| `lib/plugins/manager.test.ts` | 267 | lib/plugins/manager.ts[pure] | node |  |  | 29 |
| `lib/replay/assemble-replay.test.ts` | 183 | lib/replay/assemble-replay.ts[pure] | jsdom |  |  |  |

#### adapt-store（10）

| 测试文件 | 行 | 被测源 | env | 第三方 / Node 依赖 | mock / stub | store 命令式调用 |
|---|---|---|---|---|---|---|
| `lib/a2ui/team-admin-selection.test.ts` | 24 | lib/a2ui/parser.ts[pure], lib/a2ui/normalize.ts[pure], lib/hitl-inbox.ts[store] | jsdom |  |  |  |
| `lib/agentteams-store.test.ts` | 73 | lib/agentteams-store.ts[store] | jsdom |  |  | 5 |
| `lib/capability-probe.test.ts` | 39 | lib/capability-probe.ts[store] | jsdom |  | stubGlobal:fetch | 10 |
| `lib/hitl-inbox.test.ts` | 439 | lib/hitl-inbox.ts[store] | jsdom |  |  | 29 |
| `lib/plugins/extension-store.test.ts` | 96 | lib/plugins/extension-store.ts[store] | node |  |  | 24 |
| `lib/plugins/registry.test.ts` | 83 | lib/plugins/registry.ts[store] | node |  |  | 26 |
| `lib/plugins/sandbox.test.ts` | 55 | lib/plugins/sandbox.ts[store] | node |  |  |  |
| `lib/task-store.test.ts` | 88 | lib/task-store.ts[store] | jsdom |  |  | 16 |
| `lib/theme/theme-store.test.ts` | 148 | lib/theme/theme-store.ts[store] | jsdom |  |  | 34 |
| `lib/worker-list-compat.test.ts` | 76 | lib/agentteams-api.ts[pure], lib/agentteams-store.ts[store], lib/matrix-store.ts[store] | jsdom |  | stubGlobal:fetch | 2 |

#### adapt-imports（9）

| 测试文件 | 行 | 被测源 | env | 第三方 / Node 依赖 | mock / stub | store 命令式调用 |
|---|---|---|---|---|---|---|
| `hooks/use-agentteams-mutations.test.ts` | 15 | hooks/use-agentteams-mutations.ts[mixed] | jsdom |  |  |  |
| `hooks/use-matrix.test.ts` | 609 | hooks/use-matrix.ts[mixed] | jsdom |  |  | 11 |
| `hooks/use-projects.test.ts` | 127 | hooks/use-projects.ts[mixed] | node |  |  |  |
| `lib/a2ui/normalize-runtime-matrix.test.ts` | 263 | lib/a2ui/normalize.ts[pure] | jsdom |  |  |  |
| `lib/assistant-task-notes.test.ts` | 55 | lib/assistant-task-notes.ts[pure] | jsdom |  |  |  |
| `lib/chat-ir/assemble.test.ts` | 548 | lib/chat-ir/assemble.ts[pure] | jsdom |  |  |  |
| `lib/intervention-timeout.test.ts` | 59 | lib/intervention-timeout.ts[mixed] | jsdom |  |  |  |
| `lib/project-dag.test.ts` | 287 | lib/project-dag.ts[pure] | node |  |  |  |
| `lib/runtime-meta.test.ts` | 41 | lib/runtime-meta.ts[mixed] | jsdom |  |  |  |

#### adapt-mocks（1）

| 测试文件 | 行 | 被测源 | env | 第三方 / Node 依赖 | mock / stub | store 命令式调用 |
|---|---|---|---|---|---|---|
| `lib/plugins/api.test.ts` | 210 | lib/plugins/api.ts[pure] | node | sonner | mock:sonner, stubGlobal:fetch | 7 |

#### adapt-paths（2）

| 测试文件 | 行 | 被测源 | env | 第三方 / Node 依赖 | mock / stub | store 命令式调用 |
|---|---|---|---|---|---|---|
| `lib/theme/contrast.test.ts` | 175 | - | jsdom | node:fs, node:path, fast-check |  |  |
| `lib/ux-adapt.test.ts` | 306 | lib/files-model.ts[pure] | jsdom | node:fs, node:path, node:url |  |  |

#### rewrite-vue-test-utils（10）

| 测试文件 | 行 | 被测源 | env | 第三方 / Node 依赖 | mock / stub | store 命令式调用 |
|---|---|---|---|---|---|---|
| `hooks/use-admin-resource-queries.test.tsx` | 39 | hooks/use-agentteams-managers.ts[react], hooks/use-agentteams-humans.ts[react] | jsdom | @testing-library/react, @tanstack/react-query, react | mock:@/lib/agentteams-api | 3 |
| `hooks/use-agentteams-worker-skills.test.tsx` | 183 | hooks/use-agentteams-worker-skills.ts[react] | jsdom | @testing-library/react, @tanstack/react-query, react | mock:@/lib/agentteams-api |  |
| `hooks/use-chat-room-access.test.tsx` | 48 | hooks/use-chat-room-access.ts[react] | jsdom | @testing-library/react, @tanstack/react-query, react | mock:@/lib/matrix-api | 3 |
| `hooks/use-global-matrix-sync.test.tsx` | 602 | hooks/use-global-matrix-sync.ts[react] | jsdom | @testing-library/react, @tanstack/react-query, react | mock:@/lib/matrix-api | 21 |
| `hooks/use-model-selection.test.tsx` | 54 | hooks/use-model-selection.ts[react] | jsdom | @testing-library/react | mock:@/hooks/use-agentteams-models |  |
| `hooks/use-update-check.test.ts` | 315 | hooks/use-update-check.ts[react] | jsdom | @testing-library/react | stubEnv:NEXT_PUBLIC_BUILD_ID, stubEnv:NEXT_PUBLIC_BUILT_AT, stubEnv:NEXT_PUBLIC_APP_VERSION, stubGlobal:fetch |  |
| `hooks/use-worker-session-state.test.tsx` | 59 | hooks/use-worker-session-state.ts[react] | jsdom | @testing-library/react |  |  |
| `lib/use-copy-to-clipboard.test.ts` | 75 | lib/use-copy-to-clipboard.ts[react] | jsdom | @testing-library/react |  |  |
| `lib/use-persistent-state.test.tsx` | 111 | lib/use-persistent-state.ts[react] | jsdom | @testing-library/react |  |  |
| `lib/use-view-mode.test.ts` | 56 | lib/use-view-mode.ts[react] | jsdom | @testing-library/react |  |  |

#### rewrite-with-source（1）

| 测试文件 | 行 | 被测源 | env | 第三方 / Node 依赖 | mock / stub | store 命令式调用 |
|---|---|---|---|---|---|---|
| `lib/plugins/host.test.ts` | 35 | lib/plugins/host.ts[react] | jsdom |  |  |  |

#### drop-with-source（2）

| 测试文件 | 行 | 被测源 | env | 第三方 / Node 依赖 | mock / stub | store 命令式调用 |
|---|---|---|---|---|---|---|
| `hooks/use-nacos-events.test.ts` | 113 | hooks/use-nacos-events.ts[react] | jsdom | @testing-library/react | stubGlobal:EventSource |  |
| `lib/motion.test.ts` | 53 | lib/motion.ts[mixed] | jsdom | @testing-library/react |  |  |

#### skip-server（24）

| 测试文件 | 行 | 被测源 | env | 第三方 / Node 依赖 | mock / stub | store 命令式调用 |
|---|---|---|---|---|---|---|
| `lib/address-probe.test.ts` | 39 | lib/address-probe.ts[server] | node |  |  |  |
| `lib/agentloop-server.test.ts` | 90 | lib/agentloop-server.ts[server] | jsdom |  | mock:@alicloud/credentials, stubEnv:AGENTLOOP_SLS_ENDPOINT, stubGlobal:fetch |  |
| `lib/agentspec-fetcher.test.ts` | 85 | lib/agentspec-fetcher.ts[server] | jsdom |  |  |  |
| `lib/api-auth.test.ts` | 59 | lib/api-auth.ts[server] | node | next/server | mock:../app/api/higress/proxy-helper, stubEnv:AGENTTEAMS_AI_GATEWAY_ADMIN_URL |  |
| `lib/audit-log.test.ts` | 171 | lib/audit-log.ts[server] | jsdom | node:fs/promises, node:path, node:os |  |  |
| `lib/audit-normalize.test.ts` | 105 | lib/audit-normalize.ts[server] | jsdom |  |  |  |
| `lib/backend-config.test.ts` | 999 | lib/backend-config.ts[server] | node | node:http, node:os, node:path, node:fs | stubEnv:DASHBOARD_CONFIG_FILE, stubEnv:AGENTTEAMS_CONTROLLER_URL, stubEnv:DASHBOARD_SETUP_TOKEN, stubEnv:AGENTTEAMS_SGLANG_URL, stubEnv:DASHBOARD_SHARED_MODE, stubEnv:DASHBOARD_SETUP_TOKEN_ENFORCE, stubEnv:DASHBOARD_ALLOWED_HOSTS |  |
| `lib/backend-url-resolve.test.ts` | 143 | lib/backend-url-resolve.ts[server] | node |  | stubGlobal:fetch |  |
| `lib/build-id.test.ts` | 54 | lib/build-id.ts[server] | jsdom | node:fs, node:os, node:path |  |  |
| `lib/dashboard-session.test.ts` | 213 | lib/dashboard-session.ts[server] | jsdom | node:crypto |  |  |
| `lib/homeserver-allowlist.test.ts` | 224 | lib/homeserver-allowlist.ts[server] | jsdom |  | stubEnv:MATRIX_ALLOW_PRIVATE_NETWORK |  |
| `lib/hotfix.test.ts` | 168 | lib/hotfix.ts[server] | jsdom | node:child_process, node:crypto, node:fs, node:os, node:path, node:fs/promises |  |  |
| `lib/minio-client.test.ts` | 193 | lib/minio-client.ts[server] | jsdom |  | mock:./backend-config |  |
| `lib/model-probe-url.test.ts` | 75 | lib/model-probe-url.ts[server] | jsdom |  |  |  |
| `lib/observability-config.test.ts` | 14 | lib/observability-config.ts[server] | jsdom |  |  |  |
| `lib/observability-controller.test.ts` | 27 | lib/observability-controller.ts[server] | jsdom | next/server | mock:@/app/api/agentteams/proxy-helper |  |
| `lib/plugins/server-package.test.ts` | 144 | lib/plugins/server-package.ts[server] | node | adm-zip, node:fs/promises, node:os, node:path |  |  |
| `lib/server-auth.test.ts` | 205 | lib/server-auth.ts[server] | jsdom | node:os, node:path, node:fs/promises, next/server | stubEnv:DASHBOARD_STATELESS |  |
| `lib/skill-center-storage.test.ts` | 253 | lib/skill-center-storage.ts[server] | jsdom |  |  |  |
| `lib/static-identity.test.ts` | 178 | lib/static-identity.ts[server] | node | next/server | stubEnv:AGENTTEAMS_API_URL, stubEnv:AGENTTEAMS_MATRIX_URL |  |
| `lib/static-mode.test.ts` | 66 | lib/static-mode.ts[server] | jsdom |  | stubEnv:DASHBOARD_STATELESS, stubEnv:AGENTTEAMS_AUTH_TOKEN, stubEnv:AGENTTEAMS_AUTH_TOKEN_FILE |  |
| `lib/tracing-access.test.ts` | 83 | lib/tracing-access.ts[server] | jsdom | next/server | mock:@/lib/backend-config, stubEnv:DASHBOARD_SESSION_SECRET, stubEnv:AGENTTEAMS_API_URL, stubEnv:AGENTTEAMS_AUTH_TOKEN, stubEnv:AGENTTEAMS_TRACING_DEMO, stubEnv:DASHBOARD_STATELESS, stubGlobal:fetch, stubEnv:AGENTTEAMS_AUTH_DISABLED, stubEnv:AGENTTEAMS_TRACING_DEMO_SCOPE |  |
| `lib/tracing-scope.test.ts` | 13 | lib/tracing-scope.ts[server] | jsdom |  |  |  |
| `lib/worker-restart.test.ts` | 108 | lib/worker-restart.ts[server] | jsdom | next/server | mock:@/app/api/agentteams/proxy-helper |  |

#### follows-test（1）

| 测试文件 | 行 | 被测源 | env | 第三方 / Node 依赖 | mock / stub | store 命令式调用 |
|---|---|---|---|---|---|---|
| `lib/a2ui/__snapshots__/normalize-runtime-matrix.test.ts.snap` | 832 | lib/a2ui/normalize-runtime-matrix.test.ts[test] | - |  |  |  |

## 3. 浏览器侧依赖图与复制顺序（Job 2）

对 pure、store、mixed 三类文件（不含 server、react、test）按本地 import（含类型导入）做拓扑分层。同一层内互不依赖，可任意顺序复制；Ln 只依赖 L0…L(n-1)。`[S]` = store，`[M]` = mixed。每个文件完整的 import 列表在 JSON 的 `imports` 字段里（含 `typeOnly` 与目标文件的 class）。6 个 JSON 预设文件不在下表中，它们没有依赖，随 `coding-cli-presets/index.ts` 一起复制即可。

**L0（58）**：`hooks/use-mcp-catalog.ts`[M]、`hooks/use-worker-approval.ts`[M]、`a2ui/intervention-heuristic.ts`、`a2ui/protocol.ts`、`a2ui/workflow.ts`、`api-error.ts`、`artifact-state.ts`、`audit-store.ts`[S]、`backend-names.ts`、`channel-field-templates.ts`、`chat-ir/types.ts`、`chat-lifecycle-notice.ts`、`client-config-store.ts`、`coding-cli-presets/types.ts`、`dashboard-runtime.ts`、`file-refs.ts`、`files-drop.ts`、`files-transfer.ts`、`format-timestamp.ts`、`hitl-audit.ts`、`interaction-states.ts`、`intervention-timeout.ts`[M]、`llm-tuning.ts`、`loop-definition.ts`、`matrix-invite-store.ts`[S]、`model-access.ts`、`model-verdict.ts`、`motion.ts`[M]、`nav-hash.ts`、`notification-store.ts`[S]、`phase-colors.ts`、`plugins/event-bus.ts`、`plugins/semver.ts`、`plugins/types.ts`、`preview-limit.ts`、`project-time.ts`、`quota-edit.ts`、`qwenpaw-runtime-config-model.ts`、`replay/audit-ref.ts`、`resource-name.ts`、`runtime-labels.ts`、`runtime-surface.ts`、`section-store.ts`[S]、`sensitive-files.ts`、`skill-center-types.ts`、`skill-package.ts`、`speech-audio.ts`、`speech-transcript.ts`、`status-tokens.ts`、`theme/init-script.ts`、`theme/types.ts`、`tool-call-counter.ts`、`tracing-types.ts`、`utils.ts`、`version.ts`、`worker-mcp.ts`、`worker-session-state-types.ts`、`workspace-access.ts`

**L1（22）**：`a2ui/agent-repr.ts`、`a2ui/parser.ts`、`api-base.ts`、`chat-ir/profiles.ts`、`coding-cli-presets/index.ts`、`demo-space-fixtures.ts`、`manager-logs.ts`、`matrix-capabilities.ts`、`module-updates.ts`、`notification-nav.ts`、`plugins/extension-store.ts`[S]、`plugins/loader.ts`、`plugins/manifest.ts`、`plugins/registry.ts`[S]、`plugins/sandbox.ts`[S]、`runtime-section-model.ts`、`runtime-surface-patch.ts`、`task-store.ts`[S]、`theme/apply.ts`、`theme/config.ts`、`theme/themes.ts`、`worker-session-state.ts`

**L2（16）**：`hooks/use-task-board.ts`[M]、`a2ui/normalize.ts`、`agentteams-projects-api.ts`、`agentteams-store.ts`[S]、`capability-probe.ts`[S]、`higress-api.ts`、`human-files-api.ts`、`matrix-api.ts`、`matrix-media.ts`、`matrix-search.ts`、`member-config-api.ts`、`meta-api.ts`、`qwenpaw-loops.ts`、`qwenpaw-runtime-config.ts`、`theme/theme-store.ts`[S]、`worker-config-apply.ts`

**L3（13）**：`hooks/use-projects.ts`[M]、`chat-workflow-live.ts`、`files-model.ts`、`files-refresh.ts`、`hitl-inbox.ts`[S]、`matrix-store.ts`[S]、`matrix-sync-buffer.ts`[M]、`member-config-errors.ts`、`project-dag.ts`、`project-room-ts.ts`、`replay/parse-replay.ts`、`spawns.ts`、`status-colors.ts`

**L4（6）**：`assistant-task-notes.ts`、`client-auth-fetch.ts`、`conditional-fetch.ts`、`files-search.ts`、`matrix-write.ts`、`open-chat-room.ts`

**L5（3）**：`agentteams-api.ts`、`artifact-comment.ts`、`release-record.ts`

**L6（17）**：`hooks/use-agentteams-mutations.ts`[M]、`hooks/use-matrix.ts`[M]、`agent-health.ts`、`coding-runs.ts`、`configure-manager-model.ts`、`human-sync.ts`、`insights-engine.ts`、`manager-detail.ts`、`model-bindings.ts`、`plugins/api.ts`、`qwen-code-bridge.ts`、`rbac-engine.ts`、`runtime-meta.ts`[M]、`runtime-options.ts`、`task-actors.ts`、`worker-activity.ts`、`worker-detail.ts`

**L7（4）**：`chat-ir/assemble.ts`、`model-catalog.ts`、`plugins/manager.ts`、`team-analytics.ts`

**L8（1）**：`replay/assemble-replay.ts`

被依赖最多的文件（pure/store/mixed 之间的入度，前 15）：`lib/api-base.ts` 19、`lib/agentteams-api.ts` 18、`lib/api-error.ts` 14、`lib/matrix-api.ts` 9、`lib/plugins/types.ts` 7、`lib/a2ui/workflow.ts` 6、`lib/agentteams-projects-api.ts` 5、`lib/a2ui/parser.ts` 4、`lib/file-refs.ts` 4、`lib/matrix-store.ts` 4、`lib/theme/types.ts` 4、`lib/chat-ir/types.ts` 3、`hooks/use-task-board.ts` 3、`lib/higress-api.ts` 3、`lib/human-files-api.ts` 3。

**循环依赖（2 组，都有一侧只是类型导入，运行时无环）**：

- `lib/matrix-search.ts` → `lib/matrix-api.ts`（类型）；`lib/matrix-api.ts` → `lib/matrix-search.ts`（运行时）。两个文件放同一批复制。
- `lib/a2ui/agent-repr.ts` → `lib/a2ui/parser.ts`（类型）；`lib/a2ui/parser.ts` → `lib/a2ui/agent-repr.ts`（运行时）。两个文件放同一批复制。

**pure / store 文件越界 import（指向 react、mixed、server 类或 lib/hooks 之外）**：

| 文件 | class | import 目标 | 目标类别 | 方式 |
|---|---|---|---|---|
| `lib/assistant-task-notes.ts` | pure | `components/dashboard/sections/chat/room-info.ts` | lib/hooks 之外 | 类型 |
| `lib/chat-ir/assemble.ts` | pure | `hooks/use-matrix.ts` | mixed | 类型 |
| `lib/insights-engine.ts` | pure | `components/dashboard/nav-items.ts` | lib/hooks 之外 | 类型 |
| `lib/plugins/manager.ts` | pure | `lib/plugins/host.ts` | react | 运行时 |
| `lib/plugins/manager.ts` | pure | `plugins/index.ts` | lib/hooks 之外 | 运行时 |
| `lib/project-dag.ts` | pure | `hooks/use-task-board.ts` | mixed | 类型 |
| `lib/replay/assemble-replay.ts` | pure | `hooks/use-matrix.ts` | mixed | 运行时 |
| `lib/status-colors.ts` | pure | `hooks/use-task-board.ts` | mixed | 类型 |

- 经传递闭包（只看运行时 import）核对：**没有任何 pure 或 store 文件能到达 server 文件**。
- 运行时到达 react/mixed/UI 的 pure 文件只有两个：`lib/plugins/manager.ts`（→ `plugins/host.ts` [react]、`src/plugins/index.ts`）和 `lib/replay/assemble-replay.ts`（→ `hooks/use-matrix.ts` [mixed] → `lib/matrix-sync-buffer.ts` [mixed]）。
- `lib/dashboard-runtime.ts` 与 `lib/plugins/api.ts` import 仓库根的 `package.json`（取 version）。

**react / mixed 文件指向 lib/hooks 之外的 import**：

| 文件 | class | import 目标 | 目标类别 | 方式 |
|---|---|---|---|---|
| `hooks/use-assistant-task-feed.ts` | react | `components/dashboard/sections/chat/room-info.ts` | lib/hooks 之外 | 类型 |
| `hooks/use-chat-room-access.ts` | react | `components/dashboard/sections/chat/room-info.ts` | lib/hooks 之外 | 类型 |
| `hooks/use-deployment-mode.ts` | react | `components/dashboard/nav-items.ts` | lib/hooks 之外 | 类型 |
| `hooks/use-global-matrix-sync.ts` | react | `components/dashboard/sections/chat/room-builders.ts` | lib/hooks 之外 | 运行时 |
| `hooks/use-nacos-events.ts` | react | `lib/nacos-sync-engine.ts` | server | 运行时 |

**pure 文件对 store 的耦合**（13 个；其余 104 个 pure TS 文件与 store 无关）：

| 文件 | 耦合 | 直接 import 的 store hook | 说明 |
|---|---|---|---|
| `lib/client-auth-fetch.ts` | 直接 | useAgentTeamsStore, useMatrixStore |  |
| `lib/conditional-fetch.ts` | 直接 | useAgentTeamsStore, useMatrixStore |  |
| `lib/matrix-write.ts` | 直接 | useMatrixStore |  |
| `lib/open-chat-room.ts` | 直接 | useHitlInboxStore, useSectionStore |  |
| `lib/plugins/api.ts` | 直接 | createPluginStore, useExtensionStore, useSectionStore |  |
| `lib/plugins/manager.ts` | 直接 | useExtensionStore, usePluginRegistry |  |
| `lib/replay/assemble-replay.ts` | 直接 |  | 运行时 import `hooks/use-matrix.ts`（取 `formatMatrixEvents`）；该 mixed 文件内部定义并使用 useTypingStore / useReceiptStore / useRoomMetaStore，且 import useMatrixStore |
| `lib/agentteams-api.ts` | 间接 |  | 经 `lib/conditional-fetch.ts` |
| `lib/artifact-comment.ts` | 间接 |  | 经 `lib/matrix-write.ts` |
| `lib/configure-manager-model.ts` | 间接 |  | 经 `lib/agentteams-api.ts` |
| `lib/manager-detail.ts` | 间接 |  | 经 `lib/agentteams-api.ts` |
| `lib/release-record.ts` | 间接 |  | 经 `lib/matrix-write.ts` |
| `lib/worker-detail.ts` | 间接 |  | 经 `lib/agentteams-api.ts` |

**建议的落地顺序**（方案）：① L0–L2 的无依赖文件与类型；② 13 个 store（Pinia + 门面）；③ `api-error` → `api-base` → `client-config-store` → `conditional-fetch` → `agentteams-api` / `matrix-api` 这条请求链；④ 从 `use-matrix.ts`、`use-task-board.ts`、`use-projects.ts` 拆出的纯模块；⑤ 剩余 pure；⑥ composable。

## 4. 浏览器代码实际使用的第三方运行时依赖（Job 3）

计数口径：浏览器可达的非测试文件里，对该包有**运行时** import 的文件数。"UI" = `src/components`、`src/app`（非 api）、`src/plugins`；"lib+hooks" = `src/lib` 与 `src/hooks`。"仅类型"列是只做类型导入的文件数（不计入前两列）。"Vue 侧"一列除任务书已指定的三项（vue-query、Pinia、antdv-next）外都是**建议**，其可用性与版本兼容性本次没有验证。

| 包 | UI 文件数 | lib+hooks 文件数 | 仅类型 | 位置 | Vue 侧 |
|---|---|---|---|---|---|
| `react` | 210 | 31 | 8 | 10 个 lib 文件 + 21 个 hook 文件 | vue |
| `react-dom` | 1 | 1 |  | `chat/structures/TimelineRail.tsx`、`lib/plugins/host.ts` | vue（Teleport）；插件宿主另行设计 |
| `@tanstack/react-query` | 26 | 29 |  | `lib/query-provider.tsx` + 28 个 hook 文件；26 个 UI 文件直接用 | @tanstack/vue-query（任务书指定） |
| `zustand` | 2 | 14 |  | 13 个 store 文件 + `hooks/use-matrix.ts`；UI 2 个文件用 `zustand/shallow` | pinia（任务书指定）；`plugins/sandbox.ts` 用的 `zustand/vanilla` 不依赖 React，可保留 |
| `lucide-react` | 204 | 2 | 1 | lib：`a2ui/catalog.tsx`、`runtime-meta.ts` | 建议 lucide-vue-next 或 Vben 的图标方案 |
| `sonner` | 31 | 2 |  | `hooks/use-agentteams-mutations.ts`、`lib/plugins/api.ts` + 31 个 UI 文件 | 建议 antdv 的 message / notification |
| `framer-motion` | 11 | 0 | 1 | 11 个 UI 文件；`lib/motion.ts` 只做类型导入 | 建议 Vue `<Transition>` + CSS，或 motion-v |
| `@radix-ui/react-slot` | 2 | 0 |  | `ui/badge.tsx`、`ui/button.tsx` | antdv-next 组件（见下） |
| `@radix-ui/react-dialog` | 2 | 0 |  | `ui/dialog.tsx`、`ui/sheet.tsx`（**package.json 未声明**） | antdv-next Modal / Drawer |
| 其余 12 个 `@radix-ui/react-*` | 12 | 0 |  | alert-dialog、avatar、dropdown-menu、label、popover、progress、scroll-area、select、separator、switch、tabs、tooltip，各 1 个 `components/ui/*.tsx` 包装文件 | antdv-next 对应组件 |
| `class-variance-authority` | 3 | 0 |  | `ui/alert.tsx`、`ui/badge.tsx`、`ui/button.tsx` | 换 antdv 后不再需要；若保留自写变体可原样用（框架无关） |
| `clsx` | 0 | 1 |  | `lib/utils.ts`（`cn`） | 保留 |
| `tailwind-merge` | 0 | 1 |  | `lib/utils.ts`（`cn`） | 保留 |
| `isomorphic-dompurify` | 0 | 1 |  | `lib/utils.ts` | 保留（纯浏览器构建也可直接用 dompurify） |
| `react-markdown` | 2 | 1 |  | `chat/markdown-message.tsx`、`plugins/wen-tian/diagnosis-report.tsx`、`lib/a2ui/catalog.tsx` | 建议保留 unified 的 remark/rehype 插件链（框架无关），只替换最后一步 hast→组件 的渲染；或换 markdown-it |
| `remark-gfm` | 2 | 1 |  | 同上 3 个文件 | 保留（unified 插件） |
| `rehype-highlight` | 1 | 1 |  | `chat/markdown-message.tsx`、`lib/a2ui/catalog.tsx` | 保留（unified 插件） |
| `remark-math` | 1 | 0 |  | `chat/markdown-message.tsx` | 保留 |
| `rehype-raw` | 1 | 0 |  | `chat/markdown-message.tsx` | 保留 |
| `rehype-katex` | 1 | 0 |  | `chat/markdown-message.tsx` | 保留 |
| `rehype-sanitize` | 1 | 0 | 1 | `chat/markdown-message.tsx` | 保留 |
| `hast-util-sanitize` | 1 | 0 |  | `chat/sanitize-schema.ts`（**package.json 未声明**） | 保留，并显式声明依赖 |
| `@a2ui/react` | 1 | 1 |  | `chat/a2ui-message.tsx`、`lib/a2ui/catalog.tsx` | 自写 Vue 渲染器，见 4.1 |
| `@a2ui/web_core` | 1 | 1 | 1 | 同上；另有 1 个文件只做类型导入 | 保留，见 4.1 |
| `zod` | 0 | 1 |  | `lib/a2ui/catalog.tsx`（**package.json 未声明**，靠 @a2ui 传递依赖） | 保留，并显式声明依赖 |
| `@xyflow/react` | 1 | 0 |  | `sections/loops/loop-canvas.tsx`（含 `@xyflow/react/dist/style.css`） | 建议 @vue-flow/core |
| `react-virtuoso` | 1 | 0 |  | `chat/structures/ScrollPanel.tsx` | 建议虚拟列表库（如 vue-virtual-scroller、@tanstack/vue-virtual） |
| `recharts` | 1 | 0 |  | `sections/overview-section.tsx` | 建议 ECharts |
| `react-hook-form` | 1 | 0 |  | `sections/mcps/mcp-server-dialog.tsx` | 建议 antdv Form |
| `mermaid` | 1 | 0 |  | `chat/mermaid-renderer.tsx`（动态 import） | 保留 |
| `3d-force-graph` | 1 | 0 | 3 | `dashboard/knowledge-graph3d.tsx`；另 3 个文件只做类型导入 | 保留（命令式挂 DOM，框架无关） |
| `three` | 5 | 0 |  | `dashboard/knowledge-graph3d.tsx` 与 `knowledge-graph3d/` 下 4 个 .ts | 保留 |
| `three-spritetext` | 1 | 0 |  | `knowledge-graph3d/node-visual.ts` | 保留 |
| `@huggingface/transformers` | 1 | 0 |  | `chat/speech.worker.ts`（Web Worker） | 保留 |
| `opencc-js` | 0 | 1 |  | `lib/speech-transcript.ts`（动态 import `opencc-js/t2cn`） | 保留 |
| `fflate` | 0 | 1 |  | `lib/skill-package.ts`（服务端另有 5 个文件） | 保留 |
| `date-fns` | 1 | 0 |  | `dashboard/notification-popover.tsx`（含 `date-fns/locale`） | 保留，或并入项目已有的日期库 |
| `mitt` | 0 | 1 |  | `lib/plugins/event-bus.ts` | 保留 |
| `uuid` | 0 | 1 |  | `lib/notification-store.ts` | 保留 |
| `next` | 5 | 0 | 2 | 浏览器侧只有 `next/image` ×4 个文件、`next/dynamic` ×1 个文件 | `<img>`；`defineAsyncComponent` |
| `geist` | 0 | 0 |  | 只在服务端组件 `src/app/layout.tsx` 经 `geist/font/sans`、`geist/font/mono` 引入，输出 CSS 变量 `--font-geist-sans` / `--font-geist-mono` | 自行加载 Geist 字体文件并定义这两个 CSS 变量（globals.css 的 `--font-sans` / `--font-mono` 引用它们） |

补充事实：

- `react-is` 在 package.json 里声明了，但源码没有任何 import。
- 没有任何文件 import KaTeX 的 CSS、highlight.js 的主题 CSS 或 Tailwind typography 插件。
- `tw-animate-css`（devDependency）在 `globals.css` 里 `@import`，是纯 CSS，保留。
- 服务端专用、浏览器不涉及的包：`minio`、`adm-zip`、`@alicloud/credentials`。

### 4.1 A2UI：Vue 渲染器需要什么

**现状（已核对源码与 node_modules）**

- 版本：`@a2ui/web_core` 0.12.0、`@a2ui/react` 0.12.0，代码都从 `/v0_9` 子路径 import。`node_modules/@a2ui/` 下只有 `web_core`、`react`、`markdown-it` 三个包。
- `components/dashboard/sections/chat/a2ui-message.tsx`：`new MessageProcessor<ReactComponentImplementation>([agentteamsChatCatalog])` → `processor.processMessages(messages)` → `Array.from(processor.model.surfacesMap.values())` → 每个 surface 渲染 `<A2uiSurface surface={surface} />`，外层包 `div.a2ui-message`；整个过程包在 try/catch 里，失败时显示降级提示。
- `lib/a2ui/catalog.tsx`：`new Catalog<ReactComponentImplementation>('agentteams-chat', 'v0.9', [...basicCatalog.components.values(), ThinkingBlock, ToolCallBlock, StreamingText, MarkdownBlock, CollapsibleBlock, StatusBadge])`。`Catalog` 来自 web_core；`basicCatalog` 与 `createComponentImplementation` 来自 `@a2ui/react`；6 个自定义块用 zod 写 props schema，用 lucide-react 图标、`useState`、react-markdown（remark-gfm + rehype-highlight）。
- `lib/a2ui/` 下其余文件（parser、normalize、protocol、workflow、agent-repr、presence 等）是 pure，与渲染器无关，可原样复制。

**哪些是框架无关的**

- `@a2ui/web_core` 的源码里没有任何 react import（已 grep）。`@a2ui/web_core/v0_9` 导出：`MessageProcessor`（processing）、`Catalog` 与函数调用类型（catalog）、状态模型 `SurfaceGroupModel` / `SurfaceModel` / `SurfaceComponentsModel` / `ComponentModel` / `DataModel`（state）、resolution、schema 与 `Schemas.A2uiMessageSchemaRaw`、integrity-checker、errors/events，以及响应式原语 `effect` / `signal` / `computed` / `getValue` / `peekValue` / `batchWrite` / `isSignal` / `setValue` / `setSignalImplementation`（底层是 `@preact/signals-core`）。这些都可以在 Vue 里直接用。
- web_core 的依赖：`@preact/signals-core`、`zod`、`zod-to-json-schema`、`validate-color`、`lit`、`@lit/context`。lit 只出现在 `v0_9/basic_catalog/`（18 个 Lit 实现的基础组件 + context + directives）和 `v0_9/universal/`（`A2uiLitElement`、`A2uiController`、`registerUniversalElement`、`renderA2uiNode`）里。注意 web_core 自己也导出一个名为 `basicCatalog` 的 Lit 版目录，和应用实际用的 `@a2ui/react` 的 `basicCatalog` 不是同一个东西。
- React 专属、需要替换的部分（`@a2ui/react/v0_9` 的导出）：`A2uiSurface`、`basicCatalog`、`createComponentImplementation` / `createBinderlessComponentImplementation`、`useSignalValue`、`MarkdownContext` / `useMarkdownRenderer`，以及 18 个基础组件：AudioPlayer、Button、Card、CheckBox、ChoicePicker、Column、DateTimeInput、Divider、Icon、Image、List、Modal、Row、Slider、Tabs、Text、TextField、Video。

**Vue 渲染器的工作量清单（方案，未实现验证）**

1. 一个 `A2uiSurface.vue`：接收 `SurfaceModel`，从根组件递归渲染；每个节点按组件类型到 Catalog 里找实现。
2. 一个 signal → Vue 的桥（对应 React 版的 `useSignalValue`）：用 web_core 的 `effect` 订阅，把值写进 `shallowRef`，卸载时取消。
3. Vue 版的"组件实现"包装（对应 `createComponentImplementation`：schema + 渲染函数，渲染函数拿到已解析的 props 和 `buildChild`）。
4. 18 个基础组件的 Vue 实现，加 6 个自定义块（ThinkingBlock、ToolCallBlock、StreamingText、MarkdownBlock、CollapsibleBlock、StatusBadge）。6 个自定义块的 zod schema 可原样保留。
5. `globals.css` 里 `.a2ui-message` 的那组 `--a2ui-*` 变量映射（见 5.1）要保留或改写成 Vue 组件自己的样式。

**没有验证的两点**：(a) 上游是否已有 Vue 渲染器包——本仓库 node_modules 里没有，外部情况没查；(b) 能否改走 web_core 自带的 Lit 自定义元素路线（`v0_9/universal` + Lit 版 `basicCatalog`，在 Vue 里当 Web Component 用）来省掉 18 个基础组件——包里确实有这套代码，但本次没有实际跑过，也没确认它是否提供与 `A2uiSurface` 等价的顶层元素。

## 5. Tailwind 与主题（Job 4）

### 5.1 `src/app/globals.css`（541 行）

Tailwind v4 的 CSS-first 写法，仓库里**没有** `tailwind.config.*`。文件结构自上而下：

| 行 | 内容 | 移植要点 |
|---|---|---|
| 1–3 | `@import "tailwindcss"; @source "../components"; @import "tw-animate-css";` | `@source` 路径要改成 Vue 组件目录；Vben 自带的 Tailwind 入口与这里如何合并需要另行决定 |
| 5–38 | `.a2ui-message`：把 `--a2ui-color-*`、`--a2ui-border`、`--a2ui-font-size-{xs,s,m,l,xl,2xl}`、`--a2ui-spacing-{xs,s,m,l}` 映射到主题 token；`.a2ui-message .a2ui-card`、`img`/`video` 限宽 | 随 A2UI 渲染器取舍 |
| 40 | `@custom-variant dark (&:is(.dark *));` | `dark:` 变体由祖先 `.dark` 类触发（不是媒体查询） |
| 42–91 | `@theme inline`：`--color-{background,foreground,card,card-foreground,popover,popover-foreground,primary,primary-foreground,secondary,secondary-foreground,muted,muted-foreground,accent,accent-foreground,destructive,border,input,ring}`、`--color-chart-{1..5}`、`--color-sidebar{,-foreground,-primary,-primary-foreground,-accent,-accent-foreground,-border,-ring}`、`--color-status-{running,waiting,blocked,done,failed,info}`、`--font-sans`（`var(--font-geist-sans)` + 中文回退字体）、`--font-mono`、`--shadow-card`、`--radius-{sm,md,lg,xl}`（由 `--radius` 推算） | 这是 `bg-card`、`text-status-waiting`、`shadow-card`、`rounded-lg` 等工具类的来源；与 Vben 自己的 token 名可能冲突，需要对表 |
| 93–138 | `:root`（亮色）：`--radius: 0.75rem`，全套颜色变量，6 个 `--status-*`（oklch），`--elevation-card`，`--card-glass`（`color-mix(in oklab, var(--card) 72%, transparent)`） |  |
| 140–180 | `.dark`：深色值（含 `--status-*`、`--elevation-card`） |  |
| 183–209 | `.warm`：暖白配色，只覆盖基础色与 sidebar 色，不覆盖 destructive / chart / status |  |
| 217–263 | `.high-contrast`：叠在 `.dark` 之上；纯黑白 + 黄色强调；`.high-contrast *:focus-visible` 3px 黄色轮廓 |  |
| 274–319 | 自定义类 `.glass-card`、`.glass`、`.hover-lift`（含 reduced-motion 关闭）、`.custom-scrollbar`（webkit 滚动条，内部用 `@apply`） | 见 5.2 使用量 |
| 322–396 | keyframes `pulse-green` / `pulse-amber` / `pulse-red` 与 `.status-dot-{green,amber,red,amber-slow,amber-fast,red-fast}`；`worker-status-breathe`；`deleting-breathe`（`.worker-card-deleting`）；`deleting-progress`（`.deleting-progress-indicator`）；reduced-motion 下全部停用 |  |
| 399–407 | `.shimmer` + keyframes `shimmer` |  |
| 412–423 | `.animate-none` / `.animate-slow` / `.animate-fast`：挂在 body 上，改写所有后代的 transition/animation 时长 | 由 `lib/theme/apply.ts` 切换 |
| 426–482 | 背景效果 `.bg-gradient`、`.bg-mesh`、`.bg-noise::before`、`.bg-particles::before`；`html[data-bg-type=...] body .bg-background { background-color: transparent }` | 依赖运行时变量 `--gradient-dir`、`--bg-gradient-{start,mid,end}`、`--bg-mesh-color-{1,2,3}`、`--bg-noise-opacity`、`--bg-particle-density` |
| 488–506 | `html[data-surface-transparency]:not([data-surface-transparency="1"])` 下 `.glass-card`、`.card`、`[class*="bg-card"]` 变半透明 | 依赖 `--surface-transparency`、`--glass-blur` |
| 512–518 | keyframes `wtSessionPulse` + `.wt-session-pulse` |  |
| 521–532 | reduced-motion：关闭背景动画、隐藏 noise/particles、停 `.wt-session-pulse` |  |
| 534–541 | `@layer base`：`* { @apply border-border outline-ring/50 }`、`body { @apply bg-background text-foreground }` | 全局 `*` 规则会影响 antdv 组件的边框与 outline，合并时要留意 |

**主题在运行时怎么生效**：`lib/theme/apply.ts`（pure）往 `<html>` 上切 `dark` / `high-contrast` / `warm` 类，用 `style.setProperty` 写入主题定义里的 CSS 变量以及 `--radius`、`--spacing`、`font-family`、`--gradient-dir`、`--bg-gradient-*`、`--bg-mesh-color-*`、`--bg-noise-opacity`、`--bg-particle-density`、`--surface-transparency`、`--glass-blur`；设置属性 `data-theme`、`data-animation-speed`、`data-bg-type`、`data-surface-transparency`、`data-backdrop-blur`、`data-noise-opacity`、`data-particle-density`、`data-body-class`；往 `<body>` 上切 `animate-none/slow/fast`、`bg-gradient/mesh/noise/particles`、`glass-surfaces`（透明度 < 0.95 时）以及主题自带的 `bodyClass`。其中 `glass-surfaces` 在 globals.css 里没有对应规则。`lib/theme/init-script.ts` 是同一逻辑的首屏内联版（防闪烁），原应用由 `src/app/layout.tsx` 注入 `<head>`。`layout.tsx` 里 `<html lang="zh-CN" class="{geistSans.variable} {geistMono.variable} font-sans" suppressHydrationWarning>`、`<body class="antialiased">`。

### 5.2 组件依赖的自定义类名

"使用文件数"是 `src` 下非测试 ts/tsx 中把该类名作为完整单词出现的文件数。

| 类名 | 使用文件数 | 位置 |
|---|---|---|
| `glass-card` | 26 | components/dashboard 24、components/ui 1（card.tsx）、lib/interaction-states.ts 1 |
| `custom-scrollbar` | 22 | components/dashboard 22 |
| `shimmer` | 7 | components/dashboard 7 |
| `hover-lift` | 6 | components/dashboard 4、components/ui 1、lib/interaction-states.ts 1 |
| `a2ui-message` | 2 | components/dashboard 2 |
| `status-dot-green`、`status-dot-amber`、`status-dot-amber-slow`、`status-dot-amber-fast`、`status-dot-red-fast` | 各 1 | components/dashboard |
| `status-dot-red` | 0 | CSS 里有定义，源码无使用 |
| `worker-status-breathe`、`wt-session-pulse` | 各 1 | components/worker-session-dot.tsx |
| `worker-card-deleting`、`deleting-progress-indicator` | 各 1 | components/dashboard |
| `animate-none` / `animate-slow` / `animate-fast`、`bg-gradient` / `bg-mesh` / `bg-noise` / `bg-particles` | 各 1 | 只在 lib/theme/apply.ts 里用 classList 切换 |
| `glass` | 0 | 作为类名无使用；components/ui/card.tsx 的 `variant="glass"` 用的是 `bg-[var(--card-glass)] shadow-card backdrop-blur-xl` |
| `matrix-message-content` | 1 | chat/markdown-message.tsx 输出；被 agent-conversation.module.css 选中；globals.css 里没有它的规则 |

语义状态色工具类（`text-/bg-/border-status-*` 等）的使用文件数：status-waiting 25、status-done 13、status-failed 9、status-info 9、status-running 2、status-blocked 2。`hooks/use-status-colors.ts` 用探针元素解析 `var(--status-*)` 的计算值，给图表等需要具体颜色的地方用。

### 5.3 CSS Modules（2 个）

| 文件 | 行 | 使用方 | 内容 |
|---|---|---|---|
| `src/components/dashboard/workspace.module.css` | 42 | `agent-teams-dashboard.tsx`：`styles.workspace` | 一个本地类 `.workspace`，其下全是 `:global(...)` 选择器：`[data-slot='card']`、`[data-slot='tabs-list']`、`[data-slot='tabs-trigger']`、`table th`、`[data-slot='input']`、`[data-slot='select-trigger']`、`[data-slot='button']`、`svg.lucide` |
| `src/components/dashboard/sections/chat/agent-conversation.module.css` | 154 | `chat/ChatPanel.tsx`：`styles.conversation` | 一个本地类 `.conversation`，其下用 `:global(...)` 选中 `[data-chat-timeline-item]`、`[data-chat-typing]`、`[data-chat-composer]`、`[data-chat-composer-frame]`、`[data-chat-message]`（值 `user` / `agent`）、`[data-chat-avatar]`、`[data-chat-message-meta]`、`[data-chat-bubble]`、`[data-chat-send]`、`[data-testid='run-process']`、`[aria-label='消息操作']`、`.matrix-message-content`；含 `max-width: 767px` 媒体查询 |

这两个模块都靠**属性选择器**命中后代：前者依赖 shadcn 包装组件输出的 `data-slot` 属性和 lucide 的 `svg.lucide` 类，换成 antdv-next 与别的图标库后这些选择器全部失效，需要按新的 DOM 重写；后者依赖聊天组件自己输出的 `data-chat-*` 属性，Vue 组件保持同名属性即可原样复用。Vite 原生支持 `*.module.css`。另有一处第三方样式：`loop-canvas.tsx` import `@xyflow/react/dist/style.css`。

### 5.4 `components.json` 与 `postcss.config.mjs`

- `components.json`（shadcn）：`style: "new-york"`、`rsc: true`、`tsx: true`；`tailwind.config: ""`、`tailwind.css: "src/app/globals.css"`、`baseColor: "neutral"`、`cssVariables: true`、`prefix: ""`；别名 `components → @/components`、`utils → @/lib/utils`、`ui → @/components/ui`、`lib → @/lib`、`hooks → @/hooks`；`iconLibrary: "lucide"`。`src/components/ui/` 下有 24 个包装组件（alert-dialog、alert、avatar、badge、button、card、combobox、dialog、dropdown-menu、input、label、popover、progress、scroll-area、select、separator、sheet、skeleton、sonner、switch、table、tabs、textarea、tooltip）外加 2 个测试。Vue 侧不需要这个文件。
- `postcss.config.mjs`：只有一个插件 `@tailwindcss/postcss`。
- 版本：`tailwindcss` ^4.3.3、`@tailwindcss/postcss` ^4.3.3、`tw-animate-css` ^1.3.5。

## 6. vitest 配置（Job 5）

版本：`vitest` ^5.0.2、`vite` ^7.3.6、`jsdom` ^29.1.1、`@vitest/coverage-v8` ^5.0.2、`@testing-library/react` ^16.3.3、`fast-check` ^4.5.3。另声明了 `@testing-library/dom` ^10.4.2、`@testing-library/jest-dom` ^7.0.1（jest-dom 只在组件测试里按文件 import，共 130 个文件；lib/hooks 的测试没有用到，setup 文件也没有全局引入）。脚本：`test` = `vitest run`，`test:integration` = `vitest run src/__tests__/integration`（脚本本身没有带 `--config`），`test:coverage` = `vitest run --coverage`，`test:watch` = `vitest`，`typecheck` = `tsc --noEmit`。

| 项 | `vitest.config.ts` | 移植处理 |
|---|---|---|
| environment | `jsdom`（默认）；单个文件用 `// @vitest-environment node` 覆盖（范围内 23 个） | 保持 |
| globals | 未开启 | 保持（测试已显式 import vitest API） |
| setupFiles | `./vitest.setup.ts` | 原样复制，见下 |
| include / exclude | `src/**/*.test.{ts,tsx}`；排除 `src/__tests__/integration/**` | 按新目录调整 |
| alias | `@` → `./src`；另把 `react`、`react-dom`、`react/jsx-runtime`、`react/jsx-dev-runtime` 钉到本仓库 node_modules，`dedupe: [react, react-dom]` | **`@` → 源码根的别名必须保留**（测试里 `vi.mock('@/lib/...')` 和源文件的 `@/` import 都依赖它）；react 相关别名不需要 |
| css | `css.postcss.plugins: []`（测试时不跑 Tailwind） | 保持 |
| NODE_ENV | 配置文件顶部强制 `process.env.NODE_ENV = 'test'`（原因写在注释里：环境继承了 production，React 生产构建没有 `act`） | Vue 不需要 |
| mocks | 配置层没有全局 mock；mock 都写在各测试文件里（`vi.mock`、`vi.stubEnv`、`vi.stubGlobal('fetch', ...)`） |  |
| coverage | provider v8；include `src/lib/theme/**`、`src/lib/plugins/**`、`src/lib/section-store.ts`、`src/plugins/**`、`src/components/theme/**`、`src/components/plugins/**`、以及 rbac-engine / audit-log / minio-client / homeserver-allowlist / skill-center-storage / skill-package；按文件设阈值（rbac-engine lines 100 / branches 92，minio-client 100，homeserver-allowlist 96/96，audit-log 89，skill-package 88，skill-center-storage 39） | 浏览器侧只剩 rbac-engine 与 skill-package 两条阈值有意义，其余是 server 文件 |

**`vitest.setup.ts`**：如果 `globalThis.localStorage` 不是一个带 `setItem` 方法的对象，就用内存实现 `MemoryStorage`（getItem / setItem / removeItem / clear / key / length）替换它；并注册 `afterEach` 清空 localStorage。文件注释说明了原因：Node ≥25 默认的 webstorage 在没有有效 `--localstorage-file` 时给出一个缺方法的桩对象，jsdom 29 的 window 与测试全局是同一对象，导致所有 persist store 的测试报 `storage.setItem is not a function`。这个文件与框架无关，原样复制。注意它只垫了 localStorage，没有处理 sessionStorage。

**`vitest.integration.config.ts`**：environment `node`；只 include `src/__tests__/integration/storage-regression.test.ts`；`testTimeout: 60_000`；别名 `@`、`react`、`react-dom`。它跑的是连真实后端的回归测试，与前端移植无关。

**测试移植的前提条件小结**：保留 `@` 别名；保留 `process.env.NEXT_PUBLIC_*` 的读法（`lib/human-files-api.test.ts` 用 `vi.stubEnv('NEXT_PUBLIC_BASE_PATH', ...)`，`lib/preview-limit.test.ts` 改 `NEXT_PUBLIC_ARTIFACT_PREVIEW_MAX_BYTES`）；devDependencies 里加 `fast-check`；store 提供 `getState()/setState()` 门面；`lib/a2ui/__snapshots__/normalize-runtime-matrix.test.ts.snap`（35 条）与测试文件保持相对位置。

## 7. 附：不在 hooks 里、直接写在组件中的 query key

这部分超出 lib/hooks 的范围，列出来是因为它们与 hooks 里的 key 共用同一个缓存命名空间，改写 composable 时要一并考虑。组件侧直接调用 `useQuery` / `useMutation` / `useInfiniteQuery` / `useQueries` 的非测试文件有 19 个，调用 `invalidateQueries` / `setQueryData` / `getQueryData` 的有 16 个。下表是对单行写法 `queryKey: [...]` 的 grep 结果，跨行写法不在内，**不保证穷尽**。

| key 前缀 | 出现的组件文件 |
|---|---|
| 与 hooks 共用：`agentteams-workers`、`agentteams-managers`、`agentteams-models`、`agentteams-ai-routes`、`agentteams-infrastructure` | teams-section.tsx、team-agents/team-agents-section.tsx、manager-model-setup.tsx、settings/backend-tab.tsx |
| `agentteams-human-config`、`agentteams-human-quota`、`agentteams-human-detail`、`agentteams-human-sync` | humans/human-drawer.tsx、human-detail-dialog.tsx、human-sync-panel.tsx |
| `human-files`、`human-files-recursive`、`human-trash`、`chat-personal-human` | humans/human-files-panel.tsx、chat/components/PersonalFilePicker.tsx |
| `agentteams-worker-skills`、`agentteams-team-attention` | workers/worker-skill-assign.tsx、team-agents/team-agents-section.tsx |
| `chat-workflow-live`、`room-files`、`room-release-state`、`artifact-comments` | chat/agent-presence-card.tsx、chat/views/workflow-card.tsx、chat/components/RoomTasksPanel.tsx、chat/views/room-files-panel.tsx、chat/review-report-card.tsx、projects/release-controls.tsx、projects/artifact-comment-panel.tsx |
| `manager-model-status` | manager-model-setup.tsx、chat/manager-model-gate.tsx |
| `task-detail`、`loops-run-instances` | tasks-section.tsx、loops-section.tsx |
| `traces`、`trace`、`trace-resources`、`observability-config` | tracing-section.tsx、tracing-settings-dialog.tsx |
| `millforge-index`、`module-installed` | teams/millforge/millforge-modules-tab.tsx |

## 8. JSON 文件字段说明

`06-lib-hooks-classification.json` 是一个数组，366 条。任务书要求的 7 个字段每条都有；其余是附加字段。

| 字段 | 适用 | 含义 |
|---|---|---|
| `path` | 全部 | 仓库相对路径 |
| `class` | 全部 | `pure` / `store` / `react` / `server` / `mixed` / `test` |
| `tests` | 全部 | 源文件：对应的主测试文件（同名优先，否则取专门测它的那个），没有则 null；测试文件恒为 null |
| `envVars` | 全部 | 文件里读取的 `process.env.*` 变量名（server 文件列的是服务端变量） |
| `directFetchCount` | 全部 | `fetch(` 调用点个数 |
| `importsStores` | 全部 | 运行时 import 的 store hook 名（不含自己定义的） |
| `notes` | 全部 | 中文说明 |
| `copyMode` | 源文件 | `verbatim`、`verbatim+env-shim`、`verbatim-if-store-facade`、`rewrite-imports`、`verbatim-or-replace`、`verbatim-if-envelope-kept`、`rewrite-pinia`、`verbatim-keep-zustand-vanilla-or-rewrite`、`rewrite-vue`、`split`、`drop`、`skip` |
| `blockers` | 源文件 | 阻碍原样复制的具体项：`env:VAR`、`import:路径[类别](type/runtime)`、`third:包`、`json:package.json`、`store:direct/transitive`、`bare-fetch:n`、`global:React` |
| `reach` | 源文件 | 见第 0 节 |
| `level` | pure / store / mixed | 第 3 节的复制层级 |
| `storeCoupling` | pure | `direct` / `transitive` / null |
| `imports` | 源文件 | 本地 import 列表：`{ path, typeOnly, class }`，class 为 `outside` 表示在 lib/hooks 之外 |
| `thirdParty` / `thirdPartyTypeOnly` | 源文件 | 运行时 / 仅类型 import 的第三方包 |
| `extraTests` | 源文件 | 除 `tests` 外还专门测它的测试文件 |
| `store` | store | `{ name, stateFields, actions, persist, imperative }` |
| `reactKind` | react | `thin-query`、`thin-query+orchestration`、`effect-logic`、`effect-logic(heavy)`、`memo-wrapper`、`component`、`plugin-abi`、`provider`、`context` |
| `bareApiFetchCount` | 部分 | 不经 `apiUrl()` 的裸 `/api/...` fetch 处数 |
| `source` / `sources` | test | 被测源文件 |
| `env` / `envExplicit` | test | `jsdom` 或 `node`；是否由文件头注释显式指定 |
| `portability` | test | 见 2.6 |
| `needsRTL` | test | 是否 import `@testing-library/react` |
| `mocks` | test | `mock:模块`、`stubEnv:变量` 等 |
| `storeImperativeCalls` | test | 测试里 store 命令式调用次数 |
| `lines` | 全部 | 行数 |

