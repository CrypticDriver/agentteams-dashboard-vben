# C4d-2 · 聊天结构层（分组 / 滚动与时间线 / 线程 / 房间头与上下文面板 / 发送与上传） 对照清单

范围：源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文路径都省略这两个前缀；`C/` = `components/dashboard/sections/chat/`）。

- `C/grouper/AgentTurnGrouper.ts`、`C/grouper/MainGrouper.ts`（消息分组）
- `C/structures/MessageList.tsx`、`ScrollPanel.tsx`、`TimelinePanel.tsx`、`TimelineRail.tsx`、`ThreadPanel.tsx`（列表、滚动、时间线、轨道、话题）
- `C/hooks/useFileUpload.ts`、`useOutboundMessages.ts`、`useWorkerFileOptions.ts`（上传、发送、文件面板选项）
- `C/components/ChatRoomHeader.tsx`、`RoomContextPanel.tsx`、`RoomContextTabs.tsx`、`WorkersFilesSidebar.tsx`（房间头、右侧上下文面板）
- 测试：`AgentTurnGrouper`、`ScrollPanel`、`TimelinePanel`、`TimelineRail`、`useFileUpload`、`useOutboundMessages`、`useWorkerFileOptions`、`ChatRoomHeader`、`RoomContextTabs` 共 9 个源测试文件。

14 个源文件全部已转写，没有 `未转写` 项。源测试 54 条全部迁移；另补 24 条（原版没有对应用例的部分）。**整批没有做浏览器实测**：滚动相关行为只有 jsdom 级的判定与时序验证，真实效果见「偏差与未验证」。

## 对外接口差异

源里都是具名导出的函数组件；目标里组件是 SFC 默认导出（导入必须带 `.vue`），类型 / 常量 / 纯函数在同名 `.ts`。prop 名同原版；纯通知型回调改事件；要用返回值、要 await、或「传没传」决定行为的回调保留函数 prop；`className` → `class`；节点 prop → 同名插槽；`forwardRef` + `useImperativeHandle` → `defineExpose` 同名方法。

### 组件

| 组件（源导出名） | 目标导入 | props | 事件（源回调） | 函数 prop | 插槽（源节点 prop） | `defineExpose` |
| --- | --- | --- | --- | --- | --- | --- |
| `MessageList` | `C/structures/MessageList.vue`；类型 `MessageListProps` / `MessageListHandle` / `ChatSystemNotice` / `LocalOutboundMessage`、函数 `toLocalDisplayMessage` 在 `C/structures/MessageList`（`.ts`） | `messages`、`localMessages?`（缺省 `[]`）、`readEventId?`、`hasNextPage`、`isFetchingNextPage`、`loading`、`class?`、`_canSend`、`memberMap?`、`notices?`（缺省 `[]`）、`readReceipts?`、`currentUserId?`、`senderStatusMap?` | `loadMore`（`onLoadMore`）、`atBottomChange(atBottom)`（`onAtBottomChange`）、`retryNotice(notice)`（`onRetryNotice`）、`dismissNotice(notice)`（`onDismissNotice`） | `onReply`、`onCopy`、`onOpenThread`、`onEdit`、`onDelete`、`onResend`、`onCancel`、`onSendConfirmation`、`onOpenWorkerFiles`、`onOpenWorkerChats`（原样透传给 EventTile）；`_onSend`（原版声明未用，照留） | 无 | `scrollToBottom(options?: { smooth?: boolean })`、`scrollToIndex(index)`、`scrollToItem(key)`、`scrollToEvent(eventId): boolean` |
| `TimelinePanel` | `C/structures/TimelinePanel.vue`；`TimelineItem`、`TimelinePanelProps`、`buildTimelineItems` 在 `.ts` | `items`、`readEventId?`、`hasNextPage`、`isFetchingNextPage`、`loading?`、`class?` | `loadMore`、`atBottomChange(atBottom)` | 无 | `itemContent`（作用域 `{ index, item }`，只对消息项调用，`item` 是 `GroupedMessage`）、`emptyContent` | 同 `ScrollPanelHandle` 三个方法（原样转给 ScrollPanel） |
| `ScrollPanel` | `C/structures/ScrollPanel.vue`；`ScrollPanelHandle`、`ScrollPanelProps` 在 `.ts` | `items`、`hasNextPage`、`isFetchingNextPage`、`loading?`、`class?`（落在滚动容器上，同原版） | `loadMore`、`atBottomChange(atBottom)` | 无 | `itemContent`（作用域 `{ index, item }`，`index` 是数据下标）、`emptyContent`（没给时显示「暂无消息」回退） | `scrollToBottom(options?)`、`scrollToIndex(index)`、`scrollToItem(key)` |
| （原版无此文件：`react-virtuoso` 的 `Virtuoso`） | `C/structures/ScrollPanel-virtual-list.vue`（只给 ScrollPanel 用）；`VirtualListProps` / `VirtualListHandle` / `VirtualListLocation` / `VirtualListRange` / `FollowOutputBehavior` 在 `C/structures/ScrollPanel`（`.ts`） | `data`、`firstItemIndex`、`computeItemKey`、`increaseViewportBy`（数字，上下同值）、`atBottomThreshold`（名字与语义同 Virtuoso） | `atBottomStateChange(atBottom)`、`rangeChanged({ startIndex, endIndex })`、`startReached` | `followOutput(isAtBottom)`（要用返回值） | `itemContent`（作用域 `{ index, item, key? }`，`index` 在移位空间 = 数据下标 + `firstItemIndex`） | `scrollToIndex({ index \| 'LAST', align?, behavior? })` |
| `TimelineRail` | `C/structures/TimelineRail.vue`；`TimelineRailHandle`、`TimelineRailProps`、`tickLimitFor` 在 `.ts` | `items` | `jump(index)`（`onJump`） | 无 | 无 | `setRange(startIndex, endIndex)` |
| `ThreadPanel` | `C/structures/ThreadPanel.vue` | `roomId`、`rootMessage`、`memberMap?`、`workerMatrixUserIds?` | 无（原版也没有回调） | 无 | 无 | 无 |
| `ChatRoomHeader` | `C/components/ChatRoomHeader.vue` | `activePanel`、`agentRole?`、`avatar?`、`compact?`、`memberCount`、`roomName`、`roomPhase?`、`roomRuntime?`、`sessionDot`、`team?`、`threadCount`、`topic?`、`workerMatrixUserIds?` | `togglePanel(panel)`（`onTogglePanel`） | 无 | `headerLeading`、`headerTitle`（没给时回退到房间名 `<h3>`）、`headerActions` | 无 |
| `RoomContextTabs` | `C/components/RoomContextTabs.vue` | `activeTab`、`memberCount?`（0）、`showMembers?`（**true**）、`threadCount?`（0）、`vertical?`（false） | `tabChange(tab)`（`onTabChange`；载荷类型照原版签名是 `RoomContextTab \| null`，实际只会带具体 tab） | 无 | 默认插槽（`children`，渲染在 nav 末尾） | 无 |
| `RoomContextPanel` | `C/components/RoomContextPanel.vue`；`RoomContextTab`、`RoomContextPanelProps` 在 `.ts` | `showMembers?`（**true**）、`roomId`、`team?`、`activeTab`、`roomMembers`、`senderStatusMap`、`workerOptions`、`effectiveSelectedWorker`、`selectedIsTeamShared`、`activeThread`、`threadRoots`、`memberMap?`、`workerMatrixUserIds?` | `tabChange(tab)`、`close()`、`selectWorker(worker \| null)`、`openThread(message)` | 无 | 无 | 无 |
| `FilesPanel`（文件 `WorkersFilesSidebar.tsx`） | `C/components/WorkersFilesSidebar.vue`；`WorkerFileOption`、`FilesPanelProps` 在 `.ts` | `team?`、`workerOptions`、`effectiveSelectedWorker`、`selectedIsTeamShared` | `selectWorker(worker \| null)`（`onSelectWorker`） | 无 | 无 | 无 |

文件内私有子组件（不对外）：

| 子 SFC | 源里的名字 | props | 事件 |
| --- | --- | --- | --- |
| `C/structures/MessageList-system-notice-item.vue` | `SystemNoticeItem` | `notice` | `retry(notice)`、`dismiss(notice)`（源 `onRetry` / `onDismiss`） |
| `C/components/ChatRoomHeader-context-chip.vue` | `ContextChip` | `active`、`icon`（组件）、`label`、`count?` | `click`（源 `onClick`） |
| `C/components/RoomContextPanel-thread-list.vue` | `ThreadList` | `roots`、`memberMap?` | `open(message)`（源 `onOpen`） |

### composable

| composable | 入参形态 | 返回值形态 |
| --- | --- | --- |
| `useFileUpload(input)` | 字段名同原版。`roomId` / `isLoggedIn` / `userId` 是 `MaybeRefOrGetter`（ref、getter、普通值都行），在 `upload()` 被调用时读当时的值；`upload` / `send` / `pushLocal` / `patchLocal` / `removeLocal` / `pushSystemNotice` / `buildSystemNotice` 是普通函数，签名同原版 | `{ isUploading: Readonly<Ref<boolean>>, upload(file): Promise<void> }`（原版 `isUploading` 是 boolean） |
| `useOutboundMessages({ roomId, isLoggedIn, userId, sendMutation, markAllRead })` | `roomId` / `isLoggedIn` / `userId` 是 `MaybeRefOrGetter`，各函数被调用时读当时的值；`sendMutation` 是 `useMatrixSendMessage()` 的返回值（只用 `mutate`）；`markAllRead(targetOverride?)` 普通函数 | `localMessages` / `systemNotices` 是只读 `ShallowRef<数组>`（每次更新整体换新数组，条目对象身份不变）；`pushLocal` / `patchLocal` / `removeLocal` / `pushSystemNotice` / `removeSystemNotice` / `sendOutbound(params): Promise<boolean>` / `handleRetryNotice(notice)` / `buildSystemNotice` 是普通函数，签名同原版。另导出类型 `SendOutboundParams`、`UseOutboundMessagesResult` |
| `useWorkerFileOptions({ team?, roomMembers, runtimeMap, defaultWorkerName? })` | 四个字段都是 `MaybeRefOrGetter` | `workerOptions` / `effectiveSelectedWorker` / `selectedIsTeamShared` 是 `ComputedRef`；`selectedWorker` 是 `Ref<string \| null>`；`setSelectedWorker(worker)` 普通函数。另导出类型 `UseWorkerFileOptionsResult` |

### 纯函数模块

`C/grouper/AgentTurnGrouper.ts`（`coalesceWorkerTurns`）、`C/grouper/MainGrouper.ts`（`GroupedMessage`、`buildGroupedMessages`、`getMessageDateKey`）导出与签名不变。

目标比源多导出的东西（源里是文件内私有，拆到 `.ts` 后适配层、测试或同批文件要用）：`C/structures/ScrollPanel`：`ScrollPanelProps`、`BOTTOM_THRESHOLD`、`FIRST_ITEM_INDEX`、`JUMP_FOLLOW_WINDOW_MS`、`VIEWPORT_OVERSCAN_PX`、`HIGHLIGHT_MS`、`keyOf`、`IndexState`、`createIndexState`、`resolveFirstItemIndex`、`VIRTUAL_LIST_TIMING`、`ScrollSample`、`NotAtBottomReason`、`classifyBottomState` 及上表的适配层类型；`C/structures/TimelineRail`：`TimelineRailProps`、`MIN_ITEMS`、`TICK_HEIGHT`、`TICK_GAP`、`RailTick`、`buildTicks`、`formatPreviewTimestamp`。

### 对 C4d-1 三个组件实际采用的接口

都是按磁盘上已落地文件的声明用的，不是假定：

- `import { EventTile } from '../views/EventTile'`：props `_message` / `showSender` / `isContinuation` / `memberMap` / `readReceipts` / `currentUserId` / `senderStatus`，回调全部以函数 prop 传（`:on-reply="onReply"` …）。
- `import MessageBubble from '../views/MessageBubble.vue'`：props `message` / `showSender` / `isContinuation` / `memberMap`，回调 `onEdit` / `onDelete` / `onSendConfirmation` 以函数 prop 传。
- `import FilesBrowserPanel from '../views/worker-files-panel.vue'`：props `kind: 'team' | 'worker'`、`ownerName`。

## 通用约定（下表不再逐行重复）

- 一个 `.tsx` 里的非组件导出放同名 `.ts`；文件内子组件拆成 `<文件名>-<子名>.vue`。同名 `.vue` 与 `.ts` 并存时，不带扩展名的导入解析到 `.ts`，导入组件必须写 `.vue`。
- 文案、Tailwind 类名、`aria-*` / `role` / `data-testid` / `title` 逐字与源一致；带插值的类名用模板字符串保持原顺序。React 的布尔 `data-x` 属性在模板里写成 `data-x="true"`（`data-chat-timeline-item`、`data-chat-room-header`）。
- `@lucide/vue` 图标不自动带 `aria-hidden`，装饰性图标都显式补了 `aria-hidden="true"`。
- 原版原生 `<button>` 没写 `type` 的地方照样不写（「加载更早消息」、系统提示的「重试」/ 关闭）；这些按钮不在 `<form>` 里，没有行为差别。
- `useRef` 存的可变值（不参与渲染）用 `let`；`useState` 用 `ref` / `shallowRef`；`useMemo` 用 `computed`；`useCallback` 是普通函数。
- store 订阅写法不变（`useMatrixStore((s) => s.userId)` 返回 `ComputedRef`）。

## 对照表

### grouper

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/grouper/MainGrouper.ts | C/grouper/MainGrouper.ts | `buildGroupedMessages`：与上一条同发送者 + 间隔 ≤ 5 分钟 + 同一天（`toDateString` 比较）+ 同 `type` → `showSender=false, isContinuation=true`；否则（含首条）`showSender=true, isContinuation=false` | 已转写 | 逻辑逐行相同；`result[i - 1]` 在严格模式下加了 `?.` |
| 同上 | 同上 | `getMessageDateKey(timestamp)`：`toLocaleDateString('zh-CN', 年/2 位月/2 位日)` | 已转写 | 逐字拷贝 |
| C/grouper/AgentTurnGrouper.ts | C/grouper/AgentTurnGrouper.ts | 可折叠判定 `turnBlocksOf`：已有 `turnId` / `precomputedBlocks`、自己发的、没有 `workerName`、带 `workflow` / `mediaUrl` / `fileRefs`、类型不是 `m.text` / `m.notice`、是 Worker 生命周期通知 → 不折叠（保留独立气泡）；其余用 `normalizeToBlocks` 解析，块为空或含 text / thinking / tool_call 以外的块（确认卡等）→ 不折叠 | 已转写 | — |
| 同上 | 同上 | 一轮的边界：发送者变了；会话通道变了（`sameConversationLane`：线程回复按 `threadId` 归到根；根消息最后到达（编辑占位）也算同一轮；顶层消息遇到新的占位正文或锚点已被编辑过 → 新一轮）；与上一条间隔 > 10 分钟；遇到不可折叠消息 | 已转写 | — |
| 同上 | 同上 | 一轮只有 1 条，或整轮没有过程块（thinking / tool_call）→ 各条保持独立气泡，不折叠 | 已转写 | — |
| 同上 | 同上 | 折叠结果 `buildTurnMessage`：`id` / `eventId` 取通道根（没有则第一条）；`type='m.text'`；`content` = 文本块用空行连接（占位正文丢弃）；`timestamp` / `isEdited` / `revisionCount` 取最后一条；`isStreaming` = 任一条或任一过程块在流式；`agentStatus` 取最后一个有值的；`precomputedBlocks` = 过程块在前 + 一个合并文本块（没有文本就只有过程块）；`sourceEventIds` = 所有条的 id / eventId / sourceEventIds 去重去空 | 已转写 | 去空的类型守卫从 `Boolean(id)` 的写法换成 `typeof id === 'string' && id !== ''`（lint 要求；对 `string \| undefined` 等价）；「最后一个有 agentStatus 的」用 `toReversed().find`（结果同原版的反向查找） |

### ScrollPanel

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/structures/ScrollPanel.tsx | C/structures/ScrollPanel.vue | 三种渲染态：`loading` 且没有消息 → 8 行骨架；没有消息且不在加载 → `emptyContent`（没给则「暂无消息 / 发送第一条消息开始对话」）；其余 → 虚拟列表 + 轨道 | 已转写 | — |
| 同上 | 同上 + ScrollPanel.ts（`resolveFirstItemIndex`） | `firstItemIndex`：初值 1,000,000；每次 `items` 变化，找新列表里第一个上一轮也存在的 key，把它的绝对下标保持不变 → 头部前插 n 条时减 n，尾部追加不变；首尾 key 或长度变了才更新记录的 key 列表 | 已转写 | 原版是 `useMemo([items])` 在渲染期间求值并写 ref。这里用 `watch(() => props.items, …, { flush: 'sync', immediate: true })`：在 props 写入时立刻算，早于本组件渲染，与「渲染期求值」等价；不用 `computed` 是因为空列表分支不渲染列表时惰性的 computed 不会求值，状态会漏更新一次 |
| 同上 | ScrollPanel.vue | 首次落位（每个实例只做一次，`items` 第一次非空时）：有未读分割线项（`kind === 'read-marker'`）→ 滚到分割线、对齐顶部、内部贴底标记置 false（不上报）；没有 → 滚到最后一条、对齐底部、贴底标记置 true | 已转写 | 原版 `useEffect(…, [items])`（挂载后一次 + items 变化后）。这里是 `onMounted` + `watch(() => props.items, …, { flush: 'post' })`：两处都在 DOM 更新之后、列表组件 ref 已就位时执行。未做浏览器实测 |
| 同上 | 同上 | 贴底状态上报：适配层报来的贴底状态与内部记录不同才更新并 `emit('atBottomChange', next)` | 已转写 | — |
| 同上 | 同上 | 新消息跟随 `followOutput(isAtBottom)`：贴底且不在跳转窗口内（`Date.now() >= jumpWindowUntil`）→ `'auto'`（瞬时滚到底）；否则 `false` | 已转写 | 何时调用它由适配层决定，见下一节 B |
| 同上 | 同上 | 触顶加载：适配层发 `startReached` → `hasNextPage && !isFetchingNextPage` 时 `emit('loadMore')` | 已转写 | — |
| 同上 | 同上 | `scrollToIndex(index)` / 轨道刻度点击（跳转）：下标越界 → 不做事；否则先上报离底（`atBottomChange(false)`，已不贴底则不重复）→ 开 900ms 跳转窗口（期间新消息不把视图拉回底部）→ 平滑滚动到该项并居中 → 该项高亮 1800ms（`rounded-md bg-primary/10 ring-1 ring-primary/40`），`aria-live` 播报「已定位到第 N 条消息」，1800ms 后清除；再次跳转重置计时 | 已转写 | 卸载时清高亮定时器（同原版） |
| 同上 | 同上 | `scrollToBottom(options?)`：没有消息 → 不做事；否则滚到最后一条对齐底部（不传参数 → 平滑；传了对象但没给 `smooth` 或 `smooth: false` → 瞬时），贴底标记置 true、跳转窗口清零、无条件 `emit('atBottomChange', true)` | 已转写 | 原版签名 `options = { smooth: true }`；lint 不许对象字面量做默认参数，改成 `options?` + `options ?? { smooth: true }`，三种调用方式的结果与原版相同 |
| 同上 | 同上 | `scrollToItem(key)`：按「项的 `key` / `gm.message.id` / `message.id`」找第一项后走跳转；找不到（-1）→ 不做事 | 已转写 | — |
| 同上 | 同上 | 每项外包一层 `div[data-timeline-index=<数据下标>][data-chat-timeline-item]`，插槽 `itemContent` 拿到的 `index` 是数据下标（适配层给的移位下标减 `firstItemIndex`） | 已转写 | — |
| 同上 | 同上 | 轨道联动：适配层发 `rangeChanged` → 两端从移位下标换成数据下标并夹在 `[0, 条数-1]` → `TimelineRail.setRange` | 已转写 | — |
| 同上 | 同上 | `class`（原 `className`）拼在滚动容器的类名后（`flex-1 min-h-0 overscroll-contain custom-scrollbar` + 传入值） | 已转写 | — |

### ScrollPanel 虚拟列表适配层（原版由 react-virtuoso 提供的行为）

原版直接用 `react-virtuoso` 的 `<Virtuoso>`。目标仓库的虚拟列表库是 `virtua`（已有依赖，没有新增），它只提供虚拟化和「前插时保持位置（`shift`）」；下面这些 Virtuoso 自带、且原版聊天行为依赖的语义，由 `ScrollPanel-virtual-list.vue` 按 react-virtuoso 4.18 的源码语义复现。本批交付时这一节只在 jsdom 里用可控几何的替身验证过判定与时序；真实浏览器里的滚动效果由房间批次实测（[C4e](./C4e-chat-room.md)「浏览器实测记录」B3、B4、D1）。实测后 H 重写、新增 I。

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| react-virtuoso（`atBottomStateChange` / `atBottomThreshold`） | C/structures/ScrollPanel-virtual-list.vue + ScrollPanel.ts（`classifyBottomState`） | A. 贴底判定：`scrollTop + 视口高 - 内容高 > -100`（距底严格小于 100px 才算贴底）；每次滚动 / 尺寸变化采样；状态翻转后经 50ms 尾随节流上报，50ms 内来回翻转只报最后的值 | 已转写-有偏差 | 采样来源是 virtua 的 `scroll` / `resize` 事件与 `scrollOffset` / `scrollSize` / `viewportSize`；与 Virtuoso 的内部采样点不完全相同 |
| react-virtuoso（`followOutput`） | 同上 | B. 只在条数变化时调用 `followOutput`（首次挂载的条数不算），入参 =「贴底或程序化滚动进行中」；返回非 `false` → 滚到最后一项、对齐底部 | 已转写-有偏差 | 原版在 Virtuoso 提交后的 layout effect 里做；这里是 `watch([data, data.length], …, { flush: 'post' })`：VList 已拿到新数据并完成本轮渲染，贴底状态是数据变化前采到的那份 |
| react-virtuoso（内部 `followOutput` 的重钉） | 同上 | C. 数据刷新但条数不变（流式消息长高）→ 武装 100ms；窗口内因内容变高而离底 → 立刻重新滚到底；武装是一次性的，下一次贴底状态翻转就消费掉 | 已转写-有偏差 | React 版任何父级重渲染（条数不变）都会武装；Vue 版只在 `data` 引用变化时武装（Vue 没有「无变化的重渲染」）。流式更新会换数组引用，预期等价，未实测 |
| 同上 | 同上 | D. 因视口变矮而离底（输入框长高、窗口缩小）→ 重新滚到底 | 已转写-有偏差 | 同 A 的采样来源差异 |
| react-virtuoso（`startReached`） | 同上 | E. 首项进入「视口 + 上方 600px」→ 经 200ms 尾随节流后发 `startReached`；同一个首项（按首项的移位下标）只发一次，前插后首项换了仍在顶部 → 再发一次 | 已转写-有偏差 | 去重发生在调用方「还有上一页 / 没在加载」判断之前（原版如此，见「同原版的问题行为」） |
| react-virtuoso（`rangeChanged` / `increaseViewportBy`） | 同上 | F. 上报「视口上下各加 600px」后的首尾下标（移位空间），范围不变不重复上报 | 已转写-有偏差 | 下标用 virtua 的 `findItemIndex` 算；列表还没量到视口高度前不上报 |
| react-virtuoso（`firstItemIndex`） | 同上 | G. `firstItemIndex` 变化的那一次渲染给 virtua 传 `shift=true`（前插保持视口位置），提交后回到 false（尾部追加不按前插处理） | 已转写-有偏差 | virtua 在 `data.length` 的 pre watcher 里读 `shift`，所以用「与上次已提交值不同」的 computed + post watcher 记账，保证同一次渲染里为 true |
| react-virtuoso（`scrollToIndex` / 内部 `scrollingInProgress`） | 同上 | H. `scrollToIndex({ index, align, behavior })`（`'LAST'` = 最后一项，缺省对齐 `start`、瞬时）。瞬时：virtua 的 `scrollToIndex(index, { align, smooth: false })`。平滑：目标已在渲染范围内 → 滚动容器的原生 `scrollTo({ behavior: 'smooth' })`；不在（或还没量到视口）→ 退成瞬时。期间置「程序化滚动进行中」：瞬时在列表稳定 150ms 后结束（期间每次尺寸变化续期），平滑在 `scrollEnd` 或 1000ms 兜底时结束，硬上限 1200ms。只有「正滚向最后一项」才按贴底算 `followOutput` | 已转写-有偏差 | 不使用 virtua 的平滑滚动（它把途中的位置修正压到下一次用户滚动才落地）。远处目标瞬时到位，Virtuoso 是一路平滑滚过去（见「偏差」3）。复位时机是近似：Virtuoso 以目标项测量完成 / 滚动到位为准，这里以定时器和 `scrollEnd` 为准 |
| （原版无对应：Virtuoso 内部在目标项测量完成后自行修正落点） | 同上 | I. 平滑定位的落点复核：滚动结束后的下一帧量目标位置，偏差超过 1px 就补一次瞬时定位，最多两次；落定后对「非末条」目标发 `landed(下标)`（`ScrollPanel.vue` 用它把高亮重新计时 1800ms）。定位落定前不报「触顶」、视口变矮也不回底，落定后补查一次触顶。目标按移位下标记，途中前插一页不影响落点。用户自己滚（滚轮、触摸、方向 / 翻页 / Home / End / 空格键、按住滚动条）即放弃目标；此时平滑动画还在途就把它停在当前位置。滚动期间点在消息上不算用户在滚（按横坐标区分滚动条槽与内容区；滚动条不占宽度时分不出来，按用户在滚处理）。上一次瞬时定位还没稳定时来的平滑请求改走瞬时定位（原生滚动打不断 virtua 对旧目标的重试）。复核时列表量不到视口（被隐藏）就留着目标，视口回来后再复核 | 补充 | 浏览器实测：B3d、B4b、D1（C4e） |
| react-virtuoso（`computeItemKey` / `itemContent`） | 同上 | 项的 key 取 `computeItemKey(移位下标, item)`；`itemContent` 插槽的 `index` 在移位空间 | 已转写 | virtua 取默认插槽唯一根节点的 key，所以 VList 的默认插槽里只有 `<slot>` 一个节点（有单测盯着）。`<slot :key>` 的 key 同时会作为插槽 prop 传出，类型里因此多一个 `key?` |
| react-virtuoso（scroller 根节点） | 同上 | 根容器 `tabindex="0"` + `outline-none`（Virtuoso 的 scroller 可聚焦、可用键盘滚动） | 已转写 | — |

### TimelinePanel

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/structures/TimelinePanel.tsx | C/structures/TimelinePanel.ts | `buildTimelineItems(items, readEventId)`：没有 `readEventId` → 全是消息项；从后往前找第一条 `id` / `eventId` / `sourceEventIds` 命中 `readEventId` 的消息；命中且不是最后一条 → 在它后面插一项 `{ kind: 'read-marker', key: 'read-marker-<readEventId>', unreadCount: 其后的消息数 }`；命中的是最后一条或没命中 → 不插 | 已转写 | 逐行相同 |
| 同上 | C/structures/TimelinePanel.vue | 渲染：分割线项 → `ReadMarker`（带 `unreadCount`）；消息项 → 调用方的 `itemContent`（`item` 是 `GroupedMessage`，`index` 是时间线下标） | 已转写 | `ReadMarker` 是别批已落地的 `C/components/ReadMarker.vue` |
| 同上 | 同上 | `hasNextPage` / `isFetchingNextPage` / `loading` / `class` 原样转给 ScrollPanel；`loadMore` / `atBottomChange` 原样转出；调用方没给 `emptyContent` 时不转发，让 ScrollPanel 用自己的回退文案 | 已转写 | — |
| 同上 | 同上 | `scrollToBottom` / `scrollToIndex` / `scrollToItem` 原样转给 ScrollPanel（下标是时间线下标，含分割线那一项） | 已转写 | 原版 `forwardRef` 直接把 ref 交给 ScrollPanel；这里 `defineExpose` 三个转发函数 |

### TimelineRail

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/structures/TimelineRail.tsx | C/structures/TimelineRail.ts + .vue | 少于 6 项 → 整个轨道不渲染 | 已转写 | — |
| 同上 | 同上 | 刻度数随轨道高度：`tickLimitFor(高度)` = `floor((高度 + 10) / 12)`，夹在 1–120；没量到高度（0）时按 40；项数超过刻度数 → 等分成桶，一条刻度代表一段消息 | 已转写 | 轨道元素出现时量一次高度并挂 `ResizeObserver`，消失时断开。原版 `useEffect([mounted])`，这里 `watch(railRef, …, { flush: 'post', immediate: true })`，触发时机相同 |
| 同上 | 同上 | 刻度文案（`aria-label`）：桶里有未读分割线 →「未读消息」；否则「<发送者短名> · <时间>（N 条）」（单条时不带括号）；桶里没有消息 →「第 N 条」 | 已转写 | — |
| 同上 | 同上 | 刻度外观：与当前视口范围（`setRange` 报来的）有交集 → 加宽 `w-3.5`（未读刻度 `bg-primary`，普通 `bg-muted-foreground/70`）；否则 `w-2`，悬停加宽 | 已转写 | — |
| 同上 | 同上 | `setRange(start, end)`：与上次相同则不更新 | 已转写 | — |
| 同上 | 同上 | 点击刻度 → `emit('jump', 该桶的起始下标)` | 已转写 | — |
| 同上 | 同上 | 悬停 / 聚焦刻度 → 在 `body` 下渲染预览浮层（`role=tooltip`，刻度带 `aria-describedby`）：位置 `top = clamp(刻度顶, 8, 窗口高-180)`、`right = 窗口宽 - 刻度左 + 12`；内容：发送者短名 + 完整时间（`zh-CN` 年月日时分秒 24 小时制，`<time datetime=ISO>`）、正文（最多 4 行）、「点击定位」（多条时加「 · 此处包含 N 条」）；移出 / 失焦 → 关闭 | 已转写 | 原版 `createPortal(document.body)` → `<Teleport to="body">`；`useId` → Vue 的 `useId` |

### MessageList

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/structures/MessageList.tsx | C/structures/MessageList.vue | 数据管线：`messages` → `coalesceWorkerTurns`（折叠 Worker 一轮）→ `buildGroupedMessages`（续接判定）→ 交给 TimelinePanel（带 `readEventId`） | 已转写 | — |
| 同上 | 同上 | 顶部分页状态（四选一）：`isFetchingNextPage` →「正在加载更早的消息...」（脉动）；否则 `hasNextPage` → 按钮「加载更早消息」，点击 `emit('loadMore')`；否则有消息 →「已经到最早的消息了」；否则空 `div` | 已转写 | — |
| 同上 | 同上 | 时间线每条消息渲染 `EventTile`：`_message` / `showSender` / `isContinuation`，10 个回调与 `memberMap` / `readReceipts` / `currentUserId` 原样透传，`senderStatus = senderStatusMap?.[sender] ?? null` | 已转写 | 回调以函数 prop 透传：没传的保持 `undefined`，EventTile 据此决定按钮是否出现 |
| 同上 | 同上 | 空态（没有消息且不在加载）：图标 +「还没有消息 / 发送第一条消息开始对话」 | 已转写 | — |
| 同上 | 同上 | 触顶 / 贴底：TimelinePanel 的 `loadMore`、`atBottomChange(atBottom)` 原样转出 | 已转写 | — |
| 同上 | C/structures/MessageList-system-notice-item.vue | 系统提示（`notices` 非空时在时间线下方逐条渲染）：限流（琥珀色）/ 错误（红色）配色；文案 `notice.message`；限流且 `autoRetry` → 显示剩余秒数「Ns」（`max(1, ceil(剩余毫秒/1000))`） | 已转写 | — |
| 同上 | 同上 | 「重试」按钮 → `retry(notice)` → MessageList `emit('retryNotice', notice)`；「关闭」按钮 → `dismissNotice(notice)` | 已转写 | — |
| 同上 | 同上 | 自动重试倒计时：`autoRetry && retryAfterMs` → 每 250ms 刷新剩余时间，到点停表并触发一次 `retry(notice)`；notice 对象换了 → 旧定时器清掉重新起；卸载清理 | 已转写-有偏差 | 原版 effect 在挂载后起表，这里 `watch(…, { immediate: true })` 在 setup 里起表，起点早毫秒级；250ms 粒度下无可见差别 |
| 同上 | C/structures/MessageList.vue | 本地在途消息（`localMessages` 非空时在最下方）：每条用 `toLocalDisplayMessage` 转成气泡（`isMe`、`type='m.text'`、带 `status`），`showSender`、不续接，只接 `onDelete` / `onResend` / `onCancel` | 已转写 | — |
| 同上 | 同上 | `scrollToEvent(eventId)`：在「分组后 + 未读分割线」的时间线下标空间里找第一条 `id` / `eventId` / `sourceEventIds` 命中的消息项；找到 → `scrollToIndex(下标)` 并返回 `true`；找不到 → 返回 `false` | 已转写 | 与 TimelinePanel 内部用同一个纯函数、同样的输入算下标（同原版 f5-1） |
| 同上 | 同上 | `scrollToBottom` / `scrollToIndex` / `scrollToItem` 原样转给 TimelinePanel | 已转写 | — |
| 同上 | 同上 | 根节点类名 `flex flex-col h-full` + 传入的 `class` | 已转写-有偏差 | 原版 `className` 没传时根节点会多一个字面量类名 `undefined`（模板字符串直接插值）；这里不带。无样式影响 |

### ThreadPanel

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/structures/ThreadPanel.tsx | C/structures/ThreadPanel.vue | 顶部根消息摘要：头像（短名前两位大写）、发送者（`memberMap` 优先，否则短名）、正文前 80 字 | 已转写 | — |
| 同上 | 同上 | 回复列表：`useMatrixThreadMessages(roomId, rootMessage.id)` 的 `chunk` 逐条 `formatMatrixEvent`（丢弃返回空的）后按时间升序 | 已转写 | 原版 `messages.sort(...)` 就地排序自己新建的数组；lint 要求改 `toSorted`，结果相同 |
| 同上 | 同上 | 列表区四态：加载中 →「加载话题回复...」；失败 →「话题加载失败」+「重试」按钮（点击 `refetch`）；空 →「暂无回复，成为第一个回复的人」；否则逐条 `MessageBubble`，与上一条同发送者 → 续接（不显示发送者） | 已转写 | 根消息气泡始终渲染在列表上方 |
| 同上 | 同上 | 编辑（气泡的 `onEdit`）：不是自己的消息 → 不做事；否则清错误并 `await editMutation.mutateAsync({ roomId, eventId: eventId \|\| id, body })`（失败向上抛给气泡） | 已转写 | — |
| 同上 | 同上 | 删除（气泡的 `onDelete`）：不是自己的消息 → 不做事；浏览器原生确认框「确定删除这条消息吗？此操作不可撤销。」取消 → 不做事；确认 → `redactMutation.mutate`，失败 → 列表顶部红字显示错误信息 | 已转写 | 原版就是 `window.confirm`，照留 |
| 同上 | 同上 | 确认卡答复（气泡的 `onSendConfirmation`）：未登录或正在发送 → `false`；否则 `buildConfirmationReply` 组内容与 @，有 @ 时生成带 `matrix.to` 链接的 `formattedBody`；以 `m.thread` 关系发到本话题，带 `buildAnswerContent(answer)`；成功 resolve `true`、失败 resolve `false` | 已转写 | — |
| 同上 | 同上 | 回复框：未登录 → 禁用，占位「请先登录后再回复」；已登录占位「回复此话题... (Enter 发送, Shift+Enter 换行)」；Enter（非 Shift、非输入法组字）→ 发送；Shift+Enter → 换行 | 已转写 | 受控 textarea 用 `:value` + `@input`（`v-model` 在输入法组字期间不更新，会让发送按钮禁用态晚一拍）；组字判定用别批已落地的 `use-ime-guard` |
| 同上 | 同上 | 「发送」按钮：内容去空白后为空 / 未登录 / 正在发送 → 禁用；点击 → 以 `m.thread` 关系发送去空白后的内容并清空输入框；发送中文案「发送中」（脉动） | 已转写 | — |
| 同上 | 同上 | 发送失败 → 列表底部红字「发送失败: <错误信息>」；左下角「N 条回复」 | 已转写 | — |

### hooks

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/hooks/useFileUpload.ts | C/hooks/useFileUpload.ts | `upload(file)`：没有房间 / 未登录 / 没有 userId → 直接返回；否则 `isUploading=true`，推一条本地「发送中」气泡（`clientId = local-<时间戳>-<计数>`，内容是文件名） | 已转写 | — |
| 同上 | 同上 | 上传成功 → 以 `m.image`（`file.type` 以 `image/` 开头）或 `m.file` 发送，`info = { mimetype（缺省 application/octet-stream）, size }`；发送成功 → 移除本地气泡；发送失败 → 本地气泡置 `error` + 推系统提示 | 已转写 | — |
| 同上 | 同上 | 上传抛错 → 本地气泡置 `error`（非 Error 时文案「上传失败」）+ 推系统提示；无论成败 `finally` 里 `isUploading=false`（上传一结束就复位，不等发送回调） | 已转写 | — |
| 同上 | 同上 | 系统提示的序号：本次上传开始时的计数 + 1 | 已转写 | 原版计数是 `useState`，失败回调读的是这次 `upload` 闭包创建时的值；这里在入口取快照复现同样的取值（同一次上传里两个失败分支算出同一个序号，同原版） |
| C/hooks/useOutboundMessages.ts | C/hooks/useOutboundMessages.ts | `sendOutbound(params)`：没有房间 / 未登录 / 没有 userId → resolve `false`；只发送正文里仍出现占位符的 @（`m.mentions.user_ids`），并把占位符换成 `matrix.to` 链接生成 `formattedBody`（`options.html` 时以正文为底） | 已转写 | — |
| 同上 | 同上 | 首次发送（没带 `clientId`）→ 追加一条本地「发送中」气泡；重试（带 `clientId`）→ 不新增 | 已转写 | — |
| 同上 | 同上 | 发出的内容：`extra` = @ 数据 + `msgtype?` + 文件引用（`FILE_REFS_CONTENT_KEY: { refs }`，非空时）+ `buildAnswerContent(answer)`；`relatesTo` = 回复（`m.in_reply_to`，`eventId \|\| id`）优先，否则 `referenceEventId` → `m.reference`，否则不带 | 已转写 | — |
| 同上 | 同上 | 发送成功 → 移除本地气泡、`markAllRead(返回的 event_id)`、resolve `true`；失败 → 本地气泡置 `error`、推系统提示（带重试载荷）、resolve `false`（不 reject） | 已转写 | — |
| 同上 | 同上 | `pushSystemNotice`：已有同 `kind` + 同 `message` 的提示 → 只刷新它的 `createdAt` / `retryAfterMs` / `autoRetry`（不叠加）；否则追加 | 已转写 | — |
| 同上 | 同上 | `handleRetryNotice(notice)`：先移除该提示；有重试载荷且房间 / 登录 / userId 齐 → 用载荷重新 `sendOutbound`（不带 `clientId`，会新起一条本地气泡） | 已转写 | — |
| 同上 | 同上 | `buildSystemNotice(err, payload, id)`：限流错误 → `kind='rate-limited'`、文案「消息发送失败：服务商限流中，N 秒后自动重试」、`autoRetry=true`、`retryAfterMs`；其余 → `kind='error'`、「消息发送失败：<错误信息 / 未知错误>」、`autoRetry=false` | 已转写 | — |
| 同上 | 同上 | `pushLocal` / `patchLocal` / `removeLocal` / `removeSystemNotice`：按 `clientId` / `id` 增改删 | 已转写 | 数组整体替换（`shallowRef`），对应原版 `setState(prev => 新数组)` |
| C/hooks/useWorkerFileOptions.ts | C/hooks/useWorkerFileOptions.ts | 选项列表：团队房间 → 首项「团队共享空间 · teams/<name>/shared」+ 按 `team.workerNames` 顺序、能在 `runtimeMap` 找到的 Worker（「<名字> · <运行时标签>」）；非团队房间 → 房间成员里能在 `runtimeMap` 找到的 | 已转写 | — |
| 同上 | 同上 | 一个选项都没有但有 `defaultWorkerName`（Manager 房间）→ 单项「<名字> · 工作空间」 | 已转写 | — |
| 同上 | 同上 | 当前选中：手动选过的 → 团队房间默认共享空间 → `defaultWorkerName` → 第一个选项 → `null`；`selectedIsTeamShared` = 选中的是共享空间 | 已转写 | — |
| 同上 | 同上 | `selectedWorker` 初值只取一次 `defaultWorkerName`，之后它变化不改写已有选择 | 已转写 | 同原版 `useState(defaultWorkerName ?? null)` |

### ChatRoomHeader

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/components/ChatRoomHeader.tsx | C/components/ChatRoomHeader.vue | 头像：有 `avatar` → 图片；否则方块字（助手房间「AT」，其余房间名首字大写） | 已转写 | — |
| 同上 | 同上 | 标题：`headerTitle` 插槽，没给 → `<h3>` 房间名（`title` = 团队描述或房间名） | 已转写 | — |
| 同上 | 同上 | 会话状态点：没有 `workerMatrixUserIds` → 不画；团队房间（`runningOnly`）→ 只在 `running` 时画；1:1 房间 → 画当前三态 | 已转写 | 原版三元嵌套收成一个 computed，分支相同 |
| 同上 | 同上 | 绿色「实时同步」点常显；非助手房间：有 `roomPhase` → 描边徽标；有 `roomRuntime` → 次级徽标（`RUNTIME_LABELS` 映射，没有映射显示原值） | 已转写 | — |
| 同上 | 同上 | 副标题（三选一）：助手房间 → 运营 / 团队助手的固定文案；团队房间 → 团队名（与房间名不同才显示）+「就绪/总数 Worker」+ 有 Leader 时「· Leader <名字>」；否则有 `topic` → 话题文案 | 已转写 | — |
| 同上 | 同上 + ChatRoomHeader-context-chip.vue | 右侧入口（`compact` 时整组不渲染）：任务 / 成员（助手房间不显示，带成员数）/ 文件 / 话题（带话题数）；点击 → `emit('togglePanel', 对应 tab)`；当前面板对应的入口 `aria-pressed=true`、`title` / `aria-label` 为「隐藏<名称>」，其余「显示<名称>」；数字只在 > 0 时显示 | 已转写 | — |
| 同上 | ChatRoomHeader.vue | `headerLeading` 插槽在最左，`headerActions` 插槽在右侧入口之后（`compact` 时仍渲染） | 已转写 | — |

### RoomContextTabs / RoomContextPanel / WorkersFilesSidebar

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/components/RoomContextTabs.tsx | C/components/RoomContextTabs.vue | 四个 tab 按钮（任务 / 成员 / 文件 / 话题）；`showMembers=false` → 不出「成员」；点击 → `emit('tabChange', id)`；当前 tab `aria-pressed=true` 并高亮 | 已转写 | `showMembers` 显式缺省 `true`（Vue 的布尔 prop 缺省是 false） |
| 同上 | 同上 | 横排：显示文字，成员 / 话题数 > 0 时跟数字；`aria-label` =「<名称> <数字>」（数字为 0 时只有名称）；竖排（`vertical`）：只显示图标 | 已转写 | — |
| 同上 | 同上 | 默认插槽渲染在按钮之后（面板用它放关闭按钮） | 已转写 | — |
| C/components/RoomContextPanel.tsx | C/components/RoomContextPanel.vue | 顶部 tab 条（成员数 = `roomMembers.length`，话题数 = `threadRoots.length`）；点 tab → `emit('tabChange', tab)`；关闭按钮（`aria-label=关闭上下文面板`）→ `emit('close')` | 已转写 | Tabs 报来的载荷为空时不转发（同原版 `if (tab)`） |
| 同上 | 同上 | 内容区按 `activeTab`：`tasks` → RoomTasksPanel（`roomId`）；`members` → MembersPanel（`roomMembers`、`senderStatusMap`）；`files` → FilesPanel；`thread` → 有 `activeThread` 显示 ThreadPanel，否则话题列表 | 已转写 | `RoomTasksPanel.vue`、`MembersSidebar.vue` 是别批已落地文件，按其现有接口使用 |
| 同上 | C/components/RoomContextPanel-thread-list.vue | 话题列表：空 →「本空间暂无回复话题」+ 引导文案；否则每个根消息一行（发送者、「N 条回复」、正文前 80 字），点击 → `openThread(message)` | 已转写 | — |
| C/components/WorkersFilesSidebar.tsx | C/components/WorkersFilesSidebar.vue | 团队房间显示说明「当前任务文件存放在「<团队名> 的团队共享空间」(teams/<name>/shared/)」 | 已转写 | — |
| 同上 | 同上 | Worker 下拉：占位「选择 Worker」（没有选项时「暂无可用的 Worker」）；选中 → `emit('selectWorker', 值)`，空值 → `null` | 已转写 | 用共享的 `Select`（`:value` + `@update:value`，值不变不触发，同原版 `onValueChange`） |
| 同上 | 同上 | 有选中目标 → `FilesBrowserPanel`（共享空间：`kind='team'`、`ownerName=team.name`；Worker：`kind='worker'`、`ownerName=worker 名`），`key` = 选中值（换目标时重置目录与选中文件）；没有 → 提示（没有选项：团队房间「团队暂无已注册的 Worker」/ 其余「当前房间没有 AgentTeams Worker 成员」；有选项「选择一个目标查看文件」） | 已转写 | — |

## 偏差与未验证

### 偏差

1. **虚拟列表库不同**：原版 `react-virtuoso`，目标 `virtua` + 自写适配层（`ScrollPanel-virtual-list.vue`，原版没有对应文件）。贴底判定、跟随、重钉、触顶、范围上报的语义按 Virtuoso 源码复现，但采样点与复位时机是近似（对照表「适配层」A–H 的备注）。
2. **重钉窗口的武装条件**：React 版任何「条数不变的重渲染」都会武装 100ms 窗口；Vue 版只在 `data` 引用变化时武装。
3. **定位的方式与复位**：近处目标（已在渲染范围内）原生平滑滚动，远处目标瞬时到位——Virtuoso 是一律平滑滚过去；高亮从到达时起算 1800ms（原版从点击起算）。瞬时滚动以「列表稳定 150ms」为准、平滑滚动以 `scrollEnd` 或 1000ms 兜底为准、硬上限 1200ms；Virtuoso 以目标项测量完成为准。影响的是「跳转途中来新消息时 `followOutput` 的入参」。
4. **`shift` 的边界**：「头部增删 + 尾部追加」发生在同一次渲染时，virtua 把全部长度差都算到头部（Virtuoso 按 `firstItemIndex` 的差值算）。翻页与新消息恰好同帧到达时位置可能偏一条消息的高度。
5. **首屏**：virtua 没量到视口高度之前，适配层不报范围、不触发触顶；Virtuoso 首屏也要等测量，但具体帧不同。
6. `ScrollPanel.scrollToBottom` 的签名从「对象默认参数」改成「可选参数 + 内部缺省」，三种调用方式结果相同。
7. `firstItemIndex` 的计算从渲染期 `useMemo` 改成同步 watcher（见对照表备注）；首次落位从 `useEffect([items])` 改成 `onMounted` + post watcher。
8. `MessageList` 根节点在没传 `class` 时不再带字面量类名 `undefined`。
9. `SystemNoticeItem` 的倒计时起点比原版早一个挂载的时间（毫秒级）。
10. 拆到 `.ts` 后多导出了一批原版文件内私有的常量 / 纯函数 / 类型（清单见「对外接口差异 · 纯函数模块」）。
11. 三处纯写法替换，结果相同：`AgentTurnGrouper` 的去空类型守卫、反向查找用 `toReversed().find`、`ThreadPanel` 的排序用 `toSorted`。

### 同原版的问题行为（照搬，未改）

- `MessageList` 的 `_canSend` / `_onSend` 声明了但没有使用。
- 触顶加载的去重发生在「还有上一页 / 没在加载」判断之前：如果首项进入顶部余量时恰好 `isFetchingNextPage=true` 或 `hasNextPage` 还没变成 true，这个首项的触发机会就被吃掉，要等首项变化（或用户点「加载更早消息」按钮）才会再触发。
- 轨道范围含上下各 600px 的余量（加宽的刻度比真实视口范围宽）；前插一页后，如果移位后的范围数值没变，适配层不重新上报，轨道的加宽范围会滞后到下一次滚动。
- `SystemNoticeItem` 的剩余时间只在创建时取一次初值；同一条提示被刷新（同 `id`、换成带新 `retryAfterMs` 的对象）后，倒计时会重新起表，但显示的秒数在下一个 250ms 节拍前仍是旧值。
- `ThreadPanel` 换根消息时不重置输入框与错误提示（原版没有 `key`）；删除用浏览器原生 `window.confirm`。
- `useFileUpload` 的 `isUploading` 在上传请求结束时就复位，不等后续的发送回调。
- `RoomContextTabs` 的 `tabChange` 载荷类型含 `null`，但没有任何路径会发 `null`。

### 未验证（jsdom 测不到，需要真实浏览器，留给房间批次实测）

滚动相关（本批交付时全部没有在真实浏览器里验证；房间批次已实测 1、3–6、8–11，结果见 [C4e](./C4e-chat-room.md)「浏览器实测记录」，7、12、13 仍未单独验证）：

1. 首屏落位：有未读分割线时落在分割线并对齐顶部、且不上报贴底（不推进已读）；没有时落在最新消息。
2. 首屏落位过程中贴底状态是否出现「false → true」的短暂抖动、50ms 节流是否足以吸收（若没吸收，会多报一次 `atBottomChange`）。
3. 贴底时来新消息自动跟到底；上滚超过 100px 后来新消息不跟。
4. 流式消息持续长高时保持贴底（重钉窗口 C）。
5. 输入框长高 / 窗口变矮时保持贴底（D）。
6. 滚到顶部自动加载更早消息，加载后视口位置不跳（virtua `shift`）；连续翻多页。
7. 翻页与新消息同帧到达时的位置（偏差 4）。
8. 跳转（轨道刻度、`scrollToIndex`、`scrollToItem`、`scrollToEvent`）：平滑滚动、目标居中、高亮 1800ms；目标项尚未渲染（远处）时能否一次到位。
9. 跳转途中（900ms 窗口内）来新消息不被拉回底部；窗口过后恢复跟随。
10. `scrollToBottom()` 平滑与 `scrollToBottom({ smooth: false })` 瞬时的实际效果。
11. 轨道刻度加宽范围随滚动联动；轨道高度变化后刻度数重算；预览浮层的定位（贴近窗口上下边缘时的夹取）。
12. 切换房间后（组件按房间重建还是复用，取决于房间批次怎么挂）首次落位是否重新执行——本组件「每个实例只落位一次」，复用实例时不会重新落位（同原版）。
13. 断线重连后消息列表整体替换（key 全变）时 `firstItemIndex` 与位置的表现。

其他：

14. `ThreadPanel` 输入法组字期间回车不发送（依赖 `use-ime-guard`，本批只测了普通回车）。
15. `WorkersFilesSidebar` 的下拉在真实浏览器里的展开 / 选择（单测里只验证了占位、空态与传给文件面板的 `kind` / `ownerName`）。
16. 房间头在窄屏（`max-sm`）与 `compact` 下的换行与入口文字显隐。
17. `MessageList` / `ThreadPanel` / `RoomContextPanel` 的单测对 C4d-1 的三个组件用的是替身（MessageList 测试里虚拟列表适配层、RoomContextPanel 测试里 `ThreadPanel` 与 `RoomTasksPanel` 也是替身），没有与真实气泡 / 文件面板组件联合渲染过。

## 测试对照

| 源测试 | 条数 | 目标测试 | 条数 | 说明 |
| --- | --- | --- | --- | --- |
| C/grouper/AgentTurnGrouper.test.ts | 8 | C/grouper/AgentTurnGrouper.test.ts | 8 | 纯函数，断言照搬 |
| C/structures/ScrollPanel.test.tsx | 9 | C/structures/ScrollPanel.test.ts | 9 + 1 | 补充 1 条：落定时高亮重新计时。原版 mock `react-virtuoso`；这里 mock 同接口的适配层，替身把事件监听器按原版的名字放回，断言逐条照搬 |
| C/structures/TimelinePanel.test.tsx | 8 | C/structures/TimelinePanel.test.ts | 8 | — |
| C/structures/TimelineRail.test.tsx | 9 | C/structures/TimelineRail.test.ts | 9 | — |
| C/hooks/useFileUpload.test.ts | 5 | C/hooks/useFileUpload.test.ts | 5 | `renderHook` 换成直接调用 composable |
| C/hooks/useOutboundMessages.test.ts | 5 | C/hooks/useOutboundMessages.test.ts | 5 | 同上 |
| C/hooks/useWorkerFileOptions.test.ts | 3 | C/hooks/useWorkerFileOptions.test.ts | 3 | 同上 |
| C/components/ChatRoomHeader.test.tsx | 4 | C/components/ChatRoomHeader.test.ts | 4 | 本仓库没有 `@testing-library/*`，按角色 / 可访问名的查询在文件内写了等价实现 |
| C/components/RoomContextTabs.test.tsx | 3 | C/components/RoomContextTabs.test.ts | 3 | — |
| （无） | — | C/structures/ScrollPanel-virtual-list.test.ts | 30 | 补充：适配层 A–I 的判定与时序（`VList` 换成可控几何的替身）；其中 20 条是平滑定位（近处原生平滑、远处瞬时、落点复核、前插、触顶延后、用户打断、滚动条与消息的区分、瞬时定位未稳定时的请求、等不到滚动结束的 1s 兜底、列表隐藏时保留目标、滚向末条） |
| （无） | — | C/structures/MessageList.test.ts | 5 | 补充 |
| （无） | — | C/structures/ThreadPanel.test.ts | 6 | 补充 |
| （无） | — | C/components/RoomContextPanel.test.ts | 3 | 补充（含 WorkersFilesSidebar 的空态与传给文件面板的参数） |

合计：源 54 → 目标迁移 54（条数不减、断言不放宽，没有 `skip` / `todo`）；补充 45 条不计入迁移条数。目标 13 个测试文件共 99 条。

## 需要主控或其他任务配合

- **房间批次**：请把「未验证」第 1–13 项列入浏览器实测；其中 1、3、4、6、8 是聊天验收的主路径。实测发现偏差时，调整点基本都在 `ScrollPanel-virtual-list.vue` 与 `ScrollPanel.ts` 的 `VIRTUAL_LIST_TIMING`。
- **房间批次**：三个 composable 的 `roomId` / `isLoggedIn` / `userId` 等入参请传 ref 或 getter（传普通值会固定在调用那一刻的值）；`useOutboundMessages` 返回的 `localMessages` / `systemNotices` 是 ref，传给 `MessageList` 时模板里自动解包。
- **房间批次**：`MessageList` 的 `onReply` 等 10 个回调是函数 prop（`:on-reply="fn"`），`loadMore` / `atBottomChange` / `retryNotice` / `dismissNotice` 是事件；`ChatRoomHeader` 的 `headerLeading` / `headerTitle` / `headerActions` 是插槽。
- 本批没有改名下文件以外的任何文件，没有新增依赖。
