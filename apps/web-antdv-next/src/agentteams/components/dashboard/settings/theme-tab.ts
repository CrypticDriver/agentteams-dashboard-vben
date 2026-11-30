// Settings → 外观 tab 的预设数据。原版写在 `theme-tab.tsx` 里、不导出；
// 主体与编辑器拆成两个 SFC 后都要用，按约定放到同名 `.ts`。

export const LIGHT_PRESET: Record<string, string> = {
  '--primary': '#25282d',
  '--primary-foreground': '#ffffff',
  '--background': '#ffffff',
  '--foreground': '#22252a',
  '--card': '#ffffff',
  '--card-foreground': '#22252a',
  '--popover': '#ffffff',
  '--popover-foreground': '#22252a',
  '--secondary': '#f1f2f4',
  '--secondary-foreground': '#22252a',
  '--muted': '#f1f2f4',
  '--muted-foreground': '#6f747d',
  '--accent': '#eceef1',
  '--accent-foreground': '#22252a',
  '--border': '#e5e7eb',
  '--input': '#d4d7dc',
  '--ring': '#858b94',
  '--destructive': '#ef4444',
  '--destructive-foreground': '#ffffff',
};

export const DARK_PRESET: Record<string, string> = {
  '--primary': '#e9ebef',
  '--primary-foreground': '#24262c',
  '--background': '#1b1d22',
  '--foreground': '#eeeff3',
  '--card': '#22252b',
  '--card-foreground': '#eeeff3',
  '--popover': '#25282e',
  '--popover-foreground': '#eeeff3',
  '--secondary': '#2b2e35',
  '--secondary-foreground': '#eeeff3',
  '--muted': '#2b2e35',
  '--muted-foreground': '#a5aab4',
  '--accent': '#2d3037',
  '--accent-foreground': '#eeeff3',
  '--border': '#34373e',
  '--input': '#41464f',
  '--ring': '#9198a4',
  '--destructive': '#f87171',
  '--destructive-foreground': '#ffffff',
};

/** Quick color scheme presets for one-click application. */
export const COLOR_SCHEMES: Record<
  string,
  { label: string; variables: Record<string, string> }
> = {
  emerald: {
    label: '翠绿',
    variables: {
      '--primary': '#10b981',
      // Dark foreground: white on #10b981 is only ~2.5:1 (UI-05).
      '--primary-foreground': '#052e16',
      '--background': '#0a0a0a',
      '--foreground': '#fafafa',
      '--card': '#171717',
      '--card-foreground': '#fafafa',
      '--destructive': '#f87171',
      '--border': '#3f3f46',
    },
  },
  ocean: {
    label: '深海',
    variables: {
      '--primary': '#3b82f6',
      '--primary-foreground': '#ffffff',
      '--background': '#0f172a',
      '--foreground': '#f1f5f9',
      '--card': '#1e293b',
      '--card-foreground': '#f1f5f9',
      '--destructive': '#ef4444',
      '--border': '#334155',
    },
  },
  amber: {
    label: '琥珀',
    variables: {
      '--primary': '#f59e0b',
      '--primary-foreground': '#ffffff',
      '--background': '#1c1917',
      '--foreground': '#fafaf9',
      '--card': '#292524',
      '--card-foreground': '#fafaf9',
      '--destructive': '#ef4444',
      '--border': '#44403c',
    },
  },
  violet: {
    label: '紫罗兰',
    variables: {
      '--primary': '#8b5cf6',
      '--primary-foreground': '#ffffff',
      '--background': '#0d0b14',
      '--foreground': '#faf5ff',
      '--card': '#1e1a2e',
      '--card-foreground': '#faf5ff',
      '--destructive': '#f43f5e',
      '--border': '#2d2640',
    },
  },
  slate: {
    label: '石板',
    variables: {
      '--primary': '#64748b',
      '--primary-foreground': '#ffffff',
      '--background': '#0f172a',
      '--foreground': '#f8fafc',
      '--card': '#1e293b',
      '--card-foreground': '#f8fafc',
      '--destructive': '#ef4444',
      '--border': '#334155',
    },
  },
};
