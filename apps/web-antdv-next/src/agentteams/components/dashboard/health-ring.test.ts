import { cleanup, mountHost, must } from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import HealthRingCompact from './health-ring-compact.vue';
import HealthRing from './health-ring.vue';

afterEach(cleanup);

function circles(root: HTMLElement): SVGCircleElement[] {
  return [...root.querySelectorAll('circle')];
}

describe('HealthRing', () => {
  it('缺省尺寸 40 / 线宽 3：圆环几何、分数文字与颜色', () => {
    mountHost({
      components: { HealthRing },
      template: `<div data-testid="host"><HealthRing :score="85" /></div>`,
    });
    const root = must('[data-testid="host"] > div');
    expect(root.className).toBe('inline-flex flex-col items-center gap-0.5');
    const svg = must('svg');
    expect(svg.getAttribute('width')).toBe('40');
    expect(svg.getAttribute('height')).toBe('40');

    const [track, arc] = circles(root);
    const radius = (40 - 3) / 2;
    const circumference = 2 * Math.PI * radius;
    expect(track?.getAttribute('r')).toBe(String(radius));
    expect(track?.getAttribute('cx')).toBe('20');
    expect(track?.getAttribute('stroke')).toBe('currentColor');
    expect(track?.getAttribute('stroke-width')).toBe('3');
    expect(arc?.getAttribute('stroke')).toBe('#10b981');
    expect(arc?.getAttribute('stroke-linecap')).toBe('round');
    expect(arc?.getAttribute('stroke-dasharray')).toBe(String(circumference));
    expect(arc?.getAttribute('stroke-dashoffset')).toBe(
      String(circumference - (85 / 100) * circumference),
    );

    const spans = [...root.querySelectorAll('span')];
    expect(spans).toHaveLength(1);
    expect(spans[0]?.textContent?.trim()).toBe('85');
    expect(spans[0]?.style.width).toBe('40px');
    expect(spans[0]?.style.height).toBe('40px');
    expect(spans[0]?.style.color).toBe('rgb(16, 185, 129)');
  });

  it('size / strokeWidth / label / class 可改；低分走红色', () => {
    mountHost({
      components: { HealthRing },
      template: `<div data-testid="host"><HealthRing :score="20" :size="56" :stroke-width="4" label="健康度" class="ml-2" /></div>`,
    });
    const root = must('[data-testid="host"] > div');
    expect(root.className.split(' ')).toContain('ml-2');
    const [track, arc] = circles(root);
    expect(track?.getAttribute('r')).toBe('26');
    expect(arc?.getAttribute('stroke')).toBe('#ef4444');
    expect(arc?.getAttribute('stroke-width')).toBe('4');
    const spans = [...root.querySelectorAll('span')];
    expect(spans).toHaveLength(2);
    expect(spans[1]?.textContent?.trim()).toBe('健康度');
  });
});

describe('HealthRingCompact', () => {
  it('缺省尺寸 28、线宽固定 2.5，没有 label 层', () => {
    mountHost({
      components: { HealthRingCompact },
      template: `<div data-testid="host"><HealthRingCompact :score="65" /></div>`,
    });
    const root = must('[data-testid="host"] > div');
    expect(root.style.width).toBe('28px');
    expect(root.style.height).toBe('28px');
    const [track, arc] = circles(root);
    expect(track?.getAttribute('r')).toBe(String((28 - 2.5) / 2));
    expect(track?.getAttribute('stroke-width')).toBe('2.5');
    expect(arc?.getAttribute('stroke')).toBe('#22c55e');
    const spans = [...root.querySelectorAll('span')];
    expect(spans).toHaveLength(1);
    expect(spans[0]?.textContent?.trim()).toBe('65');
  });

  it('size 可改', () => {
    mountHost({
      components: { HealthRingCompact },
      template: `<div data-testid="host"><HealthRingCompact :score="45" :size="20" /></div>`,
    });
    const root = must('[data-testid="host"] > div');
    expect(root.style.width).toBe('20px');
    expect(must('svg').getAttribute('width')).toBe('20');
    expect(circles(root)[1]?.getAttribute('stroke')).toBe('#f59e0b');
  });
});
