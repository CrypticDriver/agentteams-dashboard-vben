# C4d-1 · 消息气泡与文件面板 对照清单

范围：源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文路径都省略这两个前缀；`V/` = `components/dashboard/sections/chat/views/`，`C/` = `components/dashboard/sections/chat/`）。

- `V/MessageBubble.tsx`（消息气泡，含文件内 7 个私有子组件）
- `V/EventTile/index.tsx`（时间线单条消息的薄壳）
- `V/run-process-disclosure.tsx`（运行过程折叠）
- `V/worker-files-panel.tsx`（Worker / Team 文件浏览面板，导出名 `FilesBrowserPanel`）
- `V/room-files-panel.tsx`（房间文件面板，导出名 `RoomFilesPanel`）
- 测试：`V/MessageBubble.test.tsx`、`V/MessageBubble-runtime.test.tsx`、`V/run-process-disclosure.test.tsx`、`V/worker-files-panel.test.ts`；另按例外授权把 `C/agent-presence-card.test.ts` 里的 1 条 `it.todo` 恢复成真实用例。

5 个源组件文件全部已转写，没有 `未转写` 项。源测试 77 条全部迁移（53 + 16 + 3 + 5），在场卡恢复 1 条。

## 通用约定（下表不再逐行重复）

- 一个 `.tsx` 里的非组件导出（类型、常量、纯函数）放同名 `.ts`；文件内的私有子组件拆成 `<文件名>-<子名>.vue`。**同名 `.vue` 与 `.ts` 并存时，不带扩展名的导入解析到 `.ts`**，导入组件必须写 `.vue`。
- 文案、Tailwind 类名、`aria-*` / `role` / `data-*` / `title` 逐字与源一致。React 的布尔 `data-x` 属性（渲染成 `data-x="true"`）在模板里写成 `data-x="true"`。
- `lucide-react` 在没有无障碍属性时会自动给图标加 `aria-hidden="true"`，`@lucide/vue` 不会。所以没有 `aria-label` 的图标都显式补了 `aria-hidden="true"`，渲染出来的 DOM 与源一致。
- 原版原生 `<button>` 没写 `type` 的地方照样不写（操作按钮、回复数胶囊、文件面板的目录 / 文件行）。这些按钮不在 `<form>` 里，没有行为差别。
- 元素内紧贴标签的文本（`<span>发送中...</span>` 这类）格式化器会折行并在首尾留空白，eslint 与 oxfmt 对这种写法互相改写；这几处改用 `v-text`，DOM 文本与源逐字相同。其余元素内文本在 Vue 模板空白压缩后首尾可能各多一个空格（如 `" 已编辑 "`），渲染上看不出差别，测试里的文本匹配都先做了空白归一。

## 对外接口差异

三个被 C4d-2 导入的骨架（`V/EventTile`、`V/MessageBubble.vue`、`V/worker-files-panel.vue`）自骨架落地后**没有改名、没有增减 prop**。

| 组件 | 源导出 | 目标导入方式 | props | 事件 | 函数 prop | 插槽 | 导出类型位置 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| MessageBubble | `V/MessageBubble.tsx` 具名导出 `MessageBubble` | `import MessageBubble from 'V/MessageBubble.vue'`（默认导出） | `message`、`showSender`、`isContinuation`、`senderShort?`、`memberMap?`、`readReceipts?`、`currentUserId?`、`senderStatus?`，名称与类型同源 | 无 | `onReply`、`onCopy`、`onOpenThread`、`onEdit`、`onDelete`、`onResend`、`onCancel`、`onSendConfirmation`、`onOpenWorkerFiles`、`onOpenWorkerChats` 全部保留为函数 prop | 无 | `MessageBubbleProps` 在 `V/MessageBubble.ts`（源里是文件内私有接口，这里导出给调用方用） |
| EventTile | `V/EventTile/index.tsx` 具名导出 `EventTile` | `import { EventTile } from 'V/EventTile'`（`index.ts` 转出 `EventTile.vue`） | `_message`（下划线照留）、`showSender`、`isContinuation`、`memberMap?`、`readReceipts?`、`currentUserId?`、`senderStatus?` | 无 | 同 MessageBubble 的 10 个回调，全部保留为函数 prop | 无 | `EventTileProps` 在 `V/EventTile/index.ts` |
| RunProcessDisclosure | `V/run-process-disclosure.tsx` 具名导出 `RunProcessDisclosure`、`isProcessBlock` | `import RunProcessDisclosure from 'V/run-process-disclosure.vue'`；`isProcessBlock` 从 `V/run-process-disclosure`（`.ts`）导入 | `blocks`、`isStreaming?`、`active?`、`runtime?`、`eventId?`、`revisionCount?` | 无 | 无 | 无 | `RunProcessDisclosureProps` 在 `V/run-process-disclosure.ts` |
| FilesBrowserPanel | `V/worker-files-panel.tsx` 具名导出 `FilesBrowserPanel`、`computeNextPrefix` | `import FilesBrowserPanel from 'V/worker-files-panel.vue'`；`computeNextPrefix` 从 `V/worker-files-panel`（`.ts`）导入 | `kind: 'team' \| 'worker'`、`ownerName` | 无 | 无 | 无 | `FilesBrowserPanelProps` 在 `V/worker-files-panel.ts` |
| RoomFilesPanel | `V/room-files-panel.tsx` 具名导出 `RoomFilesPanel` | `import RoomFilesPanel from 'V/room-files-panel.vue'` | `roomId` | 无 | 无 | 无 | `RoomFilesPanelProps`、`RoomFile` 在 `V/room-files-panel.ts` |

回调为什么不改成 emit：原版每个操作按钮都以「传没传这个回调」决定渲染与否，`onCopy` / `onEdit` / `onSendConfirmation` 还要 await 或用返回值。由于组件没有声明同名 emit，父组件写 `@reply="fn"` 与 `:on-reply="fn"` 等价（都落到 `onReply` prop），两种写法都能用。

文件内私有子组件（不对外，列出来方便对照）：

| 子 SFC | 源里的名字 | props | 事件 / 函数 prop / 插槽 |
| --- | --- | --- | --- |
| `V/MessageBubble-action-button.vue` | `ActionButton` + `ActionIcon` | `title`、`icon?`、`tone?` | 源 `onClick` → `click` 事件；源 `iconNode` → 默认插槽 |
| `V/MessageBubble-copy-action.vue` | `MessageCopyAction` | `message` | `onCopy` 保留为函数 prop（要 await 并看返回值） |
| `V/MessageBubble-avatar-with-initials.vue` | `AvatarWithInitials` | `sender`、`label`、`isMe` | 无 |
| `V/MessageBubble-message-time.vue` | `MessageTime` | `timestamp` | 无 |
| `V/MessageBubble-delivery-ticks.vue` | 源里没有这个件，是发送者行与续接页脚里各写一遍的同一段判断 | `message`、`isReadByOthers` | 无 |
| `V/MessageBubble-lifecycle-notice-row.vue` | `LifecycleNoticeRow` | `notice`、`timestamp` | 无 |
| `V/MessageBubble-turn-state-note.vue` | `TurnStateNote` | `state`、`hasBlocks` | 无 |
| `V/worker-files-panel-file-preview.vue` | `FilePreview` | `kind`、`ownerName`、`objectKey` | 无 |
| `V/worker-files-panel-text-viewer.vue` | `TextViewer` | `kind`、`ownerName`、`objectKey`、`ext?` | 无 |
| `V/room-files-panel-file-preview.vue` | `FilePreview` | `file`、`expanded` | 源 `onExpandChange` → `expandChange` 事件（纯通知，不看返回值） |

## 对照表

### MessageBubble：整体结构与发送者行

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| V/MessageBubble.tsx | V/MessageBubble.ts | 发送者配色：按 MXID 做 `hash*31 + charCodeAt` 的 uint32 哈希，对 8 色调色板取模；头像底色与发送者名共用同一色调 | 已转写 | `oxlint --fix` 会把 `charCodeAt` 自动改成 `codePointAt`（结果会变），加了行级 disable 并写明原因 |
| 同上 | V/MessageBubble.vue | 发送者显示名优先级：`message.workerName` → `memberMap[sender]` → `senderShort` prop → `message.senderShort` | 已转写 | — |
| 同上 | V/MessageBubble.vue + `-lifecycle-notice-row.vue` | 生命周期通知：不是自己发的、不在流式中、发送者是 Manager 且正文能解析成「Worker 容器暂停 / 恢复」→ 不画气泡，画居中 `role=status` 小条（`data-lifecycle-notice=paused/resumed`，文案「Worker <名> 已自动暂停，指派任务后将自动恢复」/「已自动恢复」，`title` 是原文，带时间）；普通 Worker 发同样文字、或消息在流式中 → 仍是气泡 | 已转写 | 测试覆盖 |
| 同上 | V/MessageBubble.vue | 根节点 `data-chat-message=user/agent`；非续接消息上边距 `mt-3`；自己的消息 `flex-row-reverse` 靠右 | 已转写 | — |
| 同上 | 同上 | 头像列（`data-chat-avatar`，宽 30px）：`showSender && !isContinuation` 才画头像；续接消息只留占位宽度 | 已转写 | — |
| 同上 | 同上 | 头像按钮：发送者有 `workerName` 且传了 `onOpenWorkerChats` → 可点，`title` / `aria-label`=「查看 <名> 的会话」，点击 `stopPropagation` 后调 `onOpenWorkerChats(workerName)`；否则按钮 `disabled`、无 title、无 aria-label | 已转写 | 人类发送者头像不可点，测试 + 在场卡恢复用例覆盖 |
| 同上 | 同上 | 头像外包一层 `AgentPresenceCard`（传 `sender`、`workerName`、`senderLabel`、`senderStatus`）；没 `workerName` 时卡片原样透出按钮、不挂卡 | 已转写 | 卡片本体是 C4b 的 |
| 同上 | V/MessageBubble-avatar-with-initials.vue | 头像：显示名前两个字符大写；自己 → `bg-primary/15 text-primary`，别人 → 调色板色；`title`=显示名 | 已转写 | — |
| 同上 | V/MessageBubble.vue | 头像右下状态点：有 `senderStatus` 且不是自己 → `WorkerSessionCornerDot` | 已转写 | — |
| 同上 | 同上 | 发送者行（`data-chat-message-meta`，仅 `showAvatar` 时）：显示名（自己 `text-primary`，别人调色板色，`title`=显示名）；自己的消息整行靠右 | 已转写 | 行里不出现运行时徽标 / 状态胶囊（测试覆盖） |
| 同上 | 同上 | 「已编辑」标记：`message.isEdited` 时显示；`title` = 有 `revisionCount` →「已编辑 N 次」，否则「已编辑（服务端未回报编辑次数）」 | 已转写 | — |
| 同上 | 同上 | 「发送中...」（`status==='sending'`）/「发送失败」（`status==='error'`）文字标记 | 已转写 | 用 `v-text` |
| 同上 | V/MessageBubble-message-time.vue | 时间：`toLocaleTimeString('zh-CN', 时:分 两位)` | 已转写 | — |
| 同上 | V/MessageBubble-delivery-ticks.vue | 送达状态（仅自己的消息）：发送中 → 转圈（`aria-label=发送中`）；失败 → 红色 `!`（`title=发送失败`）；无 status → 被别的成员读过 `✓✓`（`aria-label=已读`），否则 `✓`（`aria-label=已发送`） | 已转写 | 「被别人读过」= `message.isMe && !status && readReceipts` 时调 `isMessageReadByOthers(message, currentUserId, readReceipts)` |
| 同上 | V/MessageBubble.vue | 续接消息页脚（`data-chat-message-footer`，`!showAvatar` 时）：时间 + 送达状态放在内容下方 | 已转写 | — |
| 同上 | 同上 | 气泡样式：`m.text` 且无 `mediaUrl` → 贴合内容的圆角气泡（自己 `bg-primary/5`，别人 `bg-muted/60`；非续接时自己收右上角、别人收左上角）；其余类型占满阅读列；`status==='error'` 加红色描边；`status==='sending'` 降透明度 | 已转写 | 类名串的拼接顺序与源一致 |

### MessageBubble：内容块（每种消息类型）

块来源：`message.precomputedBlocks` 有就直接用；否则 `normalizeToBlocks({ body, formattedBody, content: rawContent(+ fileRefs 时并入 com.agentteams.file_refs), isStreaming, isMine, runtime })`，`content` / `formattedContent` 不是字符串时按空串处理。源里 `parsedBlocks.map` 中按顺序的一串 `if` 原序搬进了 `V/MessageBubble.ts` 的 `resolveBlockView`，模板只按结果分支。

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| V/MessageBubble.tsx | V/MessageBubble.ts（`buildProcessSegments`）+ V/MessageBubble.vue | 过程折叠分段：别人发的消息里，连续的过程块（思考 / 工具调用 / 工具卡 / `inProcess` 的文本与附件）折成一段，由段首位置画一个 `RunProcessDisclosure`，段内其余块不再单独渲染；自己的消息不折叠 | 已转写 | 传给折叠件：`isStreaming=!!message.isStreaming`；`active` = 有 `turnState` 时取 `pending/running`，没有则 `undefined`；`runtime`、`eventId`、`revisionCount` |
| 同上 | V/MessageBubble.vue | `confirmation` 块且传了 `onSendConfirmation`：v2 结构化提问 → 选项式干预卡 `InterventionCard`；v1 二态确认 → `ConfirmationCard`；没传 `onSendConfirmation` → 两种卡都不出 | 已转写 | — |
| 同上 | 同上 | 干预卡答复：`onAnswer(reply, answer)` → `onSendConfirmation(reply, message.sender, message.eventId, answer)`，并把返回值（是否真的写进房间）回传给卡片 | 已转写 | 函数 prop，返回值原样传回 |
| 同上 | 同上 | 确认卡「批准」/「拒绝」→ `onSendConfirmation(reply, message.sender, message.eventId)`，不带 answer、不看返回值 | 已转写 | `ConfirmationCard`（C4b）是 `approve` / `reject` 事件 |
| 同上 | 同上 | `review.report` 块 → 审查报告卡 `ReviewReportCard`（`payload`、`eventId`）；传了 `onSendConfirmation` 才给 `onSend`（内容 → `onSendConfirmation(content, sender, eventId)`），没传则卡片的派发通道禁用 | 已转写 | — |
| 同上 | 同上 | `tool_call` 块（未被折叠时，即自己的消息里）→ `ToolCallView`（`payload`、`runtime=block.runtimeHint`、`eventId`、`revisionCount`） | 已转写 | — |
| 同上 | 同上 | `workflow` 块 → `WorkflowCard` | 已转写 | 源里这一支没有外层 `w-full` 容器，照样不加 |
| 同上 | 同上 | `thinking` 块（未被折叠时）→ `ThinkingCard`（`isStreaming = block.isStreaming ?? message.isStreaming`） | 已转写 | — |
| 同上 | 同上 | `error` 块且有 payload → `RunEndingNote`（已取消 / 处理异常 / 已处理 三种收尾条；自己发的同样文字仍是普通气泡，由归一化层决定） | 已转写 | 测试 4 条覆盖 |
| 同上 | 同上 | `card` 块 → `StreamingCard` | 已转写 | — |
| 同上 | 同上 | `a2ui` 块：流式中 → 带转圈的占位「正在生成交互内容...」；有 `messages` → `A2uiMessage` | 已转写 | — |
| 同上 | 同上 | `attachment` 块且有 payload → `AttachmentCard` | 已转写 | — |
| 同上 | 同上 | `file_refs` 块且 `refs` 非空 → `FileRefChips`（自己靠右 `items-end`，别人 `items-start`） | 已转写 | — |
| 同上 | 同上 | `text` 块且非空 → 气泡里的 `MarkdownMessage`（`content=block.text`；`formattedContent` = 消息有 `formattedContent` 时传 `block.text`，否则不传；`msgType`、`mediaUrl`、`mediaInfo`、`memberMap`、`isStreaming`） | 已转写 | — |
| 同上 | 同上 | 文本升格干预卡：别人发的、不在流式中、传了 `onSendConfirmation`，且文本能解析出「问句 + 编号选项」→ 引言气泡（有才画）+ `InterventionCard`（确认 id = `heuristic:<eventId 或 id>:<块下标>`）+ 后续文字气泡（有才画）；按文本块逐个判定 | 已转写 | 测试覆盖（含 QwenPaw「1 = 选项」写法） |
| 同上 | V/MessageBubble-turn-state-note.vue | 回合状态说明：`detached` →「原消息不在当前加载范围，以下为该话题中的回复」；`interrupted` →「本轮未生成最终答复」；`pending` 且没有任何块 →「等待回复…」（转圈）；各带 `data-turn-state` | 已转写 | — |
| 同上 | V/MessageBubble.vue | 工具调用计数：有 `workerName`、有 `eventId`、`tool_call` 块数 > 0、不在流式中 → `recordToolCalls(workerName, eventId, count)`；这四项任一变化时重算 | 已转写 | 源是 `useEffect`，这里是 `watch(…, { immediate: true })`。测试 3 条覆盖 |

### MessageBubble：操作按钮与编辑 / 回复 / 话题 / 复制 / 重试

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| V/MessageBubble.tsx | V/MessageBubble.vue | 操作行（`role=group`，`aria-label=消息操作`）：鼠标进入消息正文或操作行 → 显示；鼠标离开内容列 → 隐藏；隐藏时用 `invisible` 保留占位高度；自己的消息靠右 | 已转写 | — |
| 同上 | 同上 | 触屏：`matchMedia('(hover: none)')` 命中时点消息任意处开合操作行；点操作行本身不冒泡 | 已转写 | jsdom 无 `matchMedia`，未测 |
| 同上 | 同上 | 「取消发送」：`status==='sending'` 且传了 `onCancel` → 点击调 `onCancel(message)` | 已转写 | — |
| 同上 | 同上 | 「重新发送」（重试）：`status==='error'` 且传了 `onResend` → 点击调 `onResend(message)` | 已转写 | — |
| 同上 | 同上 | 「移除」：`status==='error'` 且传了 `onDelete` → 点击调 `onDelete(message)` | 已转写 | — |
| 同上 | 同上 | 「编辑」：自己的消息、无 status、传了 `onEdit` → 点击进入编辑态 | 已转写 | — |
| 同上 | 同上 | 「删除」：自己的消息、无 status、传了 `onDelete` → 点击调 `onDelete(message)` | 已转写 | 原版没有单独的「撤回」按钮，撤回就是这个「删除」，是否做二次确认由调用方决定 |
| 同上 | 同上 | 「回复」：传了 `onReply` → 点击调 `onReply(message)` | 已转写 | — |
| 同上 | 同上 | 「在话题中回复」：传了 `onOpenThread` → 点击调 `onOpenThread(message)` | 已转写 | — |
| 同上 | V/MessageBubble-copy-action.vue | 「复制」：传了 `onCopy` 才出；点击 `await onCopy(message)`：返回 `false` → 图标标红、标签变「复制失败，请手动选中文字复制」；其余（含无返回值）→ 对勾、标签「已复制到剪贴板」；1.6 秒后复原；连点重置计时；卸载时清计时器 | 已转写 | 测试覆盖成功 / 失败两条路 |
| 同上 | V/MessageBubble.vue | 「查看工作目录」：传了 `onOpenWorkerFiles`、不是自己的消息、有 `workerName` 或 `sender` → 点击调 `onOpenWorkerFiles(message)` | 已转写 | — |
| 同上 | V/MessageBubble-action-button.vue | 操作按钮外观：12px 线条图标（svg 自带 `aria-label`=标题）；按钮 `aria-label`=标题；悬停 / 键盘聚焦时上方浮出标题小气泡（`aria-hidden`） | 已转写 | — |
| 同上 | V/MessageBubble.vue | 编辑态：正文换成 2 行 `textarea`（进入时自动聚焦，初值=原文）+「保存」「取消」；进入编辑时收起操作行 | 已转写 | 源是受控 `value`+`onChange`，这里 `:value`+`@input`；自动聚焦用局部指令 |
| 同上 | 同上 | 编辑提交：去空白后为空或没传 `onEdit` → 不动；否则 `await onEdit(message, 新内容)`，成功退出编辑；抛错 → 留在编辑态并在输入框下显示错误信息（非 Error 对象显示「编辑失败」） | 已转写 | — |
| 同上 | 同上 | 编辑键盘：Enter（不带 Shift）提交并阻止换行；Shift+Enter 换行；Esc 取消；输入法组字期间的 Enter 不提交（`useImeGuard`） | 已转写 | 输入法路径未在真实浏览器验证 |
| 同上 | 同上 | 回复数胶囊：`replyCount > 0` 且传了 `onOpenThread` →「↩ N 条回复」（`title=在话题中查看回复`），点击不冒泡并调 `onOpenThread(message)` | 已转写 | — |
| 同上 | 同上 | `replyCount` 恰为 `0` 时页面上多出一个字符 `0` | 已转写 | **原版缺陷，照留**：源写的是 `replyCount && replyCount > 0 && …`，React 会把 `0` 当文本渲染。模板里显式复现并加了注释 |

### EventTile

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| V/EventTile/index.tsx | V/EventTile/index.ts + V/EventTile/EventTile.vue | 把 17 个 prop 原样透传给 `MessageBubble`（`_message` → `message`）；自身无状态、无额外 DOM | 已转写 | 源同样没传 `senderShort`，照样不传 |

### RunProcessDisclosure

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| V/run-process-disclosure.tsx | V/run-process-disclosure.ts | `isProcessBlock`：`text` / `attachment` 只有 `inProcess===true` 才算过程；`thinking`、`tool_call`、带工具载荷的 `card` 算过程 | 已转写 | 逐字拷贝 |
| 同上 | 同上 | `toolPayloadOf` / `isBlockRunning`（低置信度启发式卡不算运行中；`running` / `in_progress` 或带流式标记算；无 status 且消息在流式中且还没结果也算）/ `isBlockFailed`（`error` / `failed`） | 已转写 | 逐字拷贝 |
| 同上 | V/run-process-disclosure.vue | 默认开合：进行中（`active` 有值用它，否则「有运行中的块或消息在流式中」）→ 展开；已结束 → 折叠 | 已转写 | `active` / `isStreaming` 的默认值显式钉成 `undefined`，否则 Vue 会把缺省布尔 prop 变成 `false`，`??` 的回退就失效了 |
| 同上 | 同上 | 手动开合只在当前阶段有效：进行中时手动折叠，结束后回到默认（折叠）；结束后手动展开，再次进入进行中回到默认（展开） | 已转写 | 测试覆盖 |
| 同上 | 同上 | 标题行：进行中 → 转圈 +「过程 正在处理」；结束 → 灯泡 +「过程 思考 N · 工具 N · 失败 N」（为 0 的项不写）；有失败块时加红色三角；右侧箭头随开合切换；`aria-expanded`，展开时 `aria-controls` 指向面板 | 已转写 | 面板 id 用 Vue 的 `useId`，值的格式与 React 不同，只用于 `aria-controls` 配对 |
| 同上 | 同上 | 根节点 `data-testid=run-process`、`data-state=open/closed`、`data-steps=块数` | 已转写 | — |
| 同上 | 同上 | 展开面板（`data-testid=run-process-preview`）：最高 `max-h-60` 内部滚动；依次渲染思考卡（嵌入样式）、工具调用（嵌入样式）、工具卡、过程内文本（Markdown）、过程内附件（紧凑样式） | 已转写 | `ToolCallView` 是函数式组件，`embedded` 必须写 `:embedded="true"` |
| 同上 | 同上 | 进行中且展开时自动跟到底：内容变高就滚到底；用户往上滚（距底 ≥ 32px）后停止跟随；再点一次标题行恢复跟随 | 已转写 | 源是 `useEffect([blocks, live, open])`，这里是挂载时 + `watch(…, { flush: 'post' })`。测试覆盖 `scrollTop` 被置为 `scrollHeight`；真实滚动手感未验证 |

### FilesBrowserPanel（worker-files-panel）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| V/worker-files-panel.tsx | V/worker-files-panel.ts | `computeNextPrefix(currentPrefix, prefixKey)`：前缀 key 已含当前前缀时不重复拼接等 5 种情况 | 已转写 | 测试 5 条 |
| 同上 | 同上 | `isSafe`（命中 `SENSITIVE_PATTERNS` 的不显示）、`formatSize`（B / KB / MB，一位小数）、`getFileIcon`（图片蓝、文本绿、配置黄、mermaid 紫、其余灰） | 已转写-有偏差 | `getFileIcon` 源返回 JSX，这里返回 `{ icon, class }` 由模板渲染，渲染结果相同。`isSafe` 拿整个对象 key 去测以 `^` 开头的规则，带 owner 前缀的 key（如 `alice/.ssh/…`）测不中——原版如此，照留 |
| 同上 | V/worker-files-panel.vue | `ownerName` 为空 → 只显示占位卡「请输入 Worker名称」/「请输入 Team名称」 | 已转写 | — |
| 同上 | 同上 | 列表查询：`kind==='worker'` 用 `useWorkerFiles(ownerName, 当前前缀)`，`team` 用 `useTeamFiles`；另一种不发请求 | 已转写 | 两个查询都建立，没选中的那种传空名禁用（hooks 是 B1 的，空名即禁用） |
| 同上 | 同上 | 工具栏（根目录）：owner 名 + 徽标「工作目录」/「团队共享空间」+ 路径 `/ <owner>/` 或 `/ teams/<owner>/` | 已转写 | — |
| 同上 | 同上 | 工具栏（子目录）：「返回上级」按钮 + 路径 `/ <当前前缀>`（`title` 为 `/<当前前缀>`）；点返回 → 去掉最后一级并清空选中文件 | 已转写 | — |
| 同上 | 同上 | 上传：点「上传文件」按钮 → 打开隐藏的文件选择框；选中后上传到当前前缀（worker / team 各走各的 mutation）；成功后更新「同步于 hh:mm:ss」；失败不弹提示；上传中按钮禁用；结束后清空选择框 | 已转写 | 失败静默是原版行为。上传路径未测 |
| 同上 | 同上 | 刷新（`aria-label=刷新文件列表`）：重新拉列表并更新「同步于」；加载中禁用且图标转圈 | 已转写 | — |
| 同上 | 同上 | 文件列表：加载中 5 条骨架；失败「加载失败」；空目录「该目录为空」+ 提示（team 根目录提示「团队协作产物将生成于 teams/<名>/shared/」，其余「点击上方上传按钮添加文件」） | 已转写 | — |
| 同上 | 同上 | 列表项：目录在前（显示目录名加 `/`，点击进入并清空选中）；文件在后（图标、文件名、大小；点击选中并高亮）；悬停文件行出现下载链接（`title=下载文件`，`aria-label=下载文件 <文件名>`，点击不触发选中） | 已转写 | — |
| 同上 | 同上 | 预览卡标题：选中 → 文件名 +「下载」链接（`title=下载 <文件名>`）；未选中 →「预览」+「选择文件查看预览」 | 已转写 | — |
| 同上 | V/worker-files-panel-file-preview.vue | 预览分流：图片（png / jpg / jpeg / gif / webp）→ `<img>` +「放大」/「缩小」；svg → `<iframe sandbox="" referrerpolicy="no-referrer">`；非文本类型 →「下载文件」链接；文本类型 → 文本查看器 | 已转写 | 切换文件时预览件按 key 重建，放大状态复位（源同） |
| 同上 | V/worker-files-panel-text-viewer.vue | 文本查看器：拉取文件内容；HTTP 非 2xx →「加载失败: HTTP <状态码>」；`kind` / `ownerName` / `objectKey` 变化时重新拉取并丢弃过期结果 | 已转写 | 源写的是 `fetch(url)`，但源工程给 `window.fetch` 打了全局补丁（凭据注入、401 处理）；目标工程不打补丁，统一走 `atFetch(url)`（同签名），两边实际走的是同一套处理 |
| 同上 | 同上 | 按扩展名渲染：html / htm → 沙箱预览 `HtmlPreview`（`baseHref`=文件下载地址）；md / markdown → Markdown；mermaid / mmd / mm → Mermaid 图；json → 格式化后的 `<pre>`（解析失败显示原文）；其余 → 原文 `<pre>` | 已转写 | — |
| 同上 | 同上 | 空文件一直停在「加载中...」 | 已转写 | **原版缺陷，照留**：源的判断是 `!content`，空字符串也算没加载完 |

### RoomFilesPanel（room-files-panel）

源工程里没有任何文件引用 `RoomFilesPanel`（只有它自己和 `lib/sensitive-files.ts` 的一句注释提到），按任务清单照样转写。

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| V/room-files-panel.tsx | V/room-files-panel.ts | `fetchRoomFiles`：`matrixProxyFetch('/api/matrix/rooms/<roomId>/messages?dir=b&limit=200')`，非 2xx 抛「获取房间消息失败: <状态码>」；`extractFilesFromMessages` 只留 `m.file` / `m.image` / `m.audio` / `m.video`，文件名取 `body` → URL 末段 →「文件」，下载地址用 `mxcToDownloadUrl` | 已转写 | 逐字拷贝 |
| 同上 | V/room-files-panel.vue | `roomId` 为空 → 占位卡「请输入房间 ID」 | 已转写 | — |
| 同上 | 同上 | 查询：`queryKey=['room-files', roomId]`；`roomId`、`homeserver`、`accessToken` 都有才启用；`retry: 1`；切房间时保留上一份数据 | 已转写 | — |
| 同上 | 同上 | 工具栏：「房间文件」+ 徽标「N 个文件」（过滤敏感文件名后的数量）；「同步于」时间；上传按钮；刷新按钮 | 已转写 | 刷新按钮没有 `aria-label` / `title`，原版如此，照留 |
| 同上 | 同上 | 上传：`POST /api/matrix/rooms/<roomId>/upload`（FormData `file`），非 2xx 抛「上传失败: <状态码>」；成功后使 `['room-files', roomId]` 失效并更新「同步于」；失败静默；上传中按钮禁用 | 已转写 | 上传路径未测 |
| 同上 | 同上 | 文件列表：加载中骨架 / 「加载失败」/ 空「该房间暂无文件」+「点击上传按钮添加文件」；文件行（图标、文件名、大小），点击选中并高亮；有下载地址时悬停出现下载链接（`title=下载文件`） | 已转写 | — |
| 同上 | V/room-files-panel-file-preview.vue | 预览：图片且有下载地址 → `<img>` +「放大」/「缩小」；非图片有下载地址 →「下载文件」链接；没有下载地址 →「无法预览此文件类型」 | 已转写 | — |
| 同上 | V/room-files-panel.vue | 「放大」状态存在面板上，切换文件后不复位 | 已转写 | 原版如此（`expanded` 在父组件里），照留并加了注释 |

## 偏差与未验证

### 偏差

1. **回调保留为函数 prop，没改 emit**（MessageBubble、EventTile 的 10 个回调，MessageCopyAction 的 `onCopy`）。理由见「对外接口差异」。父组件用 `@reply` 或 `:on-reply` 都可以。
2. **TextViewer 的 `fetch` 写成 `atFetch`**（工程规则不许裸 `fetch`）。源工程靠 `lib/client-auth-fetch.ts` 给 `window.fetch` 打全局补丁来注入凭据和处理 401，目标工程把这套逻辑收在 `atFetch` 里，所以这只是写法不同，请求行为按设计一致（未联网验证）。
3. **`getFileIcon` 返回 `{ icon, class }` 而不是 JSX**（两个文件面板各一份，与源一样各持一份拷贝）。
4. **送达状态收成一个子组件** `MessageBubble-delivery-ticks.vue`。源在发送者行和续接页脚里各写了一遍相同的三段判断，条件与产出的 DOM 不变。
5. **`parsedBlocks.map` 里的一串 `if` 搬成纯函数** `resolveBlockView`（`V/MessageBubble.ts`），判断顺序与条件逐条不变，模板按 `kind` 分支。
6. **`room-files-panel` 预览件的 `onExpandChange` 改成 `expandChange` 事件**（文件内私有，不影响对外接口）。
7. **`useId` 生成的面板 id 格式与 React 不同**，只用于 `aria-controls` 与面板 `id` 配对。
8. 元素内文本首尾可能各多一个空格（Vue 模板空白压缩 + 格式化器折行），见「通用约定」。

### 同原版的问题行为（照搬，未改）

- `replyCount === 0` 时渲染出一个 `0`。
- 文本查看器对空文件一直显示「加载中...」。
- 文件面板的 `isSafe` 用整个对象 key 去测 `^` 开头的敏感规则，带 owner 前缀的 key 上目录类规则不生效（`.lock` 这类后缀规则生效）。目标侧 `lib/sensitive-files.ts` 里有按后缀逐级重测的 `isSensitiveObjectKey`，原版面板没用它，这里也没换。
- 两个文件面板上传失败都没有任何提示。
- `room-files-panel` 的刷新按钮没有无障碍名称；「放大」状态切换文件后不复位。
- 原生 `<button>` 没写 `type`。

### 未验证

- **整批没有做浏览器实测**（任务书规定房间入口落地后统一做）。所以这些都只有 jsdom 级或没有验证：悬停显示操作行的实际手感、触屏点按开合（jsdom 没有 `matchMedia`）、输入法组字期间回车不提交、编辑框自动聚焦、过程面板自动跟到底与手动上滚后停止跟随、头像在场卡的悬浮定位、气泡圆角 / 配色 / 暗色模式的视觉效果。
- **两个文件面板没有留在仓库里的组件测试**（源也没有）。交付前我写过一份一次性冒烟测试跑通后删掉了，没有计入测试条数。它覆盖了：空 owner 占位、列表与大小显示、`.lock` 文件被过滤、json 预览（mock `fetch`）、图片放大 / 缩小、进入子目录与返回上级、刷新后出现「同步于」、team 空目录提示、房间面板的列表 / 图片预览 / 非图片下载链接 / 空 `roomId` 占位。**没有覆盖**：上传、svg 的 iframe、html / md / mermaid 预览、加载失败态、上传中禁用。
- 在场卡恢复的那条用例没有照源文件加 `vi.mock('./markdown-message')`，用的是真实的 `markdown-message.vue`；断言只看头像按钮与卡片，不依赖正文渲染结果。

## 测试对照

| 源测试 | 条数 | 目标测试 | 条数 | 说明 |
| --- | --- | --- | --- | --- |
| V/MessageBubble.test.tsx | 53 | V/MessageBubble.test.ts | 53 | 标题逐字保留。本仓库没有 `@testing-library/*`，`getByText` / `getByRole` / `getByLabelText` 等查询在文件内写了等价实现（按元素自有文本、可访问名匹配）。源里一处写在 `if` 里的断言改成等价的无条件断言 `expect(btn === null \|\| btn.disabled).toBe(true)`（lint 不许条件断言） |
| V/MessageBubble-runtime.test.tsx | 16 | V/MessageBubble-runtime.test.ts | 16 | 源没有包 QueryClientProvider；Vue 版子组件在 `setup` 里就要取 QueryClient，补了一个不联网的 |
| V/run-process-disclosure.test.tsx | 3 | V/run-process-disclosure.test.ts | 3 | — |
| V/worker-files-panel.test.ts | 5 | V/worker-files-panel.test.ts | 5 | 纯函数，逐字拷贝 |
| C/agent-presence-card.test.tsx 里「MessageBubble：人类发送者的头像不挂卡且仍不可点」 | 1 | C/agent-presence-card.test.ts（原 `it.todo`） | 1 | 例外授权：只改这一条，并删掉它上面的「未迁移」注释；全文件现在 10 条 |

合计：源 77 + 1 → 目标 77 + 1，没有减条数，没有 `skip` / `todo`。

## 需要主控或其他任务配合

- C4d-2 导入方式见「对外接口差异」表。三个骨架接口无变动。
- `typecheck:at` 当前剩余的报错都不在本批文件里（见交付说明），本批文件 0 错误。
- 房间入口落地后的统一浏览器实测，请把「未验证」里列的项带上。
