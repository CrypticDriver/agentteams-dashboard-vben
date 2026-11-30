# C4b · 聊天业务卡片与在场卡 对照清单

范围：源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文路径都省略这两个前缀；`C/` = `components/dashboard/sections/chat/`，`P/` = `components/dashboard/sections/projects/`）。

- `C/confirmation-reply.ts`
- `C/intervention-card.tsx`（HITL 选项式干预卡）
- `C/review-report-card.tsx`（审查报告卡）
- `C/views/workflow-card.tsx`（工作流 / 接力卡）
- `C/agent-presence-card.tsx`（头像悬浮在场卡）
- `C/agent-activity-track.tsx`（房间底部活动条）
- `P/artifact-state-badge.tsx`、`P/release-controls.tsx`（工件三态徽标与放行控制；`P/` 其余文件不在本批）

8 个源文件全部已转写，没有 `未转写` 项。源测试 57 条里迁了 56 条，1 条因依赖别批组件留了 `it.todo`（见「测试对照」）。

## 通用约定（下表不再逐行重复）

- 一个 `.tsx` 里的非组件导出（类型、常量、纯函数）放同名 `.ts`；文件内的子组件拆成 `<文件名>-<子名>.vue`。**同名 `.vue` 与 `.ts` 并存时，不带扩展名的导入解析到 `.ts`**，导入组件必须写 `.vue`。
- 文案、Tailwind 类名、`aria-*` / `role` / `data-*`、`title` 逐字与源一致。`@lucide/vue` 的图标不自动带 `aria-hidden`，装饰性图标都显式补了 `aria-hidden="true"`。
- store 订阅写法不变（`useXStore((s) => s.x)`，返回 `ComputedRef`）；动作一律 `useXStore.getState().x(...)`。
- 查询的 `queryKey`、`staleTime`、`refetchInterval`、`retry`、失效范围与源逐项一致；`queryKey` 里随 props 变的部分用 `computed` 包起来，`enabled` 用 getter。
- 「返回值或是否传入会影响行为」的回调保留为函数 prop（`onAnswer`、`onSend`）；纯通知型回调改成事件。

## 对照表

### confirmation-reply

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/confirmation-reply.ts | C/confirmation-reply.ts | `buildConfirmationReply(content, sender, workerMatrixUserIds)`：Worker 列表为空（Manager / Human 房间）→ 原样返回、不带 mention；`sender` 在列表里 → @ 它；不在或缺失 → @ 列表第一个；显示名取 MXID 的 localpart；返回 `{ content: '@name ' + content, mentions: [mention] }` | 已转写 | 逐字拷贝。`MentionEntry` 类型来自 `./chat-composer`（别批文件，已在盘上） |
| 同上 | 同上 | `buildAnswerContent(answer)`：`answer` 缺失或 `confirmation_id` 去空白后为空 → `undefined`；否则 `{ 'com.agentteams.answer': answer }`。`ANSWER_CONTENT_KEY`、`ConfirmationAnswerField`、`AnswerSendResult`、`ConfirmationReply` 导出不变 | 已转写 | `AnswerSendResult` 里的 `void` 分支触发 `typescript/no-invalid-void-type`，按源类型保留并加了行级 disable（附原因） |

### intervention-card

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/intervention-card.tsx（纯函数） | C/intervention-card.ts | `questionsFromPayload`（`questions` 非空用它，否则把单问题包成一元素数组，问题文案缺省回退 `tool_name`）；`initialAnswers`（每题第一个 `recommended` 选项默认选中）；`effectiveExpiry`（正数才算）；`composeAnswerText`（`【干预答复】` + 每题 `A<n>：<选项 label 用「、」连接 / 自由输入 / （未作答）>`）；`orderedOptions`（推荐项置顶，其余保持原序） | 已转写 | `AnswerState` 类型一并导出。`orderedOptions` 仍是 `[...options].sort(...)`（稳定排序） |
| C/intervention-card.tsx | C/intervention-card.vue | 初始答案：`tool_name === 'select_team_admin'` → 全空（必须显式选）；其余 → 推荐项默认选中 | 已转写 | — |
| 同上 | 同上 | 选项按钮（`role=radio`，多选题 `role=checkbox`，`aria-checked`）：单选点已选项 → 取消选中；点别的 → 换选；多选 → 逐个开合；选中任一选项即清空该题自由输入；已答复 / 已超时 / 无权限时点了不生效 | 已转写 | 序号方块 1、2、3…（`aria-hidden`，`sm` 以上才显示） |
| 同上 | 同上 | 自由输入（`textarea[aria-label=自由输入]`）：输入非空白 → 清空该题选项（互斥）；`select_team_admin` 卡不渲染自由输入 | 已转写 | — |
| 同上 | 同上 | `select_team_admin`：渲染 `select[aria-label="Team Admin"]`，首项「请选择团队管理员」禁用；选中项有 `description` 时在下方显示 | 已转写 | — |
| 同上 | 同上 | 序号快捷键 1–9：绑在卡片根节点（`tabindex=0`）的 `keydown` 上，按展示序开合对应选项并 `preventDefault`；事件目标是 `INPUT` / `TEXTAREA` 时让位；已答复 / 已超时时不响应；多张卡同时可见时只作用于获焦的那张 | 已转写 | 提交按钮文案是「提交选择 ⏎」，但没有回车提交的处理（同原版） |
| 同上 | 同上 | 分页：左下 `页码 / 总数`；非首页显示「上一题」，非末页显示「下一题」，末页显示提交按钮；超时后翻页按钮禁用 | 已转写 | — |
| 同上 | 同上 | 提交按钮禁用条件：已超时，或无权限，或本页既没选项也没输入，或正在提交；`title` 在可提交时为「答案将以一条消息发回房间」，否则「请先选择选项或输入答复」；提交中文案「提交中…」 | 已转写 | — |
| 同上 | 同上 | 提交：组出 `text = composeAnswerText(...)`；`confirmation_id` 以 `heuristic:` 开头 → 第二参不传；否则第二参 `{ confirmation_id, answer: text, tool_name, actor? }`（未登录不带 `actor`）；调 `onAnswer(text, answer)` 并等待结果 | 已转写 | 发出的内容以 `onAnswer` 的入参为准；卡片自己不直接写 Matrix（同原版，发送由上层 ChatRoom 完成） |
| 同上 | 同上 | 提交结果：只有 `onAnswer` 返回（或 resolve 为）`true` 才算写入；`false` / `undefined` / 抛错 → 显示 `role=alert`「答复未写入房间，请重试（发送失败详见房间底部提示）」，卡片保持可再次提交，收件箱条目保留 | 已转写 | — |
| 同上 | 同上 | 写入成功：`useHitlInboxStore.resolveConfirmation(id, actor, text)` → 卡片翻成只读「已答复 — <tool_name>」+「提交人 <actor 或 我> · <时间>」+ 徽标「本次选择未回写运行时」；待办从收件箱消失；重新挂载后从共享记录恢复只读态 | 已转写 | — |
| 同上 | 同上 | 审计：每次提交（无论是否写入成功）记一条 `recordHitlAudit({ action: 'answer', confirmationId, toolName, question, answer, elapsedMs?, actor })` | 已转写 | `elapsedMs` 按点击提交那一刻的请求时间算（与原版闭包取值时机一致，源码注释保留） |
| 同上 | 同上 | 重复点击保护：`submitting` 为真期间按钮禁用，且 `submit()` 入口再次拦截 | 已转写 | — |
| 同上 | 同上 | 超时判定：`expires_at`（正数）优先；缺省 = 收件箱里的请求时间（无则卡片挂载时刻）+ 用户配置的等待窗口；15s 节拍刷新；共享记录已是 `expired` 也算超时 | 已转写 | — |
| 同上 | 同上 | 超时表现：整卡 `opacity-60`、徽标「已超时」、选项 / 输入 / 翻页 / 提交全部禁用、`role=alert`「超过 <窗口> 未答复：卡片已置灰，任务保持 blocked，已升级通知。」 | 已转写 | — |
| 同上 | 同上 | 超时升级（每张卡只做一次，共享记录已是 `expired` 时跳过）：`expireConfirmation(id, actor)`；`addNotification({ type: 'warning', title: '干预请求已超时', message, origin: 'system', roomId? })`；`recordHitlAudit({ action: 'expire', … })` | 已转写-有偏差 | 原版在挂载后的 `useEffect` 里做，这里是 `watch(expired, …, { immediate: true })`：已过期的卡在 setup 阶段就完成升级，比原版早一拍（首帧之前）。对外可见结果一致 |
| 同上 | 同上 | 权限门：`requested_of` 有值且不是当前用户且 `userLevel < 3` → 选项 / 输入 / 提交禁用，显示「该提问指定由 <requested_of> 答复（管理员可代答）。」；`requested_of` 缺省 → 房间成员都可答 | 已转写 | — |
| 同上 | 同上 | 页脚常显「答复将以一条消息发回房间（<tool_name>）· 本次选择未回写运行时状态」 | 已转写 | 「（推荐）」这段文字改用 `v-text` 输出（避免两个格式化工具互相改写），渲染结果相同 |

### review-report-card

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/review-report-card.tsx | C/review-report-card.vue | 头部：标题（缺省「审查报告」）+「第 N 轮」徽标 + verdict 徽标（审查通过 / 需修订 / 阻塞，各自配色）；摘要行 `<阻断数> 阻断 · <建议数> 建议 · <summary>` 折叠时也可见 | 已转写 | — |
| 同上 | 同上 | 折叠按钮（`aria-expanded`，`title` 在「折叠为摘要」/「展开全部问题」间切换）：点击开合问题列表与操作区 | 已转写 | — |
| 同上 | 同上 | 问题项：严重级徽标（阻断 / 建议）+ 位置（`anchor`，缺省用 `id`）+ 复现 + 责任节点；每项一个复选框（`aria-label="勾选问题 <anchor 或 id>"`），勾选后整行高亮 | 已转写 | — |
| 同上 | 同上 | 「派发修复（n）」按钮：没勾选或没传 `onSend` → 禁用；点击 → `onSend(text)`，`text` = `【修复派单 · 第 N 轮】` + `请处理以下 n 个审查问题（原报告事件 <eventId>）：` + 空行 + 逐条 `i. [级别] 位置` / `   复现：…` / `   责任节点：…` | 已转写 | `onSend` 保留为可选函数 prop（是否传入决定按钮可用） |
| 同上 | 同上 | 放行区（有活跃房间且 `userLevel >= 2` 才出现）：本轮已有 `release` 记录 → 徽标「本轮已放行」；否则 `verdict === 'pass'` → 「放行」按钮，写入中禁用；点击 → `sendReleaseRecord(room, { action: 'release', project_id?, round, actor })` → 成功后失效 `['room-release-state', roomId]` | 已转写 | 房间取自 `useRoomMetaStore` 的 `activeRoomId` |
| 同上 | 同上 | 自动放行开关（有活跃房间且 `userLevel >= 3`）：显示当前空间配置；切换 → `sendSpaceConfig(room, { auto_release: !当前值, updated_by })` → 成功后失效同一 queryKey；写入中禁用 | 已转写 | `Switch` 用 `@update:checked` |
| 同上 | 同上 | 写入失败 → `role=alert` 显示错误消息（非 Error 时「写入失败」）；`自动放行已开启 && verdict=pass && 本轮未放行 && userLevel >= 2` → 绿色提示条「自动放行已开启且本轮审查通过 —— 点击上方「放行」确认…」 | 已转写 | — |
| 同上 | 同上 | 房间状态查询：`['room-release-state', roomId]`，15s 轮询，`staleTime` 5s，`retry: false`，无活跃房间不查 | 已转写 | 与 `release-controls` 同 key，共用缓存 |

### workflow-card

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/views/workflow-card.tsx | C/views/workflow-card.vue、C/views/workflow-card.ts | 标题取 正源标题 → `payload.title` → `payload.name` → 「工作流」；状态徽标取正源状态否则快照状态（完成 / 失败 / 进行中等中文标签与配色）；有 `runId`（或 `run_id`）显示 `runId: …` | 已转写 | 原文件内的 `StatusBadge` 并进模板；状态集合、`itemLabel`、`statusLabel`、`statusBadgeClassName` 在 `.ts` |
| 同上 | 同上 | 正源轮询：`['chat-workflow-live', String(runId)]` → `getProjectWorkflow(runId, { includeTasks: true })`；`type === 'workerflow'` 或没有 `runId` → 不查；15s 轮询；错误是 404 / 409 / 400（非项目）→ 停止轮询、永久回退快照；`retry: false`；`staleTime` 5s | 已转写 | 与在场卡、RoomTasksPanel 同 key |
| 同上 | 同上 | 正源接通 → 标题旁出现 `live HH:MM:SS` 徽标（`title` 带最近更新时间）；正源步骤 / 参与 Worker 非空时替换快照的，对应为空时回退快照 | 已转写 | — |
| 同上 | 同上 | 「项目详情」按钮（正源接通且有 `runId` 才出现）：点击 → `setPendingProjectKey({ id: String(runId) })` + `setActiveSection('tasks')` | 已转写 | — |
| 同上 | 同上 | 「参与 Worker」区（`section[aria-label]`）：名称（缺省「Worker n」）+ 状态徽标；「执行步骤」区：`已完成数/总数` + 进度条（`aria-label="执行进度 x/y"`）；两区都空时不渲染内容区 | 已转写 | — |
| 同上（`RelayStepRow`） | C/views/workflow-card-relay-step-row.vue | 步骤行：状态图标（完成 / 失败 / 进行中旋转 / 其余虚线圆环）+ 名称（缺省「步骤 n」）+ 责任 Agent + 状态文字；有 `summary` 或 `deliverableCount` 的步骤才可点开（`aria-expanded`），点击开合；同一时刻只展开一个步骤；没有 `id` 的步骤点了不展开 | 已转写 | `onToggle` → `@toggle`。`StepGlyph` 并进模板 |
| 同上 | 同上 | 依赖副行「依赖：A、B」（有 `dependsOn` 时常显）；展开区：摘要；工件行 —— 有 `projectId` + 步骤 `id` + 来源房间 → `ReleaseControls`（compact）；只有 `projectId` + `id` → 三态徽标；有 `resultPath` → 产物链接（新标签页打开 `getTaskArtifactUrl(...)`，文字取文件名）；没有 `projectId` 但有 `deliverableCount` → 「n 个交付物」 | 已转写 | — |
| 同上（`AssigneeChip`） | C/views/workflow-card-assignee-chip.vue | Worker 列表里查不到该名字的房间 → 纯文字 `@name`；查到 → 按钮（`title="打开 <name> 的会话"`），点击 `openChatRoom(roomId)` | 已转写 | 按钮嵌在步骤行的 `<button>` 里（按钮套按钮），点击会继续冒泡到步骤行并触发展开 —— 同原版，未改 |

### agent-presence-card

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/agent-presence-card.tsx（纯函数） | C/agent-presence-card.ts | `assignedToMatches`（显示名或 `@name:server` 的 localpart，大小写与首尾空白不敏感）；`pickAgentNode`（名下节点优先取进行中的，否则第一条）；`buildPresenceRows`（当前节点 / 本房间当前 + 状态徽标 + 「房间级」徽标；有待确认 → 「等待确认 <工具名> HITL」，否则「运行时 <状态> · n 个任务在跑」；「已运行」；「最近状态变更」；缺哪项少哪行）；`HOVER_CLOSE_GRACE_MS = 150` | 已转写 | 多导出一个 `buildHeaderChip`（原版是文件内函数，这里被内容层 SFC 引用） |
| C/agent-presence-card.tsx（`AgentPresenceCard`） | C/agent-presence-card.vue | 没有 `workerName` → 只透出默认插槽，不挂卡、不订阅任何数据 | 已转写 | 这一分支没有包裹元素（同原版 `<>{children}</>`） |
| 同上 | 同上 | 打开：鼠标移入头像，或焦点进入头像；关闭：鼠标移出头像 / 移出卡片 → 150ms 后关（期间移到卡片上则取消）；点头像 → 立即关（头像自己的点击照常生效）；焦点离开头像 → 150ms 后关，但焦点是进了卡片则不关；焦点离开卡片 → 150ms 后关；Esc / 点到别处 → 关；卸载时清计时器 | 已转写 | React `onFocus` / `onBlur`（冒泡）→ `@focusin` / `@focusout`。头像外多一层 `div` 承载这些事件（同原版） |
| 同上 | 同上 | 键盘打开时把焦点交给卡内链接 | 已转写 | **同原版：实际不生效。** 原版写的是 `<a autoFocus>`，React 只对 button / input / select / textarea 执行 autoFocus，所以原版键盘打开后焦点留在头像上；转写保持同样结果（`autoFocusLink` 照传，不移动焦点）。详见「偏差与未验证」 |
| C/agent-presence-card.tsx（`AgentPresenceCardContent`） | C/agent-presence-card-content.vue | 弹层在头像右侧、顶对齐、偏移 8、避让边距 12，`data-presence-card=<workerName>`；标题行：Bot 图标 + 显示名（`title=workerName`）+ 阶段 chip（Controller 回报的阶段优先；没有则用 `senderStatus` 推断并在 `title` 注明；一行数据都没有时不显示 chip） | 已转写 | 只有卡片打开时才挂载，订阅随之建立 / 释放 |
| 同上 | 同上 | 数据来源：心跳状态表按 `sender` 取；本房间最近的工作流任务；项目正源 `['chat-workflow-live', String(runId)]`（同 workflow-card 的参数与停探规则）；待确认只认本房间里 `sender` 是它或 `triggeredBy` 是它名字的那条 | 已转写 | — |
| 同上 | 同上 | 行渲染：`dl` 里每行 标签 / 值 / 状态徽标 / 「房间级」徽标；四项全缺 → 只剩 `role=status`「这个服务端没有回报该 Agent 的运行状态」 | 已转写 | — |
| 同上 | 同上 | 直达链接：能定位到项目 → 「在任务看板打开」（`tasksHash(projectId)`）；否则有房间 → 「在本空间查看」（`roomHash(roomId)`）；都没有 → 不渲染。点击 → 阻止默认跳转、写入目标 hash、关卡 | 已转写-有偏差 | 原版 `href` 是 `#…` 字面量、点击写 `window.location.hash`；这里按约定改为 `href = hashHref(hash) ?? hash`（真实路由地址，中键 / 新标签可用）、点击 `setHash(hash)` |

### agent-activity-track

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/agent-activity-track.tsx | C/agent-activity-track.vue | 本房间既没有任务也没有待确认 → 什么都不渲染；有待确认 → 琥珀色「待确认 <toolName> · <triggeredBy>」+ `HITL` 徽标（优先于任务）；否则取本房间第一条活跃任务（running / in_progress / pending / active），没有活跃的取第一条 → 「<标题> · 已完成步数/总步数」（无步骤只显示标题）+ 状态徽标 | 已转写 | 纯展示，无交互。props `{ roomId: string }` |

### projects/artifact-state-badge、release-controls

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| P/artifact-state-badge.tsx | P/artifact-state-badge.vue | 三态徽标：草稿（虚线圆，琥珀）/ 待审（眼睛，紫）/ 已放行（对勾，绿）；`title` = `info.note`（降级说明） | 已转写 | props `{ info: ArtifactStateInfo }` |
| P/release-controls.tsx | P/release-controls.vue | 房间状态查询 `['room-release-state', roomId]`（15s / `staleTime` 5s / `retry: false`），没有 `roomId` 不查；工件态由 `artifactStateFromTask({ status, result_status }, records, taskId)` 推导 | 已转写 | — |
| 同上 | 同上 | 最新记录是 `release` → 版本徽标 `v<放行次数>`，`title="放行人 <actor>"` | 已转写 | — |
| 同上 | 同上 | 按钮（有 `roomId` 且 `userLevel >= 2` 才出现）：已放行 → 「撤销」；未放行 → 「放行」；点击 → `sendReleaseRecord(roomId, { action, project_id, task_id?, round?, actor })` → 成功后失效同一 queryKey（重新拉取） | 已转写 | 写入期间按钮不禁用，连点会发出多条记录 —— 同原版，未改 |
| 同上 | 同上 | 写入失败 → 就地 `role=alert` 显示错误消息（非 Error 时「放行写入失败」）；下一次点击前清掉 | 已转写 | — |
| 同上 | 同上 | 非 `compact`、没有 `roomId`、且推导为已放行 → 追加「（完成态推导）」（`title` = 降级说明） | 已转写 | — |

## 对外接口差异

后续批次（MessageBubble、ChatRoom、任务页、演示空间弹窗）按下表使用。

| 组件 | 导入 | props | 事件 / 插槽 | 与源的差异 |
| --- | --- | --- | --- | --- |
| `InterventionCard` | `@/components/dashboard/sections/chat/intervention-card.vue` | `payload: RuntimeConfirmationBlock['payload']`；`onAnswer: (text, answer?) => AnswerSendResult`（必传） | 无 | `onAnswer` **保留为函数 prop**，写 `:on-answer="fn"`。返回值（或 Promise 的结果）为 `true` 才翻成已答复，所以不能改成 `@answer` 事件。纯函数与 `AnswerState` 从 `./intervention-card`（`.ts`）导入 |
| `ReviewReportCard` | `…/chat/review-report-card.vue` | `payload: RuntimeReviewReportBlock['payload']`；`eventId?: string`；`onSend?: (text) => void` | 无 | `onSend` **保留为可选函数 prop**（`:on-send="fn"`）：不传时「派发修复」禁用。房间取全局活跃房间，不需要传 |
| `WorkflowCard` | `…/chat/views/workflow-card.vue` | `payload: WorkflowPayload` | 无 | 与源一致。需要祖先已安装 vue-query。`workflow-card-relay-step-row.vue` / `workflow-card-assignee-chip.vue` 是内部件，不建议外部直接用 |
| `AgentPresenceCard` | `…/chat/agent-presence-card.vue` | `sender: string`；`workerName?: string`；`senderLabel: string`；`senderStatus?: WorkerSessionState \| null` | 默认插槽 = 头像（**恰好一个根元素**） | `children` → 默认插槽。有 `workerName` 时插槽外会多一层 `div`（同原版）；没有时不包裹。组件本身不是单根（透传分支是片段），不要直接放在 `<Transition>` 下。类型 `AgentPresenceCardProps` 与纯函数从 `./agent-presence-card`（`.ts`）导入 |
| `AgentActivityTrack` | `…/chat/agent-activity-track.vue` | `roomId: string` | 无 | 无内容时渲染为空（注释节点） |
| `ArtifactStateBadge` | `…/projects/artifact-state-badge.vue` | `info: ArtifactStateInfo` | 无 | 与源一致 |
| `ReleaseControls` | `…/projects/release-controls.vue` | `projectId: string`；`roomId?`；`taskId?`；`round?`；`taskStatus?`；`resultStatus?`；`compact?` | 无 | 与源一致。任务页用完整形态（不传 `compact`），接力卡展开区传 `compact` |
| `confirmation-reply` | `…/chat/confirmation-reply` | — | — | 逐字拷贝，导出不变 |

## 偏差与未验证

### 偏差

1. **在场卡直达链接的地址写法**：`href` 从 `#…` 字面量改为真实路由地址，点击从写 `window.location.hash` 改为 `setHash()`。跳转目标相同。
2. **干预卡超时升级的时机**：从「挂载后」提前到「setup 阶段」（`watch` 的 `immediate`）。已过期的卡首帧就是置灰态，通知与审计各一次，与原版一致；只是发生得更早。
3. **在场卡的结构拆分**：原版 `AgentPresenceCard`（判断是否挂卡）与 `PresenceCardHost`（开合状态）是两个组件，这里合成一个 SFC，没有 `workerName` 时会多建几个不使用的 ref，但不建立任何订阅。内容层向外壳暴露面板 DOM（`el`），用来判断「焦点是不是进了卡片」—— 原版用的是 Radix 内容节点的 ref。
4. **审查报告卡 / 干预卡的写法调整**（不改行为）：审查报告卡的写入分支由 `if / else` 改成一个三元表达式；干预卡的「（推荐）」用 `v-text` 输出。都是为了过 lint / 格式化。

### 同原版的问题行为（照搬，未改）

1. **在场卡键盘打开后焦点不进卡片**：源码注释写的意图是「键盘打开时把焦点交给卡内链接」，但实现用的 `<a autoFocus>` 在 React 里不生效（已在 `ref/dashboard/node_modules/react-dom` 源码里确认：`autoFocus` 只对 button / input / select / textarea 调 `.focus()`）。结果是键盘用户 Tab 到头像能看到卡片，再按 Tab 焦点离开头像、卡片 150ms 后关闭，卡内链接实际够不着。转写保持这一结果。要不要按注释的意图修，请主控决定（改动点只有内容层挂载后对链接调一次 `focus()`）。
2. **接力卡按钮套按钮**：责任 Agent 按钮在步骤行按钮内部，点它会同时打开会话并开合该步骤。
3. **放行控制没有写入中禁用**：`ReleaseControls` 的「放行」/「撤销」在请求返回前可以连点，每点一次发一条记录（审查报告卡里的「放行」有禁用，两处不一致）。
4. **干预卡「提交选择 ⏎」** 只是文案，没有回车提交。

### 未验证（jsdom 测不到，需要真实浏览器）

- 在场卡弹层的定位（右侧 / 顶对齐 / 偏移 / 贴边避让）与层级；真实鼠标从头像移到卡片途中是否会因间隙误关。
- 在场卡在真实 Tab 顺序下的表现、Esc 关闭、点到别处关闭（依赖弹层封装与 antdv-next 的行为，单测里只验了事件接线）。
- 触屏下点头像是否仍是一下生效（原版用 Anchor 而不是 Trigger 的原因）。
- 接力卡按钮套按钮在真实浏览器里的点击冒泡与焦点表现。
- 干预卡序号快捷键在真实焦点流转下的表现（单测是直接向 `radiogroup` 派发 `keydown`）；窄屏下序号方块隐藏。
- 各卡片的视觉（颜色、间距、暗色模式）没有做截图比对。
- 审查报告卡的 `Switch`、进度条走的是 UI 封装，真实点击 / 读屏未验证。

## 测试对照

| 源测试 | 目标测试 | 源用例数 | 已迁移 | 说明 |
| --- | --- | --- | --- | --- |
| C/confirmation-reply.test.ts | C/confirmation-reply.test.ts | 7 | 7 | 逐条 |
| C/intervention-card.test.tsx | C/intervention-card.test.ts | 16 | 16 | 逐条；store mock 改为返回 `computed` |
| C/review-report-card.test.tsx | C/review-report-card.test.ts | 8 | 8 | ④ 原版 `rerender` → `setProps`；⑤ 多断言了一次写后重新拉取 |
| C/views/workflow-card.test.tsx | C/views/workflow-card.test.ts | 16 | 16 | 逐条 |
| C/agent-presence-card.test.tsx | C/agent-presence-card.test.ts | 7 | 6 | 未迁移 1 条：「MessageBubble：人类发送者的头像不挂卡且仍不可点」——要挂载 `./views/MessageBubble`（别批，尚未落地），留了 `it.todo`（带行级 lint disable 与原因）。直达链接的断言按偏差 1 调整：`href` 断言为 `hashHref(tasksHash('proj-1'))`，点击后断言 `getHash() === tasksHash('proj-1')` |
| C/agent-activity-track.test.tsx | C/agent-activity-track.test.ts | 3 | 3 | 逐条 |
| （源无） | C/agent-presence-card.test.ts 补①②③ | — | +3 | 转写补充：指针开合与 150ms 余量、点头像立即关、键盘聚焦打开且焦点留在头像 / 焦点进卡内不关 |
| （源无） | P/release-controls.test.ts | — | +6 | 转写补充：查询门控、按钮出现条件、放行 / 撤销载荷、写后重新拉取、失败提示、只读级别 |

合计：源 57 条 → 迁移 56 条、未迁移 1 条（`it.todo`）；另补 9 条。

## 需要主控或其他任务配合

1. **MessageBubble 落地后**：把在场卡测试里的 `it.todo` 换成原版那条用例（源 `agent-presence-card.test.tsx` 的「MessageBubble：人类发送者的头像不挂卡且仍不可点」），并去掉上面那行 lint disable。
2. **在场卡键盘焦点**：是否按源码注释的意图修（见「同原版的问题行为」1），请主控定；本批按运行时行为照搬。
3. **MessageBubble 接入在场卡**：默认插槽里放头像按钮（单个根元素），四个 prop 直接从消息上取，不需要 ChatRoom 多传参数。
4. **ChatRoom 接入干预卡 / 审查报告卡**：`onAnswer` / `onSend` 用函数 prop 传（`:on-answer` / `:on-send`），`onAnswer` 必须把「是否写入房间」作为返回值带回来。
5. `C/confirmation-reply.ts` 依赖 `C/chat-composer.ts` 的 `MentionEntry` 类型（别批文件，当前已在盘上，类型检查通过）。
