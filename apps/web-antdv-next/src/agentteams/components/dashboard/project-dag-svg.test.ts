import type { ProjectDag } from '@/lib/project-dag';

import type { DagNodeColor } from './project-dag-svg';

import {
  cleanup,
  mountHost,
  must,
  query,
  queryAll,
} from '@/components/ui/_shared/test-helpers';
import { layoutProjectDag } from '@/lib/project-dag';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ProjectDagSvg from './project-dag-svg.vue';

afterEach(cleanup);

const nodeColors: Record<string, DagNodeColor> = {
  completed: { fill: '#052e16', stroke: '#16a34a', text: '#bbf7d0' },
  unknown: { fill: '#111111', stroke: '#222222', text: '#333333' },
};

const dag: ProjectDag = {
  nodes: [
    { id: 'a', title: '需求澄清', status: 'completed', ready: false, layer: 0 },
    {
      id: 'b',
      title: '一个标题长度明显超过十四个字的任务节点',
      status: 'blocked',
      ready: false,
      layer: 1,
      assignee: 'worker-with-a-very-long-name',
    },
    { id: 'c', title: '联调', status: 'pending', ready: true, layer: 1 },
  ],
  edges: [
    { source: 'a', target: 'b' },
    { source: 'a', target: 'c', conditional: true },
    { source: 'a', target: 'missing' },
  ],
  externalDeps: [],
};

function render(listeners = '', setup?: () => Record<string, unknown>) {
  mountHost({
    components: { ProjectDagSvg },
    setup: () => ({ dag, nodeColors, ...setup?.() }),
    template: `<ProjectDagSvg :dag="dag" :node-colors="nodeColors" ${listeners} />`,
  });
}

function group(title: string): SVGGElement {
  const found = [...document.querySelectorAll('g')].find((g) =>
    g.querySelector('title')?.textContent?.startsWith(title),
  );
  if (!found) throw new Error(`找不到节点：${title}`);
  return found;
}

describe('ProjectDagSvg', () => {
  it('没有节点时什么都不渲染', () => {
    mountHost({
      components: { ProjectDagSvg },
      setup: () => ({
        dag: { nodes: [], edges: [], externalDeps: [] },
        nodeColors,
      }),
      template: `<div data-testid="host"><ProjectDagSvg :dag="dag" :node-colors="nodeColors" /></div>`,
    });
    expect(query('svg')).toBeNull();
  });

  it('画布尺寸取布局结果；缺省 aria-label；title 可改', () => {
    render();
    const layout = layoutProjectDag(dag, {
      nodeWidth: 190,
      nodeHeight: 40,
      gapY: 64,
    });
    const svg = must('svg');
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe('项目任务依赖图');
    expect(svg.getAttribute('width')).toBe(String(layout.width));
    expect(svg.getAttribute('height')).toBe(String(layout.height));
    expect(svg.getAttribute('viewBox')).toBe(
      `0 0 ${layout.width} ${layout.height}`,
    );
    cleanup();

    mountHost({
      components: { ProjectDagSvg },
      setup: () => ({ dag, nodeColors }),
      template: `<ProjectDagSvg :dag="dag" :node-colors="nodeColors" title="工作流拓扑" />`,
    });
    expect(must('svg').getAttribute('aria-label')).toBe('工作流拓扑');
  });

  it('边：端点缺失的不画；条件边虚线；关键路径 amber 加粗；箭头用本实例的 marker', () => {
    render();
    const paths = queryAll('svg > path');
    expect(paths).toHaveLength(2);
    const markerId = must('marker').id;
    expect(markerId).not.toBe('');
    for (const path of paths) {
      expect(path.getAttribute('marker-end')).toBe(`url(#${markerId})`);
      expect(path.getAttribute('fill')).toBe('none');
    }
    const strokes = paths.map((path) => path.getAttribute('stroke'));
    expect(strokes).toContain('#f59e0b');
    const critical = paths.find(
      (path) => path.getAttribute('stroke') === '#f59e0b',
    );
    expect(critical?.getAttribute('stroke-width')).toBe('2');
    expect(critical?.getAttribute('opacity')).toBe('0.95');
    const [first, second] = paths;
    expect(first?.getAttribute('stroke-dasharray')).toBeNull();
    expect(second?.getAttribute('stroke-dasharray')).toBe('4 3');
  });

  it('节点：配色回落 unknown、标题 / 责任人截断、ready 与卡住的标记', () => {
    render();
    const done = group('需求澄清');
    expect(done.querySelector('rect')?.getAttribute('fill')).toBe('#052e16');
    expect(done.querySelector('rect')?.getAttribute('height')).toBe('40');
    expect(done.querySelector('text')?.getAttribute('fill')).toBe('#bbf7d0');
    expect(done.querySelectorAll('circle')).toHaveLength(0);

    const stuck = group('一个标题长度明显');
    expect(stuck.querySelector('title')?.textContent).toBe(
      '一个标题长度明显超过十四个字的任务节点（卡住 — 点击定位责任 Agent）',
    );
    const stuckRect = stuck.querySelector('rect');
    expect(stuckRect?.getAttribute('fill')).toBe('#111111');
    expect(stuckRect?.getAttribute('stroke')).toBe('#ef4444');
    expect(stuckRect?.getAttribute('stroke-width')).toBe('2.2');
    expect(stuckRect?.getAttribute('height')).toBe('52');
    const texts = [...stuck.querySelectorAll('text')];
    expect(texts[0]?.textContent?.trim()).toBe('一个标题长度明显超过十四个字…');
    expect(texts[1]?.textContent?.trim()).toBe('@worker-with-a-very…');
    expect(
      stuck.querySelector('circle animate')?.getAttribute('attributeName'),
    ).toBe('opacity');

    const ready = group('联调');
    const readyRect = ready.querySelector('rect');
    expect(readyRect?.getAttribute('stroke-dasharray')).toBe('5 3');
    expect(readyRect?.getAttribute('stroke-width')).toBe('1.8');
    expect(ready.querySelector('circle')?.getAttribute('fill')).toBe('#22d3ee');
    expect(ready.querySelectorAll('text')).toHaveLength(1);
  });

  it('不监听任何点击：节点不可点', () => {
    render();
    for (const g of document.querySelectorAll('g')) {
      expect(g.classList.contains('cursor-pointer')).toBe(false);
    }
  });

  it('只监听 stuck-node-click：只有卡住节点可点', () => {
    const onStuck = vi.fn();
    render('@stuck-node-click="onStuck"', () => ({ onStuck }));
    expect(group('需求澄清').classList.contains('cursor-pointer')).toBe(false);
    const stuck = group('一个标题长度明显');
    expect(stuck.classList.contains('cursor-pointer')).toBe(true);

    group('需求澄清').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onStuck).not.toHaveBeenCalled();
    stuck.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onStuck).toHaveBeenCalledWith('b');
  });

  it('两个都监听：卡住节点走 stuck-node-click，其余走 node-click', () => {
    const onStuck = vi.fn();
    const onNode = vi.fn();
    render('@node-click="onNode" @stuck-node-click="onStuck"', () => ({
      onNode,
      onStuck,
    }));
    group('需求澄清').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    group('一个标题长度明显').dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
    expect(onNode).toHaveBeenCalledTimes(1);
    expect(onNode).toHaveBeenCalledWith('a');
    expect(onStuck).toHaveBeenCalledTimes(1);
    expect(onStuck).toHaveBeenCalledWith('b');
  });
});
