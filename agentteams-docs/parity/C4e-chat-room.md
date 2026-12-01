# C4e · 聊天房间与入口页（ChatSection / ChatPanel / ChatRoom / ChatStore） 对照清单

范围：源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文路径都省略这两个前缀；`C/` = `components/dashboard/sections/chat/`）。

- `C/ChatSection.tsx`（入口页：房间可见范围、选择记忆、深链消费、侧栏 / 抽屉、投影提示）
- `C/ChatPanel.tsx`（房间外壳：Manager 模型门、任务便签、右侧竖排入口）
- `C/ChatRoom.tsx`（房间本体：时间线装配、已读、发送 / 编辑 / 删除 / 上传、搜索、上下文面板）
- `C/ChatStore.tsx`、`C/index.ts`、`C/agent-conversation.module.css`
- 测试：`ChatRoom.test.tsx`、`ChatSection.test.tsx`、`ChatPanel.test.tsx` 共 3 个源测试文件。

6 个源文件全部已转写，没有 `未转写` 项。源测试 38 条全部迁移（13 + 23 + 2），没有补充用例。本批是聊天模块的装配批，**做了真实浏览器实测**（无头 Chromium + 模拟后端），结果见文末「浏览器实测记录」；实测中发现的已落地组件问题见「共享层问题」，本批交付时都没有改别人的文件，其中 3 项当时在 `ChatRoom.vue` 里绕开；之后主控在虚拟列表适配层把 1、8、9、11、12 从根上改掉，三处绕开已撤（见「共享层问题」）。

## 对外接口差异

源里都是具名导出的函数组件；目标里组件是 SFC 默认导出（导入必须带 `.vue`），类型 / 常量 / 纯函数在同名 `.ts`。prop 名同原版；纯通知型回调改事件；「传没传」决定行为的回调保留函数 prop；`className` → `class`；节点 prop → 同名插槽。

### 组件

| 组件（源导出名） | 目标导入 | props | 事件（源回调） | 函数 prop | 插槽（源节点 prop） |
| --- | --- | --- | --- | --- | --- |
| `ChatSection` | `C/ChatSection.vue`；`ChatSectionView`、`NARROW_MQ`、`projectionHint` 在 `C/ChatSection`（`.ts`） | `view?: 'all' \| 'assistants' \| 'teams'`（缺省 `'all'`） | 无 | 无 | 无。**单根节点**（宿主外面套了 `<Transition mode="out-in">`） |
| `ChatPanel` | `C/ChatPanel.vue` | `room`、`rooms?`、`contextPanel`、`canSend?`（true）、`class?`、`taskFeed?`、`managerName?` | `contextPanelChange(panel)`（`onContextPanelChange`） | `onSendMessage?`（原样透传给 ChatRoom） | `headerLeading`、`headerTitle` |
| `ChatRoom` | `C/ChatRoom.vue`；`ChatRoomProps`、`ChatContextPanel`、`EDIT_WINDOW_MS`、`takeRoomSearchDeepLink`、`resetRoomSearchDeepLinkForTests` 在 `C/ChatRoom`（`.ts`） | `agentRole?`、`roomId`、`roomName`、`team?`、`defaultWorkerName?`、`roomPhase?`、`roomRuntime?`、`workerMatrixUserIds?`、`topic?`、`avatar?`、`rooms?`（同原版：保留但不使用）、`members?`（`[]`）、`canSend?`（true）、`contextPanel?`（不传 = 非受控）、`integratedSidebar?`（false）、`class?` | `contextPanelChange(panel)`（`onContextPanelChange`） | `onSendMessage?`（传了就不走 Matrix 发送，同原版） | `headerActions`、`headerLeading`、`headerTitle`（原样转给 `ChatRoomHeader` 的同名插槽） |
| `ChatProvider` / `useChatStore` | `C/ChatStore`（`.ts`） | — | — | — | `ChatProvider` 只渲染默认插槽 |

`contextPanel` 没有做成 `v-model:contextPanel`：原版 `ChatRoom` 在受控与非受控两种用法下都会调 `onContextPanelChange`，且非受控时内部自己存一份；做成 `v-model` 会把「不传 = 非受控」这层语义挤掉。调用方写 `:context-panel="x" @context-panel-change="x = $event"`。

### ChatStore

- `ChatStore` 接口字段名不变；`currentRoomId` / `autoScroll` / `newMessagesCount` 从「每次渲染的快照值」变成只读 `Ref`（读的时候要 `.value`），三个 setter 与 `incrementNewMessages` / `clearNewMessages` 是稳定的普通函数。
- 新增 `provideChatStore()`：在当前组件上直接 provide 一份 store 并返回它。`ChatSection` 用它而不是把子树包进 `ChatProvider`，因为入口必须单根，不能拿只渲染插槽的 provider 组件当根。
- `ChatProvider`（`defineComponent`，渲染默认插槽）与 `useChatStore()`（缺 provider 时抛 `useChatStore must be used within ChatProvider`）导出名与行为不变。

### `C/index.ts`

原版 9 行 `export *`。目标保留同样 9 个模块的 `export *`（指向各自的 `.ts`），另把 6 个 SFC 的默认导出具名化：`ChatPanel`、`ChatRoom`、`ChatSection`、`MessageList`、`ScrollPanel`、`MessageBubble`。`EventTile` 在 `views/EventTile.ts` 里本来就是具名导出，随 `export *` 带出。

### 目标比源多导出的东西

`C/ChatSection`（`.ts`）：`ChatSectionView`、`NARROW_MQ`、`projectionHint`（源里是文件内私有）。`C/ChatRoom`（`.ts`）：`EDIT_WINDOW_MS`、`ChatRoomProps`（源里私有）；`ChatContextPanel`、`takeRoomSearchDeepLink`、`resetRoomSearchDeepLinkForTests` 源里本来就导出。`C/ChatStore`：`ChatStore` 接口、`provideChatStore`。

### 对已落地聊天组件实际采用的接口

都是按磁盘上已落地文件的声明用的：

- `structures/MessageList.vue`：回调以函数 prop 传（`:on-reply`、`:on-copy`、`:on-open-thread`、`:on-edit`、`:on-delete`、`:on-resend`、`:on-cancel`、`:on-send-confirmation`、`:on-open-worker-files`、`:on-open-worker-chats`、`:_on-send`）；`loadMore` / `atBottomChange` / `retryNotice` / `dismissNotice` 是事件；`ref` 上用 `scrollToBottom` / `scrollToItem` / `scrollToEvent`。
- `components/ChatRoomHeader.vue`：`togglePanel` 事件 + 三个插槽。`components/RoomContextPanel.vue`：`tabChange` / `close` / `selectWorker` / `openThread` 事件。`components/RoomContextTabs.vue`：`tabChange` 事件。
- `chat-composer.vue`：输入值是受控对，但没有直接写 `v-model:value`，而是 `:value` + `@update:value="handleInputChange"`（变更时要顺带发 / 停 typing）；`send` / `slashCommand` / `mentionsChange` / `submitEdit` / `cancelEdit` / `requestEditLast` 是事件，`onFileUpload` 是函数 prop。
- `room-search-bar.vue`：`onReveal`（要返回值）与 `onLoadEarlier`（要 await）是函数 prop，`close` 是事件。
- `hooks/useOutboundMessages`、`useFileUpload`、`useWorkerFileOptions`：`roomId` / `isLoggedIn` / `userId` 等传 getter。

## 通用约定（下表不再逐行重复）

- 文案、Tailwind 类名、`aria-*` / `role` / `title` 逐字与源一致；`useState` → `ref` / `shallowRef`，`useMemo` → `computed`，`useCallback` → 普通函数，`useRef` 存的可变值 → `let`。
- `useEffect` 用 `onMounted` + `watch(…, { flush: 'post' })` 复现；依赖数组按原版列。
- store 订阅写法不变（`useMatrixStore((s) => s.userId)` 返回 `ComputedRef`）；查询 hook 的字段是 ref（`messagesQuery.isSuccess.value`）。
- 导航与深链只走 `@/core/router-bridge`（虚拟 hash）与 `@/lib/section-store`，没有用 `@/lib/nav-hash` 的 `currentHashParams`。
- 默认不写注释；保留的注释只有原版自带的说明和「与原版的偏差」标注。

## 对照表

### ChatSection

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/ChatSection.tsx | C/ChatSection.ts | `projectionHint(label, err)`：401 / 403 → 「<Label> 投影失败（<status>）：当前账号无权查看，相关房间不会出现在侧栏。请用管理员身份重登。」；502 → 「…Controller 不可达，相关房间暂未加载。」；其它 → 「<Label> 投影失败：<message \| 未知错误>」 | 已转写 | 逐字拷贝；从文件内私有变成导出 |
| 同上 | C/ChatSection.ts、C/ChatSection.vue | 窄屏判定 `NARROW_MQ = '(max-width: 767px)'`，随 `matchMedia` 的 `change` 更新 | 已转写-有偏差 | 原版 `useSyncExternalStore`（服务端快照 false）；目标是 `ref` + 挂载时读一次 + `change` 监听，卸载时解绑。没有 SSR，首帧即真实值 |
| 同上 | C/ChatSection.vue | 四个投影查询 `useWorkers` / `useTeams` / `useManagers` / `useHumans`；`isLoading` 为四者之或；`hasError = !isConnected` → 整页 `ApiErrorState` | 已转写 | — |
| 同上 | 同上 | `runtimeMap`：Worker 与 Manager 的 `matrixUserID → { runtime, workerName }`，提供给子树 | 已转写-有偏差 | 原版 `<RuntimeMapProvider map>`；目标 `provide(RUNTIME_MAP_KEY, runtimeMap)`（同样因为单根） |
| 同上 | 同上 | `availableRooms`：`buildRooms` → `sortRoomsByRecency` → `withLeaderAccess`，只留 `access === 'joined'` 且（`userLevel >= 3` 或不是运营房）的房间；附 `teamRole`（团队有 admin 时看 `admin.name === sessionUser`，否则看 `userLevel >= 3`） | 已转写 | 表达式逐项相同 |
| 同上 | 同上 | `rooms`（按视图过滤）：`all` 全部；`teams` 只要团队房与项目群；`assistants` 只要运营房，以及 `agentRole === 'leader' && teamRole === 'admin'` 的 Leader 私聊 | 已转写 | — |
| 同上 | 同上 | `attention`（每个助手房 / 团队房的待办计数）与 `attentionPending`（「任务数据待更新」/「任务同步中…」） | 已转写 | — |
| 同上 | 同上 | 选择状态 `selection = { scope, id }`，只有 `scope === selectionKey` 时才算选中；`selectionKey` = 账号键（`conversationStorageKey(homeserver, userId \|\| sessionUser)`），非 `all` 视图再拼 `:<view>` | 已转写 | — |
| 同上 | 同上 | `handleSelectRoom(roomId, remember = true)`：目标不在 `availableRooms` 或打不开 → 忽略；目标属于另一个视图 → `setPendingChatRoomId` + 切 section（`my-teams` / `chat`）后返回；`remember` 时清 pending 并写 `localStorage[selectionKey]`；然后 `setActiveRoomId`、更新选择、收起上下文面板、关窄屏抽屉 | 已转写 | 切房不写 URL（原版如此） |
| 同上 | 同上 | effect 1：选中的房间不在当前视图 `rooms` 里或打不开 → `setActiveRoomId(null)`，否则设为选中房 | 已转写-有偏差 | 与 effect 2 合成一个 post watcher（见下） |
| 同上 | 同上 | effect 2（深链消费 / 默认房间）：加载中不动；有 `pendingChatRoomId` 时，目标可见可开 → 取走并选中（不写记忆），否则**保留 pending 并直接返回**（不回落默认房间）；没有 pending 且当前选中仍有效 → 不动；`roomAccess.state === 'checking'` 且有 Leader 房 → 等；否则读记忆，`teams` 视图取记忆房或按 `parentTeam` 排序的第一个，其它视图取 `preferredAgentRoom(rooms, userLevel ?? 3, remembered)` | 已转写-有偏差 | 原版靠「同一次提交里 effect 按声明顺序跑」保证 effect 2 赢过 effect 1 的 `setActiveRoomId(null)`；Vue 里两个独立 watcher 的先后取决于各自依赖谁先变，所以合成一个 `onMounted` + post watcher，内部先跑 1 再跑 2。排序 `[...rooms].sort` 写成 `toSorted`（结果相同） |
| 同上 | 同上 | `projectionNotices`：四个投影各自出错时各出一条琥珀色提示条（`role="status"`）+「重试」（调对应 `refetch`） | 已转写 | 实测：C 组 |
| 同上 | 同上 | `roomAccess.state === 'error'` →「对话成员身份暂时无法核验，请重试。」+「重新核验」 | 已转写 | 实测：C 组 |
| 同上 | 同上 | pending 目标在 `rooms` 里但打不开 → 显示 `LEADER_ACCESS_LABELS[access]` | 已转写 | 原版这条分支到不了（`rooms` 已按 `access === 'joined'` 过滤，而 `canOpenConversation` 只拦非 joined 的房间）；照搬 |
| 同上 | 同上 | 未登录 Matrix → `MatrixStatusBanner` | 已转写 | — |
| 同上 | 同上 | 没有选中房间时的顶部条：「打开空间列表」按钮（窄屏开抽屉，宽屏折叠 / 展开侧栏）+ `ConversationSwitcher` + `SyncStatusChip` | 已转写 | 按钮 `ref` 用于抽屉关闭后还焦点 |
| 同上 | 同上 | 侧栏 `ChatRoomSidebar`（宽屏且未折叠）：标题 `teams` →「我的团队」、`assistants` →「助手」、`all` 不传；`showInvites = view !== 'assistants'`；页脚 `sessionFooter`（`SyncStatusChip` + `ServerCapabilityPopover` + 紧凑 `ChatAuthBadge`） | 已转写 | 侧栏初始折叠：`view !== 'teams'` |
| 同上 | 同上 | 窄屏抽屉 `Dialog`（`open = narrowViewport && mobileRoomListOpen`）：`aria-modal="true"`、无关闭按钮、读屏标题「切换对话」/ 描述「选择平台助手、团队助手或其他对话」；关闭时阻止默认还焦点并把焦点交回切换按钮 | 已转写 | 抽屉里的侧栏 `onCollapse` 关抽屉 |
| 同上 | 同上 | 选中房间 → `ChatPanel`，`:key="selectedRoom.id"`（切房重建，草稿 / 本地消息 / 滚动状态不串房）；`managerName` 只在运营房传（按 `roomID` 找 Manager）；`rooms = availableRooms`；`headerLeading` 是「打开空间列表」按钮（`size-8`）；`headerTitle` 是 `ConversationSwitcher` | 已转写 | 两个节点 prop 走插槽 |
| 同上 | 同上 | 没有选中房间 → `ChatEmptyState`（`isLoggedIn`、`view`、登录入口） | 已转写 | — |
| 同上 | 同上 | `<ChatProvider>` 包住整页 | 已转写-有偏差 | 改成 `provideChatStore()`（见「对外接口差异」） |

### ChatPanel

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/ChatPanel.tsx | C/ChatPanel.vue | `managerName` 有值 → 包一层 `ManagerModelGate`，由它给出 `configured`；没有 → 直接渲染（`configured` 恒 true） | 已转写 | 原版 `renderPanel` 既当 render-prop 又被直接调用；目标用一个恒真的函数式组件 `Ungated` 占位，两条分支走同一段模板 |
| 同上 | 同上 | 传给 `ChatRoom`：`integratedSidebar = !!room.agentRole \|\| room.type === 'team'`；`roomName` 运营房固定「平台助手」；`topic` 有 `parentTeam` 时为「团队: <parentTeam>」；`canSend = canSend && configured`；`class="h-full"` | 已转写 | — |
| 同上 | 同上 | `headerActions`：助手房或团队房才有 `AssistantTaskNote`（`key = room.id`，`rooms` 缺省 `[room]`） | 已转写 | 走 `headerActions` 插槽 |
| 同上 | 同上 | 上下文面板关着且是助手房 / 团队房时，右侧 `w-10` 竖排入口 `RoomContextTabs`（`vertical`、`showMembers = !room.agentRole`），点入口发 `contextPanelChange` | 已转写 | — |
| 同上 | 同上 | 根节点类名 `<styles.conversation> flex h-full min-w-0 <class>`；再导出类型 `ChatContextPanel` | 已转写 | SFC 不能再导出类型，`ChatContextPanel` 从 `C/ChatRoom` 取 |

### ChatRoom

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/ChatRoom.tsx | C/ChatRoom.ts | `takeRoomSearchDeepLink()`：只认会话页 hash 上的 `?q=`，同一个 hash 只交一次（模块级记忆）；`resetRoomSearchDeepLinkForTests()` | 已转写 | hash 从 `@/core/router-bridge` 读（虚拟 hash），路径比对用 `hashForSection` |
| 同上 | C/ChatRoom.vue | `contextPanel` 受控 / 非受控：传了 `contextPanel` 用外部值，否则用内部值；每次变更都更新内部值并通知外部 | 已转写 | — |
| 同上 | 同上 | 草稿 `usePersistedDraft(roomId)`（按房间存本地） | 已转写 | 实测：A1 |
| 同上 | 同上 | `membershipDenied`：房间 state 里自己的 `membership` 有值且不是 `join`，或 state 查询 403 | 已转写 | 实测：C 组 |
| 同上 | 同上 | `messagesLoadError`：401 / `M_UNKNOWN_TOKEN` →「登录已过期，请重新登录后再试」；403 →「当前登录账号不在该房间，或无权读取消息」；404 →「房间不存在或已被删除」；429 →「刷新过于频繁，请稍后重试」；其它 →「消息加载失败：…」。关闭按**错误实例**记，新的失败会重新出条 | 已转写 | — |
| 同上 | 同上 | `allEvents`（各页 `chunk` 拼接）、`senderStatusMap`（心跳状态 + typing + 最后发言时间 + `sessionTick`）、`chatIr = assembleChatTimeline(formatMatrixEvents(…))` | 已转写 | — |
| 同上 | 同上 | `threadRoots`：`detached` 的根一定列出；没有回复的不列；参与者全是 Worker 的不列（纯 Worker 话题留在时间线） | 已转写 | 实测：B3b |
| 同上 | 同上 | `loadMore`：有更早一页且不在请求中才 `fetchNextPage` | 已转写 | 时间线的 `loadMore` 事件与搜索条的 `onLoadEarlier` 都直接接 `loadMore` |
| 同上 | 同上 | `roomMembers`：优先 members 接口（`state_key` 为成员），其次 state 接口，再次 `members` prop；只要 `join` | 已转写 | — |
| 同上 | 同上 | `markAllRead(targetOverride?)`：目标 = 最新原始事件；回执目标 = 最新顶层事件；与已读位置相同或请求在途时跳过；先乐观清侧栏未读，再发 `m.read` 回执与 `m.fully_read`；`M_BAD_JSON` 静默 | 已转写 | 单测 3 条覆盖 |
| 同上 | 同上 | 新消息 effect：末条变了且贴底 → `scrollToBottom({ smooth: false })`；否则「N 条新消息」计数累加；只前插更早一页不动计数 | 已转写-有偏差 | 用 `afterChildEffects`（`nextTick`）排到子组件 effect 之后（见「偏差」2） |
| 同上 | 同上 | 首开落位 effect：消息与已读位置都就绪后只跑一次；已读位置落后于最新一条 → `scrollToItem('read-marker-<id>')`，否则落底 | 已转写-有偏差 | 同上（只有 effect 顺序这一处偏差） |
| 同上 | 同上 | `useOutboundMessages` / `useFileUpload` 接线（本地气泡、系统提示、重试、上传后发 `m.image` / `m.file`） | 已转写 | 实测：A2、A3、A4 |
| 同上 | 同上 | `handleSend`：`membershipDenied` 短路；正文与文件引用都空则不发；只有文件引用时正文为「引用 N 个工作空间文件」；`/me`、`/shrug` 解析；Leader 房且没有显式 @ 时自动 @ 第一个 Worker；传了 `onSendMessage` 则只调它并清草稿；否则 `sendOutbound` + 停 typing + 清草稿 / 提及 / 回复 | 已转写 | — |
| 同上 | 同上 | `handleInputChange`：写草稿；有内容发 typing，空则停 | 已转写 | — |
| 同上 | 同上 | 编辑上一条（空输入按 ↑）：从后往前找自己发的、已落服务端、非空、在 `EDIT_WINDOW_MS` 内的消息，进入编辑会话并回填；提交走 `editMutation`，失败保留会话并显示错误条；取消清空输入 | 已转写 | 实测：B2 |
| 同上 | 同上 | 拖拽上传 `useFileDropZone` + `DragDropOverlay`（「松开以上传文件」/「支持多文件，发送到 <房间名>」） | 已转写 | 实测：A4 |
| 同上 | 同上 | `handleAtBottomChange`：到底 → 计数清零、`markAllRead`、恢复自动跟随；离底 → 关自动跟随。`handleJumpToNew`：清零 + 平滑回底 | 已转写 | 实测：B4a |
| 同上 | 同上 | `handleReply`：设回复对象并定位到被回复的消息，定位不到则平滑回底；回复条「回复 <名>:」+ 前 80 字 + 关闭 | 已转写 | — |
| 同上 | 同上 | `handleCopy`：`useCopyToClipboard({ resetMs: 1600 })`，把成功与否返回给气泡 | 已转写 | — |
| 同上 | 同上 | 房间内搜索：挂载时与 `hashchange` 时消费 `?q=` 深链并打开搜索条；Ctrl / ⌘+F 打开并拦掉浏览器查找；搜索条按 `deepLinkTerm ?? 'manual'` 做 key；关闭时清深链词 | 已转写 | `hashchange` 换成 `router-bridge` 的 `onHashChange`。实测：B3d、B3e |
| 同上 | 同上 | `messageIndexRef`（eventId → 下标，跨 await 读最新值）+ `handleRevealEvent`（不在已加载消息里返回 false，否则 `scrollToEvent`） | 已转写 | 下标表是普通变量，由 post watcher 维护 |
| 同上 | 同上 | `handleEditSubmit`（只许改自己的）、`handleDelete`（本地 / 失败消息直接丢；自己的消息 `window.confirm('确定删除这条消息吗？此操作不可撤销。')` 后撤回，失败出错误条）、`handleResendLocal`、`handleCancelLocal` | 已转写 | `window.confirm` 处加了一行 oxlint disable |
| 同上 | 同上 | `handleSendConfirmation(content, sender?, eventId?, answer?)`：`membershipDenied` 时返回 false；否则带 `m.reference` 与可选 `answer` 发出 | 已转写 | 单测 1 条覆盖 |
| 同上 | 同上 | `useWorkerFileOptions` 接线；`fileRefTarget`（选中 Worker 的私有空间，否则团队共享空间）；`handleOpenWorkerFiles`（气泡「查看工作目录」→ 选中该 Worker 并开文件面板）；`handleOpenThread`；`handleTogglePanel`（同一个再点 = 收起） | 已转写 | — |
| 同上 | 同上 | 模板：`ChatRoomHeader`（`compact = integratedSidebar`）、加载错误条（「重试」+ 关闭）、操作错误条、回复条、`RoomSearchBar`、`MessageList`（`_canSend = canSend && isLoggedIn && !membershipDenied`） | 已转写 | — |
| 同上 | 同上 | 「Worker 会话 — <名>」只读对话框（点 Agent 头像打开），内容 `WorkerChatsPanel` | 已转写 | 实测：B3a |
| 同上 | 同上 | 「N 条新消息」浮动按钮、`AgentActivityTrack`、`TypingIndicator` | 已转写 | — |
| 同上 | 同上 | `membershipDenied` 提示「你尚未加入此房间。请让团队管理员将你添加为团队成员后再聊天。」；`ChatComposer` 的 `disabled = !canSend \|\| !isLoggedIn \|\| membershipDenied` | 已转写 | — |
| 同上 | 同上 | 输入框占位：回复中「回复 <名>…」；运营房「描述你的运维目标，或询问平台运行情况…」；Leader 房「告诉团队助手，你想推进什么…」；其它「发送消息给 <房间名>…」 | 已转写 | — |
| 同上 | 同上 | 斜杠命令回调：只处理 `members`（开关成员面板），其它命令（含 `/help`）无动作 | 已转写 | 原版如此 |
| 同上 | 同上 | 上下文面板打开时的遮罩按钮（`aria-label="关闭上下文遮罩"`，`fixed inset-0 z-30 … lg:hidden`）与 `RoomContextPanel`（`showMembers = !agentRole`；面板里打开话题 = 设 `activeThread` 并切到话题页签） | 已转写 | 遮罩层级问题见共享层问题 7 |
| 同上 | 同上 | 根节点 `ref={chatLayoutRef}` | 已转写-有偏差 | 原版这个 ref 声明后没有被读过，目标没保留 |
| 同上 | 同上 | 新消息 effect 里 `else if (countChanged && !autoScroll) {}` 空分支 | 已转写-有偏差 | 空分支省略，行为相同 |

### ChatStore / index / 样式

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/ChatStore.tsx | C/ChatStore.ts | context + `ChatProvider` + `useChatStore`；三个状态与五个方法 | 已转写-有偏差 | 见「对外接口差异 · ChatStore」 |
| C/index.ts | C/index.ts | 9 个模块的再导出 | 已转写-有偏差 | 多了 6 个 SFC 的具名导出 |
| C/agent-conversation.module.css | C/agent-conversation.module.css | 会话区版式（内容缩进变量、输入区 `min-height: 4.125rem`、消息操作条等） | 已转写 | 选择器与声明值不变；stylelint 按仓库规则重排了声明顺序与折行，文件头加了一行 `selector-pseudo-class-no-unknown` 的 disable（CSS Modules 的 `:global`） |

## 偏差与未验证

### 偏差

1. **provider 改成直接 provide**：`ChatSection` 用 `provideChatStore()` 与 `provide(RUNTIME_MAP_KEY, …)`，不再包 `<ChatProvider>` / `<RuntimeMapProvider>`（入口必须单根）。
2. **effect 顺序**：React 的 effect 子先父后，Vue 的 post watcher 父先子后。`ChatRoom` 的「新消息」与「首开落位」两个 effect 原版都排在 `ScrollPanel` 首屏落位之后，目标用 `afterChildEffects`（`nextTick`）让到本轮 flush 结束再跑。`ChatSection` 的两个 effect 合成一个 watcher（见对照表）。
3. **远距离定位是瞬时到位，不是平滑滚过去**：点时间线刻度、搜索跳到命中、回复定位、「N 条新消息」回底，目标已在渲染范围内（当前视口上下约 600px）时用浏览器原生平滑滚动，与原版观感一致；目标在更远处时直接跳到位（实测约 0.1s），原版是一路平滑滚过去。原因：`virtua` 的平滑滚动会把途中的位置修正全部压到下一次用户滚动才落地，是共享层问题 1、9、11 的共同根源，适配层不再使用它。高亮从到达时起算 1.8s（原版从点击起算）。
4. （已撤）原为「程序化滚动停稳前不加载更早一页」（`loadMoreWhenSettled`）。适配层现在在定位落定前不报「触顶」，落定后补报一次；用户自己滚到顶的加载时机与原版相同，不再有 250ms 延迟。
5. （已撤）原为「搜索定位补发一次」。适配层在「正往别处定位」时不再因视口变矮而回底，定位结束后自己复核落点（偏了最多补两次瞬时定位）。
6. `useSyncExternalStore` → `ref` + `matchMedia` 监听；`[...rooms].sort` → `toSorted`；`messageIndexRef` → 普通变量；`chatLayoutRef` 与一个空分支没有保留。
7. 测试写法：原版 `@testing-library/react`，本仓库没有对应库，查询按角色 / 可访问名在测试文件内写等价实现；原版同步断言的地方目标要先 `await` 一轮刷新（用例加了 `async`），断言内容不变。
8. `agent-conversation.module.css` 的声明顺序被 stylelint 重排并加了一行 disable；`handleDelete` 的 `window.confirm` 加了一行 oxlint disable。

### 同原版的问题行为（照搬，未改）

以下都是**源码对照**得出的「原版如此」，原版没有实际跑起来比对。

1. 切房不写 URL，只写 `localStorage`；刷新靠记忆恢复。
2. 打开带未读的房间：落到分割线后列表马上判定贴底或被推进已读，分割线一闪即逝（实测能看到它出现过）。
3. 自己发送后，时间线上会短暂出现「未读消息 · 1 条」。
4. Agent 占位消息「处理中...」显示为「等待回复…」（`MessageBubble` 的行为）。
5. 浏览器离线时发送：本地气泡停在「发送中...」，联网后自动发出（查询库离线暂停 mutation）。
6. `/help` 没有任何提示；助手房里 `/members` 会打开一个没有「成员」页签的面板。
7. 纯 Worker 话题不进话题列表。
8. 在场卡用键盘打开后焦点不进卡内链接（C4b 文档已记）。
9. 结构化 `m.mentions` 字段没有发出（只有正文与 `formatted_body` 里的提及链接）。
10. KaTeX 样式表没有引入（公式结构在，字体与隐藏的 MathML 副本样式不生效）。
11. 深链目标不可见时既不消费也不回落默认房间，页面停在空态，直到用户点侧栏。
12. `blockedPendingLabel` 分支到不了。
13. 贴底时内容长高或视口变矮不足 100px 阈值，不会重新钉到最底（仍在阈值内）。
14. 前插更早一页后，按下标记的高亮会落到新的第 1 条上。
15. 上传失败的「重试」只带文件名重发（源码如此，**没有实测**）。

### 未验证

见文末「未验证」一节。

## 共享层问题

本批交付时都**没有改别人的文件**，1、8、11 三项当时在 `ChatRoom.vue` 里绕开。之后主控重写了 `ScrollPanel-virtual-list.vue` 的定位部分（对照见 [C4d2](./C4d2-chat-structure.md)「适配层」H、I），1、8、9、11、12 已修，`ChatRoom.vue` 里的三处绕开（`afterFirstLayout`、`loadMoreWhenSettled`、`handleRevealEvent` 补发）已撤，回归结果见「主控复核」。

| # | 位置 | 现象 | 建议改法 | 本批处理 |
| --- | --- | --- | --- | --- |
| 1 | `C/structures/ScrollPanel-virtual-list.vue` | 列表还没量到视口高度时收到平滑 `scrollToIndex`，virtua 把后续位置修正一直压着不落地：带未读的房间首开后滚轮一动，时间线整片空白 | 没量到视口就退成瞬时 | **已修**：不再使用 virtua 的平滑滚动；目标不在已渲染范围内（含没量到视口）一律瞬时定位 |
| 2 | 登录跳转（不在聊天目录） | 未登录时带 `?room=…&q=…` 进入，登录后 `room` 参数丢失，`q` 保留。原因：路由桥是应用级的，登录前就把 `?room=` 收进 store 并从地址里去掉，登录后的整页刷新把它丢了；原版登录前不挂外壳，没有这个问题 | 登录回跳时原样带回完整查询串 | **已修**（本批之后由主控改 `shell/entry-gate.ts`：门没放行时把房间写回地址，`reloadEntry()` 刷新前再写一次；4 条单元测试 + 浏览器复核，见「主控复核」） |
| 3 | markdown 渲染（C4a） | KaTeX 样式表没有引入 | 原版同；要修的话在聊天入口引入 `katex/dist/katex.min.css` | 未处理（照搬） |
| 4 | markdown 渲染（C4a）/ 宿主样式 | 原版没有 hljs 主题；目标受宿主的浅色 hljs 样式影响，深色模式下关键字对比度偏低 | 在 `.conversation` 作用域内给 hljs 标记定一套跟随主题的颜色，或隔离宿主样式 | 未处理 |
| 5 | `C/hooks/useOutboundMessages.ts:149`、`hooks/use-matrix.ts`、`lib/matrix-api.ts:549` | `m.mentions` 没有发出 | 原版同；发送参数里带上 `mentions` 并写进 content | 未处理（照搬） |
| 6 | `lib/a2ui`、mermaid 渲染 | a2ui 卡片排在同一条消息的文本之前（未与原版对拍）；mermaid 渲染失败后 `body` 下残留临时节点 | 对拍原版的块顺序；失败时清理 `#d<id>` 节点 | 未处理 |
| 7 | 宿主集成 | 窄屏上下文抽屉的遮罩 `z-30` 盖不住宿主 Vben 的侧边菜单 | 宿主侧菜单层级或遮罩层级统一约定 | 未处理（类名逐字照搬） |
| 8 | `ScrollPanel-virtual-list.vue` `sample()` | 视口变矮导致离底时无条件回底，会打断同一轮里刚发起的平滑定位（高亮了但没滚过去） | 定位进行中跳过这次回底 | **已修**：正往「非末条」目标定位时不回底 |
| 9 | `ScrollPanel-virtual-list.vue` 定位结束处 | 定位结束后不复核落点：途中上方的项异步长高（实测工作流卡片 500 → 714px），目标偏出 215px 落在可视区外 | 滚动结束时对尚未就位的目标补一次瞬时定位 | **已修**：滚动结束后的下一帧复核落点，偏差超过 1px 就补一次瞬时定位，最多两次；用户自己滚（滚轮 / 触摸 / 翻页键 / 拖滚动条）即放弃目标 |
| 10 | 同上（观察） | 贴底时长高 / 视口变矮不足 100px 不重钉 | 语义与原版一致，不建议改 | — |
| 11 | `ScrollPanel-virtual-list.vue` `checkStartReached`、数据 watcher | **严重**。平滑定位途中照常报「触顶」，更早一页在途中前插：数据 watcher 在 `scrollingInProgress` 时把 `followOutput` 入参当 true，约 900ms 后把列表拉回底部；virtua 把前插的位置补偿压进待处理跳转不落地，时间线整屏空白、最早的消息滚不到 | 定位途中不报触顶，结束后补报 | **已修**：定位落定前不报「触顶」，落定后补查一次；只有「正滚向末条」才按贴底算 `followOutput`；定位目标按移位下标记，途中前插不会跑偏 |
| 12 | `C/structures/ScrollPanel.ts` `HIGHLIGHT_MS = 1800`（观察） | 远距离跳转：virtua 起跳前要挂载并测量途中的项（0.3–0.5s），滚动约 1.5s，高亮 1.8s 从点击起算，到达前后就过期 | 高亮从到达时起算，或远距离改瞬时跳转 | **已修**：两样都做了——远距离改瞬时；适配层在落定时发 `landed`，`ScrollPanel.vue` 收到后把高亮重新计时 |

## 测试对照

| 源测试 | 条数 | 目标测试 | 条数 | 说明 |
| --- | --- | --- | --- | --- |
| C/ChatRoom.test.tsx | 13 | C/ChatRoom.test.ts | 13 | 用例名逐条相同；子组件替身按原版的 mock 清单 |
| C/ChatSection.test.tsx | 23 | C/ChatSection.test.ts | 23 | 同上 |
| C/ChatPanel.test.tsx | 2 | C/ChatPanel.test.ts | 2 | 同上 |

合计：源 38 → 目标 38（条数不减、断言不放宽，没有 `skip` / `todo`）。聊天目录整体 53 个测试文件 515 条全过。

## 需要主控或其他任务配合

- 共享层问题 1、8、9、11、12 已由主控在 `ScrollPanel-virtual-list.vue` / `ScrollPanel.vue` 里改掉，`ChatRoom.vue` 里的 `loadMoreWhenSettled`、`afterFirstLayout`、`handleRevealEvent` 补发已撤，撤后重跑了 A1、B3、B4 与新增的 D1。
- 共享层问题 2（登录回跳丢 `room`）已由主控在 `shell/entry-gate.ts` 修掉。
- `README.md` 总表里 C4e 一行已由主控更新。
- 本批没有改名下文件以外的任何文件，没有新增依赖。

## 浏览器实测记录

环境：无头 Chromium（Playwright，仓库里已有的浏览器，没有执行安装）；前端 `vite --mode agentteams --port 6040`，后端 `apps/agentteams-mock`（端口 18840）。脚本与日志在 `/tmp/c4e/`（不进仓库），截图在 `/tmp/c4e/shots/`（共 169 张，下表按前缀引用）。每条断言只有「通过 / 失败」，「记录用」的断言是为了把观察到的行为如实留档，按失败计。

**回归状态**：`ChatRoom.vue` 在 A4、B1–B3、B4a 跑完之后又改过两次（加 `afterFirstLayout` / `handleRevealEvent` 补发、加 `loadMoreWhenSettled`）。A1、A2、A3、C 是在最终代码上跑的（或重跑过）；B4b 含 `loadMoreWhenSettled`；**A4、B1、B2、B3、B4a 没有在最终代码上重跑**——模拟后端的后台任务到 2 小时时限被运行环境停止，按规则没有重启。这部分已由主控在最终代码上补跑，结果见本节末尾「主控复核」。

### A 必验

| 项 | 结果 | 在最终代码上 | 要点 | 截图 |
| --- | --- | --- | --- | --- |
| A1 切房（助手视图 + 团队视图 + 跨视图） | 通过 28/28；团队视图单独脚本 14/14 | 是（重跑） | 房间头 / 消息列表 / 成员列表随房间变化；草稿不串房且切回仍在；别的房间来消息不串进当前房；切房收起上下文面板；刷新后停在原房间与草稿仍在；`?room=` 深链两视图都能落位；跨视图（团队房点「团队助手」、`space?room=<团队房>`）会转到对应视图并打开目标 | `a1-*` |
| A2 发消息 | 通过 20/20 | 是（重跑） | 本地回显 300ms 内出现，确认后不重复（界面与服务端各 1 条）；Agent 占位 → 流式编辑逐步变长 → 终态 1 条；typing 提示出现并消失；贴底时全程贴底；Shift+Enter 只换行；空输入禁发；离底时发送视图不跳并出「N 条新消息」，点它回底；刷新后消息与终态仍在、首屏落底 | `a2-*` |
| A3 断线重连 | 通过 24/24 | 是（重跑） | (a) `/sync` 连续 5xx → 芯片「断开」并带错误与连续次数 → 自动回「实时」，期间注入的消息补齐且只 1 条；(b) 拦截 `/sync`：断线期间别人的 3 条看不到，本端照常发出，恢复后 3 条补齐、顺序正确、本端那条不重复；(c) 浏览器离线：本地气泡停在「发送中...」、服务端没有，联网后自动发出且只 1 条；(d) 发送接口 5xx：出「消息发送失败：…」+「重试」，重试后发出、提示消失 | `a3-*` |
| A4 文件上传下载 | 通过 23/23 | **否**（改动前的结果） | 文件选择 input 的 `multiple` / `accept` 同原版；上传中本地气泡 +「发送中...」、按钮转圈禁用（原版没有进度条）；完成后附件卡片 1 条、服务端 `m.file` 且大小一致；按链接取回与真点链接下载的字节都与上传文件一致；图片缩略图、大图预览、预览里「下载」字节一致、Esc 关闭；拖入出遮罩、拖出消失、拖入纯文本不出遮罩、松开后上传发出；超过 `uploadMaxBytes` 与上传接口 5xx 都出失败提示且服务端没有该消息；刷新后成功的 3 条仍在、失败的本地气泡不在 | `a4-*` |

### B 推迟项

| 项 | 结果 | 在最终代码上 | 要点 / 失败现象 | 截图 |
| --- | --- | --- | --- | --- |
| B1 富文本（代码高亮 / KaTeX / mermaid / a2ui / GFM） | 14/15 | 否 | 通过：代码块语言标签与复制、hljs 标记与配色生效、行内代码；KaTeX 行内与块级结构；mermaid 出图与语法错误就地报错；a2ui 卡片渲染与非法组件不崩；表格 / 列表 / 新窗口链接。**失败 1**：KaTeX 样式表没有加载（共享层问题 3，原版同）。观察：a2ui 卡片排在同条消息文本之前、mermaid 失败后 body 有残留节点（共享层问题 6） | `b1-*` |
| B2 输入框（自动长高 / IME / `@` / `/` / `:` / ↑ 编辑） | 通过 36/36 | 否 | 最小 66px、随内容长高、120px 封顶转内部滚动、清空与发送后缩回；IME 组合中回车不发、确认后 100ms 内的回车不发、之后正常发；`@` 下拉定位（输入区上方居中）、上下键回绕、Esc、过滤、回车 / Tab / 鼠标选中、服务端带提及链接（`m.mentions` 未发，照搬）；`/` 6 条命令、过滤、`/me` → `m.emote`、`/shrug`、`/clear`、`/members` 开关面板、`/help` 无提示（照搬）、非行首 `/` 不触发；`:rock` → 🚀；空输入 ↑ 编辑上一条、Esc 取消、保存落 `m.replace` 并显示「已编辑」 | `b2-*` |
| B3a 在场卡片 popover | 通过 15/15 | 否 | 人类头像不挂卡；悬停 Agent 头像弹卡（头像右侧 8px、顶端对齐、宽 288、不出视口）；悬停不抢焦点；移到卡上不关、移开约 150ms 关、宽限内移回保持；键盘聚焦打开（焦点留在头像，照搬）；Esc 关；点头像关卡并打开「Worker 会话」面板；卡内链接可用 | `b3-01…04` |
| B3b 房间头与上下文面板（团队房 / 项目群） | 通过 20/20 | 否 | 团队房：头部无 chip、右侧竖排入口，点入口面板 320 宽贴右、竖排入口收起；成员 7 人；纯 Worker 话题不进列表、有人参与后进入并计数；话题详情；时间线「↩ N 条回复」直达话题；关闭后输入区宽度复原；带面板切房后收起。项目群：头部 4 个 chip、互斥切换、`aria-pressed` 同步、再点收起。窄屏（900px）抽屉 + 遮罩、点遮罩关；宽屏内嵌 | `b3-10…21` |
| B3c 助手房的房间头 | 通过 5/5 | 否 | 竖排入口只有任务 / 文件 / 话题（无成员）；面板页签也无成员 | `b3-30…32` |
| B3d 房间内搜索 | 21/22 | 否 | 通过：Ctrl+F 打开并聚焦；1 个字不检索；命中计数与 `<mark>`；自动跳第 1 条并高亮；Enter / Shift+Enter / ↑↓ / 按钮 / 点列表项；读屏播报；高亮 1.8s 消失；无命中提示；服务端关闭检索时明示降级并给本地命中；Esc 与按钮关闭；重开为空条；命中在更早历史时自动翻页并跳过去、提示出现又消失、不空白。**失败 1**：Enter 跳第 2 条命中时，途中工作流卡片异步长高（500 → 714px），目标偏 215px 落在可视区外，再按一次即准（共享层问题 9） | `b3-40…45` |
| B3e 搜索深链 | 通过 4/4 | 否 | 已登录带 `?room=…&q=` 进入：搜索条自动打开、预填、立即检索并跳到命中；关掉后 Ctrl+F 是空条。观察：mermaid 晚渲染会把定位目标推出可视区（实测 417px）；未登录带参进入登录后 `room` 丢失（共享层问题 2）；刷新后地址里残留的 `?q=` 会再次打开搜索条（模块级记忆随刷新清空；原版源码同样如此，未实跑核对） | `b3-50` |
| B4a 首屏落位与贴底跟随 | 15/18 | 否 | 通过：带 8 条未读首开时分割线出现过、停在第一条未读附近、滚轮不空白；已读后重进落底；刷新落底；贴底时来 1 条 / 连续 4 条 / 流式每次长高 >100px 都跟到底；离底时来消息位置不动并累加「N 条新消息」，点它或自己滚回底部后消失。**记录用 3 条（按失败计）**：首开稳定后分割线已消失（原版打开即推进已读）；流式小步长高（<100px）不严格贴底（在阈值内）；输入框长高 54px 后不严格贴底（在阈值内） | `b4-01…05` |
| B4b 向上翻页、时间线轨道与跳转 | 20/21 | 是（含 `loadMoreWhenSettled`） | 通过：滚到顶自动加载直到「已经到最早的消息了」；每次前插可见内容不跳（≤2px）；全程无大片空白帧；轨道加宽刻度随视口移动；悬停预览卡；点刻度平滑跳转并居中（±40px）+ 读屏播报；跳第 1 格 / 末格；近距离跳转到达时带高亮；跳转后立刻滚轮不空白；跳转途中来新消息不被拉回底部并出「1 条新消息」；只加载最近一页时点第 1 格：目标可见、不空白、随后自动加载更早一页且不被拉回底部。**记录用 1 条（按失败计）**：远距离跳转到达时高亮已过期（共享层问题 12；适配层改完后已通过，见「主控复核」） | `b4-10…16` |

### C 只读与可见范围

通过 36/36（在最终代码上）。截图 `c1-01…12`。

源码里没有按用户级别的「房间内只读」分支：能不能发言只由 `membershipDenied`、`canSend`、是否登录 Matrix 决定；用户级别只影响**看得到哪些房间**。按分支逐条核对：

| 账号 | 结论 |
| --- | --- |
| viewer（level 1，只加入大厅） | 助手视图空态「暂无可用的私聊助手」+「查看我的团队」（点了转到团队视图）；团队视图「暂无已加入的团队」、侧栏「暂无对话」；没有输入框；同步状态「对话已连接」。四个深链（两视图 × 团队房 / 运营房）都不打开。请求日志里 viewer 只对大厅发过 messages / state 请求，没有越权房间请求。`teams` 投影 403 → 提示条「Teams 投影失败（403）：…」，「重试」后恢复 |
| alice（level 2，团队成员） | 助手视图空态（看不到运营房，也看不到 Leader 私聊——她不是团队 admin）；团队视图只见 alpha 团队房与「登录页重构」项目群；房间头「Alpha 团队 · 成员」；可发言（服务端落 `sender=@alice`）；深链运营房不打开，且不回落默认房间（原版如此），点侧栏可恢复；没有越权房间请求 |
| alice + 故障注入 | state 接口 403 →「你尚未加入此房间。请让团队管理员将你添加为团队成员后再聊天。」、输入框禁用、发不出、历史仍可看；解除后恢复。joined-rooms 接口 5xx →「对话成员身份暂时无法核验，请重试。」、房间不放行；「重新核验」后恢复 |
| admin（level 3，对照） | 房间头「Alpha 团队 · 管理员」 |

### 主控复核（最终代码）

本批交付后，主控把上面的脚本原样拷到 `/tmp/main-smoke/c4e/`，换一套独立起的服务（前端 6041、模拟后端 18841）在最终代码上整套重跑：

| 项 | 结果 | 与上表的差别 |
| --- | --- | --- |
| A1 / A1 团队视图 / A2 / A3 / A4 | 28/28、14/14、20/20、24/24、23/23 | 无 |
| B1 | 14/15 | 无（唯一失败仍是 KaTeX 样式表，原版同） |
| B2 | 36/36 | 无 |
| B3（a–e 合并） | 65/66 | 无（唯一失败仍是共享层问题 9） |
| B4（a、b 合并） | 35/39 | 无（4 条都是「记录用」） |
| C | 35/35 + 2/2 | 脚本里匹配 `joined_rooms` 的正则与实际地址 `joined-rooms` 不符，改正后全过 |

复核中另外看到的两件事：

- **与别的浏览器任务并发跑时**，B3d「命中在更早的历史里：自动翻页并跳过去」「跳到远处命中后时间线不空白」各失败过一次，单独重跑通过。现象与共享层问题 11 没被绕开的那种情形（搜索条 `onLoadEarlier` 前插与平滑定位重叠）一致，说明它在机器慢的时候会露出来。
- **开发服务器的环境问题**（与转写代码无关）：几个 vite 开发服务器共用 `node_modules/.vite` 的依赖预构建缓存，长时间开着的那个在别的服务器重新预构建后，对 mermaid 的懒加载分块回 404，流程图渲染不出来；重启该开发服务器即好。生产构建不受影响。

**适配层改完、`ChatRoom.vue` 三处绕开撤掉之后**（共享层问题 1、8、9、11、12），在同一套服务上重跑受影响的脚本：

| 项 | 结果 | 说明 |
| --- | --- | --- |
| A1 进房与深链 | 28/28 | 无变化 |
| B3（a–e 合并） | 66/66 | 此前失败的「跳到第 2 条命中后目标在可视区内」已过（共享层问题 9） |
| B4a 首屏落位与贴底跟随 | 15/18 | 无变化，3 条仍是「记录用」（阈值内不严格贴底、分割线随已读消失，均与原版语义一致） |
| B4b 向上翻页、轨道与跳转 | 21/21 | 此前按失败计的「远距离跳转到达时高亮还在」已过：三次远距离跳转（位移 1.2–2 万 px）约 0.07s 到位，高亮从到达起算 |
| D1 近距离平滑定位（新增，`d1.mjs`） | 9/9；CPU 降速 4 倍 9/9 | 搜索相邻命中逐条跳 8 步：每步位移 114–171px、途中 5–10 个中间位置（原生平滑）、目标居中、到达后高亮 ≥1s；高亮落定后约 1.8s 消失；远距离命中瞬时到位；**平滑途中滚轮：停在用户滚到的位置，不被拉回目标**；打断后继续滚不空白 |

D1 第一次跑时「平滑途中滚轮」失败：滚轮位移被进行中的平滑动画盖回去（浏览器行为，原版用的也是原生平滑滚动，推测同样如此，未对拍）。适配层现在在用户输入时把动画停在当前位置，重跑通过。

之后对适配层做了一轮独立代码审查，改了三处：滚动期间点在消息上不再被当成「用户在滚」；上一次瞬时定位还没稳定时来的平滑请求改走瞬时定位；复核时列表被隐藏就留着目标、显示后再复核。这三处在浏览器里不容易稳定触发，各有单元测试盯着（见 [C4d2](./C4d2-chat-structure.md) 测试对照）；改完后 A1 以外的上表各项（B3、B4a、B4b、D1 常速与降速）和聊天端到端用例 8 条重跑，结果与上表一致。

共享层问题 2 的修复复核：未登录打开 `workbench/teams?room=<登录页重构>&q=hello`，登录页上地址仍带 `room`，在登录页按 F5 后仍在，登录后进入「登录页重构」房间；从 `workbench/space` 带团队房深链进入同样能跨视图落位。

## 未验证

1. 上表「主控复核」之前，A4、B1、B2、B3a–e、B4a 没有在最终代码上回归；复核后这一条不再成立，保留编号只为不打乱下面的引用。
2. 上传失败后的「重试」、粘贴上传、点「选择文件」走系统文件选择器：没测（上传用的是给 input 直接设文件与拖拽两条路径）。
3. **原版没有实际跑起来**：凡写「原版如此 / 原版同」的结论都是源码对照，没有与原版做同场景对拍。
4. 「viewer 进入房间后只读」无法直接验证：模拟后端没有「level 1 且已加入团队房」的账号，改用故障注入验了 `membershipDenied` 分支。
5. （不再适用）`loadMoreWhenSettled` 已撤，触顶加载不再区分输入方式。触摸滚动、键盘滚动（PageUp / Home）、拖滚动条打断定位的分支只有单元测试，浏览器里实测的是滚轮。
6. 请求已在途时再点时间线刻度：适配层改完后按代码分析不再有问题（定位目标按移位下标记，前插不影响落点），没有单独做浏览器实测；搜索条 `onLoadEarlier` 前插后跳转由 B3d「命中在更早的历史里」覆盖。
7. 真实后端（Matrix homeserver + Controller）下的表现：全部实测基于模拟后端。模拟后端的自动回复节拍（500 / 400ms）小于客户端 1s 的同步节拍，占位消息与首次编辑经常合在同一批到达，「占位 → 首次编辑」的中间态覆盖有限。
8. 真实移动设备与 Safari / Firefox：只跑了无头 Chromium；窄屏用的是桌面浏览器缩小视口。
9. 屏幕阅读器实际朗读：只核对了 `aria-*` / `role` 与播报节点的文本。
