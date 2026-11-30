# C5c · Worker 运行时配置面板 对照清单

## 对外接口差异

给 Worker 详情面板（`worker-detail-panel`，C5b）用。下表只列不是按 PORTING-GUIDE §3 机械推导、或调用时容易写错的地方。

| 组件 | 原版 | 现在 |
| --- | --- | --- |
| `WorkerRuntimeConfigSurface` | `worker-runtime-config-surface.tsx` **具名导出**；`{ workerName, runtime, bucket?, canWrite?, onChanged? }` | `worker-runtime-config-surface.vue` **默认导出**；props `workerName`（必填）、`runtime`（必填）、`bucket`（默认 `'config'`）、`canWrite`（默认 `true`）；事件 `changed`（无参数）；无插槽 |
| `QwenpawRuntimeConfigPanel` | `qwenpaw-runtime-config-panel.tsx` 具名导出 + 默认导出；`{ workerName, canWrite?, onChanged? }` | `qwenpaw-runtime-config-panel.vue` 默认导出；props `workerName`（必填）、`canWrite`（默认 `true`）；事件 `changed`；无插槽 |
| `WorkerCodingCliPanel` | `worker-coding-cli-panel.tsx` 具名导出；`{ workerName, runtime?, modelAliases?, onChanged? }` | `worker-coding-cli-panel.vue` 默认导出；props `workerName`（必填）、`runtime`、`modelAliases`（`readonly string[]`，默认空数组）；事件 `changed`；无插槽 |
| `WorkerQwenCodeBridgeCard` | `worker-qwen-code-bridge-card.tsx` 具名导出；`{ workerName, runtime?, onChanged? }` | `worker-qwen-code-bridge-card.vue` 默认导出；props `workerName`、`runtime`；事件 `changed`。只在 Coding CLI 面板内部用，详情面板不需要直接引 |
| `RuntimeConfigPanel` / `SchemaField` | `runtime-config/*.tsx`，`onChange(key, value)` / `onChange(value)` | `runtime-config/runtime-config-panel.vue`（`@change="(key, value) => …"`）、`runtime-config/schema-field.vue`（`@change="(value) => …"`）。只在 surface 内部用 |

调用时要注意的几点：

1. **`onChanged` → `@changed`**。原版是可选回调（`onChanged?.()`），有没有传不影响组件行为，所以改成事件，没有保留成函数 prop。
2. **保存后刷新 Worker 详情是调用方的事**。组件保存成功后只重读自己的数据（见对照表各"保存"行），然后发一次 `changed`。原版详情面板在回调里做 `invalidateWorkerDetail(view.name); void refreshDetail(true); onChanged?.();`（surface 与 QwenPaw 面板），Coding CLI 面板则是把上层 `onChanged` 原样透传。转写详情面板时这两种写法要照搬到 `@changed` 里。
3. **`key` 要保留**。原版三处都带 `key`（`surface-${bucket}-${view.name}`、`qwenpaw-runtime-${view.name}`、`coding-cli-${view.name}`）。组件自身在 `workerName` / `runtime` 变化时会重新加载，但回滚栈、提示条、"已转只读"这些本地状态不会清（同原版），所以换 Worker 时靠 `:key` 重建实例。
4. **`canWrite` 的来源**：原版 surface 与 QwenPaw 面板都传 `userLevel >= 3`。Coding CLI 面板没有 `canWrite`，只读状态由服务端 403 触发。
5. **`modelAliases`**：原版传 `modelOptions.map((o) => o.alias)`。
6. **根节点**：四个顶层组件的根都是 `v-if / v-else-if` 链，同一时刻只渲染一个根节点（桥卡片在非 qwenpaw 运行时不渲染任何元素），透传的 `class` 等属性会落在当前那个根上。
7. **多导出源文件**：拆成同名 `.vue` + 同名 `.ts`（`qwenpaw-runtime-config-panel`、`worker-coding-cli-panel`、`runtime-config/runtime-config-panel`、`runtime-config/schema-field`）。不带扩展名的导入解析到 `.ts`，导入组件必须写 `.vue`。

## 范围

源 `ref/dashboard/src/components/dashboard/sections/workers/` → 目标 `apps/web-antdv-next/src/agentteams/components/dashboard/sections/workers/`（下文路径都省略这两个前缀）。

- 6 个源组件文件：`qwenpaw-runtime-config-panel.tsx`、`runtime-config/runtime-config-panel.tsx`、`runtime-config/schema-field.tsx`、`worker-runtime-config-surface.tsx`、`worker-coding-cli-panel.tsx`、`worker-qwen-code-bridge-card.tsx`
- 4 个源测试文件（共 61 个用例：QwenPaw 8 + 4 行参数化、surface 7、Coding CLI 34、桥卡片 8）

目标共 43 个文件：26 个 `.vue`、4 个 `.ts`、12 个测试文件、1 个测试专用的 `qwenpaw-runtime-config-panel.fixtures.ts`。没有 `未转写` 项，没有 `已转写-有偏差` 项。原版的"问题行为"照搬，写在各行备注与文末「偏差与未验证」里，没有修。

## 通用约定（下表不再逐行重复）

- 文案、Tailwind 类名、`aria-*` / `role` / `data-testid` 逐字与源一致；`@lucide/vue` 图标都显式补了 `aria-hidden="true"`。
- 请求只走既有 lib（`member-config-api`、`qwenpaw-runtime-config`、`qwenpaw-loops`、`worker-config-apply`、`agentteams-api`）与 `@/core/request` 的 `atFetch`（Coding CLI 面板，原版在组件里直接 `fetch`）。没有改 lib / hooks / ui 包装 / 共享件。
- 经 `apiUrl()` 的路径末尾带斜杠（如 `/api/agentteams/workers/w1/runtime-config/`）；Coding CLI 面板与原版一样直接拼路径，不带末尾斜杠。
- 首次加载用 `watch(源, (_n, _p, onCleanup) => { const timer = setTimeout(() => void load(), 0); onCleanup(() => clearTimeout(timer)); }, { immediate: true })`，对应原版 `useEffect` 里延后一拍的加载。
- "禁用"指控件带 `disabled`。只读提示、禁用条件逐项照原版，没有加也没有减。
- 表里"重读"指保存成功后组件自己再发的 GET；"通知"指发 `changed` 事件。

## 对照表

### 通用运行时配置面（surface）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| worker-runtime-config-surface.tsx | worker-runtime-config-surface.vue | **加载**：并行 `GET /api/agentteams/runtimes/{runtime}/surface/` 与 `GET /api/agentteams/members/{name}/config/`；加载中只显示 `运行时配置加载中…`。`workerName` 或 `runtime` 变化重新加载 | 已转写 |  |
| 同上 | 同上 | **读取失败**：surface 404/501 → 虚线框 `当前 Controller 未提供 … 的运行时配置面（endpoint unsupported）` + `重试`；409 `runtime_unknown` → 琥珀框 `当前控制器版本不支持该运行时配置面（控制器支持：…）` + `重试`；surface 403 → `读取配置失败：当前账号无权限读取运行时配置面`；config 403 → `读取配置失败：当前账号无权限读取该 Worker 配置`；其他 → `读取配置失败：<原因>` + `重试`。失败时不渲染表单 | 已转写 | 403 会把组件置为只读，之后即使重试成功也要等 config 读取成功才解除（同原版） |
| 同上 | 同上 | **保存改动**：`PUT /api/agentteams/members/{name}/config/?if-rev=<当前 rev>`，头 `Content-Type: application/json`，体 `{ "patch": { … } }`。`patch` 只含与服务端当前值不同的叶子（嵌套对象形态，未改字段不带）；密钥字段未重新输入不带，重新输入只带该叶子；敏感对象字段把文本解析成 JSON 后放入，解析失败 → 字段下与横幅都显示 `JSON 格式不对`，不发请求。成功后**重读** `GET …/config/`，表单按重读结果重建（服务端规整后的值覆盖输入值），上一版 rev 压入回滚栈，横幅 `已保存` / `已写入，尚未生效` / `已写入，重启后生效：k1、k2`，结果带 `unsupported` 时横幅变琥珀并追加 `运行时不接受：key（原因）`，**通知**一次 | 已转写 | 重读失败：以写入结果判断横幅文案，旧 rev 与草稿不动，但仍压栈并通知（同原版） |
| 同上 | 同上 | **无改动**：草稿与基线一致时保存按钮禁用，不发请求；处理函数里另有差异为空时横幅 `无改动` 的分支 | 已转写 |  |
| 同上 | 同上 | **回滚到上次写入**：`POST /api/agentteams/members/{name}/config/rollback/?rev=<栈顶 rev>`，无请求体；成功后与保存同一套收尾（重读、压栈、横幅、通知），可连续回滚。回滚栈为空时禁用 | 已转写 |  |
| 同上 | 同上 | **立即重启**：有待重启字段时显示琥珀条 `已写入，重启后生效：…` + 按钮。`POST /api/agentteams/workers/{name}/runtime-config/restart/`，无请求体；成功 → 横幅 `已发送重启，配置将重新加载` 并整体重新加载；失败 → 横幅显示 `describeRestartError` 文案，重启入口保留。上次会话遗留的待重启字段在加载后直接显示入口 | 已转写 | 重启成功不通知（同原版）；`handleRestartNow` 只防重入，没有只读判断，只读靠按钮禁用挡住（同原版） |
| 同上 | 同上 | **保存失败**：409 `stale_rev` → 琥珀横幅 `配置已被他人修改，已重新读取`，只重读 config、草稿保留，再次保存带新 rev；422 `invalid_value` → 对应字段下与横幅都显示原因，改动该字段后清除；403 → 蓝色横幅 `只读：团队 Leader 或策略限制` 并转只读；404 → 整块降级为 endpoint unsupported；409 `runtime_unknown` → 显示控制器支持列表；`no_writable_keys` → `运行时不接受：…`；`unknown_field` → `存在未知字段：…（请刷新后重试）`；可重试类 → `保存失败（<原因>）`；其他 → 原因或 `保存失败`。失败都不重读（stale 除外）、不通知、草稿保留 | 已转写 |  |
| 同上 | 同上 | **只读 / 禁用**：`canWrite=false` 或已转只读 → 顶部蓝条 `只读：团队 Leader 或策略限制`，全部字段、保存、回滚、重置、立即重启禁用，`刷新` 可用。保存或回滚进行中 → 字段、保存、回滚、刷新禁用，对应按钮图标换成转圈。`刷新`只在保存/回滚进行中禁用 | 已转写 |  |
| 同上 | 同上 | **页脚**：`rev <前 8 位> · 已生效 / 待生效` | 已转写 |  |
| runtime-config/runtime-config-panel.tsx | runtime-config/runtime-config-panel.vue、`-field-row.vue`、`runtime-config-panel.ts` | **三种布局**：`bucket='config'` 且非 qwenpaw → 每个 face 一个 tab（标签：中文字典 → 上游标签 → id）；其他能力桶 → 按 face 分小节，不出 tab；`runtime='qwenpaw'` → config 小节的子分组各成一个 tab。**工具栏**：搜索框（按 key / 标签 / 描述，不分大小写）、`显示高级` 开关（打开后出现 advanced 标记与 key 含 retry/timeout/limit 的字段）、`重置` 按钮（全部回基线）。无命中的 tab 与分组消失，当前 tab 消失后回到第一个。工具栏徽标 `已改 N 项`。**字段行**：改动过的字段出现 `还原` 按钮（`aria-label="还原 <标签>"`），回传 `(key, 基线值)`；通配 key（含 `*`）只读展示 `values` 里的全部实例值。空态：`该运行时没有这部分配置面` / `暂无可配置字段`。`disabled` 时字段、还原、重置禁用，搜索与显示高级仍可用 | 已转写 | 面板模式下搜索零命中会整块换成空态，搜索框也随之消失，只能刷新面板恢复（同原版）。纯函数 `fieldsFor` / `countHits` 移到同名 `.ts` |
| runtime-config/schema-field.tsx | runtime-config/schema-field.vue、`-applies-badge.vue`、`-array-editor.vue`、`-record-editor.vue`、`-json-editor.vue`、`schema-field.ts` | **标题行**：标签（回退到 key）+ 全角括号单位 + 生效徽标（`需重启` / `下一轮生效`，hot 不显示）+ 描述。**控件按类型**：string → 文本框；string+enum / enum → 下拉；number / int / float → 数字框（空串回传 `null`）；boolean / bool → 开关；secret → 密码框；string-list → 逗号分隔；数组 → 逐行增删（元素类型取首行或默认值）；record → 逐行键值对（值按 true/false/数字转型，空键行不回传）；object 与未知类型 → JSON 文本框（非法显示 `JSON 格式不对` 且不回传）；object+sensitive → 原样文本框。**掩码**：sensitive 且值为 `***` 或未设置时显示为空，占位 `已设置，未修改时保持原值`。**只读**：两级通配 key 或 `readOnly` → 纯文本展示 + `复合结构，暂不支持编辑` 徽标，无控件。`disabled` 时各类控件全部禁用；`error` 在控件下显示一行红字 | 已转写 | 同原版的三处细节：未知类型的错误在编辑器内外各显示一次；敏感对象文本框不显示错误行；int / float 旧别名输入框没有 `aria-invalid`。标题与只读 `pre` 的文本改用计算属性 / `v-text` 输出，渲染结果相同（原因见文末第 2 条） |

### QwenPaw 运行配置面板

请求都经 `@/lib/qwenpaw-runtime-config`、`@/lib/qwenpaw-loops`、`@/lib/worker-config-apply`，路径里的 `{name}` 是 `encodeURIComponent(workerName)`。

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| qwenpaw-runtime-config-panel.tsx | qwenpaw-runtime-config-panel.vue | **加载**：`GET /api/agentteams/workers/{name}/runtime-config/`，记下响应头 `ETag`；加载中只显示 `运行配置加载中…`。读取成功后才并行 `GET …/loops/` 与 `GET …/loops/custom/`（各一次）。`workerName` 变化重新读取并丢弃草稿。不走 surface 端点 | 已转写 |  |
| 同上 | 同上 | **读取失败**：红框 `读取运行配置失败：<原因>` + `重试`，不渲染表单、不请求 loop。原因：400 → `该 Worker 不支持运行配置（仅 qwenpaw）：<后端原因>`；403 → `无权限读取该 Worker 配置`；404 → `运行配置不可用：Controller 未提供该端点，或当前账号无该 Worker 访问权`；503 → `当前部署模式不支持运行配置（需嵌入式模式）`；其他 → `读取配置失败：<原因>`；网络异常 → `读取配置失败：网络请求失败，请检查连接` | 已转写 | 读取失败会把已有配置清空，所以已加载后点 `刷新` 失败时也是整块换成这个红框，模板里 `刷新失败：…` 横幅分支走不到（同原版） |
| 同上 | 同上 | **保存改动**：`PUT /api/agentteams/workers/{name}/runtime-config/`，头 `Content-Type: application/json`，读取时有 ETag 才带 `If-Match: <etag>`。体是一个扁平对象，**只含有改动的顶层键**：普通数值 / 字符串 / 开关各自成键；`auto_title_config`、`light_context_config`、`reme_light_memory_config`、`loop` 四个嵌套对象只要其中一项改动就**整个对象合并后发送**（未改的嵌套键、界面没展示的键原样带上）；逗号列表拆成数组；迭代上限改动时除了 `loop` 还带顶层 `max_iters` 镜像。多个 tab 的改动合成一次 PUT。成功后**重读** `GET …/runtime-config/`（更新配置与 ETag），清空全部草稿、收起 loop JSON 编辑器，横幅 `已保存——重启后生效`（体里有 `loop` 时为 `已保存——loop 配置变更将通知团队 Leader；重启后生效`），出现重启条，**通知**一次。下一次保存带重读拿到的新 ETag | 已转写 | 重读失败被吞掉：旧配置与旧 ETag 保留，仍清草稿、提示已保存、出重启条并通知（同原版） |
| 同上 | 同上 | **无改动**：改回原值不计数；`已改 N 项` 徽标按 PUT 体的顶层键数计；无改动时 `保存改动` 与 `重置` 禁用，不发请求。处理函数里另有 `无改动` 蓝色横幅分支 | 已转写 | 按钮此时禁用，这个分支在真实浏览器点不到（同原版）；测试里对禁用按钮直接派发点击来走到它 |
| 同上 | 同上 | **校验拦截**：任何一项非法 → 底部红字提示该文案；已有其他合法改动时保存按钮可点，点击后横幅与底部提示同时显示同一文案，不发请求。各字段的范围与文案取自 `buildRuntimeConfigDiff`（如 `最大输入长度须为 ≥1000 的整数`、Shell 可执行文件清成空白提示不可为空） | 已转写 | 横幅与底部提示重复显示（同原版） |
| 同上 | 同上 | **保存失败**：409 / 412 / 428 → 琥珀横幅 `配置已在别处更新，请重新加载后再保存`；403 → `无权限保存该配置（需要 Controller 管理 token，或字段超出 L2 白名单）`；404 → `保存失败：该 Worker 或运行配置端点不存在`；503 → `当前部署模式不支持保存运行配置（需嵌入式模式）`；其他 → `保存失败：<原因>`（响应体为空时 `保存失败：HTTP 502`）；网络异常 → `保存失败：网络请求失败，请检查连接`。失败都保留草稿、不重读、不出重启条、不通知。冲突后点 `刷新` 重读最新配置与 ETag 并丢弃草稿，再保存带新 ETag | 已转写 |  |
| 同上 | 同上 | **立即重启**：保存成功后出现琥珀条 + `立即重启`。`POST /api/agentteams/workers/{name}/runtime-config/restart/`，无请求体；成功 → 重启条消失、横幅 `已发送重启，配置将重新加载`、**通知**一次；失败 → 红色横幅显示 `describeRestartError` 文案（如 404 `Worker 不存在或已被删除，请刷新列表后重试`，网络异常 `网络请求失败，请检查连接`），重启条保留、不通知。进行中按钮禁用且不重复发请求 | 已转写 | 同原版的两点：`立即重启` 只在重启进行中禁用，不看 `canWrite`；`刷新` 不会收起重启条，只有重启成功才清 |
| 同上 | 同上 | **重置 / 刷新**：`重置` 丢弃全部草稿（字段、重复规则、loop JSON 文本）并清横幅，不发请求。`刷新` 重新 GET，期间表单禁用但不回到加载态，完成后丢弃草稿、显示服务端新值。保存进行中 `保存改动` / `重置` / `刷新` 禁用，输入框不禁用 | 已转写 | `重置` 不收起 loop JSON 编辑器，编辑器保持展开且内容为空，`刷新` 才收起（同原版） |
| 同上 | 同上 | **横幅清除规则**：普通字段编辑会清掉横幅；重启条不受影响 | 已转写 | 重复规则与 loop JSON 的编辑不清横幅（同原版） |
| 同上 | 同上 | **只读 / 禁用**：`canWrite=false` → 顶部蓝条 `只读：运行配置需要 L1 写权限（团队 Leader / 策略限制）`，六个 tab 的全部字段、`添加规则`、`移除重复规则`、loop JSON 文本框、`保存改动`、`重置` 禁用；`LLM 并发限流` 与 `上下文管理` 两页另有 `L1-only 字段——需要 Controller 管理 token。`；`刷新` 可用。加载中、配置为空时同样禁用。`canWrite` 默认 `true` | 已转写 | 自定义 Loop 的按模板创建、粘贴 JSON 新建、启停、删除、loop 区 `刷新` 不看 `canWrite`（同原版） |
| 同上 | 同上 | **页脚**：`QwenPaw 运行配置 · ETag <前 8 位>`；没有 ETag 时只显示 `QwenPaw 运行配置` | 已转写 |  |
| 同上 | `-basic-tab.vue` | **ReAct 智能体**：最大输入长度、Shell 超时、Shell 可执行文件、自动标题开关（`auto_title_config.enabled`，整体合并）、记忆后端下拉（`remelight（轻量本地）` / `adbpg（AnalyticDB PG）`，当前值不是内置项时多一个当前值选项；未配置时显示 `remelight（轻量本地）`）、最大迭代只读值（取 loop 迭代上限，回退 `max_iters`，都没有显示 `-`） | 已转写 |  |
| 同上 | `-retry-tab.vue` | **LLM 自动重试**：`llm_retry_enabled` 开关；最大重试次数、退避基数、退避上限三项各自成键。开关关闭（含草稿里关闭）时三项数值禁用，草稿里重新打开后恢复 | 已转写 |  |
| 同上 | `-rate-tab.vue` | **LLM 并发限流**：并发上限、QPM、限速等待、限速抖动、槽位获取超时五个键，按整数发送 | 已转写 |  |
| 同上 | `-context-tab.vue` | **上下文管理**：上下文后端下拉（`light（滚动上下文）`，非内置值多一个选项）单独成键；词元估算除数、压缩启用 / 两个阈值比例、工具结果裁剪及近期保留条数 / 新旧消息上限 / offload 保留天数、裁剪豁免扩展名与工具（逗号列表 → 数组）都合并进 `light_context_config` 整体发送 | 已转写 |  |
| 同上 | `-memory-tab.vue` | **长期记忆**：长期记忆后端下拉单独成键；压缩时摘要、收件箱推送、自动记忆间隔、Dream 定时任务开关与 cron 合并进 `reme_light_memory_config` 整体发送（含界面未展示的 embedding 配置）。`查看配置 JSON` / `隐藏配置 JSON` 切换只读 `pre`，键名匹配 `/pass(word)?|secret|token|api[_-]?key|credential|auth/i` 的值显示 `***`，递归到嵌套对象与数组 | 已转写 | `pre` 文本用 `v-text` 输出，原因见文末第 2 条 |
| 同上 | `-loop-gates.vue` | **Loop gate 管道**：迭代限制（开关 + 上限，未显式配置时显示默认 40 与提示 `未显式配置——显示运行时默认 40，保存后落库`）、重复保护（开关、检测窗口、相似度阈值）、完成质量检查（开关、Rubric 提示词、最大干预次数）、Goal（最大迭代、词元预算）、Mission（最大迭代、每个 Story 最大重试、验证说明、验证命令）。任何一项改动都把**完整 `loop` 对象**放进 PUT 体；只有迭代上限改动才带 `max_iters`（loop 未配置迭代上限、原样保存 40 时把 loop 落库但不带 `max_iters`） | 已转写 |  |
| 同上 | 同上 | **重复规则**：每条规则的重复次数、动作、提示词可改，`添加规则` / `移除重复规则 N`；保存为 `loop.doom_loop.stages` 数组，全部移除发空数组 | 已转写 |  |
| 同上 | 同上 | **高级：编辑整块 JSON**：展开时预填当前 `loop` 的格式化 JSON（不算改动），收起再展开保留草稿。保存时 `loop` 以 JSON 文本为准**整块替换**，覆盖上方 gate 的编辑；JSON 里有 `iteration.max_iterations` 时镜像到 `max_iters`，没有则只发 `loop`。非法 JSON → `loop 不是合法 JSON`，不发请求。保存成功后编辑器收起 | 已转写 | 编辑器打开过之后上方 gate 的编辑（含非法值）不再生效也不再拦截（同原版） |
| 同上 | `-loop-templates.vue` | **按模板创建自定义模式**：模板卡默认选中 `安全运行` 且四个 gate 全勾选，切换模板重置勾选，空管道模板显示提示。`POST /api/agentteams/workers/{name}/loops/custom/`，体为 `buildCustomLoopFromTemplate` 生成的完整模式对象：名称去首尾空白、slash 去空白并去掉前导 `/`（留空取名称）、描述去空白（留空为 `自定义 gate 管道（模板创建）`）、`gates` 只含勾选的 gate 且带模板默认参数（空管道为 `[]`）。成功 → 收起表单、清空三个输入、提示 `已按模板创建自定义模式`、**重读** loop 目录与自定义模式两个列表。名称为空 → `模式名不可为空`；slash 与已有自定义模式重复 → `slash 命令已被占用`，都不发请求。失败 → 显示后端原因（无则 `保存失败`），表单与输入保留、不重读 | 已转写 | slash 查重只比对自定义模式，不比对内置模式目录（同原版）。不通知上层（同原版） |
| 同上 | 同上 | **粘贴 JSON 新建**：`POST …/loops/custom/`，体为文本解析出的对象原样发送；成功 → 收起、清空、提示 `已创建`、重读两个列表。不是 JSON 对象（非法文本、数组、`null`、字符串、空串）→ `loop 不是合法 JSON`，不发请求。失败 → 显示后端原因，编辑器与内容保留 | 已转写 | 两个 `创建` 按钮共用一个进行中状态，一个在提交时另一个也禁用（同原版） |
| 同上 | `-loop-modes.vue` | **自定义模式列表**：每行 id、名称、slash、`门禁 N 个（启用 M）`；模式目录徽标；空列表 `该 Worker 暂无自定义 loop`。loop 读取失败 → 蓝色信息横幅 `loop 模式不可用：<原因>`，列表与新建区不显示；loop 区 `刷新` 重新读取两个列表 | 已转写 |  |
| 同上 | 同上 | **启停自定义模式**：`PUT /api/agentteams/workers/{name}/loops/custom/{id}/`，体为**整个模式对象**，只有 `enabled` 变化；成功 → 提示 `已更新`、重读两个列表；失败 → 显示后端原因，列表不变、不重读。进行中只禁用当前行的开关与删除按钮 | 已转写 | 不通知上层（同原版） |
| 同上 | 同上 | **删除自定义模式**：`DELETE /api/agentteams/workers/{name}/loops/custom/{id}/`，无请求体；成功 → 提示 `已删除`、重读两个列表；失败 → 显示后端原因，列表不变、不重读 | 已转写 | 没有二次确认（同原版）。不通知上层（同原版） |
| 同上 | `-field-row.vue`、`-section-card.vue`、`-banner.vue`、`qwenpaw-runtime-config-panel.ts` | **拆分**：源文件内的 `FieldRow`、`SectionCard`、横幅片段各成一个子组件；纯函数 `asObject`、`maskSensitive`、`bannerClass`、`valueOf`、`boolOf`、`joinList` 与类型 `Banner` 移到同名 `.ts`。六个 tab 与 loop 三块各成子组件，状态与请求全部留在主组件，子组件只收 props、发事件 | 已转写 | 草稿对象删键用 `Object.fromEntries(…filter…)`，没有用 `delete`（lint 规则 `no-dynamic-delete`），结果相同 |

### Coding CLI 面板

请求全部经 `@/core/request` 的 `atFetch`（原版在组件里直接 `fetch`）。`base = /api/agentteams/workers/{encodeURIComponent(name)}/coding-cli`，与原版一样直接拼路径、不带末尾斜杠；GET 都带 `cache: 'no-store'`。`{cli}` 取 `qwen-code` / `opencode` / `qoder`。

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| worker-coding-cli-panel.tsx | worker-coding-cli-panel.vue、`-cli-row.vue` | **探测**：`GET base`；加载中 `编码 CLI 加载中…`。响应接受数组、`{clis}`、`{items}`、按 CLI 名作键的对象四种形态，按白名单重排并补缺；嵌套 `auth.configured` 也认。每行：名称按钮（`aria-label="选择 <CLI>"`）、版本徽标（已装无版本号显示 `已安装`，否则 `未安装`）、`鉴权已配置`、已配置鉴权但未安装时提示 `容器重建后需重新安装；已保存的鉴权可保留`。`workerName` 变化按新名字重新探测。`刷新` 只重新探测，不动已打开的 settings 草稿与提示 | 已转写 |  |
| 同上 | 同上 | **探测失败**：404 → 占位 `该 Worker 的编码 CLI 管理暂不可用，升级 AgentTeams 后自动生效。`，没有任何操作入口；其他 → `加载失败：<原因>` + `重试`。原因：503 → `当前部署模式不支持容器内安装与配置（embedded 才可执行）`；502 → `无法在该 Worker 容器内执行管理命令`；其余依次取响应的 `message`、`error`、`HTTP <状态码>`；抛错取消息或 `网络错误` | 已转写 |  |
| 同上 | `-settings.vue` | **打开 settings**：点 `编辑配置` → `GET base/{cli}/settings`，加载中 `加载 settings…`。响应有 `settings` 包装取其内容，否则取整体，非对象按空配置。表单：模型名（可自由输入的组合框，候选来自 `modelAliases`）、语音模型（仅 `qwen-code`）、每个脱敏占位路径一个密钥输入框（有值时标 `（已保存，留空保留）`）、只读预览（占位显示为 `***` 或 `null`）、可选 JSON 补丁框、`保存配置`。404 → 整块换成不可用占位；403 → 转只读并收起；其他 → 显示原因并收起 | 已转写 | 只读预览 `pre` 用 `v-text`、补丁框 placeholder 用常量绑定，原因见文末第 2 条 |
| 同上 | 同上 | **选中 / 切换 CLI**：点 CLI 名称切换选中、收起 settings、丢弃补丁草稿，在途的 settings 请求作废（晚到的响应不覆盖后点开的 CLI），不发请求 | 已转写 |  |
| 同上 | worker-coding-cli-panel.vue、`worker-coding-cli-panel.ts` | **保存配置**：`PUT base/{cli}/settings`，头 `content-type: application/json`，体**只含改动**：模型名变了 → `{ "model": { "name": … } }`；语音模型（仅 `qwen-code`）非空且与原值不同 → 顶层 `voiceModel` 原样写入，原来有值且清空 → `voiceModel: ""`，从未设置且留空不带键；每个密钥路径：填了值 → 去首尾空白后的值，留空且已有值 → `"***"`，留空且从未保存 → 不带；最后与 JSON 补丁深合并（同键以补丁为准），不带 settings 包装元数据。成功 → 提示 `已保存`，**重读** `GET base/{cli}/settings`，表单与预览显示新值、密钥框与补丁框清空。体为空 → 不发请求、不出提示 | 已转写 | 同原版的四点：保存成功**不通知**上层；语音模型非空时不去空白；有已保存密钥时即使其他字段没改也会带 `"***"` 发一次 PUT；写成功但重读失败时 `已保存` 被重读的错误替换并收起表单（重读 403 转只读、重读 404 整块不可用） |
| 同上 | 同上 | **保存拦截与失败**：补丁不是 JSON → `补丁不是合法 JSON`；不是对象 → `补丁须为 JSON 对象`；补丁里任意层级含脱敏占位 → `补丁不能包含脱敏占位，请填写真实密钥或留空由密钥栏保留`，都不发请求。403 → 转只读并提示，表单留在原处、草稿不丢、不重读；其他状态 → 原因（非 JSON 错误体 → `HTTP <状态码>`）；抛错 → 消息或 `保存失败` | 已转写 |  |
| 同上 | 同上 | **安装**：`POST base/{cli}/install`，头 `content-type: application/json`，体 `{ "action": "install" }`，版本输入去空白后非空再加 `"version"`。要求 202 且带 `task_id`，随后每 1.5 秒 `GET base/{cli}/install/{taskId}`：`done` → 提示 `<CLI> 任务完成` 并**重新探测** `GET base`（行显示新版本、可编辑、模板可用）；`failed` → 依次显示 `stderr_tail`、`退出码 N`、`安装失败`，按钮恢复可重试；超过 5 分钟 → `安装仍在进行，请稍后刷新` 并停止轮询。403 → 转只读；409 → `该 CLI 已有安装任务进行中`；没有任务 ID → `安装请求未返回任务 ID`；抛错 → 消息或 `安装请求失败`；轮询抛错 → 消息或 `查询任务失败`。组件卸载后不再轮询 | 已转写 | 安装成功**不通知**上层（同原版）。版本输入框保留未去空白的原文（同原版） |
| 同上 | 同上 | **卸载**：点 `卸载` 先出确认框（标题 `确认卸载`，正文 `将从该 Worker 容器卸载 <CLI>。安装状态会丢失，已保存的鉴权可保留。`），取消不发请求；确认后 `POST base/{cli}/install`，体 `{ "action": "uninstall" }`，之后与安装同一套轮询与收尾 | 已转写 | 卸载从不带版本号，即使版本输入框有值（同原版） |
| 同上 | worker-coding-cli-panel.vue、`-suggestion.vue` | **套用场景模板**：`PUT base/{cli}/settings`，体为模板的 `settings_patch` 原样（如只有 `model.name`），写到当前选中的 CLI；成功 → 提示 `已套用 <模板名>`、按钮高亮、出现 `建议清单（需人工确认，未写入 Worker CR）`（共享卷、工具链、环境变量、工具链说明、产物、架构注意）；settings 表单开着才**重读** `GET base/{cli}/settings`，没开只写不读。补丁为空的模板不发请求，直接高亮并出清单。403 → 转只读；其他 → 原因；抛错 → 消息或 `套用模板失败`；失败都不高亮、不出清单 | 已转写 | 不通知上层（同原版） |
| 同上 | worker-coding-cli-panel.vue、`-cli-row.vue` | **只读 / 禁用**：任一写请求返回 403 → 蓝条 `当前角色仅可查看，不能修改编码 CLI。`，`编辑配置`、`安装`、`卸载`、模板、`保存配置` 以及 settings 表单里的模型名、语音模型、密钥、补丁输入全部禁用。当前选中的 CLI 未安装 → 模板全部禁用并提示 `先安装当前 CLI，再套用场景模板`。保存、安装、套用进行中 → 保存 / 编辑 / 卸载 / 安装 / 模板按钮禁用，输入框、选择、`刷新` 不禁用，重复点击只发一次 | 已转写 | 只读是本地状态，`刷新` 之后仍然保持，要重建组件才解除（同原版）。面板没有 `canWrite` 入参 |
| 同上 | 同上 | **提示条**：成功绿色对勾、失败红色警示，图标 `aria-hidden` | 已转写 |  |
| 同上 | 同上 | **桥卡片挂载**：仅 `runtime='qwenpaw'` 且选中 Qwen Code 时在行下显示桥卡片；桥卡片的 `changed` 原样冒泡成面板的 `changed` | 已转写 | 面板的 `changed` 只有这一个来源 |
| 同上 | `worker-coding-cli-panel.ts` | **纯函数**：`httpDetail`、`normalizeProbe`、`getModelName`、`getVoiceModel`、`collectRedacted`、`assignPath`、`mergePatch`、`hasRedactedPlaceholder`、`previewJson`、`unwrapSettings`、`buildSettingsDiff`、`readError` 及常量 `CLI_LABEL`、`SENTINEL`、`POLL_MS`、`POLL_MAX_MS`、`READ_ONLY_TEXT` 移到同名 `.ts` | 已转写 | `unwrapSettings` 与 `buildSettingsDiff` 原版是组件内联的逻辑（读 settings 后解包、`saveSettings` 里拼请求体），原样抽成函数便于单测；其余都是源文件已有的模块级函数 |

### QwenPaw × QwenCode 桥卡片

请求经 `agentteamsApi`（`getWorkerPlugins`、`getMillforgeIndex`、`installWorkerPlugin`），路径拼接由 lib 负责。

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| worker-qwen-code-bridge-card.tsx | worker-qwen-code-bridge-card.vue | **外壳**：`showQwenCodeBridge(runtime)` 为假时不渲染任何元素，也不发索引 / 插件请求 | 已转写 | 源文件里外壳与主体是两个函数组件，目标拆成两个文件，保证非 qwenpaw 时主体的加载逻辑完全不执行 |
| 同上 | `-body.vue` | **加载**：已装列表 `getWorkerPlugins(workerName)`（对应 `GET …/workers/{name}/plugins`）；索引 `getMillforgeIndex({ source: 'github', repo: 'LUOSENGWA/Millforge', ref: 'main', channel })`（对应 `GET …/millforge/index?…`），默认 `stable`。索引加载中显示 `索引加载中`、无状态徽标与安装栏、`刷新` 禁用、频道仍可切。`workerName` 变化重读已装列表，索引不重拉。`刷新` 按当前频道重拉索引，不重读已装列表。切频道重拉索引、重置已选版本、清掉上次安装报错；旧频道晚到的响应丢弃 | 已转写 |  |
| 同上 | 同上 | **状态徽标与说明**：`未装` / `可更新` / `已是最新` / `该频道无更新`（已装高于索引最新，徽标显示 `已装 x`）/ `该频道暂无版本`（说明分未装与已装两种）。版本下拉：当前版本标 `· 当前` 并禁用，缺制品的标 `· 不可用` 并禁用，弃用版本不列出，默认选中首个可装版本。按钮文案 `安装` / `更新` / `降级` | 已转写 |  |
| 同上 | 同上 | **安装 / 更新 / 降级**：`installWorkerPlugin(workerName, body)`（对应 `POST …/workers/{name}/plugins/install`），体由 `bridgeInstallBody(version, channel)` 生成，只含 8 个字段：`module: 'qwenpaw-qwencode-bridge'`、`source: 'github'`、`repo: 'LUOSENGWA/Millforge'`、`ref: 'main'`、`channel`、`version`、`artifact`、`sha256`。成功 → toast `QwenPaw × QwenCode 桥已安装 / 已更新到 / 已降级到 <版本>`，**通知**一次，**重读**已装列表 `getWorkerPlugins`，状态变 `已是最新`、安装栏消失 | 已转写 | 重读失败或重读到的列表里没有桥插件时保留本次安装的版本、不报错；重读到的版本与请求的不同时以重读结果为准（同原版） |
| 同上 | 同上 | **安装失败**：卡片内红字与 `toast.error` 都显示 `bridgeInstallErrorText` 的文案（如 409 的 sha 校验失败文案；非 `ApiError` 按状态 0 处理为 `安装失败（原始消息）`）；不通知、不重读。安装途中组件卸载：返回后不提示、不通知、不重读 | 已转写 |  |
| 同上 | 同上 | **只读 / 禁用**：安装进行中频道、版本下拉、`刷新`、安装按钮全部禁用，卡片 `aria-busy="true"`，重复点击不再发请求。索引失败 → 红色 `索引获取失败 · 重试` + 错误详情 + `重试`，没有安装栏，状态按 `该频道暂无版本` 显示。已装列表读取失败：403 / 404 → `该 Worker 未提供插件列表（无法检测已装版本）`，其余 → `已装版本读取失败：<原因>`，都按未装处理、仍可安装 | 已转写 | 卡片没有 `canWrite` 入参，也没有服务端只读态（同原版） |
| 同上 | 同上 | **骨架**：`aria-label="QwenPaw × QwenCode 桥"`、`桥安装状态`、`发布频道`、`目标版本` 等无障碍名与各行样式 | 已转写 |  |

### 测试

4 个源测试文件的 61 个用例全部迁到 vitest，断言没有删减或放宽；没有 `未迁移` 的用例。目标 12 个测试文件共 383 个用例。

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| qwenpaw-runtime-config-panel.test.tsx | qwenpaw-runtime-config-panel.test.ts（12） | 源 8 个用例 + 4 行参数化写入错误，逐条对应 | 已转写 |  |
| （新增） | qwenpaw-runtime-config-panel.save.test.ts（73） | 保存后实际生效：PUT 路径 / 方法 / 请求头 / 请求体、重读、ETag 续用、嵌套对象整体合并、跨 tab 合并；保存失败与冲突后刷新；立即重启；全部校验文案；重置与刷新 | 已转写 |  |
| （新增） | qwenpaw-runtime-config-panel.loops.test.ts（33） | gate 管道与重复规则保存、高级 JSON 整块替换、按模板 / 粘贴 JSON 创建、启停、删除的请求与重读 | 已转写 |  |
| （新增） | qwenpaw-runtime-config-panel.readonly.test.ts（21） | 只读与禁用条件（六个 tab 全部控件）、不受 `canWrite` 控制的入口、加载态、读取失败文案、纯函数 | 已转写 |  |
| （新增） | qwenpaw-runtime-config-panel.fixtures.ts | 上面四个测试共用的内存服务端（按路径与方法应答、记录请求）与查找 / 操作辅助函数 | 已转写 | 只被测试引用，不进产物 |
| worker-runtime-config-surface.test.tsx | worker-runtime-config-surface.test.ts（7） | 源 7 个用例逐条对应 | 已转写 |  |
| （新增） | worker-runtime-config-surface.save.test.ts（29） | 保存 / 回滚 / 重启的请求与重读范围、各类保存失败、只读与禁用条件 | 已转写 |  |
| （新增，源无测试） | runtime-config/runtime-config-panel.test.ts（23）、runtime-config/schema-field.test.ts（45） | 三种布局、搜索、显示高级、重置与还原；各字段类型的回传值、掩码、只读、禁用、错误行 | 已转写 |  |
| worker-coding-cli-panel.test.tsx | worker-coding-cli-panel.test.ts（34） | 源 34 个用例逐条对应 | 已转写 |  |
| （新增） | worker-coding-cli-panel.save.test.ts（68） | 纯函数；保存 / 套用模板 / 安装 / 卸载的请求体、轮询、重读范围；失败与只读；加载与禁用条件 | 已转写 | 文件里有全部文件中唯一一处行级 lint 豁免：`// oxlint-disable-next-line no-throw-literal -- 验证非 Error 的兜底文案`，集中在一个辅助函数里 |
| worker-qwen-code-bridge-card.test.tsx | worker-qwen-code-bridge-card.test.ts（8） | 源 8 个用例逐条对应 | 已转写 |  |
| （新增） | worker-qwen-code-bridge-card.save.test.ts（30） | 安装 / 更新 / 降级的请求体、重读、通知；只读与禁用条件；状态展示 | 已转写 | 与源测试一样替换 `agentteamsApi` 与 toast，不到 `fetch` 这一层，所以桥卡片的 URL 没有在本批测试里断言 |

测试方式：涉及请求的测试（桥卡片除外）都用 `vi.stubGlobal('fetch', …)` 返回真实 `Response`，请求经过真实的 lib 与 `atFetch`，断言的是最终发出的 URL、方法、请求头与请求体。

## 偏差与未验证

### 偏差

1. **行为上没有偏差。** 原版的问题行为全部照搬、没有修，逐条写在对照表备注里并标了"同原版"。影响较大的几条集中列在这里，方便决定要不要在转写之外另行处理：
   - surface：写入成功但重读失败时，旧 rev 与草稿不动，却仍压回滚栈并通知；`立即重启` 的处理函数没有只读判断；重启成功不通知；面板模式下搜索零命中后搜索框一起消失。
   - QwenPaw：`立即重启` 与自定义 Loop 的创建 / 启停 / 删除不看 `canWrite`；删除自定义模式没有二次确认；写入成功但重读失败被吞掉；`刷新` 不收起重启条；loop JSON 编辑器打开过之后上方 gate 的编辑不再生效；读取失败清空配置导致 `刷新失败` 横幅分支走不到；`无改动` 分支在真实浏览器点不到。
   - Coding CLI：保存、安装、套用模板成功都不通知上层（只有桥卡片安装会通知）；只读状态 `刷新` 后不解除；有已保存密钥时无改动也会发一次只带 `"***"` 的 PUT；写成功但重读失败时 `已保存` 被错误替换。
2. **三处模板写法与源不同，渲染结果相同。** 门禁要求 `oxfmt` 与 `eslint --fix` 依次跑完后两者都不再报错，但两者对空白敏感的模板排版不一致，互相改回去：多行开标签的 `<pre>{{ … }}</pre>`、超过行宽的 `<span>{{ a }}{{ b }}</span>`、属性值里含双引号的 `placeholder`。为了让两个工具都稳定，改成不依赖排版的写法：
   - 三处只读 `pre`（`schema-field.vue`、`qwenpaw-runtime-config-panel-memory-tab.vue`、`worker-coding-cli-panel-settings.vue`）用 `v-text` 输出；
   - `schema-field.vue` 的标题"标签 + 全角括号单位"用计算属性 `labelText` 拼好后一次输出；
   - `worker-coding-cli-panel-settings.vue` 的补丁框 placeholder 用常量 `PATCH_PLACEHOLDER` 绑定。
   文本内容、类名、属性与源一致，相关测试断言的是最终 DOM 文本。
3. **草稿对象删键**：surface 的字段错误与 QwenPaw 的草稿用 `Object.fromEntries(Object.entries(…).filter(…))` 生成新对象，没有用 `delete`（lint 规则 `no-dynamic-delete`）。结果相同。
4. **文件拆分**：单个源组件按 tab、行、卡片拆成多个 `.vue`，状态、请求与事件全部留在各自的主组件里，子组件只收 props、发事件；多导出源文件的纯函数与类型放到同名 `.ts`。对外只有「对外接口差异」里列的五个组件。
5. **注释**：源文件里对外 props 的说明、空 `catch` 里的一句话说明、surface 里一处解释"上次会话遗留待重启字段"的说明照搬保留，没有新增注释。

### 未验证

本批没有在真实浏览器里跑过任何一项。宿主的 Worker 详情面板（C5b）与本批并行转写；本批收尾时只读核对过 `worker-detail-panel.vue` 当时的接入写法（三处 `:key`、`@changed`、`canWrite`、`modelAliases`），与「对外接口差异」一致，但没有启动页面验证。下面这些只在 vitest（jsdom 环境）里验证过，真实浏览器行为未验证：

- Tabs 切换、Select 下拉、模型名组合框的弹层定位、键盘操作与焦点走向；
- 卸载确认框（AlertDialog）的焦点圈定与关闭后焦点归还；
- 各面板在详情面板抽屉宽度下的布局、横向滚动的 tab 条、深色模式配色；
- Coding CLI 安装的 1.5 秒轮询在真实页面、切走再切回时的表现（5 分钟超时一条用的是假定时器）；
- 与模拟服务 `apps/agentteams-mock` 的联调：没有启动过模拟服务，上面的请求路径与请求体只和测试里的内存服务端对过，没有和模拟服务的路由对过；
- 桥卡片三个接口最终发出的 URL（测试替换了 `agentteamsApi`）；
- toast 的实际显示。

### 需要其他批次配合

- C5b（`worker-detail-panel`）按「对外接口差异」第 1–5 条接 `@changed`、`:key`、`canWrite`、`modelAliases`；C5b 定稿后需要在浏览器里把上面"未验证"的各项过一遍。
- 本批没有发现必须改名下以外文件（lib、hooks、ui 包装、共享件、模拟服务）的问题，也没有改。

### 门禁实际结果（收尾时最后一次运行）

- 测试：本批 12 个测试文件一起跑，383 个用例全部通过，0 失败。已知无关的红测 `components/ui/dialog/dialog.test.ts` 没有跑。
- 类型检查 `typecheck:at`：本批文件 0 报错。全模块最后一次运行退出码 2，共 2 条报错，都在别的批次正在写的文件里（`sections/chat/structures/ScrollPanel-virtual-list.vue` 的 TS2353、`sections/teams/team-drawer.vue` 找不到 `./team-settings-panel.vue` 的 TS2307）；这两个文件出现之前的两次运行全模块退出码 0。
- lint（43 个文件，不带 fix 各跑一次）：`oxlint --type-aware`、`oxfmt --check`、`eslint`、`stylelint`（26 个 `.vue`）退出码都是 0，无告警。
- 浏览器验证：没有做。
