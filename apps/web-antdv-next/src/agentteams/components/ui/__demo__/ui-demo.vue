<script setup lang="ts">
import { ref } from 'vue';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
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
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Toaster } from '@/components/ui/sonner';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { BotIcon, InfoIcon, PlusIcon, TriangleAlertIcon } from '@lucide/vue';

/**
 * `@/components/ui/*` 封装的总览页：每个封装的全部变体 + 典型组合（弹层套弹层）。
 * 仅用于开发期自检，不挂进正式路由。
 */
const BUTTON_VARIANTS = [
  'default',
  'destructive',
  'outline',
  'secondary',
  'ghost',
  'link',
] as const;
const BADGE_VARIANTS = [
  'default',
  'secondary',
  'destructive',
  'outline',
] as const;
const RUNTIMES = [
  { desc: '默认运行时', label: 'OpenClaw', value: 'openclaw' },
  { desc: '轻量运行时', label: 'CoPaw', value: 'copaw' },
  { desc: '实验性', label: 'Hermes', value: 'hermes' },
];
const MANY = Array.from({ length: 40 }, (_, index) => `model-${index + 1}`);
const PROVIDERS = ['higress', 'openai-ark', 'deepseek', 'qwen-max', 'glm-5'];

const text = ref('');
const digits = ref('12');
const note = ref('多行文本');
const switchOn = ref(true);
const progress = ref(40);
const tab = ref('overview');

const selRuntime = ref('');
const selSort = ref('time_desc');
const selModel = ref('model-30');
const selInDialog = ref('');
const comboFree = ref('');
const comboStrict = ref('');

const dialogOpen = ref(false);
const wideOpen = ref(false);
const nestedOpen = ref(false);
const name = ref('');
const log = ref<string[]>([]);

const menuRadio = ref('all');
const menuChecked = ref(true);
const menuDisabled = ref(false);

const popLocked = ref(false);
const popControlled = ref(false);
const hoverOpen = ref(false);
let hoverTimer: ReturnType<typeof setTimeout> | undefined;
function hoverEnter(): void {
  clearTimeout(hoverTimer);
  hoverOpen.value = true;
}
function hoverLeave(): void {
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => {
    hoverOpen.value = false;
  }, 150);
}

/** 受控输入框否决非数字输入（验证"回写"）。 */
function onDigits(next: string): void {
  if (/^\d*$/.test(next)) digits.value = next;
}
</script>

<template>
  <div data-demo-ready class="space-y-8 p-6 text-sm">
    <Toaster />

    <section data-demo="button" class="space-y-3">
      <h2 class="text-base font-semibold">Button / Badge</h2>
      <div class="flex flex-wrap items-center gap-2">
        <Button
          v-for="variant in BUTTON_VARIANTS"
          :key="variant"
          :variant="variant"
          :data-testid="`btn-${variant}`"
        >
          {{ variant }}
        </Button>
        <Button disabled data-testid="btn-disabled">disabled</Button>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Button size="sm" data-testid="btn-sm">sm</Button>
        <Button size="default">default</Button>
        <Button size="lg" data-testid="btn-lg">lg</Button>
        <Button size="icon" aria-label="新增" data-testid="btn-icon">
          <PlusIcon />
        </Button>
        <Button variant="outline" size="sm">
          <PlusIcon />
          带图标
        </Button>
        <Button as="a" href="#demo" variant="link" data-testid="btn-link-a">
          as="a"
        </Button>
        <Button
          variant="ghost"
          size="sm"
          class="h-7 text-xs"
          data-testid="btn-custom"
        >
          调用方类覆盖（h-7 text-xs）
        </Button>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Badge
          v-for="variant in BADGE_VARIANTS"
          :key="variant"
          :variant="variant"
          :data-testid="`badge-${variant}`"
        >
          {{ variant }}
        </Badge>
        <Badge variant="outline" class="gap-1 text-xs">
          <BotIcon />
          带图标
        </Badge>
        <Badge
          variant="secondary"
          class="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
          data-testid="badge-custom"
        >
          Running
        </Badge>
        <Badge as="a" href="#demo" variant="outline">as="a"</Badge>
      </div>
    </section>

    <section data-demo="form" class="space-y-3">
      <h2 class="text-base font-semibold">
        Input / Textarea / Label / Switch / Select / Combobox
      </h2>
      <div class="grid max-w-3xl grid-cols-1 gap-4 sm:grid-cols-2">
        <div class="space-y-2">
          <Label for="demo-text">名称（v-model:value）</Label>
          <Input
            id="demo-text"
            v-model:value="text"
            placeholder="请输入"
            data-testid="input-text"
          />
          <p class="text-xs text-muted-foreground" data-testid="input-echo">
            {{ text }}
          </p>
        </div>
        <div class="space-y-2">
          <Label html-for="demo-digits">只收数字（受控否决）</Label>
          <Input
            id="demo-digits"
            :value="digits"
            data-testid="input-digits"
            @update:value="onDigits"
          />
        </div>
        <div class="space-y-2">
          <Label for="demo-invalid">aria-invalid / disabled</Label>
          <Input id="demo-invalid" aria-invalid="true" value="不合法" />
          <Input disabled placeholder="disabled" />
        </div>
        <div class="space-y-2">
          <Label for="demo-note">备注</Label>
          <Textarea
            id="demo-note"
            v-model:value="note"
            :rows="3"
            data-testid="textarea"
          />
        </div>
        <div class="flex items-center gap-3">
          <Switch
            id="demo-switch"
            v-model:checked="switchOn"
            data-testid="switch"
          />
          <Label for="demo-switch">开关：{{ switchOn ? '开' : '关' }}</Label>
          <Switch disabled aria-label="禁用开关" />
          <Switch :default-checked="true" aria-label="非受控开关" />
        </div>
        <div class="space-y-2">
          <Label for="demo-runtime">运行时（placeholder + 富内容 + 禁用项）</Label>
          <Select v-model:value="selRuntime">
            <SelectTrigger
              id="demo-runtime"
              class="w-full min-w-0"
              data-testid="sel-runtime"
            >
              <SelectValue placeholder="选择运行时" />
            </SelectTrigger>
            <SelectContent data-testid="sel-runtime-content">
              <SelectItem
                v-for="item in RUNTIMES"
                :key="item.value"
                :value="item.value"
                :disabled="item.value === 'hermes'"
              >
                <BotIcon class="text-emerald-500" />
                <span>{{ item.label }}</span>
                <span class="text-xs text-muted-foreground">{{
                  item.desc
                }}</span>
              </SelectItem>
            </SelectContent>
          </Select>
          <p
            class="text-xs text-muted-foreground"
            data-testid="sel-runtime-echo"
          >
            value={{ selRuntime || '(空)' }}
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <Select v-model:value="selSort">
            <SelectTrigger
              class="h-8 w-[140px] text-xs"
              aria-label="排序"
              data-testid="sel-sort"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent class="rounded-xl p-1 shadow-lg" :side-offset="6">
              <SelectGroup>
                <SelectLabel>按时间</SelectLabel>
                <SelectItem value="time_desc" class="text-xs">
                  最新优先
                </SelectItem>
                <SelectItem value="time_asc" class="text-xs">
                  最早优先
                </SelectItem>
              </SelectGroup>
              <SelectSeparator />
              <SelectGroup>
                <SelectLabel>其他</SelectLabel>
                <SelectItem value="name" class="text-xs">按名称</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select v-model:value="selModel">
            <SelectTrigger
              size="sm"
              class="min-w-28 text-xs"
              aria-label="模型"
              data-testid="sel-model"
            >
              <SelectValue placeholder="选择版本">
                <span v-if="selModel" class="font-mono">{{ selModel }}</span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent data-testid="sel-model-content">
              <SelectItem v-for="item in MANY" :key="item" :value="item">
                {{ item }}
              </SelectItem>
            </SelectContent>
          </Select>
          <Select disabled default-value="a">
            <SelectTrigger class="w-32" data-testid="sel-disabled">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="a">整体禁用</SelectItem>
            </SelectContent>
          </Select>
          <Select default-value="b" name="demo-uncontrolled">
            <SelectTrigger class="w-36" data-testid="sel-uncontrolled">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="a">非受控 A</SelectItem>
              <SelectItem value="b">非受控 B</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="space-y-2">
          <Label for="demo-combo">Combobox（可自由输入）</Label>
          <Combobox
            id="demo-combo"
            v-model:value="comboFree"
            :options="PROVIDERS"
            placeholder="选择或输入"
            aria-label="provider"
          />
          <p class="text-xs text-muted-foreground" data-testid="combo-echo">
            value={{ comboFree || '(空)' }}
          </p>
        </div>
        <div class="space-y-2">
          <Label for="demo-combo-strict">Combobox（allowCustom=false）</Label>
          <Combobox
            id="demo-combo-strict"
            v-model:value="comboStrict"
            :options="PROVIDERS"
            :allow-custom="false"
            placeholder="只能从候选里选"
            aria-label="strict-provider"
            input-class="font-mono text-xs"
          />
          <p
            class="text-xs text-muted-foreground"
            data-testid="combo-strict-echo"
          >
            value={{ comboStrict || '(空)' }}
          </p>
        </div>
      </div>
    </section>

    <section data-demo="display" class="space-y-3">
      <h2 class="text-base font-semibold">
        Card / Alert / Separator / Skeleton / Progress / Avatar
      </h2>
      <div class="grid max-w-5xl grid-cols-1 gap-4 md:grid-cols-3">
        <Card data-testid="card-default">
          <CardHeader>
            <CardTitle>default</CardTitle>
            <CardDescription>bg-card + shadow-card</CardDescription>
            <CardAction>
              <Button variant="ghost" size="sm">操作</Button>
            </CardAction>
          </CardHeader>
          <CardContent>卡片内容</CardContent>
          <CardFooter class="text-xs text-muted-foreground">footer</CardFooter>
        </Card>
        <Card variant="elevated" data-testid="card-elevated">
          <CardHeader>
            <CardTitle>elevated</CardTitle>
            <CardDescription>ring-1 ring-border</CardDescription>
          </CardHeader>
          <CardContent class="space-y-2">
            <Skeleton class="h-4 w-3/4" data-testid="skeleton" />
            <Skeleton class="h-4 w-1/2" />
          </CardContent>
        </Card>
        <Card
          variant="glass"
          class="glass-card hover-lift"
          data-testid="card-glass"
        >
          <CardContent class="space-y-3 p-4">
            <div class="flex items-center gap-2">
              <Avatar>
                <AvatarImage
                  src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32'%3E%3Crect width='32' height='32' fill='%2310b981'/%3E%3C/svg%3E"
                  alt="头像"
                />
                <AvatarFallback>AB</AvatarFallback>
              </Avatar>
              <Avatar class="size-10" data-testid="avatar-fallback">
                <AvatarImage src="/__not_found__.png" alt="" />
                <AvatarFallback class="bg-emerald-500/10 text-emerald-600">
                  柴
                </AvatarFallback>
              </Avatar>
              <span>glass + Avatar</span>
            </div>
            <Separator />
            <div class="flex h-5 items-center gap-2 text-xs">
              <span>左</span>
              <Separator orientation="vertical" />
              <span>右</span>
            </div>
            <Progress :value="progress" data-testid="progress" />
            <div class="flex gap-2">
              <Button size="sm" variant="outline" @click="progress = 100">
                100%
              </Button>
              <Button size="sm" variant="outline" @click="progress = 40">
                40%
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
      <div class="grid max-w-5xl grid-cols-1 gap-4 md:grid-cols-2">
        <Alert data-testid="alert-default">
          <InfoIcon />
          <AlertTitle>提示</AlertTitle>
          <AlertDescription>默认样式的 Alert，带图标。</AlertDescription>
        </Alert>
        <Alert variant="destructive" data-testid="alert-destructive">
          <TriangleAlertIcon />
          <AlertTitle>出错了</AlertTitle>
          <AlertDescription>destructive 样式的 Alert。</AlertDescription>
        </Alert>
      </div>
    </section>

    <section data-demo="table" class="space-y-3">
      <h2 class="text-base font-semibold">Table / Tabs / ScrollArea</h2>
      <div class="grid max-w-5xl grid-cols-1 gap-4 md:grid-cols-2">
        <Table data-testid="table">
          <TableCaption>成员列表</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>名称</TableHead>
              <TableHead>运行时</TableHead>
              <TableHead class="text-right">任务数</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow v-for="item in RUNTIMES" :key="item.value">
              <TableCell class="font-medium">{{ item.label }}</TableCell>
              <TableCell>{{ item.desc }}</TableCell>
              <TableCell class="text-right">3</TableCell>
            </TableRow>
            <TableRow data-state="selected">
              <TableCell colspan="3">data-state=selected 的行</TableCell>
            </TableRow>
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colspan="2">合计</TableCell>
              <TableCell class="text-right">9</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
        <div class="space-y-4">
          <Tabs v-model:value="tab" data-testid="tabs">
            <TabsList>
              <TabsTrigger value="overview">概览</TabsTrigger>
              <TabsTrigger value="members">成员</TabsTrigger>
              <TabsTrigger value="off" disabled>禁用</TabsTrigger>
            </TabsList>
            <TabsContent value="overview" class="rounded-md border p-3">
              概览面板
            </TabsContent>
            <TabsContent value="members" class="rounded-md border p-3">
              成员面板
            </TabsContent>
          </Tabs>
          <ScrollArea class="h-28 rounded-md border" data-testid="scroll-area">
            <div class="space-y-1 p-3">
              <p v-for="item in MANY" :key="item" class="text-xs">{{ item }}</p>
            </div>
          </ScrollArea>
        </div>
      </div>
    </section>

    <section data-demo="tooltip" class="flex flex-wrap items-center gap-4">
      <h2 class="w-full text-base font-semibold">Tooltip</h2>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger>
            <Button variant="outline" data-testid="tip-btn">悬停我</Button>
          </TooltipTrigger>
          <TooltipContent>
            <p>默认 top</p>
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger>
            <span class="cursor-help text-xs" data-testid="tip-span">
              span 触发
            </span>
          </TooltipTrigger>
          <TooltipContent side="right">右侧提示</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger>
            <Button disabled data-testid="tip-disabled">禁用按钮</Button>
          </TooltipTrigger>
          <TooltipContent>禁用按钮上的提示</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger>
            <button type="button" class="underline" data-testid="tip-long">
              长文本
            </button>
          </TooltipTrigger>
          <TooltipContent
            class="max-w-sm text-xs leading-relaxed"
            side="bottom"
          >
            这是一段比较长的说明文字，用来验证 max-w-sm 生效后会自动换行，
            而不是把提示撑成一整行。This is a long explanation to verify
            wrapping.
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </section>

    <section data-demo="popover" class="flex flex-wrap items-center gap-4">
      <h2 class="w-full text-base font-semibold">Popover</h2>
      <Popover>
        <PopoverTrigger>
          <Button variant="outline" data-testid="pop-basic">Popover</Button>
        </PopoverTrigger>
        <PopoverContent data-testid="pop-basic-content">
          <div class="space-y-2">
            <p class="text-sm font-medium">默认 bottom / center</p>
            <Input placeholder="第一个可聚焦元素" data-testid="pop-input" />
            <Button size="sm" data-testid="pop-inner-btn">按钮</Button>
          </div>
        </PopoverContent>
      </Popover>

      <Popover
        :open="popControlled"
        @update:open="(next) => !popLocked && (popControlled = next)"
      >
        <PopoverTrigger>
          <Button
            variant="ghost"
            size="sm"
            class="h-7 text-xs"
            data-testid="pop-end"
          >
            受控 align=end
          </Button>
        </PopoverTrigger>
        <PopoverContent
          class="w-56 p-2"
          align="end"
          data-testid="pop-end-content"
        >
          <p class="px-2 py-1 text-xs font-medium text-muted-foreground">
            可添加的 Workers
          </p>
          <button
            type="button"
            class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted/50"
            @click="popControlled = false"
          >
            worker-a（点击后关闭）
          </button>
        </PopoverContent>
      </Popover>
      <label class="flex items-center gap-1 text-xs">
        <input v-model="popLocked" type="checkbox" data-testid="pop-lock" />
        锁定（否决开关）
      </label>

      <Popover>
        <PopoverTrigger>
          <Button variant="outline" data-testid="pop-top">top / start</Button>
        </PopoverTrigger>
        <PopoverContent side="top" align="start" class="w-40 p-2 text-xs">
          side=top align=start
        </PopoverContent>
      </Popover>

      <Popover v-model:open="hoverOpen">
        <PopoverAnchor>
          <div
            class="cursor-default rounded-md border px-3 py-1.5"
            data-testid="pop-anchor"
            tabindex="0"
            @mouseenter="hoverEnter"
            @mouseleave="hoverLeave"
          >
            悬停卡片（Anchor）
          </div>
        </PopoverAnchor>
        <PopoverContent
          v-if="hoverOpen"
          side="right"
          align="start"
          :side-offset="8"
          :collision-padding="12"
          class="w-72 max-w-[85vw] p-3"
          data-testid="pop-anchor-content"
          data-presence-card="demo"
          @mouseenter="hoverEnter"
          @mouseleave="hoverLeave"
          @open-auto-focus="(event: Event) => event.preventDefault()"
        >
          <p class="text-sm font-medium">worker-demo</p>
          <p class="text-xs text-muted-foreground">
            side=right align=start sideOffset=8，打开时不抢焦点。
          </p>
        </PopoverContent>
      </Popover>
    </section>

    <section
      data-demo="dropdown-menu"
      class="flex flex-wrap items-center gap-4"
    >
      <h2 class="w-full text-base font-semibold">DropdownMenu</h2>
      <DropdownMenu>
        <DropdownMenuTrigger data-testid="menu-text">
          文本触发
        </DropdownMenuTrigger>
        <DropdownMenuContent data-testid="menu-text-content">
          <DropdownMenuItem>默认居中对齐</DropdownMenuItem>
          <DropdownMenuItem>Beta</DropdownMenuItem>
          <DropdownMenuItem>Gamma</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <span class="w-40"></span>
      <DropdownMenu>
        <DropdownMenuTrigger>
          <Button
            variant="ghost"
            size="icon"
            aria-label="更多操作"
            data-testid="menu-basic"
            :disabled="menuDisabled"
          >
            ⋯
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          class="w-48"
          data-testid="menu-basic-content"
          @click="(event: MouseEvent) => event.stopPropagation()"
        >
          <DropdownMenuLabel>操作</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem @select="log.push('topology')">
              查看拓扑
              <DropdownMenuShortcut>⌘T</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem @select="log.push('edit')">编辑</DropdownMenuItem>
            <DropdownMenuItem disabled @select="log.push('never')">
              禁用项
            </DropdownMenuItem>
            <DropdownMenuItem
              @select="
                (event: Event) => {
                  event.preventDefault();
                  log.push('keep');
                }
              "
            >
              选中后不关闭
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            class="text-red-600 focus:text-red-600 dark:text-red-400 dark:focus:text-red-400"
            @click="log.push('click-delete')"
          >
            删除（onClick + 自定义类）
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" @select="log.push('destroy')">
            删除（destructive）
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger>
          <Button variant="outline" size="sm" data-testid="menu-radio">
            筛选：{{ menuRadio }}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          class="max-h-[70dvh] w-72 max-w-[90vw] overflow-y-auto"
          data-testid="menu-radio-content"
        >
          <DropdownMenuLabel>范围</DropdownMenuLabel>
          <DropdownMenuRadioGroup v-model:value="menuRadio">
            <DropdownMenuRadioItem value="all" class="cursor-pointer text-xs">
              全部
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="mine" class="items-start py-3">
              <div>
                <div class="font-medium">我的</div>
                <div class="text-xs text-muted-foreground">两行内容的条目</div>
              </div>
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="none" disabled>
              不可选
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem v-model:checked="menuChecked">
            显示已归档
          </DropdownMenuCheckboxItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger inset>更多</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem @select="log.push('sub-a')">
                子项 A
              </DropdownMenuItem>
              <DropdownMenuItem @select="log.push('sub-b')">
                子项 B
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>

      <label class="flex items-center gap-1 text-xs">
        <input
          v-model="menuDisabled"
          type="checkbox"
          data-testid="menu-disable"
        />
        禁用第一个触发按钮
      </label>
    </section>

    <section data-demo="dialog" class="flex flex-wrap gap-2">
      <h2 class="w-full text-base font-semibold">
        Dialog / AlertDialog / Sheet
      </h2>
      <Button data-testid="dialog-open" @click="dialogOpen = true">
        受控 Dialog
      </Button>
      <Dialog v-model:open="dialogOpen">
        <DialogContent data-testid="dialog-basic">
          <DialogHeader>
            <DialogTitle>编辑成员</DialogTitle>
            <DialogDescription>修改后点击保存。</DialogDescription>
          </DialogHeader>
          <Input v-model:value="name" placeholder="名称" />
          <DialogFooter>
            <DialogClose>
              <Button variant="outline">取消</Button>
            </DialogClose>
            <Button @click="dialogOpen = false">保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog v-model:open="wideOpen">
        <DialogTrigger>
          <Button variant="outline" data-testid="dialog-wide-open">
            宽 Dialog（sm:max-w-3xl）
          </Button>
        </DialogTrigger>
        <DialogContent class="sm:max-w-3xl" data-testid="dialog-wide">
          <DialogHeader>
            <DialogTitle>宽弹窗</DialogTitle>
            <DialogDescription>调用方的宽度类直接生效。</DialogDescription>
          </DialogHeader>
          <div class="h-[1200px] rounded-md border border-dashed p-4">
            很高的内容，弹窗自身滚动。
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog>
        <AlertDialogTrigger>
          <Button variant="destructive" data-testid="alert-open">删除…</Button>
        </AlertDialogTrigger>
        <AlertDialogContent data-testid="alert-content">
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除？</AlertDialogTitle>
            <AlertDialogDescription>此操作不可撤销。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel @click="log.push('cancel')">
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              class="bg-destructive text-white hover:bg-destructive/90"
              @click="log.push('confirm')"
            >
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog v-model:open="nestedOpen">
        <DialogTrigger>
          <Button variant="outline" data-testid="nested-open">
            弹窗里套弹层
          </Button>
        </DialogTrigger>
        <DialogContent data-testid="nested-dialog">
          <DialogHeader>
            <DialogTitle>弹窗里的 Select / 菜单 / 浮层</DialogTitle>
            <DialogDescription>
              弹层要盖在弹窗上面，Esc 先关弹层、再关弹窗。
            </DialogDescription>
          </DialogHeader>
          <div class="grid gap-3">
            <Select v-model:value="selInDialog">
              <SelectTrigger class="w-full min-w-0" data-testid="nested-select">
                <SelectValue placeholder="选择运行时" />
              </SelectTrigger>
              <SelectContent data-testid="nested-select-content">
                <SelectItem
                  v-for="item in RUNTIMES"
                  :key="item.value"
                  :value="item.value"
                >
                  {{ item.label }}
                </SelectItem>
              </SelectContent>
            </Select>
            <Combobox
              v-model:value="comboFree"
              :options="PROVIDERS"
              aria-label="nested-provider"
              placeholder="弹窗里的 Combobox"
            />
            <div class="flex flex-wrap items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger>
                  <Button variant="outline" size="sm" data-testid="nested-menu">
                    菜单
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent data-testid="nested-menu-content">
                  <DropdownMenuItem @select="log.push('nested-item')">
                    条目
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Popover>
                <PopoverTrigger>
                  <Button variant="outline" size="sm" data-testid="nested-pop">
                    Popover
                  </Button>
                </PopoverTrigger>
                <PopoverContent class="w-64" data-testid="nested-pop-content">
                  <Select default-value="a">
                    <SelectTrigger
                      class="w-full"
                      data-testid="nested-pop-select"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent data-testid="nested-pop-select-content">
                      <SelectItem value="a">浮层里的 Select A</SelectItem>
                      <SelectItem value="b">浮层里的 Select B</SelectItem>
                    </SelectContent>
                  </Select>
                </PopoverContent>
              </Popover>
              <Tooltip>
                <TooltipTrigger>
                  <Button variant="ghost" size="sm" data-testid="nested-tip">
                    提示
                  </Button>
                </TooltipTrigger>
                <TooltipContent>弹窗里的提示</TooltipContent>
              </Tooltip>
            </div>
          </div>
          <DialogFooter>
            <DialogClose>
              <Button variant="outline">关闭</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Sheet>
        <SheetTrigger>
          <Button variant="secondary" data-testid="sheet-open">Sheet</Button>
        </SheetTrigger>
        <SheetContent data-testid="sheet-content" class="sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>任务详情</SheetTitle>
            <SheetDescription>右侧抽屉。</SheetDescription>
          </SheetHeader>
          <div class="px-4">内容</div>
          <SheetFooter>
            <SheetClose>
              <Button variant="outline">关闭</Button>
            </SheetClose>
          </SheetFooter>
        </SheetContent>
      </Sheet>
      <Sheet>
        <SheetTrigger>
          <Button variant="secondary" data-testid="sheet-left-open">
            Sheet（left）
          </Button>
        </SheetTrigger>
        <SheetContent side="left" data-testid="sheet-left-content">
          <SheetHeader>
            <SheetTitle>左侧抽屉</SheetTitle>
            <SheetDescription>side=left。</SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>
      <span data-testid="log">{{ log.join(',') }}</span>
    </section>
  </div>
</template>
