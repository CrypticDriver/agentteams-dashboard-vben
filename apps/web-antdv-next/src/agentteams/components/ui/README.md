# `@/components/ui/*` —— shadcn 兼容封装（Vue 3）

原版 `ref/dashboard/src/components/ui/<name>.tsx` 的 Vue 版。导入路径、导出名、`variant` / `size` 等取值都与原版一致，页面转写时 JSX 结构基本可以逐行平移。

- 弹层与复杂控件（Dialog / AlertDialog / Sheet / Popover / DropdownMenu / Select / Tooltip）底层是 antdv-next，但 antd 只负责"传送门 + 定位 + 遮罩 + Esc"，可见的面板是我们自己的 `div[data-slot=…]`，原版的 Tailwind 类原样生效。
- 其余是原生元素 + 原版 Tailwind 类 + `data-slot`。
- 所有传送到 body 的弹层根节点都带 `at-root`（模块作用域类），暗色模式跟随主题变量。
- 依赖 `@/styles/index.css` 已加载（`shell/at-page.vue` 会加载；`shadow-card`、`--card-glass` 等来自那里）。

## 1. 通用约定（先看这一节）

| 原版（React） | Vue 写法 |
| --- | --- |
| `className="…"` | `class="…"`（内部用 `cn()` 合并，调用方的类覆盖封装自带的同组类） |
| `open` + `onOpenChange` | `v-model:open`；需要否决时用 `:open` + `@update:open` |
| `value` + `onValueChange`（Input / Textarea / Combobox 的 `onChange`） | `v-model:value` |
| `checked` + `onCheckedChange` | `v-model:checked` |
| `defaultValue` / `defaultOpen` / `defaultChecked` | 同名 prop（模板里写 `default-value` 等），不传 `value` / `open` / `checked` 即非受控 |
| `asChild`（各种 Trigger / Close / Anchor） | **不用写**：插槽里只有一个元素 / 组件时，属性和事件直接合并到它身上，不额外包 DOM |
| `<Button asChild><a …/></Button>` | `<Button as="a" …>`（Badge 同理） |
| `onClick` / `onSelect` / `onKeyDown` … | `@click` / `@select` / `@keydown` … |
| `sideOffset` / `alignOffset` / `showCloseButton` 等驼峰 prop | 模板里 kebab 或驼峰都可以（`:side-offset="8"`） |
| `ref` 拿 DOM | 模板 ref 拿到的是组件实例；Button / Input / Textarea 暴露 `el` 与 `focus()`，ScrollArea 暴露 `viewport`，PopoverContent 暴露 `el` |

其他规则：

- 没声明成 prop 的原生属性（`id`、`aria-*`、`data-*`、`disabled`、`title`、原生事件监听等）一律透传到真正的那个元素上。
- 各种 Trigger / Close / Anchor 的插槽**不是恰好一个元素**（纯文本、多个节点）时，会退化成用 `span.inline-flex` 包一层并把行为挂在这个 span 上（原版不写 `asChild` 时渲染的是 `<button>`，这里不是）。原版页面里的用法全部带 `asChild`（包一个元素），照搬即可。
- Popover / DropdownMenu / Select / Tooltip 的内容（`XxxContent` 的插槽）实际渲染在 `XxxTrigger`（有 `PopoverAnchor` 时是 Anchor）所在的弹层里。内容里的 `inject` 取的是 **Trigger 的祖先链**：Trigger 与 Content 是兄弟节点的正常写法不受影响；不要在 Root 和 Content 之间插一个只包住 Content 的 provider 组件。
- 弹层只有进场动画，没有离场动画（关闭即卸载）。
- 弹层套弹层（Dialog 里的 Select / Popover / DropdownMenu / Tooltip，Popover 里的 Select）已处理：点内层不算点到外层的"外面"，Esc 一次只关最里面一层。

## 2. 原版写法 → Vue 写法

### Dialog

```tsx
<Dialog open={open} onOpenChange={setOpen}>
  <DialogTrigger asChild>
    <Button variant="outline">新建</Button>
  </DialogTrigger>
  <DialogContent className="sm:max-w-2xl" showCloseButton={false}>
    <DialogHeader>
      <DialogTitle>新建团队</DialogTitle>
      <DialogDescription>填写名称后保存。</DialogDescription>
    </DialogHeader>
    <Input value={name} onChange={(e) => setName(e.target.value)} />
    <DialogFooter>
      <DialogClose asChild>
        <Button variant="outline">取消</Button>
      </DialogClose>
      <Button onClick={save}>保存</Button>
    </DialogFooter>
  </DialogContent>
</Dialog>
```

```vue
<script setup lang="ts">
import { ref } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

const open = ref(false);
const name = ref('');
function save() {
  open.value = false;
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogTrigger>
      <Button variant="outline">新建</Button>
    </DialogTrigger>
    <DialogContent class="sm:max-w-2xl" :show-close-button="false">
      <DialogHeader>
        <DialogTitle>新建团队</DialogTitle>
        <DialogDescription>填写名称后保存。</DialogDescription>
      </DialogHeader>
      <Input v-model:value="name" />
      <DialogFooter>
        <DialogClose>
          <Button variant="outline">取消</Button>
        </DialogClose>
        <Button @click="save">保存</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
```

只由状态控制、没有 Trigger 的弹窗：`<Dialog :open="target !== null" @update:open="(next: boolean) => !next && (target = null)">`。

### AlertDialog

```tsx
<AlertDialog open={!!target} onOpenChange={(o) => !o && setTarget(null)}>
  <AlertDialogContent>
    <AlertDialogHeader>
      <AlertDialogTitle>确认删除？</AlertDialogTitle>
      <AlertDialogDescription>此操作不可撤销。</AlertDialogDescription>
    </AlertDialogHeader>
    <AlertDialogFooter>
      <AlertDialogCancel>取消</AlertDialogCancel>
      <AlertDialogAction onClick={confirm}>删除</AlertDialogAction>
    </AlertDialogFooter>
  </AlertDialogContent>
</AlertDialog>
```

```vue
<template>
  <AlertDialog
    :open="target !== null"
    @update:open="(next: boolean) => !next && (target = null)"
  >
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>确认删除？</AlertDialogTitle>
        <AlertDialogDescription>此操作不可撤销。</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>取消</AlertDialogCancel>
        <AlertDialogAction @click="confirm">删除</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
```

`AlertDialogAction` / `AlertDialogCancel` 点击后自动关闭；想保持打开（例如异步提交中）在监听里 `event.preventDefault()`：`<AlertDialogAction @click="(event: MouseEvent) => { event.preventDefault(); submit(); }">`。

### Select

```tsx
<Select value={runtime} onValueChange={setRuntime} disabled={busy}>
  <SelectTrigger id="runtime" className="w-full" size="sm">
    <SelectValue placeholder="选择运行时" />
  </SelectTrigger>
  <SelectContent>
    <SelectGroup>
      <SelectLabel>运行时</SelectLabel>
      <SelectItem value="copaw">CoPaw</SelectItem>
      <SelectItem value="hermes" disabled>
        Hermes
      </SelectItem>
    </SelectGroup>
  </SelectContent>
</Select>
```

```vue
<template>
  <Select v-model:value="runtime" :disabled="busy">
    <SelectTrigger id="runtime" class="w-full" size="sm">
      <SelectValue placeholder="选择运行时" />
    </SelectTrigger>
    <SelectContent>
      <SelectGroup>
        <SelectLabel>运行时</SelectLabel>
        <SelectItem value="copaw">CoPaw</SelectItem>
        <SelectItem value="hermes" disabled>Hermes</SelectItem>
      </SelectGroup>
    </SelectContent>
  </Select>
</template>
```

`onValueChange` 里有额外逻辑时：`<Select :value="runtime" @update:value="onRuntimeChange">`（只在值真的变了时触发）。

### DropdownMenu

```tsx
<DropdownMenu>
  <DropdownMenuTrigger asChild>
    <Button variant="ghost" size="icon" aria-label="更多操作" disabled={busy}>
      <MoreHorizontal />
    </Button>
  </DropdownMenuTrigger>
  <DropdownMenuContent align="end">
    <DropdownMenuLabel>操作</DropdownMenuLabel>
    <DropdownMenuItem onSelect={() => onEdit(team)}>编辑</DropdownMenuItem>
    <DropdownMenuSeparator />
    <DropdownMenuItem
      variant="destructive"
      onSelect={() => onDelete(team.name)}
    >
      删除
    </DropdownMenuItem>
  </DropdownMenuContent>
</DropdownMenu>
```

```vue
<template>
  <DropdownMenu>
    <DropdownMenuTrigger>
      <Button
        variant="ghost"
        size="icon"
        aria-label="更多操作"
        :disabled="busy"
      >
        <MoreHorizontal />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuLabel>操作</DropdownMenuLabel>
      <DropdownMenuItem @select="onEdit(team)">编辑</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" @select="onDelete(team.name)">
        删除
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
```

原版用 `onClick` 的条目写 `@click` 即可（先 `click` 后 `select`）。想让菜单选中后不关闭：`@select="(event: Event) => event.preventDefault()"`。

勾选 / 单选：

```vue
<DropdownMenuCheckboxItem
  v-model:checked="showArchived"
>显示已归档</DropdownMenuCheckboxItem>
<DropdownMenuRadioGroup v-model:value="filter">
  <DropdownMenuRadioItem value="all">全部</DropdownMenuRadioItem>
  <DropdownMenuRadioItem value="mine">我的</DropdownMenuRadioItem>
</DropdownMenuRadioGroup>
```

### Tooltip

```tsx
<TooltipProvider delayDuration={300}>
  <Tooltip>
    <TooltipTrigger asChild>
      <span className="cursor-help">{team.leaderName}</span>
    </TooltipTrigger>
    <TooltipContent side="right" className="max-w-sm">
      <p>Leader: {team.leaderName}</p>
    </TooltipContent>
  </Tooltip>
</TooltipProvider>
```

```vue
<template>
  <TooltipProvider :delay-duration="300">
    <Tooltip>
      <TooltipTrigger>
        <span class="cursor-help">{{ team.leaderName }}</span>
      </TooltipTrigger>
      <TooltipContent side="right" class="max-w-sm">
        <p>Leader: {{ team.leaderName }}</p>
      </TooltipContent>
    </Tooltip>
  </TooltipProvider>
</template>
```

`TooltipProvider` 可以不写（默认延迟 0）。

### Tabs

```tsx
<Tabs value={tab} onValueChange={setTab}>
  <TabsList>
    <TabsTrigger value="overview">概览</TabsTrigger>
    <TabsTrigger value="logs" disabled={!ready}>
      日志
    </TabsTrigger>
  </TabsList>
  <TabsContent value="overview">…</TabsContent>
  <TabsContent value="logs">…</TabsContent>
</Tabs>
```

```vue
<template>
  <Tabs v-model:value="tab">
    <TabsList>
      <TabsTrigger value="overview">概览</TabsTrigger>
      <TabsTrigger value="logs" :disabled="!ready">日志</TabsTrigger>
    </TabsList>
    <TabsContent value="overview">…</TabsContent>
    <TabsContent value="logs">…</TabsContent>
  </Tabs>
</template>
```

非受控：`<Tabs default-value="overview">`。

### Popover

```tsx
<Popover
  open={isAddWorkerOpen}
  onOpenChange={(open) => !isDeleting && onAddWorkerPopoverChange(open)}
>
  <PopoverTrigger asChild>
    <Button variant="ghost" size="sm" disabled={isDeleting}>
      <UserPlus />
    </Button>
  </PopoverTrigger>
  <PopoverContent className="w-56 p-2" align="end">
    …
  </PopoverContent>
</Popover>
```

```vue
<script setup lang="ts">
const props = defineProps<{ isAddWorkerOpen: boolean; isDeleting: boolean }>();
const emit = defineEmits<{ addWorkerPopoverChange: [open: boolean] }>();

function onOpenChange(next: boolean) {
  if (!props.isDeleting) emit('addWorkerPopoverChange', next);
}
</script>

<template>
  <Popover :open="isAddWorkerOpen" @update:open="onOpenChange">
    <PopoverTrigger>
      <Button variant="ghost" size="sm" :disabled="isDeleting">
        <UserPlus />
      </Button>
    </PopoverTrigger>
    <PopoverContent class="w-56 p-2" align="end">…</PopoverContent>
  </Popover>
</template>
```

悬停卡片（`PopoverAnchor` + 不抢焦点）：

```vue
<Popover v-model:open="hoverOpen">
  <PopoverAnchor>
    <div tabindex="0" @mouseenter="hoverEnter" @mouseleave="hoverLeave">worker-demo</div>
  </PopoverAnchor>
  <PopoverContent
    side="right"
    align="start"
    :side-offset="8"
    @mouseenter="hoverEnter"
    @mouseleave="hoverLeave"
    @open-auto-focus="(event: Event) => event.preventDefault()"
  >
    …
  </PopoverContent>
</Popover>
```

### Combobox

```tsx
<Combobox
  id="provider"
  value={provider}
  onChange={setProvider}
  options={providers}
  placeholder="选择或输入"
  allowCustom={false}
  emptyText="没有匹配的 provider"
  ariaLabel="模型 provider"
  inputClassName="h-8"
/>
```

```vue
<template>
  <Combobox
    id="provider"
    v-model:value="provider"
    :options="providers"
    placeholder="选择或输入"
    :allow-custom="false"
    empty-text="没有匹配的 provider"
    aria-label="模型 provider"
    input-class="h-8"
  />
</template>
```

### Sheet

```tsx
<Sheet open={open} onOpenChange={setOpen}>
  <SheetContent side="right" className="sm:max-w-xl">
    <SheetHeader>
      <SheetTitle>Worker 详情</SheetTitle>
      <SheetDescription>只读信息</SheetDescription>
    </SheetHeader>
    …
    <SheetFooter>
      <SheetClose asChild>
        <Button variant="outline">关闭</Button>
      </SheetClose>
    </SheetFooter>
  </SheetContent>
</Sheet>
```

```vue
<template>
  <Sheet v-model:open="open">
    <SheetContent side="right" class="sm:max-w-xl">
      <SheetHeader>
        <SheetTitle>Worker 详情</SheetTitle>
        <SheetDescription>只读信息</SheetDescription>
      </SheetHeader>
      …
      <SheetFooter>
        <SheetClose>
          <Button variant="outline">关闭</Button>
        </SheetClose>
      </SheetFooter>
    </SheetContent>
  </Sheet>
</template>
```

### Input / Textarea / Switch / Button（顺带）

| 原版 | Vue |
| --- | --- |
| `<Input value={v} onChange={(e) => setV(e.target.value)} />` | `<Input v-model:value="v" />` |
| `onChange` 里有过滤（只收数字等） | `<Input :value="v" @update:value="onDigits" />`，父级没接受时输入框会回到 `v` |
| `<Input type="checkbox" checked={c} onChange={…} />` | `<Input type="checkbox" v-model:checked="c" />` |
| `<Textarea value={v} onChange={…} rows={4} />` | `<Textarea v-model:value="v" :rows="4" />` |
| `<Switch checked={on} onCheckedChange={setOn} />` | `<Switch v-model:checked="on" />` |
| `<Button asChild><a href="/x">…</a></Button>` | `<Button as="a" href="/x">…</Button>`；路由跳转 `<Button :as="RouterLink" to="/x">` |
| `<Button type="submit">` | 同；不写 `type` 时是 `type="button"`（原版不写是浏览器默认的 submit） |
| `<Label htmlFor="name">` | `<Label for="name">`（`html-for` 也收） |
| `import { toast } from 'sonner'` | `import { toast } from '@/core/toast'`（不在本目录；`Toaster` 只是空壳） |

## 3. 逐个封装的 API

下面只列与"根元素是 X、收 `class`、默认插槽"不同的部分。凡未特别说明：组件收 `class`，有默认插槽，其余属性透传到根元素。

### alert

- 导出：`Alert`、`AlertTitle`、`AlertDescription`，类型 `AlertVariant`。
- `Alert`：`variant?: 'default' | 'destructive'`；根 `div[role=alert]`。

### alert-dialog

- 导出：`AlertDialog`、`AlertDialogTrigger`、`AlertDialogPortal`、`AlertDialogOverlay`、`AlertDialogContent`、`AlertDialogHeader`、`AlertDialogFooter`、`AlertDialogTitle`、`AlertDialogDescription`、`AlertDialogAction`、`AlertDialogCancel`。
- `AlertDialog`：`open?`（`v-model:open`）、`defaultOpen?`；事件 `update:open`。不渲染 DOM。
- `AlertDialogContent`：事件 `openAutoFocus(event)` / `closeAutoFocus(event)`，可 `preventDefault()`。`role="alertdialog"`、`aria-labelledby` / `aria-describedby` 自动关联 Title / Description。
- `AlertDialogAction` / `AlertDialogCancel`：`type?`（默认 `button`）；事件 `click(event)`，先于自动关闭触发，`preventDefault()` 则不关闭。样式分别是 `buttonVariants()` 与 `buttonVariants({ variant: 'outline' })`。
- 与 Dialog 的差别（同 Radix）：点遮罩不关闭；打开后默认聚焦 Cancel；没有右上角关闭按钮。Esc 可关闭。
- `AlertDialogPortal` / `AlertDialogOverlay` 是兼容壳（见"差异"）。

### avatar

- 导出：`Avatar`、`AvatarImage`、`AvatarFallback`。
- `AvatarImage`：`src?`，其余属性（`alt` 等）透传到 `<img>`；事件 `loadingStatusChange(status)`，`status` 为 `'loading' | 'loaded' | 'error'`。图片加载成功才渲染 `<img>`。
- `AvatarFallback`：`delayMs?`；图片未加载成功时显示。

### badge

- 导出：`Badge`、`badgeVariants`，类型 `BadgeVariant`。
- `Badge`：`variant?: 'default' | 'secondary' | 'destructive' | 'outline'`，`as?`（默认 `span`，替代原版 `asChild`）。
- `badgeVariants({ variant })` 返回类名字符串，用法与原版一致。

### button

- 导出：`Button`、`buttonVariants`，类型 `ButtonVariant`、`ButtonSize`。
- `Button`：`variant?: 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link'`，`size?: 'default' | 'sm' | 'lg' | 'icon'`，`as?`（默认 `button`），`type?`（`as="button"` 时默认 `button`）。
- 根元素带 `data-slot="button"`。`disabled`、`aria-busy`、`title`、`@click` 等透传。
- 暴露：`el`（根 DOM）、`focus(options?)`。

### card

- 导出：`Card`、`CardHeader`、`CardTitle`、`CardDescription`、`CardAction`、`CardContent`、`CardFooter`，类型 `CardVariant`。
- `Card`：`variant?: 'default' | 'elevated' | 'glass'`。

### combobox

- 导出：`Combobox`，类型 `ComboboxProps`。
- props：`value: string`（`v-model:value`，必传）、`options: readonly string[]`（必传）、`placeholder?`、`disabled?`、`allowCustom?`（默认 `true`）、`emptyText?`（默认 `无候选项`）、`id?`、`class?`（外层容器）、`inputClass?`（输入框）、`ariaLabel?`。
- 事件：`update:value(value)`。`allowCustom=true` 时每次键入都触发；`false` 时只有选中候选才触发，键入仅过滤，失焦回到已选值。
- 行为与原版一致：聚焦即展开；方向键高亮、回车选中、Esc / Tab / 点外面收起；候选列表是**内联**的（`absolute`，不传送），在可滚动的弹窗里会随弹窗内容滚动 / 被裁剪。
- 无插槽。

### dialog

- 导出：`Dialog`、`DialogTrigger`、`DialogPortal`、`DialogOverlay`、`DialogClose`、`DialogContent`、`DialogHeader`、`DialogFooter`、`DialogTitle`、`DialogDescription`。
- `Dialog`：`open?`（`v-model:open`）、`defaultOpen?`；事件 `update:open`。不渲染 DOM。
- `DialogTrigger` / `DialogClose`：点击插槽里的元素打开 / 关闭；Trigger 会给它加 `aria-haspopup="dialog"`、`aria-expanded`、`data-state`。
- `DialogContent`：`showCloseButton?`（默认 `true`，关闭按钮的读屏文字是 `Close`）；事件 `openAutoFocus(event)` / `closeAutoFocus(event)`，可 `preventDefault()`。`class` 与其余属性落在 `div[data-slot=dialog-content][role=dialog]` 上，宽度类（`sm:max-w-2xl` 等）直接覆盖默认的 `sm:max-w-lg`。
- 行为：点遮罩 / Esc 关闭；锁页面滚动；Tab 圈定在内容里；打开后聚焦第一个可聚焦元素（内容里已有 `autofocus` / 手动聚焦的不抢）；关闭后焦点回到打开前的元素。
- `DialogPortal` / `DialogOverlay` 是兼容壳。

### dropdown-menu

- 导出：`DropdownMenu`、`DropdownMenuPortal`、`DropdownMenuTrigger`、`DropdownMenuContent`、`DropdownMenuGroup`、`DropdownMenuLabel`、`DropdownMenuItem`、`DropdownMenuCheckboxItem`、`DropdownMenuRadioGroup`、`DropdownMenuRadioItem`、`DropdownMenuSeparator`、`DropdownMenuShortcut`、`DropdownMenuSub`、`DropdownMenuSubTrigger`、`DropdownMenuSubContent`。
- `DropdownMenu`：`open?`（`v-model:open`）、`defaultOpen?`、`modal?`（接收但不生效）；事件 `update:open`。
- `DropdownMenuTrigger`：点击插槽里的元素切换开关，焦点在它上面时 ArrowDown 打开；加 `aria-haspopup="menu"`、`aria-expanded`、`data-state`。插槽元素 `disabled` 时不打开。
- `DropdownMenuContent`：`side?`（默认 `bottom`）、`align?`（默认 `center`）、`sideOffset?`（默认 4）、`alignOffset?`；`class` 与其余属性落在 `div[data-slot=dropdown-menu-content][role=menu]` 上。
- `DropdownMenuItem`：`variant?: 'default' | 'destructive'`、`inset?`、`disabled?`；事件 `click(event)`、`select(event)`（先 `click` 后 `select`；`click` 里 `preventDefault()` 则不再 `select`、不关闭；`select` 里 `preventDefault()` 则菜单保持打开）。
- `DropdownMenuCheckboxItem`：`checked?: boolean | 'indeterminate'`（`v-model:checked`）、`disabled?`；事件 `update:checked`、`click`、`select`。
- `DropdownMenuRadioGroup`：`value?`（`v-model:value`）；`DropdownMenuRadioItem`：`value`（必传）、`disabled?`；事件 `click`、`select`。
- `DropdownMenuLabel`：`inset?`。`DropdownMenuSub`：`open?` / `defaultOpen?`；`DropdownMenuSubTrigger`：`inset?`、`disabled?`；`DropdownMenuSubContent`：`sideOffset?`（子菜单页面里没用到，只有基础行为：悬停 / 点击 / ArrowRight 打开，ArrowLeft 收起）。
- 键盘：方向键 / Home / End 移动，首字母定位，Enter / 空格选中，Esc 关闭并把焦点还给触发元素。

### input

- 导出：`Input`。
- props：`value?: string | number | null`（`v-model:value`，支持 `.number` / `.trim`）、`checked?`（`v-model:checked`，仅 checkbox / radio）；`type`、`placeholder`、`disabled`、`id`、`aria-invalid`、原生事件等透传到 `<input data-slot="input">`。
- 事件：`update:value(value: string)`（每次 input）、`update:checked(checked)`。
- 不传 `value` 即非受控（原生行为，值留在 DOM 里）。
- 暴露：`el`、`focus(options?)`、`blur()`、`select()`。

### label

- 导出：`Label`。`for?` / `htmlFor?` 二选一；根 `label[data-slot=label]`。

### popover

- 导出：`Popover`、`PopoverTrigger`、`PopoverContent`、`PopoverAnchor`。
- `Popover`：`open?`（`v-model:open`）、`defaultOpen?`、`modal?`（接收但不生效）；事件 `update:open`。
- `PopoverTrigger`：点击插槽里的元素切换开关；加 `aria-haspopup="dialog"`、`aria-expanded`、`aria-controls`、`data-state`。
- `PopoverAnchor`：插槽里的元素作为定位基准（不带开关行为）；同一个 Popover 里有 Anchor 时弹层以它定位。
- `PopoverContent`：`side?`（默认 `bottom`）、`align?`（默认 `center`）、`sideOffset?`（默认 4）、`alignOffset?`、`collisionPadding?`（接收但不生效）；事件 `openAutoFocus(event)` / `closeAutoFocus(event)`，可 `preventDefault()`；`class`、其余属性与原生事件监听（`@mouseenter` 等）落在 `div[data-slot=popover-content][role=dialog]` 上。暴露 `el`（面板 DOM，关闭时为 `null`）。
- 行为：点外面 / 焦点移到外面 / Esc 关闭；打开后聚焦面板里第一个可聚焦元素；Esc 或再点触发元素关闭后焦点回到触发元素。

### progress

- 导出：`Progress`。`value?: number | null`、`max?`（默认 100）；`role="progressbar"`，`data-state` 为 `indeterminate | loading | complete`。

### scroll-area

- 导出：`ScrollArea`、`ScrollBar`。
- `ScrollArea`：`class` 与属性落在根上，`h-*` / `max-h-*` 写在根上即可滚动；暴露 `viewport`（真正滚动的元素）。
- `ScrollBar`：空壳，不渲染。

### select

- 导出：`Select`、`SelectGroup`、`SelectValue`、`SelectTrigger`、`SelectContent`、`SelectLabel`、`SelectItem`、`SelectSeparator`、`SelectScrollUpButton`、`SelectScrollDownButton`。
- `Select`：`value?`（`v-model:value`）、`defaultValue?`、`open?`（`v-model:open`）、`defaultOpen?`、`disabled?`、`required?`、`name?`（传了会渲染同名隐藏 input 随表单提交）；事件 `update:value(value)`（只在值变化时）、`update:open`。
- `SelectTrigger`：`size?: 'default' | 'sm'`、`disabled?`；`class`、`id`、`aria-label` 等落在 `button[role=combobox][data-slot=select-trigger]` 上（带 `data-size`、`data-state`、`data-placeholder`、`aria-expanded`）。
- `SelectValue`：`placeholder?`。显示规则：没有选中值（`undefined` / `''`）且传了 placeholder → placeholder；否则自己的默认插槽有内容 → 默认插槽；否则选中条目的完整内容（含图标）。
- `SelectContent`：`side?`（默认 `bottom`）、`align?`（默认 `start`）、`sideOffset?`、`position?`（接收但不生效，始终按 `popper`）；`class` 与其余属性落在 `div[data-slot=select-content][role=listbox]` 上。面板最小宽度等于触发器宽度。
- `SelectItem`：`value`（必传）、`disabled?`、`textValue?`；渲染为 `div[role=option]`，带 `data-value`、`data-state="checked|unchecked"`。
- `SelectScrollUpButton` / `SelectScrollDownButton`：`SelectContent` 已内置，一般不用自己放。
- 键盘：触发器上 Enter / 空格 / 方向键打开；面板里方向键 / Home / End 移动，首字母定位，Enter / 空格选中，Esc 关闭并把焦点还给触发器。

### separator

- 导出：`Separator`。`orientation?: 'horizontal' | 'vertical'`、`decorative?`（默认 `true` → `role="none"`）。

### sheet

- 导出：`Sheet`、`SheetTrigger`、`SheetClose`、`SheetPortal`、`SheetOverlay`、`SheetContent`、`SheetHeader`、`SheetFooter`、`SheetTitle`、`SheetDescription`，类型 `SheetSide`。
- `Sheet`：`open?`（`v-model:open`）、`defaultOpen?`；事件 `update:open`。
- `SheetContent`：`side?: 'top' | 'right' | 'bottom' | 'left'`（默认 `right`）、`showCloseButton?`（默认 `true`，读屏文字 `关闭`）；事件 `openAutoFocus` / `closeAutoFocus`。其余同 DialogContent（点遮罩 / Esc 关闭、焦点圈定与归还）。
- `SheetPortal` / `SheetOverlay` 是兼容壳。

### skeleton

- 导出：`Skeleton`。根 `div[data-slot=skeleton]`。

### sonner

- 导出：`Toaster`。空壳，不渲染任何东西；提示请用 `@/core/toast` 的 `toast`。

### switch

- 导出：`Switch`。`checked?`（`v-model:checked`）、`defaultChecked?`、`disabled?`；事件 `update:checked`。根 `button[role=switch]`，带 `aria-checked`、`data-state="checked|unchecked"`。`id`、`aria-label` 透传。

### table

- 导出：`Table`、`TableHeader`、`TableBody`、`TableFooter`、`TableHead`、`TableRow`、`TableCell`、`TableCaption`。
- `Table`：外面包了一层 `div[data-slot=table-container]`（与原版一致），`class` 与属性落在 `<table>` 上。其余是对应的原生表格元素；`colspan`、`data-state` 等透传。

### tabs

- 导出：`Tabs`、`TabsList`、`TabsTrigger`、`TabsContent`。
- `Tabs`：`value?`（`v-model:value`）、`defaultValue?`、`orientation?`（默认 `horizontal`）；事件 `update:value`。
- `TabsTrigger`：`value`（必传）、`disabled?`；`button[role=tab]`，带 `aria-selected`、`aria-controls`、`data-state="active|inactive"`。
- `TabsContent`：`value`（必传）、`forceMount?`（非激活时保留在 DOM 里并 `hidden`）；默认非激活不渲染。
- 键盘：方向键 / Home / End 在 tab 间移动并切换（首尾循环）。

### textarea

- 导出：`Textarea`。`value?: string | null`（`v-model:value`）；事件 `update:value`；`rows`、`placeholder` 等透传。暴露 `el`、`focus()`、`blur()`、`select()`。

### tooltip

- 导出：`Tooltip`、`TooltipTrigger`、`TooltipContent`、`TooltipProvider`。
- `TooltipProvider`：`delayDuration?`（毫秒，默认 0）；`skipDelayDuration` / `disableHoverableContent` 接收但不生效。不渲染 DOM，可省略。
- `Tooltip`：`open?`（`v-model:open`）、`defaultOpen?`、`delayDuration?`；事件 `update:open`。
- `TooltipTrigger`：悬停 / 键盘聚焦插槽里的元素时打开，移开 / 失焦 / Esc / 按下时关闭；打开时给它加 `aria-describedby`，并带 `data-state="closed|delayed-open|instant-open"`。
- `TooltipContent`：`side?`（默认 `top`）、`align?`（默认 `center`）、`sideOffset?`；带箭头；`class` 与其余属性落在 `div[data-slot=tooltip-content][role=tooltip]` 上。

## 4. 与原版的差异（汇总）

1. **`asChild` 没有了**。Trigger / Close / Anchor 默认就是 `asChild` 语义；Button / Badge 用 `as`。插槽不是单个元素时包 `span.inline-flex`，而不是渲染 `<button>`。
2. **Button 默认 `type="button"`**（原版不写是 submit）。表单提交按钮请显式写 `type="submit"`。
3. **Portal / Overlay 组件是兼容壳**：`DialogPortal`、`DialogOverlay`、`AlertDialogPortal`、`AlertDialogOverlay`、`SheetPortal`、`SheetOverlay` 不渲染遮罩 / 传送门（由 Content 内部负责），传给它们的 `class` 不生效；`DropdownMenuPortal` 只透传插槽。`ScrollBar`、`Toaster` 同为空壳。
4. **受控输入框的回写**：`<Input :value="v" @update:value="…">` 父级没有接受这次输入时，输入框会被拉回 `v`（与 React 受控组件一致）；带 `.number` / `.trim` 修饰符时不回写。
5. **ScrollArea 是原生滚动**（细滚动条样式内置），没有 Radix 的自绘滚动条。
6. **DropdownMenu / Select 在 `click` 时打开**（Radix 是 `pointerdown`）；DropdownMenu 非模态（不锁页面滚动、不屏蔽外部指针事件），`modal` 接收但不生效。Popover 的 `modal`、PopoverContent 的 `collisionPadding`、SelectContent 的 `position` 同样只接收不生效；越界翻转 / 平移由 antd 自动处理。
7. **Select 的 `update:value` 只在值变化时触发**（与 Radix 一致）；DropdownMenuRadioGroup 的 `update:value` 再点已选中项也会触发（也与 Radix 一致）。
8. **`SelectContent` 的插槽会渲染两次**：一次"只登记"（不产生 DOM，让没打开时 `SelectValue` 也能显示选中项），一次是打开时真正渲染。`SelectItem` 插槽里不要放有副作用的组件（请求、埋点）。
9. **默认尺寸的 `SelectTrigger` 上写 `h-8` 不会变矮**（原版同样如此：`data-[size=default]:h-9` 优先级更高），需要矮的用 `size="sm"`。
10. **Tooltip**：触发元素是 `disabled` 的按钮时不会出提示（浏览器不给 disabled 按钮派发指针事件）；`data-side` 是请求的方向（越界翻转后不更新），Popover / DropdownMenu / Select 的 `data-side` 是实际方向。
11. **Sheet 底层是 Modal 而不是 Drawer**：位置、尺寸完全由原版的 Tailwind 类决定（`side` + `sm:max-w-[480px]` 等），调用方的宽度类直接生效。
12. **没有离场动画**：所有弹层关闭即卸载（`data-state=closed` 的那组动画类不会被用到）。
13. **`data-state` / `role` / `aria-*`** 尽量与 Radix 一致，原版测试里的选择器（`[role=dialog]`、`[role=menuitem]`、`[role=option]`、`[role=tab]`、`[role=switch]`、`[data-slot=…]`、`[data-state=…]`）可以继续用。Select 的条目多了 `data-value`。
14. **类名顺序**被仓库的 lint（`better-tailwindcss`）重新排过，token 集合与原版一致；`alert` 里的 `calc(var(--spacing)*4)` 被规范化成等价的 `--spacing(4)`。

## 5. 写测试时

`_shared/test-helpers.ts` 提供了一组只给单测用的工具（页面测试可以直接 import）：

```ts
import {
  cleanup,
  keydown,
  mountHost,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
```

- `mountHost({ components, setup, template })`：挂到 `document.body`（弹层是传送出去的，必须挂 body）；`afterEach(cleanup)`。
- 弹层打开 / 关闭后 `await settle()` 再断言（antd 的弹层要过几拍才进 DOM），查询用 `document.body` 范围的 `query` / `queryAll`。
- `userClick(el)` 会依次派发 `pointerdown → mousedown → mouseup → click`，Select / DropdownMenu / Popover 的"点外面关闭"依赖 `pointerdown`。
- 宿主组件请用 `mountHost` 建：自己在测试里直接写 `defineComponent({ components: { Button } })` 会被 lint 拦下（`vue/no-reserved-component-names` 不允许注册 `Button` / `Input` / `Switch` / `Textarea` 这些名字，`vue/one-component-per-file` 不允许一个文件里多次 `defineComponent`）；`mountHost` 内部只有一处 `defineComponent`，两条规则都不会触发。

## 6. 自检页

`__demo__/ui-demo.vue` 把全部封装摆在一页上（含弹窗里套 Select / Combobox / DropdownMenu / Popover / Tooltip 的嵌套场景），可以临时挂到任意路由上看亮 / 暗两套效果。它不被任何页面引用。
