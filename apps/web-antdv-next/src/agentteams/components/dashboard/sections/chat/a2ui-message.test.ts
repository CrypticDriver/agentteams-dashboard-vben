import type { A2uiMessage as A2uiMessageType } from '@a2ui/web_core/v0_9';

import { h } from 'vue';

import { cleanup, mountBody } from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import A2uiMessage from './a2ui-message.vue';

const mocks = vi.hoisted(() => ({
  processMessages: vi.fn(),
  surfacesMap: new Map<string, { id: string; kind: string }>(),
}));

vi.mock('@a2ui/web_core/v0_9', () => ({
  MessageProcessor: class {
    model = { surfacesMap: mocks.surfacesMap };
    processMessages(...args: unknown[]) {
      mocks.processMessages(...args);
    }
  },
}));

vi.mock('@/lib/a2ui/catalog-renderer', () => ({
  A2uiSurface: (props: { surface: { id: string; kind: string } }) =>
    h('div', {
      'data-testid': 'a2ui-surface',
      'data-surface-id': props.surface.id,
    }),
}));

vi.mock('@/lib/a2ui/catalog', () => ({
  agentteamsChatCatalog: {},
}));

function queryAllByText(pattern: RegExp): Element[] {
  return [...document.body.querySelectorAll('*')].filter((el) =>
    pattern.test(
      [...el.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? '')
        .join(''),
    ),
  );
}

function getByText(pattern: RegExp): Element {
  const found = queryAllByText(pattern);
  if (found.length !== 1) {
    throw new Error(`文本 ${String(pattern)} 匹配到 ${found.length} 个`);
  }
  return found[0] as Element;
}

describe('a2uiMessage', () => {
  afterEach(cleanup);

  it('renders processed surfaces', () => {
    mocks.surfacesMap.clear();
    mocks.surfacesMap.set('s1', { id: 's1', kind: 'surface' });
    mocks.processMessages.mockClear();

    mountBody(A2uiMessage, {
      messages: [{ version: 'v0.9' }] as unknown as A2uiMessageType[],
    });

    expect(mocks.processMessages).toHaveBeenCalled();
    expect(
      document.querySelectorAll('[data-testid="a2ui-surface"]'),
    ).toHaveLength(1);
    expect(queryAllByText(/解析失败/)).toHaveLength(0);
  });

  it('degrades to a notice instead of crashing when processing throws', () => {
    mocks.processMessages.mockImplementationOnce(() => {
      throw new Error('component validation failed');
    });

    mountBody(A2uiMessage, {
      messages: [{ version: 'v0.9' }] as unknown as A2uiMessageType[],
    });

    expect(document.body.contains(getByText(/交互消息解析失败/))).toBe(true);
    expect(
      document.querySelectorAll('[data-testid="a2ui-surface"]'),
    ).toHaveLength(0);
  });

  it('shows the raw protocol JSON in the degraded notice', () => {
    mocks.processMessages.mockImplementationOnce(() => {
      throw new Error('boom');
    });

    mountBody(A2uiMessage, {
      messages: [
        { version: 'v0.9', createSurface: { surfaceId: 's' } },
      ] as unknown as A2uiMessageType[],
    });

    expect(document.body.contains(getByText(/createSurface/))).toBe(true);
  });
});
