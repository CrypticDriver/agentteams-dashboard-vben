import type { ShallowRef } from 'vue';

import type { G3DPalette } from './palette';

import {
  cleanup,
  mountHost,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useGraph3DPalette } from './palette';

const LIGHT: G3DPalette = {
  surface: '#ffffff',
  label: '#292522',
  labelBackground: '#fffdfb',
  labelBorder: '#ffc58f',
  root: '#ff7f16',
  active: '#d9650b',
  muted: '#c7bfb8',
  isDark: false,
};
const DARK: G3DPalette = {
  surface: '#141414',
  label: 'rgba(255,255,255,0.88)',
  labelBackground: '#2a2622',
  labelBorder: 'rgba(255,127,22,0.55)',
  root: '#ff7f16',
  active: '#ff8a33',
  muted: '#57534e',
  isDark: true,
};

function mountPalette() {
  const holder: {
    atSetup?: G3DPalette;
    palette?: Readonly<ShallowRef<G3DPalette>>;
  } = {};
  const wrapper = mountHost({
    setup() {
      const palette = useGraph3DPalette();
      holder.palette = palette;
      holder.atSetup = palette.value;
      return {};
    },
    template: '<div></div>',
  });
  return {
    atSetup: () => holder.atSetup,
    current: () => holder.palette?.value,
    wrapper,
  };
}

/** 让根元素的 --background / --foreground 有值，并让探针 span 解析出给定颜色。 */
function stubComputedStyle(vars: Record<string, string>, resolved: string) {
  const real = window.getComputedStyle.bind(window);
  const probes: Element[] = [];
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
    if (el === document.documentElement) {
      return {
        getPropertyValue: (name: string) => vars[name] ?? '',
      } as CSSStyleDeclaration;
    }
    if (el.tagName === 'SPAN' && el.parentElement === document.body) {
      probes.push(el);
      return { color: resolved } as CSSStyleDeclaration;
    }
    return real(el, pseudo);
  });
  return probes;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.classList.remove('dark');
  document.documentElement.removeAttribute('style');
});

describe('useGraph3DPalette', () => {
  it('挂载前是回退色，挂载后读当前主题（无 CSS 变量时取浅色回退）', () => {
    const p = mountPalette();
    expect(p.atSetup()).toEqual(LIGHT);
    expect(p.current()).toEqual(LIGHT);
    // 挂载后是重新读出来的对象，不再是回退常量本身
    expect(p.current()).not.toBe(p.atSetup());
  });

  it('根元素带 .dark：取深色档固定值', () => {
    document.documentElement.classList.add('dark');
    const p = mountPalette();
    expect(p.atSetup()).toEqual(LIGHT);
    expect(p.current()).toEqual(DARK);
  });

  it('--background / --foreground 有值时经探针解析成浏览器序列化的颜色', () => {
    const probes = stubComputedStyle(
      { '--background': ' oklch(0.2 0 0) ', '--foreground': 'oklch(0.9 0 0)' },
      'rgb(10, 20, 30)',
    );
    const p = mountPalette();
    expect(p.current()).toEqual({
      ...LIGHT,
      label: 'rgb(10, 20, 30)',
      surface: 'rgb(10, 20, 30)',
    });
    // 两个变量各探一次，写进探针的是去掉首尾空白的原值，用完即移除
    expect(probes).toHaveLength(2);
    expect((probes[0] as HTMLElement).style.color).not.toBe(' oklch(0.2 0 0) ');
    expect(document.body.querySelectorAll('span')).toHaveLength(0);
  });

  it('根元素 class / style 变化后刷新', async () => {
    const p = mountPalette();
    expect(p.current()).toEqual(LIGHT);

    document.documentElement.classList.add('dark');
    await settle();
    expect(p.current()).toEqual(DARK);

    const before = p.current();
    document.documentElement.style.setProperty('--radius', '4px');
    await settle();
    expect(p.current()).toEqual(DARK);
    expect(p.current()).not.toBe(before);
  });

  it('系统深浅色变化时刷新，卸载时摘掉监听', () => {
    const mq = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const matchMedia = vi.fn(() => mq);
    vi.stubGlobal('matchMedia', matchMedia);
    const p = mountPalette();
    expect(matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
    expect(mq.addEventListener).toHaveBeenCalledTimes(1);
    const [type, listener] = mq.addEventListener.mock.calls[0] as [
      string,
      () => void,
    ];
    expect(type).toBe('change');

    const before = p.current();
    listener();
    expect(p.current()).not.toBe(before);

    p.wrapper.unmount();
    expect(mq.removeEventListener).toHaveBeenCalledWith('change', listener);
  });

  it('卸载后不再跟随根元素变化', async () => {
    const p = mountPalette();
    p.wrapper.unmount();
    document.documentElement.classList.add('dark');
    await settle();
    expect(p.current()).toEqual(LIGHT);
  });
});
