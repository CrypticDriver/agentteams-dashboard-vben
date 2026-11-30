import { cva } from 'class-variance-authority';

export type ButtonVariant =
  | 'default'
  | 'destructive'
  | 'ghost'
  | 'link'
  | 'outline'
  | 'secondary';

export type ButtonSize = 'default' | 'icon' | 'lg' | 'sm';

export const buttonVariants = cva(
  // 触控命中外框：窄屏（<sm）一律 ≥44×44，桌面回落到各 size 的视觉尺寸
  // （min-h-11/min-w-11 压过 h-*/size-* 覆盖，图标按钮由此成为 44×44）。
  "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 focus-visible:border-ring focus-visible:ring-ring/50 inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-all outline-none focus-visible:ring-[3px] active:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-busy:cursor-progress sm:min-h-0 sm:min-w-0 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs',
        destructive:
          'bg-destructive dark:bg-destructive/60 dark:focus-visible:ring-destructive/40 focus-visible:ring-destructive/20 hover:bg-destructive/90 text-white shadow-xs',
        outline:
          'bg-background dark:bg-input/30 dark:border-input dark:hover:bg-input/50 hover:bg-accent hover:text-accent-foreground border shadow-xs',
        secondary:
          'bg-secondary hover:bg-secondary/80 text-secondary-foreground shadow-xs',
        ghost:
          'dark:hover:bg-accent/50 hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2 has-[>svg]:px-3',
        sm: 'h-8 gap-1.5 rounded-md px-3 has-[>svg]:px-2.5',
        lg: 'h-10 rounded-md px-6 has-[>svg]:px-4',
        icon: 'size-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);
