# B1 · hooks → composables 对照清单

范围：源 `ref/dashboard/src/hooks/*.ts`（非测试文件 44 个）→ 目标 `apps/web-antdv-next/src/agentteams/hooks/*.ts`（下文路径都省略这两个前缀）。任务书写的"43 个"是统计口径问题（`use-latest-versions.ts` 文件名里含 `test` 字样被排除），目录里实际是 44 个，全部已转写。

通用约定（下表不再逐行重复）：

- 文件名、导出名与源 1:1。查询类 composable 直接返回 vue-query 结果（`data` / `isLoading` / `error` / `isError` 等是 ref，脚本里要 `.value`，模板里自动解包；`refetch` / `mutate` / `mutateAsync` 是普通函数）。
- 源里"随 props / state 变化"的入参改为 `MaybeRefOrGetter`（可传值、ref、getter），内部 `toValue`；动态 `queryKey` 一律 `computed`，`enabled` 用 getter 或 `computed`。
- `queryKey`、`refetchInterval`、`staleTime`、`retry`、`placeholderData`、`throwOnError`、失效键、乐观更新与回滚、toast / 通知 / 审计文案逐字与源一致（脚本逐文件比对过字符串与数字字面量，差异只来自 inventory 06 §1.1 的 lib 拆分）。
- `useQueryClient()` 只在 composable 调用时（setup 内）取一次。
- 源里 `useEffect(…, [])` 的挂载副作用改为在 composable 调用时（setup 内）或 `watch(…, { immediate: true })` 里执行，清理走 `onScopeDispose` / watcher 的 `onCleanup`。时机上从"首次渲染提交后"提前到"setup 期间"，下表记为"副作用时机提前"。
- 源里绕过 `apiUrl()` 直接写裸路径的 `fetch('/api/…')`，改为 `atFetch` 且**路径字符串原样保留**（不补 `apiUrl()`），下表记为"裸路径"。

## 1. 对照表

### 1.1 资源列表类查询

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| use-agentteams-status.ts | use-agentteams-status.ts | `useAgentTeamsStatus()`：键 `['agentteams-health']`；`checkHealth(store.controllerUrl)`（每次请求时读 store）；轮询 15 000；`retry 1`；`placeholderData 'checking'`；`throwOnError false` | 已转写 |  |
| use-agentteams-version.ts | use-agentteams-version.ts | `useVersion()`：键 `['agentteams-version']`；轮询 300 000；`retry 1`；占位沿用上次数据 | 已转写 |  |
| use-agentteams-cluster-status.ts | use-agentteams-cluster-status.ts | `useClusterStatus()`：键 `['agentteams-cluster-status']`；轮询 15 000；`retry 1`；占位 `previousData ?? { kubeMode:false, totalWorkers:0, totalTeams:0, totalHumans:0 }` | 已转写 |  |
| use-agentteams-workers.ts | use-agentteams-workers.ts | `useWorkers()`：键 `['agentteams-workers']`；轮询 15 000；`retry 1`；占位沿用上次数据 | 已转写 |  |
| use-agentteams-teams.ts | use-agentteams-teams.ts | `useTeams()`：键 `['agentteams-teams']`；轮询 15 000；`retry 1`；占位沿用上次数据 | 已转写 |  |
| use-agentteams-managers.ts | use-agentteams-managers.ts | `useManagers()`：键 `['agentteams-managers']`；仅 `userLevel >= 3` 时启用；轮询 15 000；`retry 1`；占位沿用上次数据 | 已转写 | `enabled` 是 `computed`，`userLevel` 变化时自动启停 |
| use-agentteams-humans.ts | use-agentteams-humans.ts | `useHumans()`：键 `['agentteams-humans']`；仅 `userLevel >= 3` 时启用；轮询 15 000；`retry 1`；占位沿用上次数据 | 已转写 | 同上 |
| use-agentteams-infrastructure.ts | use-agentteams-infrastructure.ts | `useInfrastructure()`：键 `['agentteams-infrastructure']`；轮询 30 000；`retry 1`；占位沿用上次数据 | 已转写 |  |
| use-coding-runs.ts | use-coding-runs.ts | `useCodingRuns()`：键 `['agentteams-coding-runs']`；轮询 30 000；`retry 1`；占位沿用上次数据 | 已转写 |  |
| use-agentteams-consumers.ts | use-agentteams-consumers.ts | `useConsumers()`：键 `['agentteams-consumers']`；轮询 30 000；`retry`：非"端点不支持"错误且 `failureCount < 1` 才重试；占位沿用上次数据。端点不支持（405）时 `data` 置 `[]`、`error` 置 `null`、`isError` 置 `false`，另给 `listUnsupported` | 已转写 | 返回 `{ ...query, data, error, isError, listUnsupported }`，被覆盖的四项是 `ComputedRef` |
| use-agentteams-logs.ts | use-agentteams-logs.ts | `useLogs(component, options?)`：键 `['agentteams-logs', component, options]`；`component` 为空不发请求；轮询 5 000；`retry 1`；占位沿用上次数据 | 已转写 | `options` 整个对象作为一个 `MaybeRefOrGetter`（键里就是整个对象，与源一致） |
| use-dashboard-runtime.ts | use-dashboard-runtime.ts | `useDashboardRuntime()`：键 `['dashboard-runtime']`；`GET apiUrl('/api/dashboard/runtime')`，非 2xx 抛 `无法获取 Dashboard 运行信息`；轮询 60 000；`retry 1`。导出类型 `DashboardRuntimeInfo` | 已转写 |  |
| use-latest-versions.ts | use-latest-versions.ts | `useLatestVersions()`：键 `['dashboard-latest-versions']`；`GET apiUrl('/api/dashboard/latest-versions')`，非 2xx 抛 `无法获取最新版本信息`；轮询 3 600 000；`staleTime 1 800 000`；`retry 1`。导出类型 `LatestVersionInfo`、`LatestVersionsResponse` | 已转写 |  |
| use-higress-console-access.ts | use-higress-console-access.ts | `useHigressConsoleAccess()`：键 `['higress-console-session']`；`GET apiUrl('/api/auth/session')`（`credentials: 'same-origin'`），非 2xx 视为未登录；轮询 30 000；`retry false`。`canManage` = 已登录且 `level === 3`；`reason`：加载中无文案 / 未登录 `请先登录后再使用模型管理。` / 级别不足 `模型网关管理需要 L1 管理员权限。` | 已转写 | 返回 `{ canManage, isLoading, reason }` 三项都是 ref |
| use-deployment-mode.ts | use-deployment-mode.ts | `useDeploymentMode()`：内部用 `useVersion()` + `useClusterStatus()`，另查 `['agentteams-mode']`（`GET apiUrl('/api/agentteams/mode')`，不轮询，`retry 1`）。优先级：mode 接口 `source==='env'` > 控制器 `kubeMode`（version 优先于 cluster-status）> mode 接口兜底 > `null`。`isLoading` 为三者之或 | 已转写 | 返回 `{ mode, isKube, isEmbedded, isLoading }` 四项都是 `ComputedRef` |
| use-chat-room-access.ts | use-chat-room-access.ts | `useChatRoomAccess()`：键 `['chat-room-access', homeserver, userId, syncGeneration]`；仅 Matrix 已登录且 homeserver / token / userId 齐全时启用；`staleTime 15 000`；轮询 15 000；`retry 1`。`state`：未连接 `disconnected` / 出错 `error` / 有数据 `joined` / 其余 `checking` | 已转写 | 返回 `{ joinedRooms, state, refetch }`，前两项 `ComputedRef`。换账号时键变化，中间态 `joinedRooms` 为 `undefined`（有用例覆盖） |
| use-audit-events.ts | use-audit-events.ts | `useAuditEvents(query?, options?)`：键 `['audit-events', query]`；`GET /api/agentteams/audit?from&to&entityType&limit`（`credentials: 'same-origin'`）；403 → `{ success:false, error:'需要管理员权限', observedLevel, requiredLevel(默认 3) }` 不抛错；其它非 2xx → `{ success:false, error: 响应文本 或 'HTTP <status>' }`；轮询默认 15 000，可由 `options.refetchInterval` 覆盖（含 `false`）；`staleTime 10 000`；`options.enabled` 默认 `true`。导出类型 `AuditEvent`、`AuditQuery`、`AuditEventsResponse` | 已转写-有偏差 | 裸路径。`query` 整个对象是一个 `MaybeRefOrGetter`；`options.enabled` / `options.refetchInterval` 各自是 `MaybeRefOrGetter` |

### 1.2 模型 / MCP / 技能 / 存储 / Nacos

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| use-agentteams-models.ts | use-agentteams-models.ts | `useModels(enabled=true)`：键 `['agentteams-models']`，轮询 30 000，`retry 1`，占位沿用上次数据。`useAiRoutes(enabled=true)`：键 `['agentteams-ai-routes']`，同上。`useCreateModel` / `useUpdateModel` / `useDeleteModel`：成功后失效 `['agentteams-models']`、`['agentteams-ai-routes']`、`['agentteams-model-bindings']`。`useCreateAiRoute` / `useUpdateAiRoute` / `useDeleteAiRoute`：成功后失效 `['agentteams-ai-routes']`、`['agentteams-model-bindings']` | 已转写 | `enabled` 可传 ref/getter |
| use-agentteams-models.ts | use-agentteams-models.ts | `useSglangModels(enabled=true)`：键 `['agentteams-sglang-models']`；`GET /api/agentteams/sglang-models`（`cache: 'no-store'`），非 2xx 返回 `{ enabled:true, models:[] }` 不抛错；轮询 60 000；`retry 1`。导出类型 `SglangModelsResponse` | 已转写-有偏差 | 裸路径 |
| use-model-selection.ts | use-model-selection.ts | `useModelSelection()`：组合 `useModels` + `useAiRoutes` + `useSglangModels` → `buildModelSelectionOptions(aiRoutes, providers, sglangModels)`；`isLoading` = models 或 routes 加载中；`sessionIssue`：错误消息命中会话类正则 → `需要管理员 Console 登录（Higress Console 会话缺失或已失效）`，否则原消息，空消息 → `加载 Higress 模型数据失败`，无错 `null` | 已转写 | `ModelSelection` 五个字段都是 `ComputedRef` |
| use-gateway-route-catalog.ts | use-gateway-route-catalog.ts | `useGatewayRouteCatalog()`：调用时拉一次 `GET /api/agentteams/gateway/ai-routes`（`cache: 'no-store'`）；404 → `off:true`；403 → `noAccess:true`；其它非 2xx / 异常 → 空列表；初始 `loading:true`；作用域销毁后丢弃迟到的响应。导出类型 `GatewayRouteUpstream`、`GatewayRouteInfo`、`GatewayRouteCatalogState` | 已转写-有偏差 | 裸路径；返回 `Readonly<ShallowRef<GatewayRouteCatalogState>>`（整个状态对象一个 ref，取字段用 `state.value.routes`）；副作用时机提前 |
| use-agentteams-mcps.ts | use-agentteams-mcps.ts | `useMcpServers()`：键 `['agentteams-mcps']`，取 `data.servers`，占位 `[]`。`useMcpServer(name)`：键 `['agentteams-mcp', name]`，`name` 为空不请求，请求失败返回 `null`，占位 `null`。`useCreateMcpServer` / `useUpdateMcpServer` / `useDeleteMcpServer`：成功后失效 `['agentteams-mcps']`。`useTestMcpServer`：只发请求不失效 | 已转写 | `name` 可传 ref/getter |
| use-mcp-catalog.ts | use-mcp-catalog.ts | `useMcpCatalog()`：调用时拉一次 `GET /api/agentteams/mcp-catalog`（`cache: 'no-store'`）；404 → `off:true`；其它非 2xx / 异常 → 空；成功时按 `name` 建 `workersByServer`（跳过无 `name` 的项）；初始 `loading:true`；作用域销毁后丢弃迟到的响应。re-export `trustedCatalogServerNames`、类型 `MCPWorkerRef` / `MCPCatalogServer` / `MCPCatalogState`（来自 `@/lib/mcp-catalog-types`） | 已转写-有偏差 | 裸路径；返回 `Readonly<ShallowRef<MCPCatalogState>>`；副作用时机提前 |
| use-skill-center.ts | use-skill-center.ts | `useSkills(search?, source?, page?, pageSize?)`：键 `['agentteams-skills', 查询串]`，查询串 `search`、`source`（有值才带）+ `page`（默认 1）+ `pageSize`（默认 200），占位 `{ skills:[], total:0 }`。`useSkill(name)`：键 `['agentteams-skill', name]`，空名不请求，失败返回 `null`。`useCreateSkill({ file, overwrite=false })` / `useUpdateSkill({ name, data })` / `useDeleteSkill(name)`：成功后失效 `['agentteams-skills']` | 已转写 | 四个入参各自可传 ref/getter |
| use-agentteams-worker-skills.ts | use-agentteams-worker-skills.ts | `useWorkerSkills(workerName)`：键 `['agentteams-worker-skills', workerName, runtime ?? 'unknown']`（runtime 取自 `useWorkers()` 缓存）；`workerName` 为空不请求；已知 runtime 时带上，否则不带；`retry 1`；占位沿用上次数据 | 已转写 | `workerName` 可传 ref/getter |
| use-agentteams-worker-skills.ts | use-agentteams-worker-skills.ts | `useUploadWorkerSkill()`：三步——(1) 上传包且 `restart:false`，失败直接抛；(2) 重新读 worker，`spec.skills` 不含则追加，失败记 `specError`（默认文案 `spec.skills 更新失败`）不抛；(3) 仅当 spec 更新成功且 `reloadAfterSpec !== false` 时重启，失败记 `reloadError`（`Worker 重启未确认` / `Worker 重启失败`）不抛。成功后失效 `['agentteams-worker-skills', workerName]`、`['agentteams-workers']`。导出类型 `UploadWorkerSkillResult`、`UploadWorkerSkillOptions` | 已转写 | 6 个用例覆盖三步各分支 |
| use-agentteams-storage.ts | use-agentteams-storage.ts | 查询：`useBuckets()` `['agentteams-buckets']`；`useObjects(bucket, prefix?)` `['agentteams-objects', bucket, prefix]`（bucket 空不请求）；`useWorkerFiles(workerName, prefix?)` `['agentteams-worker-files', workerName, prefix ?? '']`；`useTeamFiles(teamName, prefix?)` `['agentteams-team-files', teamName, prefix ?? '']`；以上 `retry 1`、占位沿用上次数据、不轮询。`useBucketStats(bucket)` `['agentteams-bucket-stats', bucket]`，轮询 30 000，占位沿用上次数据 | 已转写 | 入参均可传 ref/getter |
| use-agentteams-storage.ts | use-agentteams-storage.ts | 变更与失效：`useUploadTeamFile` → `['agentteams-team-files', teamName]`；`useUploadWorkerFile` → `['agentteams-worker-files', workerName]`；`useDeleteObject` / `useUploadObject` → `['agentteams-objects', bucket]`；`useCreateBucket` / `useDeleteBucket` → `['agentteams-buckets']`；`useBulkDeleteObjects` → `['agentteams-objects', bucket]` + `['agentteams-bucket-stats', bucket]`；`useDownloadObjectUrl` 只返回 URL、不失效 | 已转写 |  |
| use-nacos-config.ts | use-nacos-config.ts | `useNacosConfig()`：键 `['agentteams-nacos-config']`。`useUpdateNacosConfig()`：成功后失效 `['agentteams-nacos-config']`。`useNacosSync()`：成功后失效 `['agentteams-nacos-config']`、`['agentteams-skills']` | 已转写 |  |
| use-nacos-events.ts | use-nacos-events.ts | `useNacosEvents()`：建 `EventSource('/api/agentteams/skills/nacos/events')`；`open` → `connected=true` 并把退避重置为 5 000；`message` → 解析后追加，只保留最近 100 条，解析失败忽略；`error` → `connected=false`、关闭、按 5 000 起步翻倍（上限 60 000）重连；销毁时关闭**最新**实例并清重连定时器 | 已转写-有偏差 | 源里无生产引用。URL 经 `resolveApiUrl()` 加基址前缀（`EventSource` 不走 `atFetch`）；事件用 `addEventListener` 绑定；`SyncEvent` 类型源自未迁移的服务端 `lib/nacos-sync-engine`，这里就地声明并导出。返回 `{ events: ShallowRef<SyncEvent[]>, connected: Ref<boolean> }`。按任务约定源测试 `use-nacos-events.test.ts` 不迁 |

### 1.3 项目 / 任务看板

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| use-projects.ts | use-projects.ts | `useProjects(enabled=true)`：键 `['agentteams-projects']`；轮询 15 000；`retry 1`；占位沿用上次数据；`throwOnError false` | 已转写 | `enabled` 可传 ref/getter |
| use-projects.ts | use-projects.ts | `useProjectWorkflow(projectId, teamId?)`：键 `['agentteams-project-workflow', teamId ?? 'any', projectId ?? 'none']`；`includeTasks:true`；`projectId` 为空不请求；轮询 15 000；`retry 1`；`throwOnError false` | 已转写 | 两个入参可传 ref/getter |
| use-projects.ts | use-projects.ts | `usePauseProject` / `useResumeProject` / `useReplanProject` / `useCancelProjectTask`：成功后先把返回的 workflow 写入 `['agentteams-project-workflow', 请求时的 teamId ?? 'any', projectId]`（用请求参数里的 teamId，不用响应里的），再失效同一个键和 `['agentteams-projects']` | 已转写 |  |
| use-projects.ts | use-projects.ts | `useApiTaskBoard()`：`useProjects()` 取前 20 个项目，每个项目一条 `['agentteams-project-workflow', team_id ?? 'any', project_id]`（`retry 1`、`staleTime 15 000`、`throwOnError false`，降级时停用）；`degraded` = 列表返回 `degraded===true` 或列表请求失败；`workflowToBoard` 映射；`refetch()` 先失效 `['agentteams-project-workflow']` 再重拉列表 | 已转写 | 返回 `{ tasks, projects, degraded, degradedReason, isLoading, isRefetching, refetch }`，前六项是 ref |
| use-projects.ts | use-projects.ts | re-export `workflowToBoard`（`@/lib/project-board`） | 已转写-有偏差 | 另多 re-export 了 `projectActivityTs`（源里未导出，inventory 06 §1.1 改为导出），不影响既有 import |
| use-assistant-task-feed.ts | use-assistant-task-feed.ts | `useAssistantTaskFeed(room?, enabled=true)`：`useProjects(enabled)`；按房间过滤项目（无房间 / 运营角色 / 项目无 `team_id` / `team_id` 命中 `parentTeam`、`team.name`、`team.teamName` 之一）；每个项目一条 workflow 查询，键同上，`enabled && !degraded` 才启用，未完成时轮询 15 000、`completed` 后停，`staleTime 15 000`，`retry 1`；`refresh()` 重拉列表并失效 `['agentteams-project-workflow']`。导出类型 `AssistantTaskFeed` | 已转写 | 返回 `{ workflows, loading, degraded, partialError, refresh }`，前四项 `ComputedRef`；`room`、`enabled` 可传 ref/getter |
| use-task-board.ts | use-task-board.ts | `useTaskBoard(options?)`：键 `['team-tasks']`；`GET apiUrl('/api/agentteams/team-tasks/')`（`cache: 'no-store'`），非 2xx 返回空看板 + `error: 'HTTP <status>'` 不抛；`enabled` 默认 `true`；轮询默认 8 000，可覆盖；`retry 1`；占位沿用上次数据 | 已转写 | `options.enabled` / `options.refetchInterval` 各自可传 ref/getter |
| use-task-board.ts | use-task-board.ts | `useInvalidateTaskBoard()`：返回函数，调用即失效 `['team-tasks']` | 已转写 | 返回的是普通函数 |
| use-task-board.ts | use-task-board.ts | `useLogTaskBoardScan(matched, scanned, bucket, error?)`：仅开发环境；有 `error` → `console.warn('[useTaskBoard] error:', …)`；否则有命中或扫描结果时 `console.warn('[useTaskBoard] debug', { bucket, matched, scannedCount })` | 已转写 | 四个入参可传 ref/getter；首次与变化时各打一次 |
| use-task-board.ts | use-task-board.ts | `useMergedTaskBoard(options?)`：持久化看板在前，Matrix 实时事件（`useTaskStore`）补缺；同 `runId` 冲突时保留持久化记录、只用实时的 `status` 覆盖；按 `createdAt` 降序 | 已转写 | 返回 `{ tasks, projects, scannedKeys, matchedPrefixes, bucket, scannedAt, error, isLoading, refetch }`，除 `refetch` 外都是 ref |
| use-task-board.ts | use-task-board.ts | re-export `boardTaskToEntry` 与类型 `PlanItem` `PhasePlan` `TaskStatus` `ProjectStatus` `TaskOutcome` `BoardTask` `BoardProject` `TeamTasksResponse`（`@/lib/task-board-types`） | 已转写 |  |
| use-project-room-ts.ts | use-project-room-ts.ts | `useProjectRoomTimestamps(projects, enabled)`：只对 `createdAt` 为 0 且有 `roomId` 的项目查 `['project-room-ts', roomId]`；`enabled=false` 时零请求、返回空 Map；Matrix 未登录不请求；`staleTime 60 000`；`retry 0`；结果按 `runId` 入 Map | 已转写 | 返回 `ComputedRef<Map<string, number>>`；两个入参可传 ref/getter |

### 1.4 变更类（`use-agentteams-mutations.ts`）

每个 mutation 的 toast / 通知 / 审计文案逐字保留。通知的 `actionUrl`：Worker 类 `resourceHash('workers')`、团队 `resourceHash('teams')`、人类用户 `resourceHash('humans')`、Manager `resourceHash('managers')`、Consumer 类不带。

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| use-agentteams-mutations.ts | use-agentteams-mutations.ts | `useCreateWorker`：成功 → 失效 `['agentteams-workers']`、`['agentteams-cluster-status']`，toast `Worker "<name>" 创建成功`，通知 `Worker 创建成功`，审计 `create`；失败 → toast `Worker "<name>" 创建失败: <原因>`，通知，审计 `create-failed`（error 级） | 已转写 |  |
| 同上 | 同上 | `useDeleteWorker`：失败 → toast `Worker "<name>" 删除失败: <describeWorkerDeleteError>` + 通知；成功 → 失效 `['agentteams-cluster-status']` + 审计 `delete`（**无成功 toast / 通知**，与源一致）；无论成败 `onSettled` 失效 `['agentteams-workers']` | 已转写 | 源即如此，未补成功提示 |
| 同上 | 同上 | `useUpdateWorker({ name, data })`：成功 → 失效 `['agentteams-workers']`、`['agentteams-worker-detail', name]`、`['agentteams-cluster-status']`，toast `Worker "<name>" 更新成功` + 通知；失败 → toast `… 更新失败: <原因>` + 通知 | 已转写 |  |
| 同上 | 同上 | `useWakeWorker(name)`：乐观更新——先取消 `['agentteams-workers']` 在途请求，把该 worker 的 `phase` 改成 `Pending`，保留快照；失败 → 回滚快照，toast `Worker "<name>" 唤醒失败: <原因>` + 通知；成功 → 失效 `['agentteams-cluster-status']`，toast `Worker "<name>" 已唤醒` + 通知 + 审计 `wake`；`onSettled` 失效 `['agentteams-workers']` | 已转写 | 有用例覆盖乐观值、回滚、文案、失效 |
| 同上 | 同上 | `useSleepWorker(name)`：与唤醒同构（乐观 `Pending`、失败回滚）；文案 `休眠失败` / `已休眠`；审计 `sleep` | 已转写 | 有用例覆盖成功路径的失效顺序 |
| 同上 | 同上 | `useEnsureReadyWorker(name)`：成功 → 失效 `['agentteams-workers']`、`['agentteams-cluster-status']`，toast `Worker "<name>" 已请求就绪`，通知 `Worker 就绪请求已发送`；失败 → toast `… 就绪请求失败: <原因>` + 通知 | 已转写 |  |
| 同上 | 同上 | `useCreateTeam`：成功 → 失效 `['agentteams-teams']`、`['agentteams-cluster-status']`，toast `团队 "<name>" 创建成功` + 通知 + 审计 `create`；失败 → toast + 通知 + 审计 `create-failed` | 已转写 |  |
| 同上 | 同上 | `useDeleteTeam(name)`：成功 → 先把该团队从 `['agentteams-teams']` 缓存里剔除，再失效 `['agentteams-teams']`、`['agentteams-cluster-status']`，toast `团队 "<name>" 已删除` + 通知 + 审计 `delete`；失败 → toast `… 删除失败: <原因>` + 通知 + 审计 `delete-failed` | 已转写 |  |
| 同上 | 同上 | `useUpdateTeam({ name, data })`：成功 → 失效 `['agentteams-teams']`，toast `团队 "<name>" 更新成功` + 通知；失败 → toast + 通知 | 已转写 |  |
| 同上 | 同上 | `useCreateHuman`：成功 → 失效 `['agentteams-humans']`、`['agentteams-cluster-status']`，toast `人类用户 "<displayName>" 创建成功`，通知 `用户创建成功`；失败 → toast `用户 "<displayName>" 创建失败: <原因>` + 通知 | 已转写 |  |
| 同上 | 同上 | `useUpdateHuman({ name, data })`：成功 → 失效 `['agentteams-humans']`，toast `用户 "<name>" 已更新` + 通知；失败 → toast + 通知。`useDeleteHuman(name)`：成功 → 失效 `['agentteams-humans']`、`['agentteams-cluster-status']`，toast `用户 "<name>" 已删除` + 通知；失败 → toast + 通知 | 已转写 |  |
| 同上 | 同上 | `useCreateManager`：成功 → 失效 `['agentteams-managers']`、`['agentteams-cluster-status']`，toast `Manager "<name>" 创建成功` + 通知 + 审计 `create`；失败 → toast + 通知 + 审计 `create-failed`。`useDeleteManager(name)`：成功 → 同两键失效，toast `Manager "<name>" 已删除` + 通知 + 审计 `delete`；失败 → toast + 通知 + 审计 `delete-failed`。`useUpdateManager({ name, data })`：成功 → 失效 `['agentteams-managers']`，toast `… 更新成功` + 通知；失败 → toast + 通知 | 已转写 |  |
| 同上 | 同上 | `useCreateConsumer`：成功 → 失效 `['agentteams-consumers']`，**只写通知不弹 toast**，有 `api_key` 时通知里只带掩码后的 key；失败 → toast `Consumer 创建失败: <原因>` + 通知。`useDeleteConsumer(id)` / `useBindConsumer(id)`：成功 → 失效 `['agentteams-consumers']` + 通知（`Consumer <id> 已删除` / `已授权访问 AI 路由`），无成功 toast；失败 → toast + 通知 | 已转写 | 完整 key 由调用方一次性 toast 展示，页面任务照搬 |
| 同上 | 同上 | re-export `maskApiKey`（`@/lib/api-key-mask`） | 已转写 |  |

### 1.5 Matrix（`use-matrix.ts`、`use-global-matrix-sync.ts`）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| use-matrix.ts | use-matrix.ts | re-export（inventory 06 §1.1）：`useTypingStore` `useReceiptStore` `useRoomMetaStore`、类型 `TypingUser` `ReadReceiptEntry` `RoomMeta`（`@/lib/matrix-ephemeral-stores`）；`isMessageReadByOthers` `mergeRawEventsInto` `mergeTimelineEvents` `formatMatrixEvent` `formatMatrixEvents` `isMatrixAgentStatus` `mergeAnswerFragments`、类型 `RoomMember` `DisplayMessage`（`@/lib/matrix-events`） | 已转写 | 页面里 `from '@/hooks/use-matrix'` 的 import 不用改 |
| use-matrix.ts | use-matrix.ts | `useRoomMeta(roomId)`：取单个房间的 meta，空房间号返回 `undefined`。`useMatrixReadReceipts(roomId)`：取该房间其他人的已读回执，无数据时返回同一个空对象 | 已转写 | 返回 `ComputedRef`；`roomId` 可传 ref/getter |
| use-matrix.ts | use-matrix.ts | `useMatrixRoomSearch(roomId, term, { enabled? })`：键 `['matrix-room-search', roomId, 去首尾空格的词]`；`limit 100`；启用条件：`enabled !== false`、已登录、有房间 / homeserver / token、词长 ≥ 2；`staleTime 30 000`；每次真实请求后 `recordSearchProbe(unsupported, reason)` | 已转写 | 三个入参可传 ref/getter |
| use-matrix.ts | use-matrix.ts | `useMatrixMessageSearch(term, { enabled? })`：键 `['matrix-message-search', 去首尾空格的词]`；不限房间；`limit 20`；启用条件同上（无房间项）；`staleTime 30 000` | 已转写 |  |
| use-matrix.ts | use-matrix.ts | `useMatrixRoomMessages(roomId)`：无限查询，键 `['matrix-messages', roomId]`；`dir 'b'`、`limit 50`；首页加载后把同步缓冲区里该房间的事件（`consumeBufferedEvents`）并入第一页；下一页参数 `lastPage.end \|\| undefined`；启用条件：已登录、有房间 / homeserver / token；`staleTime 5 000` | 已转写 | 有用例覆盖空闲、跟随 ref 切房间、缓冲回放。`roomId` 为空时缓存里仍会有一条停用的 `['matrix-messages', null]`（React Query 同样如此） |
| use-matrix.ts | use-matrix.ts | `useMatrixRoomMembers(roomId)`：键 `['matrix-members', roomId]`，`staleTime 30 000`。`useMatrixRoomState(roomId)`：键 `['matrix-state', roomId]`，`staleTime 60 000`。`useMatrixThreadMessages(roomId, threadId)`：键 `['matrix-thread', roomId, threadId]`，`limit 50`，`staleTime 5 000`。`useMatrixReadMarker(roomId)`：键 `['matrix-read-marker', roomId]`，`staleTime 30 000`。启用条件都是已登录且参数齐全 | 已转写 |  |
| use-matrix.ts | use-matrix.ts | `useMatrixSendMessage()`：未登录抛 `Not logged in to Matrix`；成功后失效 `['matrix-messages', roomId]`，回复关系是 `m.thread` 时再失效 `['matrix-thread', roomId, 线程根事件 id]` | 已转写 | 有用例覆盖两种失效与未登录拒绝 |
| use-matrix.ts | use-matrix.ts | `useMatrixSetReadMarker()`：参数不齐静默返回；成功后失效 `['matrix-read-marker', roomId]`。`useMatrixSendReadReceipt()`：参数不齐静默返回；失败只 `console.warn('Failed to send read receipt:', err)`，不打扰界面 | 已转写 |  |
| use-matrix.ts | use-matrix.ts | `useMatrixEditMessage()` / `useMatrixRedactMessage()`：未登录抛错；成功后失效 `['matrix-messages', roomId]`、`['matrix-thread', roomId]`。`useMatrixUploadMedia()`：未登录抛错；不失效 | 已转写 |  |
| use-matrix.ts | use-matrix.ts | `useTypingNotification(roomId, { idleMs=4000, throttleMs=4000 })` → `{ notifyTyping, stopTyping }`：`notifyTyping()` 首次或距上次 ≥ `throttleMs` 才发 `typing:true`，并重置 `idleMs` 空闲计时，到点自动发 `typing:false`；`stopTyping()` 立即发 `typing:false` 并清计时；未在输入时 `stopTyping()` 不发请求；切房间 / 换账号 / 销毁时向**旧**房间发 `typing:false` | 已转写-有偏差 | 清理用 `flush: 'sync'` 的 watcher 实现，保证"停在旧房间"发生在新值生效的同一刻（React 版靠 effect cleanup 捕获旧闭包）。有用例覆盖节流、空闲、切房间、销毁 |
| use-matrix.ts | use-matrix.ts | `useMatrixTypingUsers(roomId)`：该房间正在输入的用户，去掉自己；每 5 000 清一次过期项，销毁时清定时器 | 已转写 | 返回 `ComputedRef<TypingUser[]>`；有用例覆盖过滤与 5 秒清理 |
| use-matrix.ts | use-matrix.ts | `useMatrixLogin()`：调 store 的 `login(homeserver, username, password)`，返回 `false` 时抛 `Login failed` | 已转写 |  |
| use-global-matrix-sync.ts | use-global-matrix-sync.ts | 启停：仅当已登录且有 homeserver / token 时运行；`homeserver` / `accessToken` / `isLoggedIn` / `userId` 任一变化 → 旧循环作废（`cancelled`）、清定时器、`clearConfirmations()`，再按新值重启（`since` 从空开始） | 已转写 | effect 主体由脚本从源文件逐行生成，手改处仅：非空断言 `split(':')[0]!`、两处回调包箭头函数、catch 参数名、`25_000` 数字分隔符 |
| 同上 | 同上 | 长轮询：首次延迟 500 ms 开始；`matrixApi.sync(homeserver, token, since, 25 000, filter)`；成功后 `since = next_batch`、退避归位 1 000 ms，下一轮在 1 000 ms 后；上一轮未返回（`busy`）时只重排不并发；`syncGeneration` 变化（`isStale`）或已取消时不再重排 | 已转写 | `since` 只在闭包里，不落盘（与源一致）；断线后重连沿用旧 `since`，有用例断言 |
| 同上 | 同上 | 失败与退避：任何失败 → `recordSyncFailure(消息)`；延迟按 1 000 → 2 000 → 4 000 → 5 000 → 5 000 ms 翻倍封顶；`errcode === 'M_UNKNOWN'` 且尚未降级 → 去掉自定义 filter、`console.warn('Matrix sync filter rejected by homeserver; falling back to unfiltered sync')`、1 000 ms 后重试（只降级一次）；401 `M_UNKNOWN_TOKEN` 在本循环里按普通失败处理（不登出、不跳转） | 已转写 | 诊断状态走 `@/lib/matrix-sync-buffer`：连续失败 ≥ 2 次 `syncStatusOf` 为 `error`，一次成功即回 `live` |
| 同上 | 同上 | 事件摄入：已打开（缓存里有 `['matrix-messages', rid]`）的房间 → `mergeTimelineEvents` 写入缓存，含线程回复时失效 `['matrix-thread', rid]`；未打开的房间 → 进缓冲区，开房间时回放；重叠批次里的重复事件只保留一份 | 已转写 | 有用例断言每个事件恰好一次（含重叠的 `$e2`） |
| 同上 | 同上 | 其它副作用：typing → `useTypingStore.setTypingUsers`；`m.receipt` → `useReceiptStore.setRoomReceipts`；房间 meta（最后消息预览 / 时间、未读、@我）→ `useRoomMetaStore.setRoomMeta`；工作流事件 → `useTaskStore.upsertTask`；HITL 确认 → `useHitlInboxStore`；邀请 → `useInviteStore.upsertInvite`，加入或离开后 `dropByRoomId`；房间成员 / 状态变化 → 失效 `['matrix-state', rid]`；资源相关变化 → 失效 `['chat-room-access']`、`['agentteams-teams']`、`['agentteams-workers']`、`['agentteams-humans']`；成功时 `recordSyncSuccess(最大事件时间)` | 已转写 | 源测试 16 例原样迁移并全部通过 |
| 同上 | 同上 | 启动时并行跑一次历史加载（`loadHistorical`：`getJoinedRooms` 后逐房间拉最近消息建 meta）与房间名探测（并发上限 6） | 已转写 |  |
| 同上 | 同上 | 单循环守卫：`useGlobalMatrixSync()` 被调用多次（同一 setup 里两次、多个组件、HMR 重入）时全局只跑**一个**同步循环；引用计数，最后一个调用方的作用域销毁时才停；全部释放后再次调用会起一个新循环 | 已转写-有偏差 | 源里每个调用方各跑一个 effect（靠只在根组件调用一次来保证单循环）。实现：模块级 `effectScope(true)` + 计数。循环使用**第一个**调用方的 `QueryClient`；在组件 / 作用域外调用不会登记释放（会一直跑），所以必须在 setup 或 effect scope 里调用 |

### 1.6 会话态 / 审批 / 更新 / 杂项

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| use-worker-session-state.ts | use-worker-session-state.ts | `useWorkerAgentStatusMap()`：从 `useWorkers()` 缓存建 `matrixUserID → { agentStatus, runningTaskCount, lastFinishAt, lastRunAt, phase }`，跳过无 `matrixUserID` 的 worker | 已转写 | 返回 `ComputedRef` |
| 同上 | 同上 | `useSessionTick()`：模块级共享 60 s 时钟（`TICK_MS`），有订阅者才起定时器，最后一个订阅者离开即停 | 已转写 | 返回 `Readonly<ShallowRef<number>>` |
| 同上 | 同上 | `useWorkerSessionState(worker, nowArg?)`：按该 worker 的 1:1 房间是否在输入 + 最后消息时间 + `phase` 推三态；`nowArg` 未给时用共享时钟。`useRoomSessionState(roomId, workerMxid, nowArg?)`：房间号或 mxid 缺失时 `idle`。`useRoomRunningState(roomId, workerMatrixUserIds)`：团队房间只判"是否有 worker 在输入"。`useChatRoomSessionState(roomId, workerMatrixUserIds)`：恰好一个 worker 走三态，多于一个走 running-only | 已转写 | 所有入参可传 ref/getter（列表行复用时 worker 会变）；返回 `ComputedRef`；`useChatRoomSessionState` 返回 `{ state, runningOnly }` 两个 `ComputedRef` |
| use-worker-approval.ts | use-worker-approval.ts | `useWorkerApproval(workerName)`：`GET /api/agentteams/workers/{name}/approval`（`cache: 'no-store'`）；404 → `off=true`（整节隐藏）；403 → `l2Hint=true`，文案取 `l2_hint ?? error`；其它非 2xx → `error='加载失败（<status>）'`；异常 → `error='加载工具执行安全级别失败'`；成功 → `level`（非法值按 `AUTO`）、`source`；初始 `loading=true` | 已转写-有偏差 | 裸路径。源依赖调用方用 `key` 重挂载来换 worker；这里 `workerName` 可传 ref/getter，变化时清零并重新加载（两边都没有丢弃迟到响应的保护）。`WorkerApprovalState` 的八个状态字段是 `Ref` |
| 同上 | 同上 | `setLevel(next)`：`PUT` 同一路径，body `{ approval_level }`；非 2xx → `error` 取响应 `error` / `detail`，否则 `设置失败（<status>）`，返回 `false`；成功 → `level = verified ?? 已应用值`，`verified` 为空时 800 ms 后重读一次，返回 `true`；异常 → `error='设置工具执行安全级别失败'`；期间 `saving=true`。`reload()`：`loading=true` 后重读 | 已转写 |  |
| 同上 | 同上 | re-export `APPROVAL_LEVELS`、`APPROVAL_LEVEL_LABELS`、类型 `ApprovalLevel`（`@/lib/worker-approval-levels`） | 已转写 |  |
| use-update-check.ts | use-update-check.ts | `useUpdateCheck(options?)` → `{ state, check, applyUpdate, updateContainer, pageBuildId, pageBuiltAt, pageVersion }`。`check()`：并行请求 `/api/dashboard-build` 与 GitHub latest release（各 10 s 超时）；版本号不同（或旧服务端无版本号且 build id 不同）→ `update-available`；两边 build id 都读不到 → `uptodate`；构建接口失败 → `error`（`无法获取服务器构建版本，请稍后重试`）；已是最新且上游版本更高 → `upstream-available`；进行中重复点击忽略 | 已转写-有偏差 | 裸路径（`/api/dashboard-build`、`/api/self-update`、GitHub 绝对地址）都经 `atFetch`。`state` 是 `Readonly<ShallowRef<UpdateCheckState>>`，其余为普通函数 / 常量 |
| 同上 | 同上 | `updateContainer()`：仅在 `update-available` / `upstream-available` 时可用；`POST /api/self-update`（不设超时），失败 → `error`（响应 `error` 或 `更新触发失败（<status>）` / `更新触发失败，请稍后重试`）；成功后每 2 000 ms 轮询 `/api/dashboard-build`，版本变了就带时间戳参数 `_b` 重载；超过 5 分钟 → `error`（`更新超时：容器仍在旧版本运行，请检查容器状态后重试`）；轮询期间的请求失败忽略。`applyUpdate()`：带 `_b` 参数重载。re-export `compareSemver` | 已转写 | 源测试 12 例原样迁移 |
| use-phase-watcher.ts | use-phase-watcher.ts | `usePhaseWatcher()`：订阅 `useWorkers` / `useTeams` / `useManagers`；首次只记快照不通知；之后 worker `phase` 变化 → 通知 `Worker "<name>" 状态变更`（`<旧> → <新>`；`Failed` 为 error，`Running` / `Ready` 为 info，其余 warning）；worker 消失 → `Worker "<name>" 已移除`（warning）；团队 `phase` 变化 → `团队 "<teamName 或 name>" 状态变更`（`Failed` error / `Active` info / 其余 warning）；`origin: 'system'`，`actionUrl` 分别为 `resourceHash('workers')` / `resourceHash('teams')` | 已转写-有偏差 | 去掉了源里只写不读的 `prevManagersRef`（目标 tsconfig `noUnusedLocals` 报错）；`managers` 仍在监听源里，触发时机不变 |
| use-pending-tally.ts | use-pending-tally.ts | `usePendingTally()`：`selectPendingTally(confirmations, invites, roomMeta)`，三处来源分别是 HITL 收件箱、邀请、房间 meta | 已转写 | 返回 `ComputedRef<PendingTally>` |
| use-plugin-system.ts | use-plugin-system.ts | `usePluginSystem()`：`void pluginManager.init()`（`init` 自身幂等，多处调用安全） | 已转写 | 副作用时机提前；须在 `registerBundledPlugins()` 之后调用（inventory 06 §5） |
| use-agent-health.ts | use-agent-health.ts | `useAgentHealth(worker)`：`worker` 为空返回 `null`，否则 `computeAgentHealth(worker)`，不发请求 | 已转写 | 返回 `ComputedRef<AgentHealthScore \| null>`；`worker` 可传 ref/getter |
| use-counter.ts | use-counter.ts | `useCounter(end, duration=1000)`：从上一个终值到新终值做 ease-out cubic 的 rAF 动画；终值未变不动；中途换终值时取消当前帧并从被打断的终值起算 | 已转写 | 返回 `Readonly<Ref<number>>`；两个入参可传 ref/getter |
| use-now-tick.ts | use-now-tick.ts | `useNowTick(intervalMs=30 000)`：每 `intervalMs` 更新一次当前时间；标签页重新可见时立即更新一次；销毁时清定时器与监听 | 已转写 | 返回 `Readonly<Ref<number>>` |
| use-status-colors.ts | use-status-colors.ts | `useStatusColors()`：用探针元素把 `var(--status-<token>)` 解成真色，解不出用亮色兜底表；监听 `<html>` 的 `class` / `style` 变化重算；销毁时断开监听 | 已转写-有偏差 | 返回 `Readonly<ShallowRef<Record<StatusToken, string>>>`；副作用时机提前（调用时即解算一次，不再有"首屏先返回兜底色"的一帧） |

### 1.7 测试

| 源测试 | 目标测试 | 说明 | 状态 |
| --- | --- | --- | --- |
| use-admin-resource-queries.test.tsx | use-admin-resource-queries.test.ts | `useManagers` / `useHumans` 的级别门控 | 已转写 |
| use-agentteams-worker-skills.test.tsx | use-agentteams-worker-skills.test.ts | 上传三步各分支，6 例 | 已转写 |
| use-chat-room-access.test.tsx | use-chat-room-access.test.ts | 3 例；"换账号"一例用延迟 promise 断言中间态 | 已转写 |
| use-global-matrix-sync.test.tsx | use-global-matrix-sync.test.ts | 16 例，断言语义不变 | 已转写 |
| use-model-selection.test.tsx | use-model-selection.test.ts | 4 例 | 已转写 |
| use-update-check.test.ts | use-update-check.test.ts | 12 例 | 已转写 |
| use-worker-session-state.test.tsx | use-worker-session-state.test.ts | 4 例 | 已转写 |
| —（新增） | use-global-matrix-sync.reconnect.test.ts | 7 例，桩 `globalThis.fetch` + 假定时器：退避序列与沿用旧 `since`、事件不丢不重、诊断状态 live → error → live、销毁后零请求；退避途中销毁；`M_UNKNOWN` 降级一次；401 按普通失败；换账号重启；重复启动只跑一个循环；全部释放后可重新起循环 | 新增 |
| —（新增） | use-matrix-hooks.test.ts | 8 例：房间消息查询、缓冲回放、发送后的失效、typing 节流 / 空闲 / 切房间 / 销毁、typing 用户过滤与清理 | 新增 |
| —（新增） | use-agentteams-mutations-hooks.test.ts | 2 例：唤醒的乐观更新与回滚、休眠成功路径 | 新增 |
| use-matrix.test.ts、use-projects.test.ts、use-agentteams-mutations.test.ts | —（已在 `M/lib`） | A2 已把纯函数部分迁到 `lib/matrix-events.test.ts` 等，按约定不重复迁 | 不在本任务 |
| use-nacos-events.test.ts | — | 被测 hook 无生产引用，按约定不迁 | 未转写 |

测试辅助：`hooks/test-utils.ts` 导出 `renderComposable(setup, queryClient?)`（在装了 vue-query 的无渲染宿主组件里跑 composable，返回 `{ result, queryClient, unmount }`）与 `cleanup()`。页面任务写 composable 相关测试时可直接复用。

## 2. 签名对照表

"入参可传 ref/getter"列里没列出的入参只接受普通值。"需要 `.value`"指脚本里读取时；模板里顶层 ref 自动解包，但**对象属性里的 ref 不会自动解包**（例如把 `const q = useWorkers()` 整个放进模板时要写 `q.data.value`，建议解构后再用）。

### 2.1 查询 / 变更（vue-query 结果）

以下 composable 返回 `useQuery` / `useInfiniteQuery` / `useMutation` 的结果。通用规则：`data`、`error`、`isLoading`、`isFetching`、`isError`、`isPending`、`isSuccess`、`status` 等状态字段需要 `.value`；`refetch`、`fetchNextPage`、`mutate`、`mutateAsync`、`reset` 是普通函数。

| 原调用 | Vue 调用 | 入参可传 ref/getter |
| --- | --- | --- |
| `useAgentTeamsStatus()` `useVersion()` `useClusterStatus()` `useWorkers()` `useTeams()` `useManagers()` `useHumans()` `useInfrastructure()` `useCodingRuns()` `useDashboardRuntime()` `useLatestVersions()` `useBuckets()` `useMcpServers()` `useNacosConfig()` | 同名同参 | —（无参） |
| `useLogs(component, options?)` | 同 | `component`、`options`（整个对象） |
| `useAuditEvents(query?, { enabled?, refetchInterval? })` | 同 | `query`（整个对象）、`options.enabled`、`options.refetchInterval` |
| `useModels(enabled?)` `useAiRoutes(enabled?)` `useSglangModels(enabled?)` `useProjects(enabled?)` | 同 | `enabled` |
| `useMcpServer(name)` `useSkill(name)` | 同 | `name` |
| `useSkills(search?, source?, page?, pageSize?)` | 同 | 四个入参 |
| `useWorkerSkills(workerName)` | 同 | `workerName` |
| `useObjects(bucket, prefix?)` `useWorkerFiles(workerName, prefix?)` `useTeamFiles(teamName, prefix?)` `useBucketStats(bucket)` | 同 | 全部入参 |
| `useProjectWorkflow(projectId, teamId?)` | 同 | 两个入参 |
| `useTaskBoard({ enabled?, refetchInterval? })` | 同 | `options.enabled`、`options.refetchInterval` |
| `useMatrixRoomMessages(roomId)` `useMatrixRoomMembers(roomId)` `useMatrixRoomState(roomId)` `useMatrixReadMarker(roomId)` | 同 | `roomId` |
| `useMatrixThreadMessages(roomId, threadId)` | 同 | 两个入参 |
| `useMatrixRoomSearch(roomId, term, { enabled? })` | 同 | `roomId`、`term`、`options.enabled` |
| `useMatrixMessageSearch(term, { enabled? })` | 同 | `term`、`options.enabled` |
| 全部 mutation：`use-agentteams-mutations.ts` 18 个、`useCreateModel` / `useUpdateModel` / `useDeleteModel`、`useCreateAiRoute` / `useUpdateAiRoute` / `useDeleteAiRoute`、`useCreateMcpServer` / `useUpdateMcpServer` / `useDeleteMcpServer` / `useTestMcpServer`、`useCreateSkill` / `useUpdateSkill` / `useDeleteSkill`、`useUpdateNacosConfig` / `useNacosSync`、`useUploadWorkerSkill`、`useUploadTeamFile` / `useUploadWorkerFile` / `useDeleteObject` / `useDownloadObjectUrl` / `useUploadObject` / `useCreateBucket` / `useDeleteBucket` / `useBulkDeleteObjects`、`usePauseProject` / `useResumeProject` / `useReplanProject` / `useCancelProjectTask`、`useMatrixSendMessage` / `useMatrixSetReadMarker` / `useMatrixSendReadReceipt` / `useMatrixEditMessage` / `useMatrixRedactMessage` / `useMatrixUploadMedia` / `useMatrixLogin` | 同名无参；`mutate(variables)` 的变量结构与源一致 | —（变量在 `mutate` 时传普通值） |

### 2.2 返回自定义结构的 composable

| 原调用 → 原返回 | Vue 返回 | 入参可传 ref/getter | 需要 `.value` 的返回项 |
| --- | --- | --- | --- |
| `useConsumers()` → 查询结果 + `listUnsupported` | 查询结果展开，`data` / `error` / `isError` / `listUnsupported` 被替换为 `ComputedRef` | — | 全部状态字段 |
| `useHigressConsoleAccess()` → `{ canManage, isLoading, reason }` | 同名三项 | — | 三项都要 |
| `useDeploymentMode()` → `{ mode, isKube, isEmbedded, isLoading }` | 同名四项 | — | 四项都要 |
| `useChatRoomAccess()` → `{ joinedRooms, state, refetch }` | 同名三项 | — | `joinedRooms`、`state` |
| `useModelSelection()` → `{ options, providers, aiRoutes, isLoading, sessionIssue }` | 同名五项 | — | 五项都要 |
| `useGatewayRouteCatalog()` → 状态对象 | `ShallowRef<状态对象>` | — | 整体：`r.value.off` / `.noAccess` / `.loading` / `.routes` |
| `useMcpCatalog()` → 状态对象 | `ShallowRef<状态对象>` | — | 整体：`r.value.off` / `.loading` / `.workersByServer` / `.servers`；`trustedCatalogServerNames(r.value)` |
| `useStatusColors()` → `Record<StatusToken, string>` | `ShallowRef<Record<…>>` | — | 整体：`colors.value.running` |
| `useNacosEvents()` → `{ events, connected }` | 同名两项 | — | 两项都要 |
| `useApiTaskBoard()` → `{ tasks, projects, degraded, degradedReason, isLoading, isRefetching, refetch }` | 同名七项 | — | 除 `refetch` 外都要 |
| `useAssistantTaskFeed(room?, enabled?)` → `{ workflows, loading, degraded, partialError, refresh }` | 同名五项 | `room`、`enabled` | 除 `refresh` 外都要 |
| `useMergedTaskBoard(options?)` → `{ tasks, projects, scannedKeys, matchedPrefixes, bucket, scannedAt, error, isLoading, refetch }` | 同名九项 | `options.enabled`、`options.refetchInterval` | 除 `refetch` 外都要 |
| `useInvalidateTaskBoard()` → 函数 | 函数 | — | 不需要 |
| `useLogTaskBoardScan(matched, scanned, bucket, error?)` → `void` | `void` | 四个入参 | — |
| `useProjectRoomTimestamps(projects, enabled)` → `Map` | `ComputedRef<Map<string, number>>` | 两个入参 | 要 |
| `useRoomMeta(roomId)` → `RoomMeta \| undefined` | `ComputedRef<…>` | `roomId` | 要 |
| `useMatrixReadReceipts(roomId)` → `Record<…>` | `ComputedRef<…>` | `roomId` | 要 |
| `useMatrixTypingUsers(roomId)` → `TypingUser[]` | `ComputedRef<TypingUser[]>` | `roomId` | 要 |
| `useTypingNotification(roomId, { idleMs?, throttleMs? })` → `{ notifyTyping, stopTyping }` | 同名两个函数 | `roomId`（`options` 只在调用时读一次） | 不需要 |
| `useGlobalMatrixSync()` → `void` | `void` | — | — |
| `useWorkerAgentStatusMap()` → `Record<…>` | `ComputedRef<Record<…>>` | — | 要 |
| `useSessionTick()` → `number` | `ShallowRef<number>` | — | 要 |
| `useWorkerSessionState(worker, nowArg?)` → `WorkerSessionState` | `ComputedRef<WorkerSessionState>` | `worker`、`nowArg` | 要 |
| `useRoomSessionState(roomId, workerMxid, nowArg?)` → `WorkerSessionState` | `ComputedRef<WorkerSessionState>` | 三个入参 | 要 |
| `useRoomRunningState(roomId, workerMatrixUserIds)` → `boolean` | `ComputedRef<boolean>` | 两个入参 | 要 |
| `useChatRoomSessionState(roomId, workerMatrixUserIds)` → `{ state, runningOnly }` | 同名两项 | 两个入参 | 两项都要 |
| `useWorkerApproval(workerName)` → `{ off, l2Hint, l2HintText, loading, level, source, saving, error, setLevel, reload }` | 同名十项 | `workerName` | 前八项要；`setLevel`、`reload` 是函数 |
| `useUpdateCheck(options?)` → `{ state, check, applyUpdate, updateContainer, pageBuildId, pageBuiltAt, pageVersion }` | 同名七项 | —（`options` 只在调用时读一次） | 只有 `state` 要 |
| `usePhaseWatcher()` / `usePluginSystem()` → `void` | `void` | — | — |
| `usePendingTally()` → `PendingTally` | `ComputedRef<PendingTally>` | — | 要 |
| `useAgentHealth(worker)` → `AgentHealthScore \| null` | `ComputedRef<…>` | `worker` | 要 |
| `useCounter(end, duration?)` → `number` | `Ref<number>` | 两个入参 | 要 |
| `useNowTick(intervalMs?)` → `number` | `Ref<number>` | `intervalMs` | 要 |

传参提示：源里写 `useX(props.foo)` 的地方，Vue 里要写 `useX(() => props.foo)`；直接传 `props.foo` 只会取到调用那一刻的值，之后不再跟随。

## 3. 调用环境要求

- 凡内部用到 `useQuery` / `useMutation` / `useQueryClient` 的 composable（即 §2.1 全部，以及 `useConsumers`、`useHigressConsoleAccess`、`useDeploymentMode`、`useChatRoomAccess`、`useModelSelection`、`useApiTaskBoard`、`useAssistantTaskFeed`、`useMergedTaskBoard`、`useInvalidateTaskBoard`、`useProjectRoomTimestamps`、`useGlobalMatrixSync`、`useWorkerAgentStatusMap`、`usePhaseWatcher`）必须在能注入到 `VueQueryPlugin` 的上下文里调用：组件 `setup`，或 `app.runWithContext(() => …)`。
- 带清理逻辑的 composable 要在组件 `setup` 或 `effectScope` 里调用，否则定时器 / 监听不会被释放：`useGlobalMatrixSync`、`useTypingNotification`、`useMatrixTypingUsers`、`useNowTick`、`useCounter`、`useStatusColors`、`useNacosEvents`、`useSessionTick`（及依赖它的三个会话态 composable）、`useMcpCatalog`、`useGatewayRouteCatalog`、`useWorkerApproval`、`usePhaseWatcher`、`useLogTaskBoardScan`。
