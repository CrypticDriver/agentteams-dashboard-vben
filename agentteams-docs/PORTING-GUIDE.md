# AgentTeams Dashboard → Vue 3 转写约定（所有转写任务必读）

本文件是转写的唯一约定来源。任何一条与你的直觉冲突时，以本文件为准；确实行不通时在交付说明里写明偏差与原因，不要自行发明另一套约定。

## 0. 路径与术语

| 名称 | 路径 |
| --- | --- |
| 源工程（只读，React/Next，v1.4.1） | `<源端仓库>`，源码在 `src/` |
| 目标仓库根 `R` | `<仓库根>` |
| 目标应用 `A` | `R/apps/web-antdv-next` |
| 模块根 `M` | `A/src/agentteams`（别名 `@/*` → `M/*`，宿主其余代码用 `#/*` → `A/src/*`） |
| 盘点文档 | `R/agentteams-docs/inventory/0x-*.md` |
| 参考 skill | `<参考资料>/mira/.agents/skills/port-react-to-vue/SKILL.md`、`<参考资料>/vueskills/skills/vue-best-practices/SKILL.md`（及其 references） |

Shell 工作目录会漂移，**所有命令一律用绝对路径**。不要 `git commit` / `git push` / `git stash` / `git checkout`，不要改自己职责目录以外的文件（确需改动时写进交付说明，由主控处理）。不要运行 `pnpm install`（依赖已装好；缺依赖写进交付说明）。

## 1. 目录映射（1:1 镜像源路径）

`ref/dashboard/src/<path>` → `M/<path>`，文件名保持 kebab-case：

| 源 | 目标 |
| --- | --- |
| `src/lib/**/*.ts` | `M/lib/**/*.ts`（尽量逐字拷贝） |
| `src/hooks/use-x.ts` | `M/hooks/use-x.ts`（同名 composable） |
| `src/components/**/foo-bar.tsx` | `M/components/**/foo-bar.vue` |
| `src/components/**/*.ts` | `M/components/**/*.ts` |
| `src/plugins/**` | `M/plugins/**` |
| `src/components/ui/<name>.tsx` | `M/components/ui/<name>/index.ts` + 各子组件 SFC（导入路径仍是 `@/components/ui/<name>`） |
| 新写的基础设施 | `M/core/*`、`M/shell/*`、`M/styles/*` |

规则：

- 一个 `.tsx` 导出多个组件：主组件放 `foo-bar.vue`，其余导出组件各自一个 SFC，命名 `foo-bar-<sub>.vue`（同目录）。文件内未导出的小组件：简单的并进模板，复杂的同样拆成 `foo-bar-<sub>.vue`。
- `.tsx` 里的非组件导出（类型、常量、纯函数）放同名 `foo-bar.ts`。SFC 导入必须带 `.vue` 后缀，所以 `./foo-bar`（ts）与 `./foo-bar.vue` 不冲突。
- `<script setup lang="ts">` 里不能 `export`；需要导出的类型放同名 `.ts`。
- 模块内互相引用一律用 `@/…`，不要用 `#/agentteams/…`，不要用长相对路径（同目录 `./x` 可以）。

## 2. 依赖替换表

| React 侧 | Vue 侧 |
| --- | --- |
| `zustand` `create` / `persist` / `createStore` / `useShallow` | `@/core/zstore` 同名导出（Pinia 之上的 zustand 兼容层，见 §4） |
| `@tanstack/react-query` | `@tanstack/vue-query`；全局实例 `@/core/query-client` 导出 `queryClient` |
| `sonner` 的 `toast` | `import { toast } from '@/core/toast'`（同签名，底层 antdv-next message/notification） |
| `fetch(...)`（任何位置） | `import { atFetch } from '@/core/request'`，签名同 `fetch`。**除 `core/request.ts` 外不允许出现裸 `fetch(`** |
| `lucide-react` | `@lucide/vue` 同名图标；类型 `LucideIcon` → `import type { Component } from 'vue'` |
| `@/components/ui/*`（shadcn/Radix） | 同路径同名的 Vue 封装（底层 antdv-next，见 §5） |
| `framer-motion` | Vue `<Transition>` / `<TransitionGroup>` + CSS；不引入新动效库 |
| `react-markdown` + remark/rehype | `unified` 链 + `hast-util-to-jsx-runtime`（`vue/jsx-runtime`，`elementAttributeNameCase: 'html'`），插件顺序与清洗 schema 与原版一致 |
| `@xyflow/react` | `@vue-flow/core`（+ background/controls/minimap） |
| `recharts` | `echarts` |
| `react-virtuoso` | `virtua/vue` |
| `react-hook-form` | 普通 `ref`/`reactive` 表单状态 + 原校验逻辑 |
| `next/image` | `<img>`；`next/dynamic` → `defineAsyncComponent` |
| `isomorphic-dompurify` | `dompurify` |
| `@a2ui/react` | 自写 Vue 渲染器（基于 `@a2ui/web_core/v0_9`） |
| `class-variance-authority`、`clsx`、`tailwind-merge`、`date-fns`、`mitt`、`uuid`、`fflate`、`mermaid`、`three`、`3d-force-graph`、`three-spritetext`、`opencc-js`、`@huggingface/transformers`、`zod`、`katex` | 原样使用（已安装） |
| `process.env.NEXT_PUBLIC_*`、`process.env.NODE_ENV` | 保持原写法，由 Vite `define` 注入（见 `@/core/env`） |

## 3. 组件转写规则

- 一律 `<script setup lang="ts">` + Composition API。`defineProps<{…}>()` 属性名与原版一致；回调 prop `onXxx` → `defineEmits` 的 `xxx` 事件；`children` → 默认插槽；render prop / 节点 prop → 具名或作用域插槽。
- 受控对：`open`+`onOpenChange` → `v-model:open`；`value`+`onValueChange`/`onChange` → `v-model:value`；`checked`+`onCheckedChange` → `v-model:checked`（与 antdv-next 习惯一致）。
- `useState` → `ref`/`shallowRef`；`useMemo` → `computed`；`useEffect` → `watch`/`watchEffect`/`onMounted`+`onUnmounted`（涉及 DOM 测量用 `{ flush: 'post' }`）；`useRef` 存可变值 → 普通 `let`；`useCallback` 直接去掉；`useId` → Vue `useId`。
- store 取值：`const x = useXStore((s) => s.x)` 写法保留，返回 `ComputedRef`（脚本里 `.value`，模板里自动解包）。取 action 用 `useXStore.getState().doIt`（稳定引用）。
- 查询 composable 返回 vue-query 结果（`data`/`isLoading`/`error` 等是 ref）；入参支持 `MaybeRefOrGetter`，内部 `toValue`；`queryKey` 与刷新间隔必须与原版一致（见 inventory 06 §2.3、§7）。
- Tailwind 类名**逐字保留**（`className` → `class`，`cn()` 来自 `@/lib/utils`）。内联 style 的数值补 `px`。
- 文案（中文/英文）逐字保留，不走 i18n。`aria-*`、`role`、`data-testid`、`data-*` 属性原样保留（验收用例与 CSS 依赖它们）。
- 行为保真优先：权限门控、禁用条件、轮询间隔、乐观更新与回滚、错误提示文案、确认弹窗流程都按原版逐条移植；原版的"问题行为"（例如未门控按钮点了报 403 提示）也保持，写进对照清单备注，不要自行"修复"。
- 不加原版没有的功能、抽象或注释。注释只保留原版里解释"为什么"的那部分。
- 事件处理里需要 React 合成事件类型的地方改用 DOM 事件类型（`KeyboardEvent`、`MouseEvent`、`Event`）。
- 地址栏 hash：原版读写 `window.location.hash`、监听 `hashchange`、调用 `nav-hash` 的 `currentHashParams()` 的地方，一律改用 `@/core/router-bridge` 的 `getHash()` / `setHash()` / `onHashChange()` / `useHash()` / `currentHashParams()`（虚拟 hash，取值与原版 hash 字面量一致）。`@/lib/nav-hash` 里的 `currentHashParams` 读的是真实 hash，页面里不要用。

## 4. `@/core/zstore`（zustand 兼容层）

- `create<T>()(creator)`、`create<T>()(persist(creator, options))`、`createStore`（vanilla）、`useShallow`（原样返回 selector，computed 内部做浅比较）。
- store 文件里 `(set, get) => ({ ...state, ...actions })` 主体逐字保留。`set(partial | fn)` 是浅合并；状态按不可变方式替换。
- 返回的 `useXStore`：`useXStore(selector?)` → `ComputedRef`；`useXStore.getState()` / `.setState()` / `.subscribe()` / `.persist.{rehydrate,clearStorage,hasHydrated}` 与 zustand 同语义。
- `persist` 写入的 localStorage 信封与 key 与原版完全一致：`{"state":{…},"version":N}`，支持 `partialize`、`migrate`、`version`、`merge`、`onRehydrateStorage`。
- 状态同时注册为 Pinia setup store（id = persist name 或显式 id），便于 devtools 与宿主访问；状态单例放模块级，不依赖某个 pinia 实例是否已激活。

## 5. `@/components/ui/*`（shadcn 兼容封装）

- 导出名、`variant`/`size` 等属性取值与源文件 `ref/dashboard/src/components/ui/<name>.tsx` 一致，复合结构保持（`Dialog`/`DialogContent`/`DialogHeader`/`DialogTitle`/`DialogDescription`/`DialogFooter`/`DialogTrigger`/`DialogClose` 等），页面转写时 JSX 结构可近似逐行平移。
- 弹层与复杂控件底层用 antdv-next（Modal、Drawer、Dropdown、Select、Tabs、Tooltip、Popover、Switch、Progress、Avatar），简单展示件（Button、Badge、Card、Input、Textarea、Label、Separator、Skeleton、Table、Alert）用原 Tailwind 类名的原生元素，保证与宿主主题 token 一致。
- 不支持 `asChild`：`*Trigger` 直接把默认插槽内容当触发元素。
- 具体 API 以 `M/components/ui/README.md` 为准（由 UI 封装任务产出）。页面任务发现封装缺能力时，在交付说明里提出，不要绕开封装直接改它。

## 6. 权限与请求

- 级别：`3` = 管理员，`2` = 可操作，`1` = 只读。判断统一用 `@/core/access` 的 `isAdmin(level)`（`>= 3`）、`canOperate(level)`（`>= 2`）；当前级别来自 `useAgentTeamsStore` 的 `userLevel`。原版写 `userLevel >= 3` 的地方可以保留原写法或换成谓词，语义不许变。
- 请求只走 `atFetch`；401 探测与跳转、Bearer 与 `x-agentteams-homeserver` 注入、基址前缀都在 `core/request.ts`，业务代码不要自己处理。
- 接口契约以 inventory 01/03/04/05 为准，路径、方法、请求体、错误体不改。

## 7. 质量门禁（每个任务交付前自查）

在 `A` 下执行（绝对路径调用）：

```bash
pnpm -C <仓库根>/apps/web-antdv-next typecheck:at 2>&1 | grep -E "<你负责的目录前缀>"   # 期望无输出
cd <仓库根> && pnpm exec oxlint --fix --type-aware <你的文件…>
cd <仓库根> && pnpm exec oxfmt <你的文件…>
cd <仓库根> && pnpm exec eslint --fix <你的文件…>
cd <仓库根> && pnpm exec stylelint --fix <你的 .vue/.css…>
pnpm -C <仓库根>/apps/web-antdv-next exec vitest run <你的测试文件或目录>
```

- 目标工程 tsconfig 比源工程严：`noUncheckedIndexedAccess`、`noUnusedLocals`、`noUnusedParameters`、`verbatimModuleSyntax`（类型导入必须 `import type`）、`noImplicitOverride`。拷贝过来的文件要改到通过，改法取最小（守卫或 `!`），不改语义。
- 类型检查较重（整模块一次约 1–2 分钟、占内存），同一任务内**不要频繁跑**：写完一批再跑，别的任务未完成的文件报错不用管，只看自己目录。
- 不允许用 `// @ts-nocheck`、`eslint-disable` 整文件关闭规则，不允许 `any` 泛滥（原版有的 `any` 可保留）。个别行确有必要时加行级 disable 并写一句原因。
- 不允许跳过 git hook；本阶段你不提交，由主控统一提交。

## 8. 对照清单与交付说明

每个页面/组件转写任务在 `R/agentteams-docs/parity/<任务名>.md` 写一张表（只写自己负责的文件）：

```markdown
| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| components/dashboard/x.tsx | components/dashboard/x.vue | 列表轮询 15s；创建弹窗校验…；删除二次确认… | 已转写 | 原版未门控按钮保持 |
```

状态取值：`已转写` / `已转写-有偏差`（备注写清偏差）/ `未转写`（备注写原因）。功能点要具体到"按钮—条件—结果"，后续验收用例从这里取。

任务结束时的回复写清：完成了什么、门禁各项结果（原样贴关键输出）、未完成或有偏差的项、需要主控或其他任务配合的事。没做完的不要说做完。
