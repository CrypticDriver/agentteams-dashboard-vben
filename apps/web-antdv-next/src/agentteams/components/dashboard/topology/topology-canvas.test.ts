import type {
  ManagerResponse,
  TeamResponse,
  WorkerResponse,
} from '@/lib/agentteams-api';

import {
  cleanup,
  mountHost,
  must,
  queryAll,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import TopologyCanvas from './topology-canvas.vue';

// jsdom 没有 ResizeObserver：装一个能手动触发回调的替身。
class ResizeObserverStub {
  static instances: ResizeObserverStub[] = [];
  disconnect = vi.fn();
  observe = vi.fn();
  unobserve = vi.fn();
  constructor(private readonly callback: ResizeObserverCallback) {
    ResizeObserverStub.instances.push(this);
  }
  emit(width: number, height: number): void {
    this.callback(
      [{ contentRect: { height, width } } as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    );
  }
}

beforeEach(() => {
  ResizeObserverStub.instances = [];
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// 组件只读 name / phase / team / teamName / leaderName，其余字段与布局无关。
const managers = [
  { name: 'mgr-a', phase: 'Running' },
] as unknown as ManagerResponse[];
const teams = [
  {
    name: 'team-x',
    teamName: '研发一组',
    phase: 'Active',
    leaderName: 'mgr-a',
  },
  { name: 'team-y', teamName: '', phase: 'Pending', leaderName: '' },
  { name: 'team-z', teamName: '孤儿组', phase: 'Weird', leaderName: 'ghost' },
] as unknown as TeamResponse[];
const workers = [
  { name: 'w-1', phase: 'Running', team: '研发一组' },
  { name: 'w-2', phase: 'Failed', team: 'team-y' },
  { name: 'worker-with-long-name', phase: 'Sleeping', team: '' },
  { name: 'w-4', phase: 'Stopped', team: 'no-such-team' },
] as unknown as WorkerResponse[];

function mountCanvas(override?: {
  managers: typeof managers;
  teams: typeof teams;
  workers: typeof workers;
}) {
  const data = override ?? { managers, teams, workers };
  return mountHost({
    components: { TopologyCanvas },
    setup: () => data,
    template: `<TopologyCanvas :workers="workers" :teams="teams" :managers="managers" />`,
  });
}

function group(label: string): SVGGElement {
  const found = [...document.querySelectorAll('g')].find((g) =>
    g.querySelector('title')?.textContent?.trim().startsWith(`${label}（`),
  );
  if (!found) throw new Error(`找不到节点：${label}`);
  return found;
}

function num(el: Element | null | undefined, name: string): number {
  return Number(el?.getAttribute(name));
}

describe('TopologyCanvas', () => {
  it('初始 800×400：三层标签、节点坐标与半径', () => {
    mountCanvas();
    const svg = must('svg');
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe(
      '集群拓扑图：Manager → Team → Worker 三层节点与连线',
    );
    expect(svg.getAttribute('width')).toBe('800');
    expect(svg.getAttribute('height')).toBe('400');
    expect(svg.parentElement?.className).toBe(
      'w-full h-[400px] border border-border rounded-lg bg-card/30 overflow-hidden',
    );

    const labels = queryAll('svg > text');
    expect(labels.map((label) => label.textContent?.trim())).toEqual([
      'Managers',
      'Teams',
      'Workers',
    ]);
    expect(labels.map((label) => num(label, 'y'))).toEqual([30, 150, 290]);

    // 单个 manager 居中；多个 team / worker 等分。
    const manager = group('mgr-a');
    const [ring, main] = manager.querySelectorAll('circle');
    expect(manager.querySelector('title')?.textContent?.trim()).toBe(
      'mgr-a（manager / Running）',
    );
    expect(num(main, 'cx')).toBe(400);
    expect(num(main, 'cy')).toBe(40);
    expect(num(main, 'r')).toBe(14);
    expect(main?.getAttribute('fill')).toBe('#8b5cf6');
    expect(main?.getAttribute('stroke')).toBe('transparent');
    expect(num(ring, 'r')).toBe(17);
    expect(ring?.getAttribute('fill')).toBe('#10b981');
    expect(ring?.getAttribute('opacity')).toBe('0.3');

    const team = group('研发一组');
    expect(num(team.querySelectorAll('circle')[1], 'cx')).toBe(200);
    expect(num(team.querySelectorAll('circle')[1], 'cy')).toBe(160);
    expect(num(team.querySelectorAll('circle')[1], 'r')).toBe(12);
    // teamName 为空时回落到 name；未知 phase 用灰色。
    expect(group('team-y').querySelector('title')?.textContent?.trim()).toBe(
      'team-y（team / Pending）',
    );
    expect(
      group('孤儿组').querySelectorAll('circle')[0]?.getAttribute('fill'),
    ).toBe('#6b7280');

    const worker = group('w-2');
    expect(num(worker.querySelectorAll('circle')[1], 'cx')).toBe(320);
    expect(num(worker.querySelectorAll('circle')[1], 'cy')).toBe(300);
    expect(num(worker.querySelectorAll('circle')[1], 'r')).toBe(8);
    expect(worker.querySelectorAll('circle')[0]?.getAttribute('fill')).toBe(
      '#ef4444',
    );
    expect(worker.querySelector('text')?.style.fontSize).toBe('8px');
    expect(team.querySelector('text')?.style.fontSize).toBe('10px');
    expect(num(worker.querySelector('text'), 'y')).toBe(300 + 8 + 14);
    expect(worker.querySelector('text')?.getAttribute('text-anchor')).toBe(
      'middle',
    );
  });

  it('标签超过 12 个字符截成前 10 个加省略号', () => {
    mountCanvas();
    expect(
      group('worker-with-long-name').querySelector('text')?.textContent?.trim(),
    ).toBe('worker-wit…');
    expect(group('w-1').querySelector('text')?.textContent?.trim()).toBe('w-1');
  });

  it('连线：manager→team、team→worker（按 teamName 或 name 匹配）；端点不存在的不画', () => {
    mountCanvas();
    const lines = queryAll('line');
    // mgr-a→team-x、team-x→w-1、team-y→w-2；ghost→team-z 与 no-such-team 不画。
    expect(lines).toHaveLength(3);
    const coords = lines.map((line) => [
      num(line, 'x1'),
      num(line, 'y1'),
      num(line, 'x2'),
      num(line, 'y2'),
    ]);
    expect(coords).toEqual([
      [400, 52, 200, 148],
      [200, 172, 160, 288],
      [400, 172, 320, 288],
    ]);
    for (const line of lines) {
      expect(line.getAttribute('stroke-width')).toBe('1.5');
      expect(line.getAttribute('stroke-dasharray')).toBe('4 2');
      expect(line.getAttribute('class')).toBe('stroke-muted-foreground/60');
    }
  });

  it('悬停节点：描边 + 粗体，相连的线高亮；移开后复原', async () => {
    mountCanvas();
    const team = group('研发一组');
    team.dispatchEvent(new MouseEvent('mouseenter'));
    await settle(0);

    expect(team.querySelectorAll('circle')[1]?.getAttribute('stroke')).toBe(
      'currentColor',
    );
    expect(team.querySelector('text')?.style.fontWeight).toBe('bold');
    expect(
      group('mgr-a').querySelectorAll('circle')[1]?.getAttribute('stroke'),
    ).toBe('transparent');
    const lines = queryAll('line');
    expect(lines.map((line) => line.getAttribute('class'))).toEqual([
      'stroke-primary',
      'stroke-primary',
      'stroke-muted-foreground/60',
    ]);
    expect(lines[0]?.getAttribute('stroke-width')).toBe('2');
    expect(lines[0]?.getAttribute('stroke-dasharray')).toBeNull();

    team.dispatchEvent(new MouseEvent('mouseleave'));
    await settle(0);
    expect(team.querySelectorAll('circle')[1]?.getAttribute('stroke')).toBe(
      'transparent',
    );
    expect(team.querySelector('text')?.style.fontWeight).toBe('normal');
    expect(
      queryAll('line').every(
        (line) => line.getAttribute('class') === 'stroke-muted-foreground/60',
      ),
    ).toBe(true);
  });

  it('跟随容器尺寸重排，高度不低于 300；卸载时断开观察', async () => {
    const wrapper = mountCanvas();
    const [observer] = ResizeObserverStub.instances;
    expect(ResizeObserverStub.instances).toHaveLength(1);
    expect(observer?.observe).toHaveBeenCalledWith(must('svg').parentElement);

    observer?.emit(1000, 600);
    await settle(0);
    expect(must('svg').getAttribute('width')).toBe('1000');
    expect(must('svg').getAttribute('height')).toBe('600');
    expect(num(group('mgr-a').querySelectorAll('circle')[1], 'cx')).toBe(500);
    expect(num(group('研发一组').querySelectorAll('circle')[1], 'cy')).toBe(
      240,
    );
    expect(num(group('w-1').querySelectorAll('circle')[1], 'cy')).toBe(450);

    observer?.emit(500, 120);
    await settle(0);
    expect(must('svg').getAttribute('height')).toBe('300');

    wrapper.unmount();
    expect(observer?.disconnect).toHaveBeenCalledTimes(1);
  });

  it('只有一个 team / worker 时居中', () => {
    mountCanvas({
      managers: [],
      teams: [teams[0] as TeamResponse],
      workers: [workers[0] as WorkerResponse],
    });
    expect(num(group('研发一组').querySelectorAll('circle')[1], 'cx')).toBe(
      400,
    );
    expect(num(group('w-1').querySelectorAll('circle')[1], 'cx')).toBe(400);
    // leader 不在 managers 里：只剩 team→worker 一条线。
    expect(queryAll('line')).toHaveLength(1);
  });
});
