# C4c · 聊天页外围（会话侧栏 / 输入框 / 登录与状态 / 小组件）对照清单

范围：源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文路径都省略这两个前缀；`C/` = `components/dashboard/sections/chat/`）。

- 会话侧栏：`C/chat-room-sidebar.tsx`、`C/room-list-item.tsx`、`C/room-search-bar.tsx`、`C/room-topology.tsx`、`C/conversation-switcher.tsx`
- 输入框：`C/chat-composer.tsx`、`C/composer-commands.ts`、`C/voice-input.tsx`、`C/speech.worker.ts`、`C/components/FileRefPickerDialog.tsx`、`C/components/PersonalFilePicker.tsx`
- 登录与状态：`C/chat-auth-badge.tsx`、`C/matrix-login-form.tsx`、`C/matrix-status-banner.tsx`、`C/manager-model-gate.tsx`、`C/server-capability-popover.tsx`、`C/sync-status-chip.tsx`、`C/chat-empty-state.tsx`、`C/human-panel.tsx`
- 小组件：`C/components/DragDropOverlay.tsx`、`C/components/MembersSidebar.tsx`、`C/components/ReadMarker.tsx`、`C/components/RoomTasksPanel.tsx`、`C/components/AssistantTaskNote.tsx`
- hooks：`C/hooks/useFileDropZone.ts`、`C/hooks/usePersistedDraft.ts`

26 个源文件全部已转写，没有 `未转写` 项。源测试 18 个文件 94 条（`it.each` 展开后 95 例）全部迁移，另在输入框补了 29 例键盘 / 菜单 / 文件用例（见「测试对照」）。

`C/agent-conversation.module.css` **没有动**：源里只有 `C/ChatPanel.tsx` 引用它，`ChatPanel` 不在本批。

## 通用约定（下表不再逐行重复）

- 一个 `.tsx` 里的非组件导出（类型、常量、纯函数）放同名 `.ts`；文件内的子组件拆成 `<文件名>-<子名>.vue`。**同名 `.vue` 与 `.ts` 并存时，不带扩展名的导入解析到 `.ts`**，导入组件必须写 `.vue`。
- 文案、Tailwind 类名、`aria-*` / `role` / `data-*`、`title` 逐字与源一致。装饰性图标都显式补了 `aria-hidden="true"`。React 里裸写的 `data-x` 渲染为 `data-x="true"`，这里显式写成 `data-x="true"`，选择器不受影响。
- store 订阅写法不变（`useXStore((s) => s.x)`，返回 `ComputedRef`）；动作一律 `useXStore.getState().x(...)`。
- 查询的 `queryKey`、`staleTime`、`refetchInterval`、`retry` 与源逐项一致；随 props 变的 key 用 `computed` 包起来。
- 网络只走 `@/lib/*-api` 或 `atFetch`；hash 只走 `@/core/router-bridge`。
- 「是否传入 / 返回值会影响行为」的回调保留为函数 prop；纯通知型回调改成事件；受控对改成 `v-model:xxx`。

## 对外接口差异

ChatRoom / ChatSection / ChatPanel / TimelinePanel 等后续批次按下表使用。导入路径省略了 `@/components/dashboard/sections/chat/` 前缀。

### 会话侧栏

| 组件 / 模块 | 导入 | props | 事件 / 插槽 / 暴露 | 与源的差异（不能机械推导的点） |
| --- | --- | --- | --- | --- |
| `ChatRoomSidebar` | `chat-room-sidebar.vue` | `rooms`、`selectedRoomId: null \| string`、`isLoading`、`isLoggedIn`、`userId: null \| string`、`title?`（默认「协作空间」）、`showInvites?`（默认 `true`）、`attention?: Record<string, ConversationAttention>`、`attentionPending?: string` | 事件 `selectRoom(id)`、`collapse()`；具名插槽 `footer` | `onSelectRoom` / `onCollapse` → 事件。`footer`（ReactNode prop）→ **具名插槽 `#footer`**，不传时显示默认的「已登录 / 未连接」一行。侧栏不自己写 hash、不动房间 store：**切房完全由父级在 `@select-room` 里完成**；唯一的副作用是房间行点击时清未读（见 `RoomListItem`）。宽度与排序的模块级状态从 `./chat-room-sidebar`（`.ts`）导出：`SIDEBAR_DEFAULT_W / MIN_W / MAX_W`、`readSidebarWidthStore`、`publishSidebarWidth`、`persistSidebarWidth`、`useSidebarWidth()`（返回 `ComputedRef<number>`）、`SortMode`、`KindFilter`、`KIND_FILTERS`、`KIND_LABELS`、`readSortStore`、`publishSort`、`useSortMode()`、`shortUserId` |
| `RoomListItem` | `room-list-item.vue` | `room: RoomInfo`、`isSelected: boolean`、`attention?`、`attentionPending?` | 事件 `click()` | `onClick` → `@click`。组件声明了 `click` 事件，所以父级的 `@click` 不会透传成根 `<button>` 的原生监听，只收到组件发出的那一次（清未读之后，不带事件对象）。无权限的房间 `disabled`，不会发事件 |
| `RoomSearchBar` | `room-search-bar.vue` | `roomId`、`loadedEvents: MatrixEvent[]`、`memberMap?`、`initialTerm?`、`onReveal: (eventId) => boolean`、`onLoadEarlier: () => Promise<unknown>` | 事件 `close()` | `onReveal` / `onLoadEarlier` **保留为函数 prop**（`:on-reveal` / `:on-load-earlier`）：前者的返回值决定要不要翻页，后者要被 `await`。`onClose` → `@close`。`initialTerm` 只读一次（同原版），换词要靠 `:key` 重挂。「Ctrl/⌘+F 唤起」不在本组件里，是 ChatRoom 的事 |
| `ConversationSwitcher` | `conversation-switcher.vue` | `rooms`、`relatedRooms?`（不传 = `rooms`）、`selectedRoomId`、`attention: Record<string, ConversationAttention>`、`pending?` | 事件 `selectRoom(id)` | `onSelectRoom` → 事件。类型 `ConversationAttention` 从 `./conversation-switcher`（`.ts`）导入。源里同文件导出的 `TaskAttention` 拆成 `conversation-switcher-task-attention.vue`（props `counts?`、`pending?`；无内容时渲染为注释节点） |
| `RoomTopology` | `room-topology.vue` | `rooms`、`selectedRoomId?`、`members?`（默认 `[]`） | 无 | 与源一致。没有选中房间且没有团队房间时渲染为空 |

### 输入框

| 组件 / 模块 | 导入 | props | 事件 / 插槽 / 暴露 | 与源的差异（不能机械推导的点） |
| --- | --- | --- | --- | --- |
| `ChatComposer` | `chat-composer.vue` | `value: string`、`placeholder: string`、`disabled: boolean`、`isSending: boolean`、`sendError: null \| string`、`isUploading?`、`members?: ComposerMember[]`、`roomId?`、`editSession?: ComposerEditSession \| null`、`fileRefTarget?: { kind: 'team' \| 'worker'; ownerName: string }`、`onFileUpload?: (file: File) => Promise<void> \| void` | 事件 `update:value(value)`、`send(refs: FileRef[])`、`slashCommand(command, args)`、`mentionsChange(mentions: MentionEntry[])`、`submitEdit(text)`、`cancelEdit()`、`requestEditLast()` | ① `value` + `onChange` → **`v-model:value`**。组件是严格受控的：父级不回写时输入框会弹回 `value`（与 React 受控输入一致）。② `onFileUpload` **保留为函数 prop**（`:on-file-upload="fn"`）：传没传决定「选择文件」按钮、粘贴上传、选文件弹窗里的「我的文件」是否存在，不能改成事件。③ `send` 之后**清空 `value` 是父级的事**（组件只清自己持有的文件引用）。④ `mentionsChange` 在挂载时先发一次空数组，之后每插入一个提及发一次；提及列表在组件里**只增不减、换房也不清**（同原版），父级要靠给组件换 `:key` 或自己按 `placeholder` 是否还在正文里过滤。⑤ 没有 `defineExpose`：聚焦、插入文本都没有命令式入口（源也没有 ref 句柄）。⑥ 类型 `MentionEntry`、`ComposerEditSession`、`ComposerMember`、`SlashCommand` 与常量 `SLASH_COMMANDS` 从 `./chat-composer`（`.ts`）导入，前两个与此前落盘的定义一致未改 |
| `composer-commands` | `composer-commands` | — | — | 逐字拷贝：`EMOJI_ENTRIES`、`filterEmoji(query, limit = 8)`、`parseOutboundCommand(text)`、类型 `EmojiEntry`、`ParsedOutbound`。`/me`、`/shrug` 的出站改写由发送方（ChatRoom）调用 `parseOutboundCommand`，输入框只负责把命令前缀填进去 |
| `VoiceInput` | `voice-input.vue` | `disabled: boolean` | 事件 `transcript(text)`、`busyChange(busy)` | 两个回调都改成事件。卸载时会补发一次 `busyChange(false)`（同原版清理函数）。输入框内部已经用了，外部一般不需要直接用 |
| `speech.worker.ts` | `new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' })` | — | 消息协议不变：入 `{ audio: Float32Array, language, assetBase }`；出 `progress` / `recognizing` / `result` / `error` | 只由 `voice-input.vue` 创建。依赖静态资源 `<base>/speech/ff41770/{models,wasm}`，由 `pnpm -C apps/web-antdv-next prepare:speech` 生成（见「需要主控或其他任务配合」1） |
| `FileRefPickerDialog` | `components/FileRefPickerDialog.vue` | `open: boolean`、`kind: 'team' \| 'worker'`、`ownerName: string`、`onSendPersonalFile?: (file: File) => Promise<void> \| void` | 事件 `update:open(open)`、`confirm(refs: FileRef[])` | `open` + `onOpenChange` → **`v-model:open`**；`onConfirm` → `@confirm`（发完自动关）。`onSendPersonalFile` **保留为函数 prop**：传了才出现「我的文件」来源，并且返回的 Promise 会被等待。纯函数 `computeRefPrefix`、`parentRefPrefix` 从 `./FileRefPickerDialog`（`.ts`）导入 |
| `PersonalFilePicker` | `components/PersonalFilePicker.vue` | `onSend: (file: File) => Promise<void> \| void` | 事件 `done()` | `onSend` **保留为函数 prop**（上传完成后才发 `done`、失败要就地报错）；`onDone` → `@done` |
| `usePersistedDraft` | `hooks/usePersistedDraft` | `usePersistedDraft(roomId: MaybeRefOrGetter<string>)` | 返回 `{ value: Readonly<Ref<string>>, setValue, setValueLocal, clear }` | **`value` 是 ref**（源是字符串），模板里自动解包，脚本里要 `.value`。`roomId` 必须传 **getter 或 ref**（如 `() => props.roomId`）才会在换房时同步恢复草稿；传普通字符串只读一次。换房恢复是同步的（`flush: 'sync'`），读新房草稿不需要等下一帧 |
| `useFileDropZone` | `hooks/useFileDropZone` | `useFileDropZone({ onFiles })` | 返回 `{ dragActive: Readonly<Ref<boolean>>, containerRef: Ref<HTMLElement \| null>, dropZoneProps }` | **`dropZoneProps` 的键改成 Vue 监听器写法**：`onDragenter` / `onDragover` / `onDragleave` / `onDrop`（源是 `onDragEnter` / `onDragOver` / `onDragLeave` / `onDrop`），用 `v-bind="dropZoneProps"` 直接挂到容器上。`dragActive` 是 ref |

### 登录与状态

| 组件 | 导入 | props | 事件 / 插槽 | 与源的差异（不能机械推导的点） |
| --- | --- | --- | --- | --- |
| `ChatAuthBadge` | `chat-auth-badge.vue` | `isLoggedIn`、`userId: null \| string`、`showLoginDialog: boolean`、`compact?` | 事件 `update:showLoginDialog(open)`、`loginClick()`、`logout()` | `showLoginDialog` + `onLoginDialogChange` → **`v-model:show-login-dialog`**。登录成功后组件自己发 `update:showLoginDialog(false)`。根是三个互斥分支之一（两种已登录排布 / 未登录的弹窗） |
| `MatrixLoginForm` | `matrix-login-form.vue` | 无 | 事件 `loginSuccess()` | `onLoginSuccess` → 事件 |
| `MatrixStatusBanner` | `matrix-status-banner.vue` | `isLoggedIn: boolean` | 事件 `loginClick()` | 已登录时渲染为空（注释节点） |
| `ManagerModelGate` | `manager-model-gate.vue` | `name: string` | **作用域默认插槽** `{ configured: boolean }` | 源的 `children` 是函数 `(configured) => ReactNode`，这里是 `<ManagerModelGate :name="x" v-slot="{ configured }">…</ManagerModelGate>`。`configured` 在查询未返回前为 `false`（同原版） |
| `ServerCapabilityPopover` | `server-capability-popover.vue` | 无 | 无 | 与源一致，不发请求 |
| `SyncStatusChip` | `sync-status-chip.vue` | 无 | 无 | 与源一致 |
| `ChatEmptyState` | `chat-empty-state.vue` | `isLoggedIn`、`view?: 'all' \| 'assistants' \| 'teams'`（默认 `'all'`） | 事件 `loginClick()` | `onLoginClick` → 事件 |
| `HumanPanel` | `human-panel.vue` | 无 | 无 | 与源一致 |

### 小组件

| 组件 | 导入 | props | 事件 / 插槽 | 与源的差异（不能机械推导的点） |
| --- | --- | --- | --- | --- |
| `MembersPanel` | `components/MembersSidebar.vue`（默认导出） | `roomMembers: RoomMember[]`、`senderStatusMap: Record<string, WorkerSessionState>` | 无 | 源文件 `MembersSidebar.tsx` 只导出 `MembersPanel` 这一个组件，转写后就是这个 SFC 的默认导出。导入时名字自取：`import MembersPanel from './components/MembersSidebar.vue'` |
| `ReadMarker` | `components/ReadMarker.vue` | `label?`（默认「未读消息」）、`unreadCount?` | 无 | 与源一致 |
| `DragDropOverlay` | `components/DragDropOverlay.vue` | `active`、`label?`（默认「拖入文件以上传」）、`description?` | 无 | 与源一致。类型 `DragDropOverlayProps` 从 `./DragDropOverlay`（`.ts`）导入。`active` 为假时渲染为空 |
| `RoomTasksPanel` | `components/RoomTasksPanel.vue` | `roomId: string` | 无 | 与源一致。任务卡拆成内部件 `RoomTasksPanel-card.vue` |
| `AssistantTaskNote` | `components/AssistantTaskNote.vue` | `room: RoomInfo`、`rooms: RoomInfo[]`、`taskFeed?: AssistantTaskFeed` | 无 | `taskFeed` 传的是 `useAssistantTaskFeed()` 的**返回对象本身**（成员是 ref：`loading`、`degraded`、`partialError`、`workflows`，外加 `refresh()`），不要在父级解包成普通值再传。不传时组件自己建一份（同原版） |

## 对照表

### chat-room-sidebar（房间切换验收入口）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/chat-room-sidebar.tsx | C/chat-room-sidebar.vue + C/chat-room-sidebar.ts | 头部固定 56px：标题（默认「协作空间」）+ 房间分类下拉 + 会话排列下拉 + 「隐藏会话列表」按钮（→ `collapse`） | 已转写 | — |
| 同上 | 同上 | 房间分类（全部 / 空间 / 群组 / 私聊，单选）：空间 = `type === 'team'`；群组 = 成员数 > 2；私聊 = 成员数 ≤ 2（缺失按 0）；按钮 `title`「房间分类：<当前>」；侧栏宽度 ≥ 220px 才显示当前分类文字 | 已转写 | 分类状态是组件内的，不持久化（同原版） |
| 同上 | 同上 | 会话排列（按团队分组 / 按最近消息 / 按房间类型，单选）：存 `localStorage['chat-sidebar-sort']`，缺省或认不出的值 → 按团队分组；图标随模式变（时间 → 时钟，其余 → 列表） | 已转写-有偏差 | 偏差 1：重读存储的时机 |
| 同上 | 同上 | 搜索框「搜索对话…」：`filterRooms(rooms, 关键字)`；先搜索、再套分类 | 已转写 | — |
| 同上 | 同上 | 加载中 → 5 条骨架；搜索后一条都没有 → 「暂无对话」+ 按是否登录的两种说明 | 已转写 | 空态看的是「搜索后」的数量而不是「分类后」的：分类筛空时列表区是空白，不出空态 —— 同原版 |
| 同上 | 同上 | 按团队分组：平台助手区 / 「我的团队」区 / 「项目群」区 / 「其他对话」区（`conversationSections`），哪个区没有房间就不出 | 已转写 | — |
| 同上 | 同上 | 团队行：可折叠按钮，`aria-expanded` + `aria-label`「收起 / 展开团队：<名>」；团队名后带「管理员 / 成员」；下面一行是团队助手（leader 房间，没有则第一间）的待办计数 | 已转写 | — |
| 同上 | 同上 | 团队默认展开规则：含当前选中房间的团队默认展开，其余默认收起；手动开合后以手动为准；**搜索框有内容时全部强制展开** | 已转写 | — |
| 同上 | 同上 | 按团队分组时，团队内房间行不显示待办计数（计数在团队行上）；其他模式或非团队房间照常传给房间行 | 已转写 | — |
| 同上 | 同上 | 按最近消息：`sortRoomsByRecency` 平铺；按房间类型：`groupRoomsByType` 分组，组头「<类型名><数量>」 | 已转写 | — |
| 同上 | 同上 | 选中态：`selectedRoomId === room.id` 的行高亮并带 `aria-current="page"`；点房间行 → `selectRoom(room.id)` | 已转写 | 切房本身（写 hash、换活跃房间）在父级 |
| 同上 | 同上 | 底部：默认显示状态点 +「已登录: <localpart>」/「未连接 · 暂时只能查看对话列表」；传了 `footer` 就整块替换 | 已转写 | `footer` 改为具名插槽 |
| 同上 | 同上 | 拖拽调宽：右缘分隔条按下后跟随指针，夹在 176–448px；拖动中根元素 `select-none`、分隔条高亮；松手才写 `localStorage['agentteams.chatSidebarWidth']`；拖到一半卸载会摘掉 window 监听 | 已转写 | 真实拖拽未在浏览器验证 |
| 同上 | 同上 | 键盘调宽：分隔条可聚焦（`role="separator"`、`aria-valuemin/max/now`），← / → 每次 8px，按住 Shift 32px，立即持久化 | 已转写 | — |
| 同上 | 同上 | 宽度水合：首次读取从存储取并夹到范围内，非法值 / 存储不可用 → 264px；多个侧栏实例共享同一份宽度 | 已转写 | 模块级 `useSyncExternalStore` → 模块级 ref，语义相同 |
| 同上（`InviteInbox`） | C/chat-room-sidebar-invite-inbox.vue | `showInvites`（默认开）时在列表最上方显示待接受邀请：按 `originTs` 倒序；每条显示房间名（无则房间 ID）、「来自 <localpart>」、接受 / 拒绝 | 已转写 | — |
| 同上 | 同上 | 接受 → `matrixApi.joinRoom`；拒绝 → `matrixApi.leaveRoom` 成功后立即 `dropByRoomId`；进行中两个按钮都禁用；失败 → 该条下方就地显示错误文本；未登录（缺 homeserver / token）时点击无动作 | 已转写 | — |
| 同上 | 同上 | 没有邀请时整块不出；HITL 卡请求「跳到收件箱」（`pendingInboxJump`）时即使没有邀请也显示「没有待处理的邀请」，标记取走即清 | 已转写-有偏差 | 偏差 2：标记的消费时机 |

### room-list-item

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/room-list-item.tsx | C/room-list-item.vue | 类型图标：human（青）/ manager（紫皇冠）/ project（蓝）/ team / worker / 其他（对话气泡）；有 `phase` 且认得出 → 图标右下角状态点 | 已转写 | — |
| 同上 | 同上 | 名称行：房间名 + 会话状态点（worker 房间且有 `matrixUserId` → 三态点；team 房间 → 只表达运行中）+ 阶段徽标（非助手房间且有 `phase`） | 已转写 | — |
| 同上 | 同上 | 第二行：运行时徽标（非助手房间且有 `runtime`，文字走 `RUNTIME_LABELS`，`title` 是原值）+ 预览文字 | 已转写 | — |
| 同上 | 同上 | 预览文字优先级：访问受限说明 → 最后一条消息预览 → 兜底（平台助手「资源管理与日常运维」/ leader「任务协调 · 与 Leader 私聊」/ team「团队协作群聊」/ project「项目协作群聊」/「暂无消息」） | 已转写 | — |
| 同上 | 同上 | 助手房间（有 `agentRole`）在预览下显示待办计数（待确认 / 待验收 / 失败，或 `attentionPending` 文案） | 已转写 | — |
| 同上 | 同上 | 右侧：本房间 HITL 待处理数徽标（没有 `attention` 时才出，`aria-label`「N 条待处理」）；未读红点（有 @提醒 → 大一号带光环，`aria-label`「N 条 @提醒 · M 条未读」；否则「M 条未读」） | 已转写 | — |
| 同上 | 同上 | 选中态：底色 + `aria-current="page"`；无权限（`canOpenConversation` 为假）→ `disabled`，`title` 显示受限原因 | 已转写 | — |
| 同上 | 同上 | 点击：有未读先 `clearUnread(room.id)`（红点立刻消失），再发 `click` | 已转写 | — |
| 同上 | 同上 | 按下时轻微缩小（`whileTap={{ scale: 0.99 }}`） | 已转写-有偏差 | 偏差 3：framer-motion → CSS |

### room-search-bar

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/room-search-bar.tsx | C/room-search-bar.vue | 挂载即聚焦输入框，光标落到词尾；`initialTerm` 直接作为初始词（也作为初始检索词，不等 300ms） | 已转写 | — |
| 同上 | 同上 | 输入去抖 300ms；去空白后不足 2 个字不查、不出计数、不出「没搜到」 | 已转写 | 查询走 `useMatrixRoomSearch(roomId, 词, { enabled })` |
| 同上 | 同上 | 服务端不支持全文检索（返回 `unsupported` 或请求报错）→ 退回 `searchInLoadedMessages(loadedEvents, 词)`，并明示「该服务端不支持内容检索（原因），已退回只搜索已加载的消息。」 | 已转写 | — |
| 同上 | 同上 | 计数：「当前/命中数」，服务端总数更大时追加「·约N」；无命中且词够长 →「无命中」；请求中显示转圈 | 已转写 | — |
| 同上 | 同上 | 键盘：Enter 下一条、Shift+Enter 上一条、↓ / ↑ 逐条跳（循环）、Esc → `close`；全部 `preventDefault` | 已转写 | Enter 没有做输入法判断 —— 同原版 |
| 同上 | 同上 | 按钮：上一条 / 下一条（无命中时禁用）、关闭搜索 | 已转写 | — |
| 同上 | 同上 | 结果集一变自动定位第一条（同一「词 + 首条事件」只跳一次）；换词后当前序号回到 1 | 已转写 | — |
| 同上 | 同上 | 定位：`onReveal(eventId)` 返回真即结束；否则显示「命中不在当前窗口，正在加载更早的消息…」，最多翻 8 页（每页先试再 `await onLoadEarlier()`），翻完仍没有就静默停下 | 已转写 | 翻到上限后没有任何提示 —— 同原版（源注释说要「明确告诉用户」，实现里没有） |
| 同上 | 同上 | 命中列表（最多显示前 50 条）：点一行 → 设为当前并定位；当前行 `aria-current="true"` + 高亮 | 已转写 | — |
| 同上 | 同上 | 无命中文案：本地降级 →「已加载的消息里没有这句话」；否则「这个房间里没有搜到这句话」 | 已转写 | — |
| 同上（`HitRow`） | C/room-search-bar-hit-row.vue | 一行摘要：发送者（成员显示名，缺则 MXID localpart）+ 日期时间 + 片段（命中处包 `<mark>`）；没有可搜正文 →「（该消息没有可搜索的正文）」 | 已转写 | 片段用渲染函数输出（偏差 9），DOM 与源一致 |

### room-topology、conversation-switcher

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/room-topology.tsx | C/room-topology.vue | 选中了房间且能找到 → 「当前房间」卡：名称、类型徽标、房间 ID、所属团队、当前成员（头像取显示名前两位大写）、同团队房间（最多 3 条） | 已转写 | 纯展示 |
| 同上 | 同上 | 否则 → 「房间拓扑」：每个 team 房间一张卡，列出同 `parentTeam` 的 manager / worker 房间，徽标是两者之和；都没有 →「暂无成员」；一个 team 房间都没有 → 不渲染 | 已转写 | — |
| C/conversation-switcher.tsx | C/conversation-switcher.vue + C/conversation-switcher.ts | 选项 = 平台助手房间 + 每个团队一项（名称带「 · 管理员 / 成员」；目标是该团队里第一间可进入的房间） | 已转写 | — |
| 同上 | 同上 | 只有 0 / 1 个选项 → 不出下拉，只显示名称（已选房间显示当前标签，否则显示唯一选项名或「选择团队」）；唯一选项进不去时在下面显示受限原因 | 已转写 | — |
| 同上 | 同上 | 多个选项 → 下拉按钮：标签 = 当前选项名（选中的是团队群聊时追加「 · 团队协作」）；`aria-label`「切换团队，当前：…」 | 已转写 | — |
| 同上 | 同上 | 其他团队待办合计（待确认 + 待验收 + 失败，不含当前团队；`pending` 有值时不算）> 0 → 按钮上出数字徽标，带 `aria-label` / `title` | 已转写 | — |
| 同上 | 同上 | 下拉内容：「选择工作范围」+ 单选项；进不去的团队禁用并显示受限原因，否则显示该团队的待办计数；选中 → `selectRoom(目标房间)` | 已转写 | — |
| 同上 | 同上 | 关联房间快捷按钮：当前在团队群聊 → 「团队助手」（跳 leader 私聊，须可进入）；当前在团队的其他房间 → 「团队协作」（跳团队群聊）；关联关系在 `relatedRooms`（缺省 = `rooms`）里找 | 已转写 | — |
| 同上（`TaskAttention`） | C/conversation-switcher-task-attention.vue | `pending` 有值 → 只显示这段文案；否则逐项显示「待确认 N」「待验收 N」「失败 N」（为 0 的不出）；两者都没有 → 不渲染 | 已转写 | — |

### chat-composer（逐项）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/chat-composer.tsx | C/chat-composer.vue + C/chat-composer.ts | **受控输入**：每次输入发 `update:value`；父级不回写时文本框弹回 `value` | 已转写 | 用 `useControlledSync` 复刻 React 受控语义 |
| 同上 | 同上 | **Enter 发送 / Shift+Enter 换行**：Enter（无 Shift）→ `preventDefault` + 发送；Shift+Enter 不拦截 | 已转写 | 有测试 |
| 同上 | 同上 | **发送条件**：`isSending` 或语音占用中不发；正文去空白为空且没有文件引用不发；发送时把当前文件引用作为参数带出，并清空本地引用 | 已转写 | 有测试 |
| 同上 | 同上 | **输入法**：合成中（`isComposing` / `keyCode === 229` / `compositionend` 之后紧跟的那一次 Enter）的按键整体忽略——不发送、不操作菜单、不触发编辑 | 已转写 | `use-ime-guard`（已在盘上，未改）。有测试；真实输入法未验证 |
| 同上 | 同上 | **@ 提及触发**：光标前最后一个 `@` 位于行首或空白之后才触发；`@` 后到光标的文字作为查询；按显示名或 MXID 包含匹配（不分大小写），最多 8 条；没有成员或没有匹配 → 不出菜单 | 已转写 | 有测试（词中间的 `@` 不触发） |
| 同上 | 同上 | **提及菜单键盘**：↓ / ↑ 循环移动高亮；Enter 或 Tab 插入当前项；Esc 关闭菜单（不取消编辑、不发送）；再输入一个字符菜单重新出现并回到第一项 | 已转写-有偏差 | 有测试。偏差 5：越界下标的保护 |
| 同上 | 同上 | **提及插入**：把「`@` 到光标」替换成 `@显示名 `，其后文字保留；下一帧把焦点和光标放到插入内容之后；`mentions` 追加 `{ userId, displayName, placeholder: '@显示名' }` 并通知父级 | 已转写 | 有测试 |
| 同上 | 同上 | **鼠标选菜单项**：`mousedown` 时插入（并阻止默认行为，输入框不失焦）；鼠标移入某项即高亮；点菜单外任意处关闭菜单 | 已转写 | 有测试 |
| 同上 | 同上 | **斜杠命令菜单**：正文以 `/` 开头即触发；无查询列出全部 6 条（/help /clear /members /me /shrug /topic），有查询按命令名或说明包含匹配 | 已转写 | 有测试 |
| 同上 | 同上 | **选命令**：`/clear` → 清空输入；`/help`、`/members` → 立即发 `slashCommand(id, '')` 并清空；其余（/me /shrug /topic）→ 把「命令名 + 空格」填进输入框，光标落到末尾 | 已转写 | 有测试 |
| 同上 | 同上 | **`:` 表情**：光标前最后一个 `:` 前面是空白（不能在行首）且其后是短码字符才触发；`filterEmoji` 最多 8 条；选中 → 把「`:` 到光标」替换成表情 + 空格 | 已转写 | 有测试。行首的 `:` 不触发 —— 同原版 |
| 同上 | 同上 | **菜单优先级**：提及 > 表情 > 命令；任一时刻只出一个菜单 | 已转写 | — |
| 同上 | 同上 | **↑ 编辑上一条**：没有编辑会话、输入框为空、事件目标就是文本框时按 ↑ → `requestEditLast` | 已转写 | 有测试 |
| 同上 | 同上 | **编辑会话**（`editSession` 非空）：上方出现「编辑消息: <原文前 60 字>」条和取消按钮；占位符换成「编辑消息... (Enter 保存, Esc 取消)」；Enter → `submitEdit(value)`（空白不提交）；Esc → `cancelEdit`；发送按钮换成「保存」（空白或发送中禁用） | 已转写 | 有测试。菜单开着时 Esc 先关菜单 |
| 同上 | 同上 | **粘贴**：剪贴板里有文件、传了 `onFileUpload`、且未禁用 → 阻止默认粘贴并逐个上传；否则按普通文本粘贴 | 已转写 | 有测试 |
| 同上 | 同上 | **上传按钮**（回形针）：点开隐藏的文件选择框（多选，`accept` 同源）；选完逐个 `onFileUpload` 并重置选择框；`disabled` 或 `isUploading` 时禁用，上传中图标换成转圈 | 已转写 | 没传 `onFileUpload` 时按钮仍在、选了文件什么都不做 —— 同原版 |
| 同上 | 同上 | **选择文件按钮**（文件夹）：传了 `fileRefTarget` 或 `onFileUpload` 才出现；`disabled` / 上传中 / 发送中禁用；点击打开 `FileRefPickerDialog`（`kind` 缺省 `worker`，`ownerName` 缺省空） | 已转写 | 有测试 |
| 同上 | 同上 | **文件引用**：弹窗确认后按 `key` 去重追加；输入框上方逐个显示名称 + 「移除 <名>」；只有引用没有正文也能发送 | 已转写 | 有测试（`data-testid="composer-file-refs"`） |
| 同上 | 同上 | **语音输入**：语音占用期间文本框禁用、Enter 被拦、发送按钮禁用；转写文本追加到现有正文末尾（正文非空且不以空白结尾时先补一个空格），下一帧聚焦并把光标放到末尾 | 已转写 | 有测试 |
| 同上 | 同上 | **语音组件的重置与禁用**：`key = roomId:编辑事件ID`（换房或进出编辑会重建，进行中的录音被丢弃）；`disabled` / 发送中 / 编辑中时语音按钮禁用 | 已转写 | 有测试 |
| 同上 | 同上 | **禁用态与占位符**：`disabled` → 文本框、上传、选择文件、语音全部禁用；占位符 = `placeholder`（编辑时换成编辑提示）；`aria-label="消息"` | 已转写 | 有测试 |
| 同上 | 同上 | **发送按钮**：`data-chat-send`、`aria-label="发送消息"`、`title="发送 (Enter)"`；发送中图标换转圈；窄屏只显示图标 | 已转写 | — |
| 同上 | 同上 | **发送失败**：`sendError` 非空 → 输入框下方「发送失败: <原因>」 | 已转写 | 有测试 |
| 同上 | 同上 | **自动增高**：内容变化后按 `scrollHeight` 调高，上限 120px，超出才出滚动条 | 已转写 | jsdom 没有布局，未验证 |
| 同上 | 同上 | **提示文字**：「Enter 发送 · Shift+Enter 换行」，`title`「↑ 编辑上一条 · @ 提及 · : 表情 · / 命令」（窄屏隐藏） | 已转写 | — |
| 同上 | 同上 | **光标位置跟踪**：触发判断用的光标位置在输入、选区变化时更新 | 已转写-有偏差 | 偏差 4：`onSelect` 的替代 |
| 同上 | 同上 | **草稿**：输入框本身不存草稿，草稿由父级用 `usePersistedDraft` 接在 `v-model:value` 上 | 已转写 | 见 `usePersistedDraft` |

### composer-commands、voice-input、speech.worker

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/composer-commands.ts | C/composer-commands.ts | 表情目录 40 条；`filterEmoji`：空查询取前 `limit` 条，否则按短码 / 关键词（含中文）/ 字符本身匹配 | 已转写 | 逐字拷贝 |
| 同上 | 同上 | `parseOutboundCommand`：`/me <动作>` → `{ body, msgtype: 'm.emote' }`（动作为空 → `null`）；`/shrug [文字]` → 追加 `¯\_(ツ)_/¯`；其他 → `null` | 已转写 | — |
| C/voice-input.tsx | C/voice-input.vue | 空闲态：麦克风按钮（`aria-label`「开始语音输入」，`title` 带当前识别方式）+ 语音设置弹层 | 已转写 | — |
| 同上 | 同上 | 设置弹层：识别方式（本地免费 / 百炼，百炼不可用时该项禁用）、识别语言（中文 / English / 自动）；每次打开查一次 `/api/agentteams/speech` 判断百炼是否可用（失败按不可用，关闭即取消请求） | 已转写 | `fetch` → `atFetch` |
| 同上 | 同上 | 开始前检查：非安全上下文 →「语音输入需要 HTTPS 或 localhost…」；浏览器不支持录音 →「当前浏览器不支持录音…」；麦克风被拒 →「麦克风权限未开启…」；其他失败 →「无法打开麦克风…」 | 已转写 | — |
| 同上 | 同上 | 录音中：显示「Ns · 完成」按钮、「本地免费 / 百炼付费 · 录音中」、取消按钮；到 60 秒自动结束 | 已转写 | — |
| 同上 | 同上 | 本地识别：录音解码后交给 worker（复用同一个 worker）；进度文字「正在加载本地语音模型 N%」→「正在本地识别…」；worker 报错 / 启动失败有对应提示 | 已转写 | — |
| 同上 | 同上 | 百炼识别：编码成 WAV 后 POST `/api/agentteams/speech?language=…`，65 秒超时 →「语音识别超时，请重试」；非 2xx 显示返回的 `error` | 已转写 | — |
| 同上 | 同上 | 结果：空文本 →「未识别到语音，请重试」；非空 → 经 `normalizeSpeechTranscript` 后发 `transcript`；转换失败有提示 | 已转写 | — |
| 同上 | 同上 | 占用通知：开始 → `busyChange(true)`；成功 / 失败 / 取消 / 卸载 → `busyChange(false)`；取消或卸载会停录音、放麦克风、终止 worker、中止请求，迟到的结果一律丢弃（代次计数） | 已转写 | — |
| 同上 | 同上 | 识别方式与语言以「点开始那一刻」为准，录音途中无法改（设置弹层在开始时关闭） | 已转写 | — |
| C/speech.worker.ts | C/speech.worker.ts | 懒加载 `Xenova/whisper-tiny`（q8 / wasm，本地资源、禁远程），上报加载进度；识别前发 `recognizing`；语言映射 zh → chinese、en → english、auto → 不指定；任何一步出错（含识别结果为空）都发 `error`「本地语音识别失败，请重试或联系管理员检查语音资源」并丢弃已建的管线 | 已转写-有偏差 | 偏差 7：消息监听与非空判断的写法 |

### FileRefPickerDialog、PersonalFilePicker

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/components/FileRefPickerDialog.tsx | C/components/FileRefPickerDialog.vue + .ts | 来源切换：传了 `onSendPersonalFile` 才有「我的文件 / 工作空间」两个按钮（`aria-pressed`），默认停在「我的文件」；没有 `ownerName` 时不出「工作空间」按钮 | 已转写 | — |
| 同上 | 同上 | 工作空间浏览：按 `kind` 走 `useWorkerFiles` 或 `useTeamFiles`（弹窗关着、来源不是工作空间、或没有 `ownerName` 时不查）；目录在前可点入，「返回上级」回退；根目录显示「Worker / Team 空间根目录」 | 已转写 | — |
| 同上 | 同上 | 文件多选（复选框，`aria-label` 是文件名）；大小按 KB / MB 显示；键里带 `//` 的对象整条不显示 | 已转写 | — |
| 同上 | 同上 | 底部「已选 N 个文件」+ 取消 + 「插入引用」（未选时禁用）→ `confirm(refs)`（每条带 `workspace: { kind, ownerName }`）后关闭 | 已转写 | — |
| 同上 | 同上 | 每次打开重置路径与已选；加载中转圈；空目录「此目录暂无文件」/ 没有 `ownerName`「请先选择 Worker 或 Team」 | 已转写 | — |
| 同上 | 同上 | `computeRefPrefix`（进目录时拼前缀，带 `//` 或空键不动）、`parentRefPrefix`（上一级，根为 `''`） | 已转写 | 纯函数，逐字拷贝 |
| C/components/PersonalFilePicker.tsx | C/components/PersonalFilePicker.vue | 身份解析 `['chat-personal-human', sessionUser, userId, userLevel]`：级别 < 3 直接用登录名的 localpart；否则查 `listHumans` 按 MXID 匹配，找不到报「当前账号的个人文件区尚未就绪」 | 已转写 | — |
| 同上 | 同上 | 目录列表 `['human-files', 身份, 目录]`；目录可点入、「返回上级」；文件单选（radio，`aria-label` 是显示名）；换目录清掉已选与错误 | 已转写 | — |
| 同上 | 同上 | 「发送到当前会话」：下载所选文件 → 包成 `File` → `await onSend(file)` → 发 `done`；进行中按钮显示「正在发送…」且列表不可操作；失败就地 `role=alert`（非 Error 时「文件发送失败，请重试」） | 已转写 | — |
| 同上 | 同上 | 未登录 →「请先登录后选择个人文件」；加载中 →「正在加载我的文件…」；加载出错 → 错误信息 + 「重试」（身份错重试身份，否则重试列表）；空目录「此目录暂无文件」 | 已转写 | — |

### 登录与状态

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/chat-auth-badge.tsx | C/chat-auth-badge.vue | 已登录（完整）：「对话已连接」徽标 + 账号 localpart 徽标 + 「登出」→ `logout` | 已转写 | — |
| 同上 | 同上 | 已登录（`compact`）：一行排布，账号可截断并带 `title`，图标按钮「断开对话连接」→ `logout` | 已转写 | — |
| 同上 | 同上 | 未登录：「连接对话」按钮（点击发 `loginClick`，同时作为弹窗触发器）+ 登录弹窗「连接你的 Agent」，开合由 `showLoginDialog` 受控；登录成功 → 请求关闭 | 已转写 | — |
| C/matrix-login-form.tsx | C/matrix-login-form.vue | 用户名、密码、折叠的「高级连接设置」里的消息服务地址（缺省取基础设施返回的 homeserver，并显示「从基础设施自动获取: …」）；三者任一为空时登录按钮禁用 | 已转写 | — |
| 同上 | 同上 | 登录：按钮或在用户名 / 密码框里按 Enter → `useMatrixLogin().mutate`；进行中「登录中...」并禁用；失败显示错误信息（缺省「登录失败」）；成功 → `loginSuccess` | 已转写 | Enter 没有做输入法判断 —— 同原版 |
| C/matrix-status-banner.tsx | C/matrix-status-banner.vue | 未登录时显示琥珀色提示条「对话连接已断开…」+ 「重新连接」→ `loginClick`；已登录不渲染 | 已转写-有偏差 | 偏差 3：入场动画 framer-motion → CSS |
| C/manager-model-gate.tsx | C/manager-model-gate.vue | 查询 `['manager-model-status', name]`（15s 轮询、不重试）；403 / 404 视为「不检查」；其他非 2xx 报「暂时无法检查模型配置，请稍后重试。」 | 已转写 | `fetch` → `atFetch` |
| 同上 | 同上 | 未配置（`configured === false`）→ 顶部提示条 + 「配置模型」：跳到模型页并带上 `manager` 与 `returnTo`（当前 hash 去掉 `#`，为空则聊天页） | 已转写-有偏差 | 偏差 6：hash 走 router-bridge |
| 同上 | 同上 | 检查失败 → 提示条显示错误 + 「重试」；子内容始终渲染，并拿到 `configured`（未配置或查询未返回时为 `false`） | 已转写 | `children(configured)` → 作用域插槽 |
| C/server-capability-popover.tsx | C/server-capability-popover.vue | 触发按钮「能力」，`aria-label`「服务端能力（N 项受限）」；有受限项才显示数字徽标；打开时按钮高亮 | 已转写 | — |
| 同上 | 同上 | 弹层（上方、左对齐）：逐条显示能力名、状态徽标（文案与颜色取 `MATRIX_CAPABILITY_PRESENTATION`）、说明、「最近一次实测：…」（有实测才出）；不发任何请求 | 已转写-有偏差 | 偏差 8：清单的重读时机 |
| C/sync-status-chip.tsx | C/sync-status-chip.vue | 状态点 + 文字：实时 / 延迟 / 断开 / 连接中（`syncStatusOf`）；`title` 三行（最后同步、最后事件、错误及连续次数）；每 5 秒重算一次相对时间 | 已转写 | — |
| C/chat-empty-state.tsx | C/chat-empty-state.vue | 标题与说明随 `view` 变（all / assistants / teams）；未登录时说明后追加「 连接账号后即可继续对话。」并出「连接对话」→ `loginClick` | 已转写 | — |
| 同上 | 同上 | 已登录：`assistants` 视图出「查看我的团队」（切到 `my-teams` 分区）；其余视图出「选择左侧会话 →」 | 已转写 | — |
| C/human-panel.tsx | C/human-panel.vue | 标题「Human-in-the-Loop」；加载中骨架；每个人类用户一张卡：头像、显示名、`@name`、阶段徽标（Active 为实心）、MXID + 复制按钮、所在房间（最多显示 2 个，各截前 15 字，其余「+N」）；没有 →「暂无人类用户」 | 已转写 | 纯展示 |

### 小组件与 hooks

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| C/components/DragDropOverlay.tsx | C/components/DragDropOverlay.vue + .ts | `active` 为真才渲染；`role="status"`、`aria-live="polite"`、`data-testid="chat-drop-overlay"`；主文案（默认「拖入文件以上传」）+ 可选副文案；不拦截指针事件 | 已转写 | — |
| C/components/MembersSidebar.tsx | C/components/MembersSidebar.vue | 「成员 (N)」+ 列表：头像（显示名前两位大写，`agentteams.io` 域的成员为绿色）、显示名、localpart；有会话状态的成员头像角上带状态点 | 已转写 | — |
| 同上 | 同上 | 点一行 → 把 MXID 写进剪贴板（`title`「点击复制用户ID」） | 已转写 | 复制成功 / 失败都没有反馈，行是 `div` 不可键盘操作 —— 同原版 |
| C/components/ReadMarker.tsx | C/components/ReadMarker.vue | 分隔线 `role="separator"`；文案 = `label`（默认「未读消息」），`unreadCount > 0` 时追加「 · N 条」；`aria-label` 同文案 | 已转写 | — |
| C/components/RoomTasksPanel.tsx | C/components/RoomTasksPanel.vue | 只取本房间的任务（`selectTasksByRooms`）；没有 → 空态说明；有 → 每个任务一张卡 | 已转写 | — |
| 同上（`RoomTaskCard`） | C/components/RoomTasksPanel-card.vue | 项目正源 overlay：`['chat-workflow-live', runId]`（15s，`staleTime` 5s，不重试；确认「不是项目」后停止轮询）；拿到就用正源的标题 / 状态 / 节点，否则用消息快照 | 已转写 | 与接力卡同 key |
| 同上 | 同上 | 卡片：标题、runId、状态徽标（已完成 / 失败 / 进行中 / 等待中 / 原值）；节点列表（四种状态图标、节点名、`@负责人`）；没有节点 →「尚未同步到任务节点，等待 Agent 回执。」 | 已转写 | — |
| 同上 | 同上 | 底部：「已完成/总数 完成」（无节点时显示状态文字）+ `live`（拿到正源）/ `快照`（请求失败且不是「非项目」）标记；「任务中心」→ 记下待打开的项目并切到任务分区 | 已转写 | 标记用渲染函数输出（偏差 9），DOM 与源一致 |
| C/components/AssistantTaskNote.tsx | C/components/AssistantTaskNote.vue | 触发按钮「待我处理 · N」（加载中显示转圈）；`aria-label`「待我处理，N 项待处理[ · 数据待更新]」；没有待办且没有加载 / 降级 / 部分失败时禁用 | 已转写 | — |
| 同上 | 同上 | 弹层：标题 + 刷新按钮（`feed.refresh()`）；降级 / 部分失败提示；加载中且无数据 →「正在加载任务…」；全空 → 空态两行说明 | 已转写 | — |
| 同上 | 同上 | 按分组（`TASK_NOTE_GROUPS` 里需要关注的）列出事项：标题、项目名 · 负责人、动作文案（「去确认」/「查看任务」）；点击 → 关弹层并跳转（有确认项 → 打开对应房间；否则记下项目并切到任务分区） | 已转写 | — |
| 同上 | 同上 | 新增待办提醒：加载完成后与上一次的待办集合比，有新增且弹层没开 → toast「新增 N 项需要关注的任务」（同房间去重 id，带「查看待办」动作打开弹层）；首次加载不提醒 | 已转写 | — |
| C/hooks/useFileDropZone.ts | C/hooks/useFileDropZone.ts | 进入 / 离开计数，只在最外层边界切换 `dragActive`（跨子元素不闪）；非 `Files` 拖拽一律忽略；`drop` 后计数清零、把文件数组交给 `onFiles`（空数组不调） | 已转写 | 监听器键名变了，见「对外接口差异」 |
| C/hooks/usePersistedDraft.ts | C/hooks/usePersistedDraft.ts | 按房间存草稿 `agentteams-chat-draft:<roomId>`；换房同步恢复；`setValue` 写内存并落盘（纯空白不存、并删除已有草稿）；`setValueLocal` 只改内存（编辑会话用）；`clear` 清内存与存储；存储不可用时退化为内存值 | 已转写 | 返回值是 ref，见「对外接口差异」 |

## 偏差与未验证

### 偏差

1. **会话排列重读存储的时机**：原版每次渲染都从 `localStorage` 读一次排列方式；这里只在挂载和 `publishSort()` 之后重读。同一页面内的切换行为一致；差别只在「别的标签页改了排列」——原版在本页下一次重渲染时会跟上，这里要等到下一次本页切换或重新挂载。
2. **邀请收件箱跳转标记的消费时机**：原版在渲染过程中调用 `takePendingInbox()`（取走即清），所以「没有邀请也显示收件箱」只维持到下一次重渲染。这里同样在渲染时取，并额外订阅了标记本身，保证侧栏已挂载时才置位也能触发一次渲染去消费它；显示的持续时间取决于该块何时再次重渲染，与原版一样不稳定但不完全同步。
3. **framer-motion → CSS**：断线提示条的入场动画（从上方 10px 处淡入）与房间行的按下缩放（0.99）改用 scoped CSS 实现，没有引入动画库。原版没有写时长，用的是 framer-motion 的默认过渡；这里取 0.3s `ease-out`，缓动曲线不完全相同。提示条没有退场动画（原版也没有）。
4. **输入框光标位置跟踪**：React 的合成 `onSelect` 在选区变化、按键、点击时都会触发；原生 `select` 事件只在选中文本时触发，所以这里同时监听 `select`、`keyup`、`click` 三个原生事件来得到同样的光标位置。
5. **菜单下标越界的保护**：原版在 `filtered[menuSelectedIdx]` 为 `undefined` 时会直接抛错（比如成员列表在菜单开着时变短）；这里为了过严格类型检查加了判空，越界时这次按键什么都不做（仍会 `preventDefault`）。正常路径行为相同。
6. **模型门槛的跳转**：读写 hash 从 `window.location.hash` 改为 `getHash()` / `setHash()`（router-bridge）。目标地址与参数相同，导航变成异步。
7. **speech.worker 的写法**：`self.onmessage = …` 改为 `globalThis.addEventListener('message', …)`（工程禁用 `self`）；`env.backends.onnx.wasm!` 的非空断言改为显式判断，缺失时抛错并落进同一个 catch，对外仍是同一条 `error` 消息。`postMessage` 包了一层 `post()` 并带一条行级 lint 豁免（worker 的 `postMessage` 没有 `targetOrigin` 参数，规则误报）。
8. **服务端能力清单的重读时机**：原版每次渲染都调 `listMatrixCapabilities()`；这里在挂载时和每次弹层开 / 关时重读。弹层开着的期间如果探测结论变了，要关了再开才能看到。
9. **两处用渲染函数代替模板**：`RoomTasksPanel-card.vue` 的 `live` / `快照` 标记、`room-search-bar-hit-row.vue` 的命中片段。这两处要求相邻节点之间没有空白，写在模板里时 oxfmt 与 eslint 的换行规则互相打架，所以改成 `<script setup>` 里的函数式组件。DOM 结构、类名、文本与源一致。
10. **语音输入的两处写法**：`fetch` → `atFetch`；识别方式与语言在点「开始」时取一次快照（原版靠闭包达到同样效果）。另有四条行级 lint 豁免（`on*` 赋值三处、worker 的 `./` 相对地址一处），都带了原因。

### 同原版的问题行为（照搬，未改）

1. **提及列表只增不减**：输入框里插入过的提及会一直留在 `mentions` 里——用户把 `@名字` 删掉、消息发出去、甚至换房之后都不清。是否真的 @ 到人取决于发送方怎么用这份列表。
2. **分类筛空时没有空态**：侧栏的「暂无对话」只看搜索结果，分类（空间 / 群组 / 私聊）筛到一条不剩时列表区是空白。
3. **房间搜索翻到上限没有提示**：命中不在已加载窗口时最多往前翻 8 页，翻完仍找不到就静默停下；源注释写的是要「明确告诉用户」，实现里没有。
4. **两处 Enter 不判输入法**：登录表单的用户名 / 密码框、房间搜索框，中文输入法上屏的那次 Enter 会直接触发登录 / 跳下一条。（消息输入框有输入法保护。）
5. **输入框的自动补全菜单项没有 `type="button"`**，也没有 `role` / `aria-selected`，读屏用户感知不到菜单。
6. **没传 `onFileUpload` 时回形针按钮仍可点**：能选文件，但选完什么都不发生。
7. **行首的 `:` 不触发表情**（要求 `:` 前面有一个空白字符），而行首的 `@` 可以触发提及，两者不一致。
8. **成员列表的复制没有反馈**，行是不可聚焦的 `div`；剪贴板不可用时是一个未处理的 Promise 拒绝。
9. **个人文件区的未登录提示**「请先登录后选择个人文件」没有样式类，字号与周围不一致。

### 未验证（jsdom 测不到，需要真实浏览器）

- **真实输入法**：单测用的是构造出来的 `isComposing` / `keyCode 229` / `compositionend` 事件序列；没有用真实的中文 / 日文输入法在 Chrome、Safari、Firefox 里试过（Safari 的 `compositionend` 与 `keydown` 顺序是这个保护存在的原因）。
- **语音输入全链路**：麦克风授权、`MediaRecorder` 实际录音、音频解码、Vite 对 `speech.worker.ts` 的打包（开发态与生产构建都没有跑过）、whisper 模型加载与识别、百炼接口。单测里这些全部是替身。另外本地识别依赖的静态资源目前不存在（见下一节 1），**现状下本地语音识别在真实环境里一定失败**。
- **拖拽**：侧栏分隔条的指针拖拽调宽；文件拖入时 `useFileDropZone` 在真实嵌套 DOM 上的进入 / 离开计数；遮罩层的显示。
- **弹层定位与层级**：输入框自动补全菜单（绝对定位在输入框上方）、语音设置、服务端能力、待我处理、排序 / 分类 / 团队切换下拉、选文件弹窗——贴边、滚动、遮挡都没有看过。
- **输入框自动增高**与插入提及 / 表情 / 命令后的光标位置（依赖 `requestAnimationFrame` 与真实布局）。
- **粘贴图片**：单测是构造的 `ClipboardEvent`，没有试过真实截图粘贴。
- **点击菜单外关闭**与输入框失焦的先后顺序（`mousedown` 阻止默认行为的效果依赖真实焦点行为）。
- **侧栏在窄屏下的表现**（`maxWidth: 88vw`、宽度 < 220px 时隐藏分类文字）。
- **视觉**：颜色、间距、暗色模式、两处 CSS 动画的观感，没有做截图比对。

## 测试对照

| 源测试 | 目标测试 | 源用例数 | 已迁移 | 说明 |
| --- | --- | --- | --- | --- |
| C/chat-room-sidebar.test.tsx | C/chat-room-sidebar.test.ts | 14 | 14 | 逐条 |
| components/dashboard/chat-room-sidebar.test.tsx | components/dashboard/chat-room-sidebar.test.ts | 1 | 1 | 逐条 |
| C/room-search-bar.test.tsx | C/room-search-bar.test.ts | 6 | 6 | 逐条。「不足 2 个字不查」一条：源断言 hook 收到的 `enabled` 为假；这里 hook 的参数是 getter，改为对 getter 求值后断言，判定内容不变 |
| C/conversation-switcher.test.tsx | C/conversation-switcher.test.ts | 7 | 7 | 逐条 |
| C/chat-composer.test.tsx | C/chat-composer.test.ts | 3（`it.each` 展开后 4 例） | 3（4 例） | 逐条。子组件 `FileRefPickerDialog`、`VoiceInput` 用替身（源同样 mock 了这两个） |
| （源无） | C/chat-composer.test.ts 补充 | — | +29 | 转写补充：Enter / Shift+Enter / 空白 / 发送中 / 语音占用；提及菜单（列出、↓↑循环、Enter 与 Tab 插入、`MentionEntry` 累积、Esc、重新输入、词中不触发、鼠标选择、点外部关闭）；斜杠命令（列出与过滤、/help /members 立即执行、/clear、/topic 填前缀、↑ 回绕）；表情插入与空白规则；编辑会话（↑ 触发、Enter 保存、Esc 取消、按钮、占位符、语音禁用、菜单优先吃 Esc）；文件（粘贴上传、未接上传、选文件与重置、引用去重 / 移除 / 随发送带出并清空）；状态（发送失败、占位符、禁用、受控回弹） |
| C/composer-commands.test.ts | C/composer-commands.test.ts | 9 | 9 | 逐条 |
| C/voice-input.test.tsx | C/voice-input.test.ts | 8 | 8 | 逐条。与源一样通过一个持有草稿的宿主组件挂真实的 `ChatComposer`；`Worker`、`MediaRecorder`、`getUserMedia`、`fetch`、音频解码为替身 |
| C/components/FileRefPickerDialog.test.ts + .test.tsx | C/components/FileRefPickerDialog.test.ts | 4 + 3 | 7 | 源的纯函数测试与组件测试是两个文件，目标合并为一个（同名 `.test.ts` 只能有一个） |
| C/components/PersonalFilePicker.test.tsx | C/components/PersonalFilePicker.test.ts | 4 | 4 | 逐条 |
| C/chat-auth-badge.test.tsx | C/chat-auth-badge.test.ts | 3 | 3 | 逐条 |
| C/manager-model-gate.test.tsx | C/manager-model-gate.test.ts | 4 | 4 | 逐条。跳转断言改为读 router-bridge 的当前 hash（偏差 6） |
| C/server-capability-popover.test.tsx | C/server-capability-popover.test.ts | 5 | 5 | 逐条 |
| C/components/DragDropOverlay.test.tsx | C/components/DragDropOverlay.test.ts | 3 | 3 | 逐条 |
| C/components/RoomTasksPanel.test.tsx | C/components/RoomTasksPanel.test.ts | 3 | 3 | 逐条 |
| C/components/AssistantTaskNote.test.tsx | C/components/AssistantTaskNote.test.ts | 6 | 6 | 逐条 |
| C/hooks/useFileDropZone.test.ts | C/hooks/useFileDropZone.test.ts | 4 | 4 | 逐条；监听器键名按新写法调用 |
| C/hooks/usePersistedDraft.test.ts | C/hooks/usePersistedDraft.test.ts | 7 | 7 | 逐条；`renderHook` 的 `rerender` → 改 ref 入参 |

合计：源 18 个测试文件 94 条（展开后 95 例）→ 全部迁移，没有未迁移或 `it.todo`；另补 29 例。目标 17 个测试文件共 124 例。

没有源测试、本批也没有新增测试的文件：`room-list-item`、`room-topology`、`matrix-login-form`、`matrix-status-banner`、`sync-status-chip`、`chat-empty-state`、`human-panel`、`MembersSidebar`、`ReadMarker`、`speech.worker`。其中 `room-list-item`、`TaskAttention`、`InviteInbox` 由侧栏测试间接覆盖；其余只过了类型检查与 lint，**没有任何运行时验证**。

`C/ChatRoom.test.tsx`、`C/ChatSection.test.tsx` 里涉及输入框、侧栏、草稿的用例属于各自批次，不在本批。

## 需要主控或其他任务配合

1. **（已处理）本地语音识别的静态资源**：`apps/web-antdv-next/scripts/prepare-speech-assets.mjs`（`pnpm -C apps/web-antdv-next prepare:speech`）把固定版本的 Whisper 模型与 onnxruntime 的 wasm 生成到 `public/speech/ff41770/`（约 63 MB，不进 git；已有的文件不重复下载；内网可用 `SPEECH_MODEL_DOWNLOAD_BASE_URL` 指向镜像）。与原版的差别：原版在 `predev` / `build` 里自动跑，这里是**显式的一步**（不想让宿主工程的每次构建都去外网取模型）；没跑过这一步时选「本地免费」会报「本地语音识别失败，请重试或联系管理员检查语音资源」。已在真实浏览器（Vite 开发态）里直接驱动 `speech.worker.ts` 验证：一段 11 秒的公开英文样本 4.6 秒识别出全文。**仍未验证**：麦克风授权与 `MediaRecorder` 录音这一段、生产构建里 worker 的打包。
2. **ChatRoom 接输入框**：`v-model:value` 接 `usePersistedDraft` 的 `value` / `setValue`（编辑会话期间用 `setValueLocal`）；`:on-file-upload` 用函数 prop；`@send` 里自己清空正文；`@mentions-change` 收到的列表要按上面「同原版的问题行为 1」处理；`usePersistedDraft` 的 `roomId` 传 getter。
3. **ChatRoom 接拖拽**：`v-bind="dropZoneProps"`（键名已是 Vue 写法），`DragDropOverlay` 的父容器需要 `position: relative`。
4. **ChatSection 接侧栏**：`@select-room` 里完成切房（写 hash、换活跃房间）；会话区脚注用 `#footer` 插槽放 `ChatAuthBadge`（`compact`）+ `SyncStatusChip` + `ServerCapabilityPopover`；`ChatAuthBadge` 用 `v-model:show-login-dialog`。
5. **ChatPanel 接 `ManagerModelGate`**：作用域插槽 `v-slot="{ configured }"`。`agent-conversation.module.css` 由 `ChatPanel` 那一批迁移，本批没有动。
6. **TimelinePanel 接 `ReadMarker`**、**房间右栏接 `MembersPanel` / `RoomTasksPanel`**：导入路径见「对外接口差异」，`MembersPanel` 是 `MembersSidebar.vue` 的默认导出。
7. **是否修原版问题**：提及列表不清（1）、搜索翻页上限无提示（3）、登录 / 搜索框 Enter 不判输入法（4）、补全菜单无障碍（5）——本批按原版照搬，要不要修请主控定。
