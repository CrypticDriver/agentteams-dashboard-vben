# C2 · 文件页 对照清单

范围：源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文路径省略这两个前缀；`SEC/` = `components/dashboard/sections/`）。

- `SEC/files-section.tsx`（页面入口）
- `SEC/files/**`（7 个组件模块）
- 源测试 `SEC/files-section.test.tsx`、`SEC/files/file-views.test.tsx`

全部已转写，没有 `未转写` 项。请求全部经已转写的 `lib/human-files-api.ts`（内部走 `atFetch` / XHR），页面目录内没有裸 `fetch(`，也没有改动 hooks / lib / core / ui 封装。

## 文件拆分对照

| 源文件 | 目标文件 | 说明 |
| --- | --- | --- |
| SEC/files-section.tsx | SEC/files-section.vue | 页面主体（单根 `<div>`） |
| 同上（文件内私有函数/常量） | SEC/files-section.ts | `ROOT_LABEL`、`readStorage`、`writeStorage`、`humanNameFromSession`、`statusOf`、`entryToTarget`、`FilesSectionProps` |
| 同上（`detailNode()` 渲染函数） | SEC/files-section-detail.vue | 右栏与浮层共用的 `<aside aria-label="文件详情">` |
| SEC/files/file-views.tsx | SEC/files/file-views.ts、file-views-list-view.vue、file-views-tree-view.vue、file-views-grid-view.vue、file-views-thumb.vue、file-views-file-glyph.vue、file-views-actions-menu.vue | `.ts` 放 `IMAGE_EXT` / `ARCHIVE_EXT` / `isImageName` / `EntryActions` |
| SEC/files/file-detail.tsx | SEC/files/file-detail.vue、file-detail-placeholder.vue、file-detail-preview-dialog.vue |  |
| SEC/files/files-dialogs.tsx | SEC/files/files-dialogs.ts、files-dialogs-shell.vue、files-dialogs-error-line.vue、files-dialogs-new-folder.vue、files-dialogs-rename.vue、files-dialogs-move.vue、files-dialogs-delete-confirm.vue、files-dialogs-quota.vue、files-dialogs-text-editor.vue | `.ts` 放 `FileOpTarget` / `editableReason` / `displayTargetDir` |
| SEC/files/file-search-results.tsx | SEC/files/file-search-results.ts、file-search-results.vue、file-search-results-row.vue、file-search-results-row-actions.vue |  |
| SEC/files/trash-dialog.tsx | SEC/files/trash-dialog.vue |  |
| SEC/files/upload-panel.tsx | SEC/files/upload-panel.vue |  |
| SEC/files/file-drop-target.tsx | SEC/files/file-drop-target.vue |  |
| SEC/files-section.test.tsx | SEC/files-section.test.ts | 源 25 条全部迁移 + 新增 10 条 |
| SEC/files/file-views.test.tsx | SEC/files/file-views.test.ts | 源 5 个用例块（展开 12 例）全部迁移 + 新增 8 条 |

## 通用约定（下表不再逐行重复）

- 文案、Tailwind 类名、`aria-*` / `role` / `data-testid` 逐字与源一致。`@lucide/vue` 图标不自动带 `aria-hidden`，装饰性图标都显式补了 `aria-hidden="true"`。
- 回调：不需要等待结果的改成事件（`@close`、`@download`、`@retry`、`@cancel`、`@dismiss`、`@drop`、`@activate`、`@load-more`、`@row-click`…）；**弹窗要 `await` 结果来决定关窗 / 显示错误的保留为函数 prop**：`onCreate`、`onSubmit`、`onConfirm`、`onSave`、`onRestore`、`onPurge`。`open` + `onOpenChange` → `v-model:open`。
- React `useEffect` 依赖数组 → `watch`；换人重置用 `flush: 'sync'`（保证同一轮内 query key 与目录状态一起切换，等同原版同一次渲染）。「选择裁剪」与「条目消失提示」两个 effect 合成一个 watcher，触发条件与结果不变。
- `useQuery` / `useInfiniteQuery` 的 key、`enabled`、`staleTime`、`gcTime`、`retry: false`、`refetchOnWindowFocus`、`refetchOnReconnect`、`placeholderData: keepPreviousData` 与源一致。
- 级别：`userLevel >= 3` = 管理员（`canAdmin`）。页面内**只有**人员选择器、配额弹窗、回收站彻底删除 / 覆盖恢复按 `canAdmin` 区分；上传 / 新建 / 重命名 / 移动 / 删除按钮**不按级别禁用**（原版如此，靠服务端拒绝）。

## 对照表

### 页面入口

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| SEC/files-section.tsx | SEC/files-section.vue | **定位文件区**：传了 `initialHuman` → 直接用；管理员 → 等 `useHumans()` 返回后，当前名不在列表里才改选：先按 Matrix userId 匹配，再按会话用户名（`@x:server` 取 localpart，`a@b` 取 `a`），都没有取第一个；非管理员 → 会话用户名 | 已转写 |  |
| 同上 | 同上 | **人员区**：管理员显示「人员」下拉（`aria-label="选择人员"`），选择后切到该人文件区并回根目录；非管理员显示「当前用户：<名 \| 未识别>」+「只读提示」徽标，没有下拉 | 已转写 |  |
| 同上 | 同上 | **换人重置**：目录、焦点、选择、锚点、上传目标、树展开与分支缓存、搜索全部归零 | 已转写 | `flush: 'sync'` |
| 同上 | 同上 | **配额条**：有数据 → 按钮（`aria-label="编辑配额"`）显示「已用 / 上限」+ 进度条，点击开配额弹窗；无数据 → 「配额加载中…」/「配额不可用」 | 已转写 |  |
| 同上 | 同上 | **上传文件**按钮 → 触发隐藏 `<input type="file" multiple data-testid="files-upload-input">`；选中后每个文件入队，目标目录 = 树视图选中的目录，否则当前目录；入队后清空 input 值、展开上传队列 | 已转写 | 同名文件不提示，直接覆盖（原版如此） |
| 同上 | 同上 | **新建文件夹**按钮 → 弹窗；确认后先乐观插入目录行，再 `makeDirectory`；失败回滚 + toast「新建文件夹失败」+ 弹窗内显示错误 | 已转写 |  |
| 同上 | 同上 | **多选**按钮（`aria-pressed`）：进入 / 退出多选；退出时清空选择与锚点 | 已转写 |  |
| 同上 | 同上 | **回收站**按钮：`aria-label="回收站（N）"`（N=0 时无括号），N>0 显示数字徽标；点击开回收站弹窗 | 已转写 |  |
| 同上 | 同上 | **刷新**按钮：搜索态只重取搜索；否则重取当前目录（或递归列表）+ 配额；加载 / 重取在途时禁用并转圈；旧列表留屏不换骨架 | 已转写 |  |
| 同上 | 同上 | **面包屑**：根「我的文件」+ 各级目录名，点击进入该级；树视图选了目录时显示徽标「上传/新建目标：<dir>/」 | 已转写 |  |
| 同上 | 同上 | **进入目录**（面包屑 / 双击 / Enter / 详情卡「打开文件夹」）：关闭「全部文件」、清焦点 / 选择 / 上传目标 / 树缓存 | 已转写 |  |
| 同上 | 同上 | **全局搜索**：输入框 `aria-label="搜索全部文件"`；<2 字符只显示「输入至少 2 个字符」不发请求；≥2 字符去抖 250ms 后 `listRecursive(limit 1000)` 并在客户端过滤排序；面包屑位置换成「搜索结果 · N 项」；有内容时出「清除搜索」按钮；输入框内 Esc 清空搜索且不冒泡 | 已转写 |  |
| 同上 | 同上 | 搜索接口 404 / 403 / 501 → 提示条「全局搜索不可用（当前目录内容不受影响）」，目录列表照常；其他错误 → 结果区「搜索失败：…」 | 已转写 |  |
| 同上 | 同上 | 搜索结果：点目录 → 进入并清空搜索；点文件 → 设焦点开详情，结果保留；有 `nextKey` → 「结果基于前 N 项」+「加载更多」带 cursor 续拉；换词时旧结果留屏 | 已转写 |  |
| 同上 | 同上 | **视图切换**（`role="group" aria-label="文件视图"`，列表 / 树 / 网格，`aria-pressed`）：切换清上传目标；切到树时关闭「全部文件」；视图写入 localStorage，刷新后恢复 | 已转写 | 搜索态不显示这一组 |
| 同上 | 同上 | **排序**：下拉 `aria-label="排序键"`（名称 / 大小 / 类型 / 修改时间）；方向按钮 `aria-label` = 升序 / 降序，文字 ↑ / ↓；列表表头点击同键翻转方向；排序写入 localStorage | 已转写 |  |
| 同上 | 同上 | **全部文件**按钮（仅列表 / 网格视图，`aria-pressed`）：切到递归平铺；有下一页显示「加载更多」；翻页失败显示「加载更多失败：…」+「重试」（`aria-label="重试加载更多"`，沿用原 cursor），已加载页保留 | 已转写 |  |
| 同上 | 同上 | **后台更新条**（`data-testid="files-updating-bar"`）：已有数据且在重取时显示「正在后台更新…」 | 已转写 |  |
| 同上 | 同上 | **列表区状态**：首屏 403 / 404 →「无权限或不存在（该文件区不可见）」；其他首屏错误 → 错误文案 +「重试」；加载中 → 5 条骨架；空 →「此目录还是空的」/「文件区还没有文件」+「上传一个文件」；有旧数据但重取失败 →「更新失败：…（屏上是上次结果）」+「重试」 | 已转写 | 空态没有包在拖拽区里（原版如此，空目录不能拖入） |
| 同上 | 同上 | **行点击**：无修饰键且未进多选 → 只设焦点、开详情；Ctrl / Cmd 点击 → 自动进多选并切换该行；Shift 点击 → 从锚点（或上一个焦点）到该行范围选择；多选模式下点击 = 切换 | 已转写 |  |
| 同上 | 同上 | **勾选框**：进入多选并切换该行；Shift + 勾选 = 从锚点范围追加；表头「全选」= 全选 / 全不选（半选态显示 indeterminate） | 已转写 |  |
| 同上 | 同上 | **批量条**（多选且选中 >0）：「已选 N 项 · 大小」；「下载」逐个下载文件，目录跳过并提示「目录不支持下载，已跳过 N 个」，有失败提示「下载完成，失败 N 项」；「删除」开批量删除确认；「取消选择」清焦点 / 选择并退出多选 | 已转写 |  |
| 同上 | 同上 | **空白点击**（页面空白处）清焦点 / 选择 / 锚点 / 上传目标并退出多选 | 已转写 |  |
| 同上 | 同上 | **Esc**（document 级）：任一弹窗打开时不处理；搜索框有内容 → 先清空搜索；否则与空白点击相同（清焦点 / 选择 / 上传目标并退出多选） | 已转写 |  |
| 同上 | 同上 | **树视图**：点箭头 / 双击目录 / 空格（焦点在目录）展开收起，首次展开 `listDirectory` 懒加载，失败在树顶显示错误；点目录行 = 设为上传 / 新建目标；方向键上下移动焦点、右展开、左收起、Enter 文件 = 行点击、空格文件 = 切换选择 | 已转写 | `treeErrors` 删除键改用 `Object.fromEntries(...filter)`（lint 规则），结果相同 |
| 同上 | 同上 | **选择裁剪**：换视图 / 折叠 / 刷新后，不可见的选中项静默摘除；刷新后条目消失且曾被选中 → toast「N 个已选项已不存在，已从选择中移除」；焦点项消失 → 关详情；搜索态不触发 | 已转写 | 两个 effect 合成一个 watcher |
| 同上 | 同上 | **页面回到可见**：隐藏时不处理；回到可见时，距上次自动刷新 ≥ 5s 且当前视图的数据距上次成功 > 60s → 后台重取（搜索态只取搜索；否则取目录或递归列表 + 配额） | 已转写 | 未在浏览器里单独验证，逻辑逐行对应 |
| 同上 | 同上 | **布局**：ResizeObserver 量容器 / 列表宽度；宽屏右栏（未选中时占位 `data-testid="files-detail-rail"`）；中等宽度抽屉、窄屏底部弹层（`role="dialog" aria-modal aria-label="文件详情"`），点遮罩 / X / Esc 关闭；窄列表时行操作收成「更多操作」菜单并隐藏大小 / 时间列 | 已转写 |  |
| 同上 | 同上 | **下载**（行按钮 / 详情卡 / 菜单 / 搜索行）：`download(human, path, { size })` → `saveBlob`；失败 toast「下载失败」 | 已转写 | 请求序列见传输路径表 |
| 同上 | 同上 | **上传队列调度**：按 `startableIds` 取可启动项并发执行；成功后把文件行直接写进所在目录缓存；全部结束且至少一项成功 → 失效相关 query 一次 | 已转写 |  |
| 同上 | 同上 | **取消上传**：等待中的项直接移除；进行中的项 abort 并标「已取消」 | 已转写 | 直传回落路径下文案会被 abort 异常覆盖，见「保留的原版行为」 |
| 同上 | 同上 | **重试上传**：失败项回到等待并重新调度 | 已转写 |  |
| 同上 | 同上 | **重命名 / 移动**：先 `listDirectory(目标父目录)` 查同名，存在 → 409「目标路径已存在」；乐观改列表；文件 = 读 → 写 → 删 → 清回收站；目录 = 递归列出文件逐个搬（空目录只建 `.keep`）；成功后焦点跟到新路径；失败回滚 + toast「重命名失败」/「移动失败」+ 弹窗内错误 | 已转写 |  |
| 同上 | 同上 | **单个删除**：先乐观摘行；`deleteFile` 失败 → 回滚 + toast「删除失败」+ 弹窗内错误；成功后按确认框勾选状态走两条分支（见「保留的原版行为」第 1 条） | 已转写 |  |
| 同上 | 同上 | **撤销**：未勾选删除后 toast「已移入回收站 / <文件名>」8s，带「撤销」按钮 → `restoreTrash(…, false)`；失败 toast「撤销失败」 | 已转写 | 按钮由 `core/toast` 渲染成 antd Button；自动加空格已在 `core/toast` 关闭，显示为「撤销」 |
| 同上 | 同上 | **批量删除**：只删文件（逐个 `deleteFile`，不清回收站）；目录跳过并提示「目录不支持批量删除，已跳过 N 个」；结束 toast「删除完成：成功 N 项[，失败 M 项（首个错误）]」；清选择 / 焦点 | 已转写 |  |
| 同上 | 同上 | **拖拽落下**：超限时 toast「已按 200 文件 / 200 MB 上限截断」；文件按相对路径入队到目标目录 | 已转写 |  |
| 同上 | 同上 | **配额保存**：乐观改配额条 → `setQuota`；失败回滚并在弹窗内显示错误 | 已转写 |  |
| 同上 | 同上 | **回收站恢复 / 彻底删除**：`restoreTrash(id, overwrite)` / `purgeTrash(id)`，成功后失效相关 query | 已转写 |  |
| 同上（`detailNode`） | SEC/files-section-detail.vue | 右栏 / 浮层共用的详情容器，事件原样转发 | 已转写 | 拆成组件是因为模板里不能复用渲染函数 |

### 视图组件

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| SEC/files/file-views.tsx（ListView） | SEC/files/file-views-list-view.vue | 表头 `data-testid="files-list-header"`：全选框（多选时）、名称 / 大小 / 类型 / 修改时间排序按钮（`aria-label="按…排序"`，当前键显示箭头）、「操作」；行：单击 = `rowClick`，双击目录 = 进入，Enter：目录进入 / 文件行点击；焦点行 `aria-current`；宽屏：独立「详情 <名>」「下载 <名>」（目录无下载）+ 更多菜单；窄屏：只有更多菜单，并在名称下出「大小 · 时间」副行；按钮点击不冒泡到行 | 已转写 |  |
| 同上（TreeView） | SEC/files/file-views-tree-view.vue | 表头 `data-testid="files-tree-header"`；`role="tree"` / `treeitem`（`aria-selected`、`aria-expanded`）；目录行箭头按钮 `aria-label` = 展开 / 收起 <名>，只触发展开不触发行点击；按深度缩进 16px；错误行 `role="alert"` | 已转写 |  |
| 同上（GridView） | SEC/files/file-views-grid-view.vue | 卡片：单击 = `rowClick`，双击目录 = 进入；多选时卡片左上角出勾选框；图片文件显示缩略图，其余显示类型图标 | 已转写 |  |
| 同上（Thumb） | SEC/files/file-views-thumb.vue | 图片缩略图：进入视口（IntersectionObserver）后才 `download(…, { size })` 并转 blob URL；失败回落图标；卸载 / 依赖变化时取消并 `revokeObjectURL` | 已转写 | `onMounted` + `watch(flush: 'post')` 对应原 `useEffect` |
| 同上（FileGlyph） | SEC/files/file-views-file-glyph.vue | 按类型（目录 / 图片 / 压缩包 / 文本 / 其他）显示图标 | 已转写 |  |
| 同上（ActionsMenu） | SEC/files/file-views-actions-menu.vue | 触发器 `aria-label="更多操作 <名>"`；菜单项：详情、下载（仅文件）、重命名、移动、编辑（仅可在线编辑的文本文件）、删除（目录禁用并显示「暂不支持删除文件夹」） | 已转写 |  |
| SEC/files/file-search-results.tsx | SEC/files/file-search-results.vue、-row.vue、-row-actions.vue | `data-testid="files-search-results"`；「搜索中…」/「搜索失败：…」/「没有匹配的文件或文件夹」；结果行显示名称（目录带 ›）+ 父目录（根显示「根目录」），点击 / Enter 激活；超过上限显示「仅显示前 200 条，继续输入缩小范围」；有更多 →「结果基于前 N 项」+「加载更多」；行菜单：目录 = 进入 / 详情，文件 = 详情 / 下载 / 删除 | 已转写 |  |

### 详情与预览

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| SEC/files/file-detail.tsx（FileDetailCard） | SEC/files/file-detail.vue | `data-testid="file-detail-card"`；名称、路径、类型、大小（目录显示「N 项（已加载）」）、修改时间、ETag（脱敏，仅文件）；非管理员显示「只读提示 无权限的写操作会由服务端拒绝。」；按钮：目录 →「打开文件夹」；文件 →「下载」「预览」（非图片且非可编辑文本时禁用）；「重命名」「移动」；可在线编辑的文件 →「在线编辑」；「删除」（目录禁用，文字「暂不支持删除文件夹」）；右上角「关闭详情」 | 已转写 | 「只读提示」段落用 `<!-- prettier-ignore -->` 保持徽标与文字之间无空白 |
| 同上（DetailPlaceholder） | SEC/files/file-detail-placeholder.vue | 加载中 →「加载中…」；空目录 →「此目录为空 / 使用上方工具条上传文件或新建文件夹」；否则「选择一个文件查看详情 / 单击行设为焦点，Ctrl/Shift 或「多选」进入批量选择」 | 已转写 |  |
| 同上（PreviewDialog） | SEC/files/file-detail-preview-dialog.vue | 图片 → `download` 后用 blob URL 显示；文本扩展名且 ≤ 1 MiB → `readText` 显示在 `<pre>`；其他 →「该类型不支持内联预览，请下载查看。」；加载中「加载中…」；失败显示错误文案（兜底「预览失败」）；关闭 / 切换时取消并释放 blob URL | 已转写 | `<pre>` 用 `<!-- prettier-ignore -->` 防止格式化插入空白 |

### 弹窗

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| SEC/files/files-dialogs.tsx（NewFolderDialog） | SEC/files/files-dialogs-new-folder.vue | 输入框 `#hf-new-folder`；显示目标目录；名称含 `/` 或 `\` →「名称不能包含 / 或 \」；保留名 →「该名称为系统保留名」；Enter 或「创建」提交；提交中禁用；`onCreate` 抛错 → 错误留在弹窗内不关窗；成功关窗；打开时清空 | 已转写 |  |
| 同上（RenameDialog） | SEC/files/files-dialogs-rename.vue | 输入框 `#hf-rename` 预填原名；名称未变 →「名称未变化」；非法 →「名称非法（不能包含 / 或 \，不能是保留名）」；Enter 或「保存」提交；抛错留在弹窗 | 已转写 |  |
| 同上（MoveDialog） | SEC/files/files-dialogs-move.vue | 输入框 `#hf-move` 预填当前目录，带已知目录候选；移到自身 / 子目录 →「不能移动到自身或自身的子目录」；同目录 →「目标与当前位置相同」；`../` 或绝对路径 →「路径非法（禁止 ../ 与绝对路径）」；Enter 或「移动」提交 | 已转写 |  |
| 同上（DeleteConfirmDialog） | SEC/files/files-dialogs-delete-confirm.vue | 标题：单个「删除文件」/ 批量「删除 N 项」；勾选框「移入回收站（可恢复）」默认勾选；取消勾选显示「将立即彻底删除，不可恢复。」；批量时勾选框禁用并显示「批量删除统一移入回收站；目录会被跳过并提示。」；确认调用 `onConfirm(count > 1 ? true : 勾选状态)`；抛错留在弹窗 | 已转写 | 勾选语义与实际行为相反，见「保留的原版行为」第 1 条 |
| 同上（QuotaDialog） | SEC/files/files-dialogs-quota.vue | 输入框 `#hf-quota` + 单位 MB / GB（十进制）；留空 = 不限，0 = 零额度；负数 / 非数字 →「请输入 ≥0 的数值，留空表示不限」；下方显示精确字节数或「不限」；非管理员：说明文字换成「仅管理员可修改」，输入、单位、保存全部禁用 | 已转写 |  |
| 同上（TextEditorDialog） | SEC/files/files-dialogs-text-editor.vue | 打开即 `readText` 载入并记下 ETag；「保存」= `writeFile(…, { ifMatch: etag })`；412 → 显示「文件已被他人修改（412）。」+「重新加载」「覆盖保存」（不带 If-Match 再写）；保存成功发 `saved` 并关窗；有未保存修改时关窗先 `window.confirm('有未保存的修改，确定关闭？')` | 已转写 | 关窗判断把原版嵌套 `if` 合成一个条件（lint 规则），逻辑相同；`window.confirm` 处有一条行级 `oxlint-disable-next-line no-alert` |
| 同上（Shell / ErrorLine） | SEC/files/files-dialogs-shell.vue、files-dialogs-error-line.vue | 弹窗外壳（标题 / 描述 / 底部按钮槽）；错误行 `role="alert"` | 已转写 |  |
| SEC/files/trash-dialog.tsx | SEC/files/trash-dialog.vue | 标题「回收站」，描述「共 N 项 · 恢复后回到原路径」（非管理员追加「· 彻底删除仅管理员可用」）；搜索框（`aria-label="搜索回收站"`，按路径 / 删除者过滤）；排序（`aria-label="回收站排序"`）（删除时间 / 大小 / 名称）；「刷新」；条目 >1 时「全部恢复」→ 二次确认「确认恢复全部 N 项？同名冲突会逐条失败。」→ 逐条恢复，结束显示「恢复完成：成功 N 项[，失败 M 项]」；每行：路径、大小、删除时间、「删除者 <caller>」、角色徽标；「恢复」（`aria-label="恢复 <路径>"`）；409 → 冲突条「<路径>：目标路径已存在」：管理员「取消 / 覆盖恢复」（`overwrite=1`），非管理员只有「知道了」；「彻底删除」（`aria-label="彻底删除 <路径>"`）：非管理员禁用且 `title="仅管理员"`，管理员点击后行内二次确认「取消 / 彻底删除」；加载失败 → 错误 +「重试」；空 →「回收站是空的」/「没有匹配的回收站条目」 | 已转写 |  |
| SEC/files/upload-panel.tsx | SEC/files/upload-panel.vue | `data-testid="upload-queue"`；标题「上传队列 完成数/总数」，有失败追加「失败 N」；总进度条 `aria-label="上传总进度"`；每项：状态点（`aria-label` = 成功 / 失败 / 上传中 / 等待）、名称、大小、失败原因；失败项「重试」；未成功项「取消」（`aria-label="取消 <名>"`）；「收起」（`aria-label="收起上传队列"`）隐藏面板，下次入队重新显示 | 已转写 |  |
| SEC/files/file-drop-target.tsx | SEC/files/file-drop-target.vue | 只对带文件的拖拽响应；拖入显示遮罩「松开以上传到当前目录」/「到 <dir>/」；drop 时先同步快照 `DataTransfer`，再异步收集（目录经 `webkitGetAsEntry` 递归，否则用 `dt.files` 平铺），上限 200 文件 / 200 MB；拖出容器外才取消高亮 | 已转写 |  |

## 传输路径分支表

路径编码（`lib/human-files-api.ts`，非本任务文件）：人名与路径的**每一段**单独 `encodeURIComponent`，`/` 保留为分隔符。例：`多 级#1 50%+a&b/中文 报告#2 100%+x&y=z.txt` → `%E5%A4%9A%20%E7%BA%A7%231%2050%25%2Ba%26b/%E4%B8%AD%E6%96%87%20%E6%8A%A5%E5%91%8A%232%20100%25%2Bx%26y%3Dz.txt`。下表 `F` = `/api/agentteams/humans/<人名>/files/<编码后路径>`，`T` = `/api/agentteams/humans/<人名>/trash`。

### 上传（按钮选择 / 拖拽，页面每个文件各走一遍）

| 条件 | 请求序列 |
| --- | --- |
| 目标路径有父目录（任何非根目录上传，每个文件都会发一次） | 先 `PUT F(父目录/.keep)`（空 body，`Content-Type: application/octet-stream`），失败忽略；再走下面的分支 |
| 预签名返回 2xx 且带 `url`，`method` 不是 `POST` | `POST F/?presign=1` → XHR `PUT <ticket.url>`（body = 文件，不带 Content-Type，有进度事件）→ `POST F/commit/` |
| 预签名返回 2xx 且带 `url`，`method` 为 `POST` | `POST F/?presign=1` → XHR `POST <ticket.url>`（FormData：`ticket.fields` 各字段 + `file`）→ `POST F/commit/` |
| 票据带 `maxBytes` 且文件更大 | `POST F/?presign=1` 后直接失败（413 `max_bytes`），不发对象请求 |
| 预签名返回 404 / 405 / 501 / 502 / 503，或网络错误，或 2xx 但没有 `url` | `POST F/?presign=1` → `PUT F`（body = 文件，`Content-Type: application/octet-stream`，不带 If-Match = 覆盖；经 `atFetch`，没有进度事件） |
| 预签名返回其他状态（如 401 / 403 / 500） | `POST F/?presign=1` 后失败，队列项显示该错误，不回落直传 |
| 取消 | abort 当前请求（预签名、对象上传、commit 或直传任一步） |

### 下载（行 / 详情卡 / 菜单 / 批量 / 搜索行；缩略图与图片预览同一函数）

| 条件 | 请求序列 |
| --- | --- |
| 文件大小 ≥ 8 MiB 且内存里没有该文件的缓存 | `GET F?presign=1` → 成功且带 `url`：`GET <ticket.url>`，成功即返回；任何一步失败 → 落到下一行的直下 |
| 其余情况（小文件、未知大小、已有缓存、预签名失败） | `GET F`（`cache: 'no-store'`；有缓存时带 `If-None-Match: <etag>`）→ 200：读完整 body 并按 ETag 缓存；304：复用缓存；206：按分片处理 |
| 直下的请求或读 body 中途断流（非用户取消） | 带 `Range` 续传重试（lib 内最多 3 次） |
| 结果 | `URL.createObjectURL(blob)` + `<a download="<文件名>">` 点击保存 |

### 其他写操作

| 操作 / 条件 | 请求序列 |
| --- | --- |
| 新建文件夹 | `PUT F(<dir>/.keep)`（空 body） |
| 重命名 / 移动 · 文件 | `GET F(目标父目录)`（根目录为 `…/files/`，子目录带 `?list=1`）查同名 → `GET F(旧)`（不传 size，所以不走预签名）→ `PUT F(新)`（body = 整个 blob）→ `DELETE F(旧)` → `DELETE T/<trashId>/` |
| 重命名 / 移动 · 目录 | 查同名 → 逐层 `GET …?list=1` 收集文件（最多 200 个目录）→ 没有文件：`PUT F(新/.keep)`；有文件：每个文件 `GET` → `PUT` → `DELETE` → `DELETE T/<trashId>/` |
| 删除 · 确认框保持勾选（默认） | `DELETE F` → `DELETE T/<trashId>/` |
| 删除 · 取消勾选 | `DELETE F`；之后点「撤销」→ `POST T/<trashId>/restore/` |
| 批量删除 | 每个文件 `DELETE F`（不清回收站） |
| 在线编辑 · 载入 | `GET F`（记下 ETag） |
| 在线编辑 · 保存 | `PUT F`（`If-Match: <etag>`）；412 → 用户点「覆盖保存」→ `PUT F`（不带 If-Match） |
| 回收站 · 恢复 | `POST T/<id>/restore/`；409 → 管理员点「覆盖恢复」→ `POST T/<id>/restore/?overwrite=1` |
| 回收站 · 彻底删除 | `DELETE T/<id>/` |
| 配额保存 | `PUT /api/agentteams/humans/<人名>/quota`（JSON） |

### 读

| 场景               | 请求                                              |
| ------------------ | ------------------------------------------------- |
| 根目录 / 子目录    | `GET …/files/`、`GET F(<dir>)?list=1`             |
| 「全部文件」/ 搜索 | `GET …/files?recursive=1[&cursor=…][&limit=1000]` |
| 回收站 / 配额      | `GET …/trash`、`GET …/quota`                      |

## 保留的原版行为（未修，照原样转写）

1. **删除确认框勾选语义与实际相反**（源 `files-dialogs.tsx` 第 372 行 `await onConfirm(count > 1 ? true : soft)`，页面把这个参数当作 `purge`）：默认勾选「移入回收站（可恢复）」→ 删除后**立即清出回收站**，无法恢复；取消勾选（界面提示「将立即彻底删除，不可恢复。」）→ 文件**留在回收站**并弹出带「撤销」的提示。非管理员走默认路径时，清回收站被服务端拒绝（403）→ toast「彻底删除失败 / 无权限」，文件实际留在回收站。
2. 批量删除确认框传 `true`，但页面的批量删除不读这个参数，始终只进回收站。
3. 上传 / 新建 / 重命名 / 移动 / 删除按钮不按级别禁用，只读账号靠服务端拒绝后的错误提示。
4. 向子目录上传时，每个文件都会先写一次该目录的 `.keep`。
5. 重命名 / 移动把整个文件读进内存再写回（没有服务端 move）；目录是逐文件搬，中途失败不回滚已搬的文件。
6. 删除目录接口可能返回多个回收站条目，客户端只读第一个 `trashId`（页面本身不提供目录删除入口，只在目录重命名 / 移动时逐文件删除）。
7. 直传回落路径没有进度事件（`writeFile` 经 `atFetch`）。
8. 取消进行中的上传：页面先标「已取消」，随后被中止的请求抛出的异常又把原因覆盖掉。直传回落路径下最终显示的是浏览器的 abort 文案（实测为「signal is aborted without reason」）；预签名 XHR 路径下 lib 抛的就是「已取消」。
9. 同名文件再次上传不提示，直接覆盖。
10. 空目录的空态不在拖拽区内，空目录不能靠拖拽上传。
11. 下载结果按 ETag 整份缓存在内存里（lib 行为）。

## 与源实现的偏差汇总

| 项 | 偏差 | 原因 |
| --- | --- | --- |
| 弹窗回调 | 需要等待结果的回调保留为函数 prop，其余改事件 | 弹窗要按 Promise 结果决定关窗 / 显示错误 |
| `files-section.ts` / `files-section-detail.vue` | 页面内私有函数和 `detailNode` 拆到独立文件 | 单文件组件不能导出函数 / 复用渲染函数 |
| `file-views.ts` 导出 `IMAGE_EXT` / `ARCHIVE_EXT` | 原为模块私有 | 拆成多个 `.vue` 后需要共享 |
| 「撤销」按钮文字 | 已处理：显示为「撤销」 | `core/toast` 用 antd Button 渲染 action，已对 action 按钮关闭中文自动空格 |
| `toggleExpand` / `requestClose` 写法 | `Object.fromEntries(...filter)` 代替 `delete`；嵌套 `if` 合并 | oxlint 规则，行为不变 |
| 行级抑制 | `oxlint-disable-next-line no-alert` ×1；`<!-- prettier-ignore -->` ×2 | 原版即 `window.confirm`；保持文本节点无多余空白 |
| 测试写法 | 下拉菜单用点击打开；弹窗内按钮在弹窗范围内查找；撤销提示通过 `notification.open` 断言；部分 `find` 外包 `expect(...).toBeTruthy()` | 测试库与封装差异、lint 规则 |

## 测试对照

- `SEC/files-section.test.ts`（35 条）：源 25 条逐条迁移（布局与焦点 6、全局搜索 6、操作 6、刷新与远端变化 7）；新增 10 条：
  - 传输闭环：上传 → 列表出现 → 下载字节逐一相等；特殊文件名（中文 / 空格 / `#` / `%` / `+` / `&`）+ 多级目录路径原样传给 API、URL 逐段编码；上传失败 → 重试成功。
  - 账号与权限：只读账号（无选择器、按会话用户定位、只读提示）；非管理员配额弹窗只读；非管理员回收站可恢复、彻底删除禁用；服务端 403 时上传项失败；管理员出现人员选择器并默认定位。
  - 删除语义（记录原版行为）：默认勾选 → 删除后立即 `purgeTrash`；取消勾选 → 只 `deleteFile` + 撤销提示。
- `SEC/files/file-views.test.ts`（20 例）：源 5 个用例块全部迁移（两个 `it.each` 共 9 例 + 2 条 + 顶层 1 条「目录不提供删除」= 12 例）；新增 8 条：列表视图交互 5、更多操作菜单 2、树视图交互 1。
- 没有单独为各弹窗、回收站弹窗、搜索结果、上传面板、拖拽区写组件级测试（源也没有），它们经页面测试与浏览器验证覆盖。

## 模拟服务接口核对（端口 18832，curl）

三个账号登录后逐个调用，实际返回如下（`H` = `/api/agentteams/humans`）。页面 / lib 读取的字段都在返回里。

| 接口 | 实际返回 | 页面读取 |
| --- | --- | --- |
| `GET H/`（admin） | 200，数组，元素含 `name`、`displayName`、`matrixUserID`… | 人员下拉与默认定位 |
| `GET H/alice/files/` | 200 `{ path, entries: [{ name, type, size, etag?, updatedAt? }] }` | 目录列表 |
| `GET H/alice/files/docs/?list=1` | 200，同上形状（含一条 `.keep`） | 子目录 / 树懒加载 / 同名检查 |
| `GET H/alice/files?recursive=1&limit=2` | 200 `{ entries: [{ path, size, etag, updatedAt }], nextKey }` | 「全部文件」/ 搜索及翻页 |
| `GET H/alice/trash` | 200 `{ entries: [{ id, path, size, deletedAt, caller?, role? }] }` | 回收站 |
| `GET H/alice/quota` | 200 `{ usedBytes, quotaBytes }` | 配额条 |
| `POST H/admin/files/x.txt/?presign=1`、`GET …?presign=1`、`POST …/commit/` | 404 `presign is not supported` / `no pending upload` | 触发回落直传 / 直下 |
| `PUT H/admin/files/<编码路径>`（含 `.keep`） | 200 `{ path, size, etag }`（`.keep` 为空 body） | 上传 / 写回 |
| `GET H/admin/files/<编码路径>` | 200，`etag`、`content-length`、`accept-ranges: bytes`、`content-disposition` 带 `filename*`；字节 sha256 与上传一致 | 下载 |
| 同上带 `If-None-Match` / `Range: bytes=5-` | 304 / 206 `content-range: bytes 5-27/28` | 缓存复用 / 续传 |
| `PUT` 带错误 `If-Match` / 正确 `If-Match` | 412 `precondition_failed` / 200 | 在线编辑冲突 |
| `DELETE H/admin/files/<文件>` | 200 `{ trashId }` | 删除 |
| `DELETE H/admin/files/<目录>/` | 200 `{ trashId, trashIds: [...] }` | 客户端只读 `trashId` |
| `POST H/admin/trash/<id>/restore/` | 200 `{ path, size, etag }`；已不存在的 id → 404；同名 → 409 `conflict`；`?overwrite=1` → 200 | 恢复 / 冲突条 |
| `DELETE H/alice/trash/<id>/`（admin） | 204 | 彻底删除 |
| `PUT H/admin/quota` `{ quotaBytes: 2000000 \| null }` | 204，随后 GET 返回新值 | 配额保存 |
| operator：`GET H/alice/files/` | 403 `forbidden` | 「无权限或不存在」占位 |
| operator：自己文件区 PUT / DELETE | 200 | — |
| operator：`DELETE H/operator/trash/<id>/` | 403 `admin only` | 「彻底删除失败」提示 |
| operator：`PUT H/operator/quota` | 403 | 页面里保存按钮已禁用，走不到 |
| viewer：自己文件区 `GET` / `PUT` / `GET quota` | 都是 200 | 页面对 viewer 不可达（外壳按级别拦截） |

不一致或受限：

1. 模拟服务在目录列表和递归列表里**返回 `.keep` 占位对象**，页面会把它显示成一行（新建的目录里、搜索结果里都能看到）。源 lib 注释写的是「列表隐藏该标记对象」，但源客户端和源 BFF 都没有过滤代码，真实控制器是否过滤未验证。
2. 模拟服务没有实现预签名（`?presign=1`、`/commit` 返回 404），预签名上传 / 下载分支在浏览器里走不到，只验证了回落路径。
3. 目录 DELETE 返回 `{ trashId, trashIds: [...] }`，客户端只读 `trashId`（见「保留的原版行为」第 6 条）。
4. 级别 1 的 viewer 在接口层可以写自己的文件区（PUT 返回 200）。页面不按级别禁用写按钮，只读靠外壳把 viewer 挡在文件页之外；真实后端是否拒绝未验证。

## 浏览器验证记录

环境：模拟服务 18832 + `vite --mode agentteams --port 6032`，Playwright（chromium headless shell）走真实界面操作；脚本在 `/tmp/c2-pw/`，不入库。

### 已验证

| 步骤 | 结果 |
| --- | --- |
| admin 上传普通文件 `normal.txt` | 列表出现；下载 sha256 一致 `360e9c04c167059171de3a9789bad068ad678ed90cfa85f1f5677961905062c9` |
| 一次选择两个文件上传：特殊名 `中文 报告#2 100%+x&y=z.txt` + 5 MiB 二进制 `big-5mb.bin` | 列表出现；下载 sha256 一致：`6b70cf6d23b3121803a9eb42f3c096c8850777c188d5994d88d1622e35f012fd`、`600ce885d5d50da69f7c0d4ed7567feb06df5fd8e6efced701b33e93bc46c1b9`；下载文件名正确 |
| 上传请求序列 | 每个文件 `POST <F>/?presign=1`（404）→ `PUT <F>`；线上路径为逐段编码形式 |
| 新建文件夹 `多 级#1 50%+a&b` → 进入 → 在其中上传特殊名文件 | 出现；下载 sha256 一致（`6b70cf6d…`）；上传前又发了一次 `.keep` |
| 重命名 `normal.txt` → `重命名 后#1.txt` | 请求 PUT 新 → DELETE 旧 → DELETE 回收站条目；下载 sha256 一致（`360e9c04…`） |
| 移动 `big-5mb.bin` 到该文件夹 | 下载 sha256 一致（`600ce885…`） |
| 删除（默认勾选） | `DELETE` + 清回收站，回收站里没有该文件 |
| 删除（取消勾选）→ 点「撤销」 | `POST …/restore/`，文件回到列表 |
| 回收站弹窗恢复 | 文件回到列表，下载 sha256 一致（`6b70cf6d…`） |
| 刷新页面后重新进入 | 重命名后的文件、特殊名文件、文件夹都在；已删除文件不在；子目录里的 5 MiB 文件下载 sha256 一致（`600ce885…`） |
| 树 / 网格 / 列表视图切换，视图刷新后保持 | 通过 |
| 树视图展开 / 收起 `docs` | 懒加载出子项，收起后消失 |
| 表头排序、搜索（1 字符提示、`报告` 命中 3 项、清除） | 通过 |
| 在线编辑 → 保存 → 下载 | sha256 等于编辑后内容 `ac4b74468387aa32c930015726fac28eeb9cb518960a5a659ea2cb7448b30356` |
| 在线编辑 412 冲突（旁路改写后保存）→「覆盖保存」 | 出现冲突条；覆盖后下载内容为本次编辑内容 |
| 在线编辑有改动时关闭 | 弹出 `有未保存的修改，确定关闭？`，取消则弹窗保留，确认则关闭 |
| 图片预览 | 弹窗内 `<img>` 使用 blob URL |
| 多选两项 → 批量下载 / 批量删除 | 触发 2 次下载；确认框「删除 2 项」、勾选框禁用；只发 2 次 DELETE |
| 上传失败 → 重试（模拟服务单文件上限调到 5 字节，再调回） | 队列项「大小超限（单文件 ≤ 64MiB）」+ 重试；重试后列表出现 |
| 超配额上传（配额 2 MB、已用 8.2 MB） | 队列项「配额已满」 |
| 取消进行中的上传（延迟 PUT 4s 后点取消） | 列表没有该文件；队列项标失败，原因文案见「保留的原版行为」第 8 条 |
| 拖拽上传（合成 `DataTransfer`，走 `dt.files` 平铺分支） | 列表出现；下载 sha256 一致 `14708e0d48d6c7b00d47dad1d3322dc5cab8106e07fe309a242de4ad4b67b400` |
| Esc 清焦点；目录行 Enter 进入；详情卡「打开文件夹」 | 通过 |
| 配额弹窗（admin）：保存 2 MB；非法值 `-1`；改回不限 | 配额条随之变化；非法值提示「请输入 ≥0 的数值，留空表示不限」 |
| admin 切换到 alice 文件区，下载 9 MiB `big/dataset.bin` | 请求 `GET …?presign=1`（404）→ `GET …`；sha256 与 curl 直取一致 `5a9ed69fb98cb8ce976ff50dd58c64f3ad76ea56e5591551ad232a0c499d937d` |
| alice 回收站同名冲突 | `POST …/restore/` 409 → 冲突条 →「覆盖恢复」→ `POST …/restore/?overwrite=1`，文件内容变为回收站那份 |
| 窄屏（700px）详情浮层 | 以 `role="dialog"`「文件详情」出现；卡片 X、点遮罩都能关闭 |
| operator（级别 2） | 侧栏有「文件」；无人员下拉，显示「当前用户：operator」+ 只读提示；配额弹窗「仅管理员可修改」、输入与保存禁用；上传特殊名文件并下载 sha256 一致（`6b70cf6d…`）；默认勾选删除 → 清回收站 403 → 提示「彻底删除失败 / 无权限」，文件留在回收站；回收站描述带「彻底删除仅管理员可用」，彻底删除按钮禁用且 `title="仅管理员"` |
| viewer（级别 1） | 侧栏没有「文件」；直接访问文件页 URL 被外壳带到 `/agentteams/console/resources`，文件页不挂载、不发文件区请求。与源 `agent-teams-dashboard.tsx` 一致（`minLevel: 2`，级别不足回落到 `resources`） |
| 控制台 | 没有来自文件页的报错。出现的只有：预签名 404、有意触发的 403 / 409 / 412 / 413 的资源加载提示，以及外壳的 `GET /api/dashboard/theme/` 404 和插件激活 warning |

### 未验证

- 预签名上传（PUT / POST 表单 + commit）与预签名下载成功分支：模拟服务未实现，只有单测层面的 API 调用断言和代码对照。
- 拖拽**目录**（`webkitGetAsEntry` 递归）与 200 文件 / 200 MB 截断：无头浏览器里构造不出目录拖拽，未验证。
- 树视图把目录行设为上传目标后上传、树视图方向键导航：未在浏览器里验证（逻辑逐行对应，树行点击事件有单测）。
- 下载断流续传、304 复用缓存、206 分支：lib 内逻辑，未在浏览器里单独构造。
- 页面回到可见后的后台刷新、「全部文件」翻页失败重试、搜索「加载更多」：只有单测，未在浏览器里验证。
- 目录的重命名 / 移动（逐文件搬）：未在浏览器里验证。
- 中等宽度下的抽屉形态（只验证了宽屏右栏与窄屏底部弹层）。

## 需要主控或其他任务处理

1. **深链 / 刷新回不到文件页**：在 `/agentteams/console/resources/files` 上刷新（admin），页面挂载后被带到 `/agentteams/workbench/space`，要从侧栏重新进入（数据状态都在）。属于外壳（`use-active-section.ts` / `router-bridge.ts`）范围。原版 `#files` 刷新是否保留未核实。**（已处理：首次解析补认清单内 section 的扁平 hash，刷新与带地址登录都留在文件页，浏览器复测通过。）**
2. **`core/toast` 的 action 按钮**把「撤销」显示成「撤 销」（antd Button 的中文自动空格）。**（已处理：action 按钮关闭自动空格。）**
3. **窄屏详情浮层被外壳顶栏盖住上沿**：浮层是 `fixed inset-0 z-40`（与源一致），外壳顶栏层级更高，浮层最上面一条在顶栏下方，遮罩该区域点不到。
4. **模拟服务**：列表返回 `.keep`；未实现预签名；viewer 在接口层可写自己的文件区；`GET /api/dashboard/theme/` 404。
5. `lib/human-files-api.ts` 里沿用 `process.env.NEXT_PUBLIC_BASE_PATH`，依赖 `vite.config.ts` 的 define 替换；开发模式下正常，生产构建未验证。
