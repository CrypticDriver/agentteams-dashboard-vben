# C4a · 聊天内容渲染层 对照清单

范围：源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文路径省略这两个前缀；`CHAT/` = `components/dashboard/sections/chat/`，`A2UI/` = `lib/a2ui/`）。

- `CHAT/markdown-message.tsx`、`sanitize-schema.ts`、`fenced-table.ts`、`mermaid-renderer.tsx`、`media-viewer.tsx`、`save-to-human-files.tsx`、`attachment-card.tsx`
- `CHAT/a2ui-message.tsx` + `A2UI/catalog.tsx`（目标没有 `@a2ui/react`，按 `@a2ui/react` 0.12.0 的 v0_9 渲染器写了 Vue 版）
- `CHAT/streaming-card.tsx`、`thinking-card.tsx`、`typing-indicator.tsx`、`layout.ts`、`run-ending-note.tsx`、`confirmation-card.tsx`、`use-ime-guard.ts`、`runtime-map-context.tsx`
- `CHAT/views/toolcalls/index.tsx`、`views/toolcalls/tool-call-card.tsx`、`views/file-ref-chips.tsx`
- 对应源测试 8 份

全部已转写，没有 `未转写` 项。网络请求只走 `@/core/request` 的 `atFetch` 与已有的 `@/lib/agentteams-api`、`@/lib/human-files-api`，名下文件里没有裸 `fetch(`。没有改动名下以外的任何文件。

## 文件拆分对照

| 源文件 | 目标文件 | 说明 |
| --- | --- | --- |
| CHAT/markdown-message.tsx | CHAT/markdown-message.vue | 主组件（根是一条 `v-if` 链，单根） |
| 同上（文件内纯函数 / 常量） | CHAT/markdown-message.ts | `hasBlockFeatures`、`hasMarkdownTable`、`htmlToPlainText`、`linkifyMxcUris`、`HTML_INLINE_LIMIT`、`formatFileSize`、`QUOTE_CLASS` |
| 同上（`<ReactMarkdown>` 用法 + `components` 映射） | CHAT/markdown-message-markdown.ts | `MarkdownMessageMarkdown`（`defineComponent` + `h()`） |
| 同上（`react-markdown` 库本身） | CHAT/markdown-message-render.ts | `createMarkdownProcessor`、`renderMarkdown`：与 react-markdown 10.1.0 相同的 unified 管线，输出 VNode |
| 同上（`CodeBlock`） | CHAT/markdown-message-code-block.vue |  |
| 同上（`TypingEffect`） | CHAT/markdown-message-typing-effect.vue |  |
| 同上（`HtmlFileMessage`） | CHAT/markdown-message-html-file.vue |  |
| CHAT/sanitize-schema.ts | CHAT/sanitize-schema.ts |  |
| CHAT/fenced-table.ts | CHAT/fenced-table.ts |  |
| CHAT/mermaid-renderer.tsx | CHAT/mermaid-renderer.vue、mermaid-renderer-block.vue | 主组件取第一段 mermaid 围栏；`MermaidBlock` 单独成文件 |
| CHAT/media-viewer.tsx | CHAT/media-viewer.vue |  |
| CHAT/save-to-human-files.tsx | CHAT/save-to-human-files.vue |  |
| CHAT/attachment-card.tsx | CHAT/attachment-card.vue |  |
| CHAT/a2ui-message.tsx | CHAT/a2ui-message.vue |  |
| A2UI/catalog.tsx | A2UI/catalog.ts、catalog-thinking-block.vue、catalog-tool-call-block.vue、catalog-streaming-text.vue、catalog-markdown-block.vue、catalog-collapsible-block.vue、catalog-status-badge.vue | `.ts` 放 6 个组件的 schema 与 `agentteamsChatCatalog`；6 个自定义组件各一个 SFC |
| `@a2ui/react` v0_9（`A2uiSurface`、`createComponentImplementation` 等） | A2UI/catalog-renderer.ts | 源工程从 npm 包拿，目标没有这个包，按库实现移植 |
| `@a2ui/react` v0_9 `basicCatalog`（18 个基础组件） | A2UI/catalog-basic.ts | 同上；`BASIC_FUNCTIONS`、各组件 Api、`injectBasicCatalogStyles` 仍取自已装的 `@a2ui/web_core` |
| CHAT/streaming-card.tsx | CHAT/streaming-card.vue、streaming-card-tool-call.vue | `ToolCallCard`（文件内私有）单独成文件 |
| CHAT/thinking-card.tsx | CHAT/thinking-card.vue |  |
| CHAT/typing-indicator.tsx | CHAT/typing-indicator.vue |  |
| CHAT/layout.ts | CHAT/layout.ts |  |
| CHAT/run-ending-note.tsx | CHAT/run-ending-note.vue、run-ending-note.ts | `.ts` 放 `RunEndingPayload` |
| CHAT/confirmation-card.tsx | CHAT/confirmation-card.vue、confirmation-card.ts | `.ts` 放 `ConfirmationCardPayload` |
| CHAT/use-ime-guard.ts | CHAT/use-ime-guard.ts |  |
| CHAT/runtime-map-context.tsx | CHAT/runtime-map-context.ts |  |
| CHAT/views/toolcalls/index.tsx | CHAT/views/toolcalls/index.ts |  |
| CHAT/views/toolcalls/tool-call-card.tsx | CHAT/views/toolcalls/tool-call-card.vue、tool-call-card.ts、tool-call-card-value.vue、tool-call-card-renderers.ts | `.ts` 放类型与纯函数；`ValueBlock` 单独成文件；7 个具名渲染器放 `-renderers.ts`（见"对外接口差异"） |
| CHAT/views/file-ref-chips.tsx | CHAT/views/file-ref-chips.vue |  |

目标共 50 个文件、6575 行，其中非测试 41 个文件、4689 行，测试 9 个文件。

## 测试迁移对照

| 源测试 | 目标测试 | 源条数 | 目标条数 | 说明 |
| --- | --- | --- | --- | --- |
| CHAT/markdown-message.test.tsx | CHAT/markdown-message.test.ts | 20 | 20 | 任务书写 21，源文件实数是 20 |
| CHAT/sanitize-schema.test.ts | CHAT/sanitize-schema.test.ts | 5 | 5 |  |
| CHAT/fenced-table.test.ts | CHAT/fenced-table.test.ts | 10 | 10 |  |
| CHAT/a2ui-message.test.tsx | CHAT/a2ui-message.test.ts | 3 | 3 | mock 的模块从 `@a2ui/react/v0_9` 换成 `@/lib/a2ui/catalog-renderer` |
| CHAT/attachment-card.test.tsx | CHAT/attachment-card.test.ts | 8 | 8 | 一处断言写法调整，见"偏差与未验证" |
| CHAT/save-to-human-files.test.tsx | CHAT/save-to-human-files.test.ts | 7 | 7 |  |
| CHAT/typing-indicator.test.tsx | CHAT/typing-indicator.test.ts | 1 + each×3 | 1 + each×3 |  |
| CHAT/views/toolcalls/index.test.tsx | CHAT/views/toolcalls/index.test.ts | 3 | 3 |  |
| （无） | A2UI/catalog.test.ts | 0 | 16 | 新增：用真实 `@a2ui/web_core` 端到端验证 Vue 渲染器与 catalog |

源 60 条全部迁移，没有迁不动的；另新增 16 条，合计 76 条。目标没有 `@testing-library/*`，`getByText` / `getByRole` / `waitFor` 等在各测试文件内联实现。

## 通用约定（下表不再逐行重复）

- 文案、Tailwind 类名、`aria-*` / `role` / `data-testid` 逐字与源一致。`@lucide/vue` 图标不自动带 `aria-hidden`，装饰性图标都显式补了 `aria-hidden="true"`（B3 约定）。
- `{cond && <X/>}` → `v-if`；回调 prop → emit；`useState` / `useMemo` / `useEffect` → `ref` / `computed` / `watch`（带 `onCleanup`）。
- 元素里只有一段紧贴文本或表达式、且格式化会把闭合标签折行的地方（`<pre>` 与若干行内 `<span>`）改用 `v-text` 输出，DOM 相同。原因是 oxfmt 与 `vue/html-closing-bracket-newline` 互相改写（B2a 同样处理）。

## 逐文件功能点

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| CHAT/layout.ts | CHAT/layout.ts | `CHAT_COLUMN_CLASS = 'max-w-[96rem]'` | 已转写 | 原样 |
| CHAT/sanitize-schema.ts | CHAT/sanitize-schema.ts | `chatMarkdownSchema`：在 hast-util-sanitize 默认 schema 上做最小扩展——MathML 标签族（KaTeX 输出）、`className` 全局放行（表格对齐 / 代码高亮 / KaTeX）、`a` 的 `target` / `rel`、`img` 的 `srcSet` / `sizes`、任务列表 `input` 的 `checked` / `disabled` / `type`、链接协议加 `matrix` / `mxc`；测试 5 条 | 已转写 | 原样 |
| CHAT/fenced-table.ts | CHAT/fenced-table.ts | `isGfmTableContent`（表头 + 分隔行判定）；`unwrapFencedTables`（把只包着 GFM 表格的围栏拆掉）；`convertFencedTablesInHtml`（把 `<pre><code>` 里的 GFM 表格转成 `<table>`，转义单元格）；测试 10 条 | 已转写 | 仅 lint 等价改写（`replaceAll`、`String.raw`） |
| CHAT/use-ime-guard.ts | CHAT/use-ime-guard.ts | 返回 `onCompositionStart` / `onCompositionEnd` / `isImeKey`；合成中、`isComposing`、`keyCode === 229`、合成结束后 100ms 内的 Enter 都算输入法按键 | 已转写-有偏差 | `isImeKey` 入参从 React 合成事件改为原生 `KeyboardEvent`（原版读 `event.nativeEvent`）；状态用闭包变量，每次调用一份 |
| CHAT/runtime-map-context.tsx | CHAT/runtime-map-context.ts | `RuntimeMapProvider`（prop `map`，渲染默认插槽）；`useRuntimeMap()` 在没有 Provider 时返回空表；类型 `RuntimeMap` / `RuntimeMapEntry` | 已转写-有偏差 | `useRuntimeMap()` 返回 `ComputedRef<RuntimeMap>`（原版返回对象），调用方取 `.value`；新增导出注入键 `RUNTIME_MAP_KEY` |
| CHAT/run-ending-note.tsx | CHAT/run-ending-note.vue、.ts | `kind === 'quiet'` → 一行灰字 `<p data-testid="run-ending-quiet">` + 勾图标；`cancelled` → `role="status"`、`data-testid="run-ending-cancelled"`、琥珀色条、禁行图标；其余（failed）→ `role="alert"`、`data-testid="run-ending-failed"`、红色条、警示图标；正文都是 `payload.title` | 已转写 |  |
| CHAT/confirmation-card.tsx | CHAT/confirmation-card.vue、.ts | 标题按钮「工具审批 - {toolName}」可折叠（默认展开）；展开区：有 `triggeredBy` 显示「触发来源：」、有 `parameters` 显示 `<pre>`、「批准」「拒绝」两个按钮；点击后卡片变成一行「已批准 - {toolName}」/「已拒绝 - {toolName}」（绿 / 红），并把 `approveReply` / `rejectReply` 回传 | 已转写 | `onApprove` / `onReject` → emit `approve` / `reject`（参数是回复文本） |
| CHAT/typing-indicator.tsx | CHAT/typing-indicator.vue | 固定高度的 `role="status"`、`aria-live="polite"`、`aria-atomic` 占位槽，没人输入时为空且节点不换；1 人「X 正在输入」、2 人「A 和 B 正在输入」、多于 2 人「A 等 N 人正在输入」；外层 `title` 是整句；三个跳动圆点 `aria-hidden`；出现 / 消失淡入淡出 | 已转写-有偏差 | framer-motion 的 `AnimatePresence` / `motion.div` → `<Transition name="chat-typing-fade">` + scoped CSS；圆点的逐帧动画改成 CSS keyframes，为此多了一个 `chat-typing-dot` class。名字与状态两个 `<span>` 之间的单个空格文本节点用 `<!-- prettier-ignore -->` 保住。测试 1 + each×3 |
| CHAT/thinking-card.tsx | CHAT/thinking-card.vue | 普通形态：可折叠卡片，按钮带 `aria-expanded`，流式时默认展开、转圈图标 + 「思考中...」，否则灯泡图标；标题缺省「思考过程」；正文 `<pre>`，流式且无内容时显示「正在思考...」，流式时带 `animate-pulse`；有 `eventId` 时展开区显示 `EventDebugInfo`。`embedded` 形态：不折叠，直接标题行 + 正文 + 调试信息 | 已转写 | 用户手动开合后不再跟随流式状态（`userOpen ?? isStreaming`，同原版）；`runtime` prop 保留但不参与渲染（同原版） |
| CHAT/streaming-card.tsx | CHAT/streaming-card.vue、streaming-card-tool-call.vue | `type === 'tool_call'` 或带 `tool_name` → 工具卡：标题「{tool_name}」（缺省「未知工具」）、状态胶囊（success 绿 / error·failed 红 / 其余蓝）、运行中图标脉动、出错时图标右上角红点；`running` 默认展开；折叠且出错时显示结果首个非空行；展开区「IN 参数」「OUT 结果」两段 `<pre>`（字符串原样，其余 `JSON.stringify(…, null, 2)`）。其他 → 通用卡片：标题（缺省「卡片」）、内容（非字符串时整包 JSON）、`actions` 链接（新窗口打开，缺 `url` 用 `#`） | 已转写 |  |
| CHAT/media-viewer.tsx | CHAT/media-viewer.vue | 全屏 `role="dialog"`、`aria-modal`、`aria-label="图片预览 {filename}"`；点遮罩 / 点舞台 / Esc / 右上角 X 关闭；头部点击不关闭；下载链接自动补 `download=true`（已有则不重复，区分 `?` 与 `&`）；加载中转圈，失败显示「图片加载失败，请尝试下载查看」；打开期间锁 `body` 滚动，关闭时恢复原值 | 已转写 | `onClose` → emit `close`。点舞台空白处会触发两次 `close`（舞台与遮罩各一次，同原版） |
| CHAT/mermaid-renderer.tsx | CHAT/mermaid-renderer.vue、mermaid-renderer-block.vue | 从内容里取第一段 ` ```mermaid ` 围栏，没有则不渲染；按需 `import('mermaid')`；根节点带 `dark` 或 `high-contrast` class 时用 dark 主题，否则 default；`securityLevel: 'strict'`；标题栏「流程图」；渲染中显示「渲染中...」；失败显示错误信息（兜底「渲染失败」）；成功后以 HTML 插入 SVG；图表变化或卸载时丢弃过期结果 | 已转写 | SVG 插入用 `v-html`（原版 `dangerouslySetInnerHTML`），eslint 有一条 `vue/no-v-html` 警告 |
| CHAT/save-to-human-files.tsx | CHAT/save-to-human-files.vue | 按钮「保存到我的文件」→「正在保存…」→「已保存到我的文件」（保存后禁用）；没有登录用户或 Matrix 身份时禁用；目标 Human 名：普通登录取会话名（`@name:server` 取 name），管理员（level ≥ 3）按 Matrix 身份在 `listHumans()` 里找，找不到报「…尚未就绪，请稍后重试」；只有 `mxc://` 地址才带 `Authorization: Bearer`；下载失败「附件读取失败（状态码）」；文件名去掉路径成分、`.` / `..` 换成「附件」；上传到 `聊天附件/{时间戳}-{文件名}`；成功后刷新该 Human 的 `human-files*` 与 `human-quota` 查询并在 `role="status"` 显示路径；失败在 `role="alert"` 显示「保存到我的 Human 文件区失败：…」并可重试 | 已转写 | 下载从裸 `fetch` 换成 `atFetch`；测试 7 条 |
| CHAT/attachment-card.tsx | CHAT/attachment-card.vue | 普通形态：文件名、「{类型} · 全文附件」（文本 / 图片 / PDF / JSON / 脚本 / 压缩包 / 原 MIME / 附件）、文本类 MIME 才有「预览 / 收起」按钮、下载链接（强制 `download=true`，地址不可用时不显示）；预览按需加载，超过 256 KiB 截断并标「…（内容已截断）」；失败显示「预览加载失败」；HTML 附件默认展开并自动加载，在沙箱 iframe（`HtmlPreview`）里渲染，过大提示「HTML 文件过大，请下载后查看」。`compact` 形态：一行「全文附件 · {文件名}」+ 下载，没有任何按钮 | 已转写 | 预览从裸 `fetch` 换成 `atFetch`；测试 8 条 |
| CHAT/markdown-message.tsx（媒体分支） | CHAT/markdown-message.vue | `m.image`：缩略图按钮「点击查看大图」→ 打开 `MediaViewer`；下方文件名 + 「下载」链接。`m.video`：`<video controls preload="metadata">` + 文件名 + 大小。`m.audio`：`<audio controls>` + 文件名。`m.file` 且是 HTML（MIME 或扩展名）：内联沙箱预览 + 「保存到我的文件」。其他 `m.file`：下载链接（文件名 + 大小）+ 「保存到我的文件」。地址解析：prop `homeserver` 优先，缺省取 `useMatrixStore` 的 homeserver | 已转写 | `{size && …}` 在 `size === 0` 时渲染出文本 `0`，照搬（同原版） |
| 同上（HTML 分支） | 同上 | 有 `formattedContent` 时走 `renderFormattedContent` 清洗 → `@提及` 换成带样式的显示名 → 围栏表格转真表格；若 HTML 里没有真表格而纯文本里有 Markdown 表格，则改走 Markdown 分支；流式且无块级结构、无 mermaid → 打字机效果；否则给 `table` / `th` / `td` 补样式并包一层横向滚动容器，含 mermaid 时先渲染图表 | 已转写 | HTML 插入用 `v-html`（原版 `dangerouslySetInnerHTML`），eslint 有一条 `vue/no-v-html` 警告；长 class 字符串原版分多行拼接，这里是一行，class 集合相同 |
| 同上（Markdown 分支） | CHAT/markdown-message.vue、markdown-message-markdown.ts、markdown-message-render.ts | 内容先解析提及、拆围栏表格、把 `mxc://` 换成可点链接；流式且无块级结构 → `<pre>` + 打字机 + 光标；否则完整渲染：GFM（表格、任务列表、删除线）、数学公式（KaTeX）、原始 HTML 经 `chatMarkdownSchema` 清洗、代码高亮；各标签样式映射（`p` / `h1`–`h4` / `ul` / `ol` / `li` / `a` 新窗口 / `table` 外包滚动容器 / `th` / `td` / `blockquote` / `hr` / `img` 懒加载 / `details` / `summary` / 只读复选框）；含 mermaid 时先渲染图表再渲染去掉围栏后的正文 | 已转写-有偏差 | 没有 `react-markdown`，用同一条 unified 管线 + `hast-util-to-jsx-runtime` 直接产出 VNode；react-markdown 传给自定义渲染器的 `node` 属性不复刻（源里没有用到） |
| 同上（`CodeBlock`） | CHAT/markdown-message-code-block.vue | 头部显示语言（缺省 `code`）；悬停 / 聚焦时出现复制按钮，`aria-label` 在「复制代码」「已复制」间切换，2 秒后复原；复制内容取渲染后的文本并去掉末尾换行 | 已转写 |  |
| 同上（`TypingEffect`） | CHAT/markdown-message-typing-effect.vue | 逐字显示，默认 12ms 一字（调用处传 10）；文本被整体替换时从头开始，流式追加时保持当前位置；末尾闪烁光标 | 已转写 | 光标的 class 放进脚本常量，为的是模板保持一行、文本与光标之间不多出空白 |
| 同上（`HtmlFileMessage`） | CHAT/markdown-message-html-file.vue | 拉取 HTML 文本后在沙箱 iframe 里渲染；加载中「加载 HTML 预览…」；失败「预览失败：{原因}」；超过 512 KiB「HTML 文件过大，请下载后查看」；下方下载链接「下载 {文件名}」+ 大小 | 已转写 | 从裸 `fetch` 换成 `atFetch` |
| CHAT/a2ui-message.tsx | CHAT/a2ui-message.vue | 每次 `messages` 变化新建 `MessageProcessor` 并处理全部消息，每个 surface 渲染一个 `A2uiSurface`；处理抛任何错误 → 红框提示「交互消息解析失败，已降级为文本」+ 原始消息 JSON，不让消息列表崩溃 | 已转写 | 两段原版注释照搬，其中 "0.10.6" 与 "zod v4" 的说法对已装的 0.12.0 已不准确（同原版）；测试 3 条 |
| A2UI/catalog.tsx | A2UI/catalog.ts + 6 个 catalog-\*.vue | `ThinkingBlock`（可折叠，流式默认展开，「思考中...」）；`ToolCallBlock`（工具名、状态胶囊 running / success / error、展开后「参数」「结果」，结果可复制并提示「已复制」2 秒，运行中且无结果时「等待结果...」）；`StreamingText` / `MarkdownBlock`（GFM + 代码高亮，流式时带光标）；`CollapsibleBlock`（标题 + 可折叠子内容）；`StatusBadge`（success / error / running / warning / info 五色，缺省 info）；`agentteamsChatCatalog` = 基础 catalog 全部组件 + 这 6 个 | 已转写 | `CollapsibleBlock` 展开后子内容位置是红字 `Unresolved child reference 'content' …`（原版把 `'content'` 当组件 id 传给 `buildChild`，同原版）；`makeApi` 去掉了 zod v3 / v4 的类型强转（目标类型直接对得上） |
| `@a2ui/react` v0_9 渲染器 | A2UI/catalog-renderer.ts | `A2uiSurface`：`NodeResolver` 解析出节点树，根节点未到达时显示 `[Loading root...]`；未知组件类型显示红字；尚未到达的子组件显示 `[Loading {id}...]`；引用了不存在的子组件 → 红字并上报一次 `UNRESOLVED_CHILD_REFERENCE`；数据绑定值变化只重渲染受影响的节点；`createComponentImplementation(api, view)` | 已转写-有偏差 | 见"偏差与未验证"第 3 条 |
| `@a2ui/react` v0_9 `basicCatalog` | A2UI/catalog-basic.ts | Text、Image、Icon、Video、AudioPlayer、Row、Column、List、Card、Tabs、Modal、Divider、Button、TextField、CheckBox、ChoicePicker、Slider、DateTimeInput 共 18 个；布局属性（`justify` / `align` / `weight`）、双向数据绑定、Button 派发 action、Tabs 切换、Modal 开合、ChoicePicker 的 chips / 过滤 / 单选多选 | 已转写-有偏差 | 同上 |
| CHAT/views/toolcalls/index.tsx | CHAT/views/toolcalls/index.ts | 工具名归一化（空白和 `-` 换成 `_`、转小写）后查表：read_file / read、write_file / write、apply_patch / applypatch、web_search / websearch、execute_command / executecommand、list_directory / listdirectory，其余走通用卡；`ToolCallView` 把 `payload` / `runtime` / `eventId` / `revisionCount` / `embedded` 透传给选中的渲染器 | 已转写 | `ToolCallView` 与各渲染器是函数式组件；测试 3 条 |
| CHAT/views/toolcalls/tool-call-card.tsx | CHAT/views/toolcalls/tool-call-card.vue、.ts、-value.vue、-renderers.ts | 卡片：左侧色条（`accent`）、图标（运行中脉动、出错带红点）、标题、状态徽章（`statusLabel`：「进行中」「已完成」「失败」，无状态「等待中」，其余原样显示）、低置信度问号 + 提示「运行时未提供结构化协议，按通用模式识别」；按钮带 `aria-expanded`，运行中或流式时默认展开；折叠且出错时显示 `data-testid="tool-error-summary"` 的错误首行；展开区依次：详情（如补丁）、参数、结果（出错时红色）、`note`、`EventDebugInfo`；`embedded` 形态用更紧凑的内边距与细色条。7 个渲染器的标题：「读取文件 · {path}」「写入文件 · {path}」「应用补丁」「网页搜索 · {query}」「执行命令 · {command}」「列出目录 · {path}」、通用「{tool_name}」或「工具调用」 | 已转写 | 参数是字符串时按 JSON 解析，失败则包成 `{ value }`（同原版） |
| CHAT/views/file-ref-chips.tsx | CHAT/views/file-ref-chips.vue | `refs` 为空不渲染；每个引用一张小卡：文件名、「团队 / Worker · {所有者}」或「工作空间引用」+ 大小（B / KB / MB）、`<details>`「查看路径」展开完整 key；整卡 `title` 是 key | 已转写 | `className` → `class` |

## 对外接口差异

后续批次（MessageBubble、ChatRoom、任务页、知识库页）按下表使用。SFC 都是默认导出，导入时带 `.vue`。

| 目标 | 导入 | props | 事件 / 插槽 / 注入 |
| --- | --- | --- | --- |
| MarkdownMessage | `@/components/dashboard/sections/chat/markdown-message.vue` | `content`（必填）、`formattedContent?: null \| string`、`msgType?`、`mediaUrl?`、`mediaInfo?: { h?, w?, mimetype?, size? }`、`homeserver?`、`memberMap?: Record<string, string>`、`isStreaming?` | 无事件、无插槽。内部用到 `useQueryClient()`（经 SaveToHumanFiles），宿主必须已装 `VueQueryPlugin` |
| MediaViewer | `…/chat/media-viewer.vue` | `src`、`filename` | emit `close`（原 `onClose`） |
| MermaidRenderer | `…/chat/mermaid-renderer.vue` | `content` | 无 |
| SaveToHumanFiles | `…/chat/save-to-human-files.vue` | `filename`、`mediaUrl`、`homeserver`（三个都必填） | 无；需要 `VueQueryPlugin` |
| AttachmentCard | `…/chat/attachment-card.vue` | `payload: { url, filename, mimetype }`、`homeserver?`、`compact?` | 无 |
| A2uiMessage | `…/chat/a2ui-message.vue` | `messages: A2uiMessage[]`（类型取自 `@a2ui/web_core/v0_9`） | 无 |
| StreamingCard | `…/chat/streaming-card.vue` | `payload: Record<string, unknown>` | 无 |
| ThinkingCard | `…/chat/thinking-card.vue` | `content`、`title?`、`isStreaming?`、`runtime?`、`eventId?`、`revisionCount?`、`embedded?` | 无 |
| TypingIndicator | `…/chat/typing-indicator.vue` | `users: { userId, displayName }[]` | 无 |
| RunEndingNote | `…/chat/run-ending-note.vue`；类型 `RunEndingPayload` 从 `…/chat/run-ending-note` | `payload` | 无 |
| ConfirmationCard | `…/chat/confirmation-card.vue`；类型 `ConfirmationCardPayload` 从 `…/chat/confirmation-card` | `payload` | emit `approve(reply: string)`、`reject(reply: string)`（原 `onApprove` / `onReject`） |
| FileRefChips | `…/chat/views/file-ref-chips.vue` | `refs: FileRef[]`、`class?` | 无 |
| ToolCallView、`resolveToolCallRenderer`、`ToolCallPayload`、`ToolCallRenderer` | `…/chat/views/toolcalls`（即 `index.ts`） | `payload`、`runtime?`、`eventId?`、`revisionCount?`、`embedded?` | `ToolCallView` 是函数式组件，模板里直接 `<ToolCallView … />` |
| 7 个具名渲染器（`ReadFileToolCall` 等） | `…/chat/views/toolcalls/tool-call-card-renderers` | 同上 | 原版从 `tool-call-card.tsx` 导出；这里单独成文件，避免 `.ts` 与 `.vue` 运行时互相引用 |
| ToolCallCard、`ToolCallCardProps`、`ToolRendererProps`、`parseArguments` 等纯函数 | `…/chat/views/toolcalls/tool-call-card.vue` 与 `…/tool-call-card` | `accent`、`icon`（组件）、`title`、`payload`、`detail?`、`detailLabel?`、`runtime?`、`eventId?`、`revisionCount?`、`embedded?` | 无 |
| `useImeGuard()` | `…/chat/use-ime-guard` | — | 返回 `{ onCompositionStart, onCompositionEnd, isImeKey }`；模板里绑 `@compositionstart` / `@compositionend`，`@keydown` 里把原生事件传给 `isImeKey(event)` |
| `RuntimeMapProvider`、`useRuntimeMap()`、`RUNTIME_MAP_KEY` | `…/chat/runtime-map-context` | Provider：`map: RuntimeMap` | Provider 渲染默认插槽，内部 `provide(RUNTIME_MAP_KEY, computed(() => props.map))`；`useRuntimeMap()` 返回 `ComputedRef<RuntimeMap>`，没有 Provider 时是空表，取值要 `.value` |
| `CHAT_COLUMN_CLASS` | `…/chat/layout` | — | 原样 |
| `chatMarkdownSchema` | `…/chat/sanitize-schema` | — | 原样 |
| `isGfmTableContent`、`unwrapFencedTables`、`convertFencedTablesInHtml` | `…/chat/fenced-table` | — | 原样 |
| `createMarkdownProcessor`、`renderMarkdown`、`MarkdownRenderers` | `…/chat/markdown-message-render` | — | 其他地方要渲染 Markdown（任务页、知识库页）可以复用：`renderMarkdown(processor, text, renderers?)` 返回 VNode，放进函数式组件里用 |
| `agentteamsChatCatalog` | `@/lib/a2ui/catalog` | — | 泛型参数从 `ReactComponentImplementation` 变为 `VueComponentImplementation` |
| `A2uiSurface`、`createComponentImplementation`、`CatalogRenderProps`、`VueComponentImplementation` | `@/lib/a2ui/catalog-renderer` | `A2uiSurface`：`surface`（`SurfaceModel`） | 自定义 catalog 组件收到 `{ props, buildChild, context }`，SFC 里写 `defineProps<CatalogRenderProps>()` |

## 偏差与未验证

### 偏差

1. **Markdown 渲染没有 `react-markdown`**：用同一条 unified 管线（`remark-parse` → 插件 → `remark-rehype` → 插件）加 `hast-util-to-jsx-runtime` 产出 VNode。react-markdown 传给自定义渲染器的 `node` 属性没有复刻，源里没有用到。
2. **`atFetch` 替换裸 `fetch`**：`attachment-card`、`markdown-message-html-file`、`save-to-human-files` 三处。`atFetch(url)` 向底层 `fetch` 传的是 `(url, undefined)`，所以 `attachment-card.test.ts` 第 5 条的断言从 `toHaveBeenCalledWith(url)` 改成 `toHaveBeenCalledWith(url, undefined)`，同样断言了没有附带任何请求选项，没有放宽。
3. **a2ui 渲染器是按 `@a2ui/react` 0.12.0 移植的 Vue 实现**，与库的差别：
   - 不实现库里源工程用不到的路径：binder 的 `render` 回退、`createBinderlessComponentImplementation`、`rawBuildChild`、Text 的 Markdown 渲染器分支（源工程从未提供 `MarkdownContext`，走的一直是"无渲染器"分支，这里只实现这一支，包括它的一次性 `console.warn`）。
   - 库的构建产物里 CSS-module 映射是空的，运行时会产出 `"undefined "` 这样的 class；照搬（同原版）。Vue 会裁掉 class 字符串首尾空格，所以 `class` 属性的字面值在首尾空格上可能与 React 不同，class 集合相同。
   - `A2uiSurface` 首帧就同步解析，不像 React 版先闪一帧 Loading；DateTimeInput 不渲染时 Vue 留一个注释节点；`useId()` 产生的 id 形态不同。
   - 受控输入用 `nextTick` 把 DOM 值拉回数据模型的当前值（等价于 React 的受控组件）；输入框绑定的是字面量而不是数据路径时，输入会抛 `setValue is not a function`（同原版）。
   - VTU / 模板传入的 `surface` 会被 Vue 包成响应式代理，渲染器内部用 `toRaw` 解开、组件视图用 `markRaw` 标记，否则 `@a2ui/web_core` 内部的信号与 Map 会失效。这是 Vue 侧必须的处理，对外不可见。
4. **`CollapsibleBlock` 的子内容是红字**（同原版缺陷，见上表）；`a2ui-message` 的两段注释内容已过时（同原版）。
5. **回调改事件、返回值改 Ref**：`MediaViewer` 的 `close`、`ConfirmationCard` 的 `approve` / `reject`；`useRuntimeMap()` 返回 `ComputedRef`；`useImeGuard().isImeKey` 接原生事件。
6. **toolcalls 的 7 个具名渲染器换了导出位置**（`tool-call-card-renderers.ts`）。
7. **动画实现**：`typing-indicator` 的 framer-motion 换成 `<Transition>` + CSS，多了 `chat-typing-dot` class 与一段 scoped 样式。
8. **模板空白**：跨行书写的文本节点首尾可能比 JSX 多一个空格（B3 约定）。会影响可见结果或测试的几处已贴紧书写或改用 `v-text`；`typing-indicator` 一处加了 `<!-- prettier-ignore -->`（上方有原因注释）。
9. **测试写法**：`markdown-message.test.ts` 里"元素在文档中"的断言写成 `expect(inDocument(el)).toBe(true)`，因为 lint 规则 `vitest/expect-expect` 要求每条用例直接出现 `expect`；`attachment-card.test.ts` 对 `useMatrixStore` 的 mock 返回 `{ value: { homeserver } }`（兼容层返回的是 Ref）。断言内容都没有减少。
10. **新增测试** `A2UI/catalog.test.ts` 16 条，源里没有对应文件。原因是渲染器是新写的，需要用真实的 `@a2ui/web_core` 验证占位、绑定、action、各组件输出与出错回退。
11. **Lint 遗留警告 6 条（0 错误）**：`vue/no-v-html` 2 条（`markdown-message.vue`、`mermaid-renderer-block.vue`，原版即 `dangerouslySetInnerHTML`，内容分别经过 `renderFormattedContent` 清洗与 mermaid `securityLevel: 'strict'`）；`vue/one-component-per-file` 4 条（`catalog-renderer.ts` 内的几个内部小组件，与库的文件组织一致）。没有文件级关闭规则，也没有 `@ts-nocheck`。

### 未验证

- 没有做浏览器实测，下面几项只在 jsdom 里验证到"结构正确"：
  - mermaid 真实出图、主题跟随、横向滚动；
  - KaTeX 公式排版（依赖宿主是否引入 katex 样式表）；
  - 代码高亮的配色（依赖宿主是否引入 highlight.js 主题）；
  - a2ui 基础组件的真实样式与交互：`injectBasicCatalogStyles` 注入的样式表、Icon 依赖的 Material Symbols 字体、Slider / DateTimeInput 的原生控件表现；
  - `typing-indicator` 的淡入淡出与圆点动画观感；
  - `MediaViewer` 的遮罩层级、滚动锁定在真实页面里的表现；
  - `HtmlPreview` 沙箱 iframe 的实际渲染（jsdom 只验证了 `sandbox` 与 `srcdoc` 属性）。
- a2ui 的 18 个基础组件中，测试直接覆盖了 Text、Row、Column、Card、Divider、Button、TextField、CheckBox、ChoicePicker、Slider、Tabs、Modal、Image、Icon、Video、AudioPlayer、List、DateTimeInput 的主路径；每个组件的全部变体与校验提示没有逐一覆盖。
- 没有与真实后端（或模拟服务）联调：附件下载、保存到 Human 文件区、Matrix 媒体代理都只用 mock 验证。
