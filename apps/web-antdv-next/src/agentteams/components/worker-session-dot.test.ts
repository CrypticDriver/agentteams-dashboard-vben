import { cleanup, mountHost, must } from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import WorkerSessionCornerDot from './worker-session-dot-corner.vue';
import WorkerSessionRunningDot from './worker-session-dot-running.vue';
import WorkerSessionDot from './worker-session-dot.vue';

afterEach(cleanup);

const components = {
  WorkerSessionCornerDot,
  WorkerSessionDot,
  WorkerSessionRunningDot,
};

function render(template: string): HTMLElement {
  mountHost({
    components,
    template: `<div data-testid="host">${template}</div>`,
  });
  return must('[data-testid="host"]');
}

describe('WorkerSessionDot', () => {
  it('running：蓝色 + 呼吸动效类', () => {
    const dot = render(`<WorkerSessionDot state="running" class="ml-1" />`)
      .firstElementChild as HTMLElement;
    expect(dot.getAttribute('role')).toBe('img');
    expect(dot.getAttribute('aria-label')).toBe('运行中');
    expect(dot.getAttribute('title')).toBe('运行中');
    expect(dot.classList.contains('wt-session-pulse')).toBe(true);
    expect(dot.classList.contains('ml-1')).toBe(true);
    expect(dot.style.backgroundColor).toBe('rgb(59, 130, 246)');
  });

  it('done / idle：静态，各自的颜色与文案', () => {
    const done = render(`<WorkerSessionDot state="done" />`)
      .firstElementChild as HTMLElement;
    expect(done.getAttribute('aria-label')).toBe('运行完成');
    expect(done.classList.contains('wt-session-pulse')).toBe(false);
    expect(done.style.backgroundColor).toBe('rgb(82, 196, 26)');
    cleanup();

    const idle = render(`<WorkerSessionDot state="idle" />`)
      .firstElementChild as HTMLElement;
    expect(idle.getAttribute('aria-label')).toBe('无任务');
    expect(idle.style.backgroundColor).toBe('var(--muted-foreground)');
  });
});

describe('WorkerSessionRunningDot', () => {
  it('running=false 什么都不渲染；true 渲染运行中圆点', () => {
    expect(
      render(`<WorkerSessionRunningDot :running="false" />`).querySelector(
        'span',
      ),
    ).toBeNull();
    cleanup();

    const host = render(`<WorkerSessionRunningDot :running="true" />`);
    expect(host.querySelector('span')?.getAttribute('aria-label')).toBe(
      '运行中',
    );
  });
});

describe('WorkerSessionCornerDot', () => {
  it('三种状态的类与文案；缺省描边 ring-background', () => {
    const running = render(`<WorkerSessionCornerDot state="running" />`)
      .firstElementChild as HTMLElement;
    expect(running.getAttribute('aria-label')).toBe('运行中');
    expect(running.getAttribute('title')).toBe('运行中');
    expect(running.className).toBe(
      'absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-background worker-status-breathe bg-sky-500',
    );
    cleanup();

    const done = render(`<WorkerSessionCornerDot state="done" />`)
      .firstElementChild as HTMLElement;
    expect(done.getAttribute('aria-label')).toBe('已完成（10 分钟内）');
    expect(done.classList.contains('bg-emerald-500')).toBe(true);
    cleanup();

    const idle = render(`<WorkerSessionCornerDot state="idle" />`)
      .firstElementChild as HTMLElement;
    expect(idle.getAttribute('aria-label')).toBe('空闲');
    expect(idle.classList.contains('bg-zinc-400/70')).toBe(true);
  });

  it('ringClassName 可改', () => {
    const dot = render(
      `<WorkerSessionCornerDot state="idle" ring-class-name="ring-card" />`,
    ).firstElementChild as HTMLElement;
    expect(dot.classList.contains('ring-card')).toBe(true);
    expect(dot.classList.contains('ring-background')).toBe(false);
  });
});
