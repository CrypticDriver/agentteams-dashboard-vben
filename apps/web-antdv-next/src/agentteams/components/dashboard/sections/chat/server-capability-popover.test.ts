/**
 * 能力弹层的两条底线：一是「实测」只能来自真实探测结果（未检索过时不许写得像
 * 探测过），二是受限项要写清是谁的限制。both 都是运营者会照着做决定的话。
 */

import {
  cleanup,
  mountBody,
  must,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import {
  recordSearchProbe,
  resetSearchProbeForTests,
} from '@/lib/matrix-capabilities';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import ServerCapabilityPopover from './server-capability-popover.vue';

afterEach(cleanup);

function accName(el: Element): string {
  return (el.getAttribute('aria-label') ?? el.textContent ?? '')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function getButton(name: RegExp): HTMLElement {
  const matched = [...document.querySelectorAll<HTMLElement>('button')].filter(
    (el) => name.test(accName(el)),
  );
  if (matched.length !== 1) {
    throw new Error(`按钮 ${String(name)} 应恰有 1 个，实际 ${matched.length}`);
  }
  return matched[0] as HTMLElement;
}

/** testing-library `within(root)` 的等价物：按元素自身文本匹配，`getByText` 要求唯一。 */
function within(root: HTMLElement) {
  const all = (text: RegExp | string) =>
    [...root.querySelectorAll<HTMLElement>('*')].filter((el) => {
      const own = [...el.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? '')
        .join('')
        .replaceAll(/\s+/g, ' ')
        .trim();
      return typeof text === 'string' ? own === text : text.test(own);
    });
  return {
    getByText(text: RegExp | string): HTMLElement {
      const matched = all(text);
      if (matched.length !== 1) {
        throw new Error(
          `文本 ${String(text)} 应恰有 1 处，实际 ${matched.length}`,
        );
      }
      return matched[0] as HTMLElement;
    },
    queryByText(text: RegExp | string): HTMLElement | null {
      return all(text)[0] ?? null;
    },
  };
}

async function openPopover() {
  mountBody(ServerCapabilityPopover);
  userClick(getButton(/服务端能力/));
  await settle();
  return within(must('[role="dialog"]'));
}

describe('ServerCapabilityPopover（方案 v3 B-6）', () => {
  beforeEach(() => resetSearchProbeForTests());

  it('五项都在，且没有实测记录时检索标「取决于服务端」', async () => {
    const dialog = await openPopover();
    for (const label of [
      '话题回复',
      '表情回应',
      '内容检索',
      '加密房间',
      '离线推送',
    ]) {
      expect(dialog.getByText(new RegExp(label))).not.toBeNull();
    }
    expect(dialog.getByText('取决于服务端')).not.toBeNull();
    expect(dialog.getByText(/发起一次检索后/)).not.toBeNull();
    // 没探测过就不能出现「已实测」这种像结论的字样。
    expect(dialog.queryByText(/已实测/)).toBeNull();
  });

  it('检索探测到不可用：写服务端原因，并给出降级后的实际范围', async () => {
    recordSearchProbe(true, 'Searching is not enabled');
    const dialog = await openPopover();
    const searchRow = dialog.getByText('内容检索（search）').closest('li');
    expect(searchRow).not.toBeNull();
    const row = within(searchRow as HTMLElement);
    expect(
      row.getByText(
        /已实测：这个 homeserver 没有可用的全文检索——Searching is not enabled/,
      ),
    ).not.toBeNull();
    // 「本控制台不支持」在受限项里是重复文案，只能按行取，不能按整张表取。
    expect(row.getByText('本控制台不支持')).not.toBeNull();
    expect(row.getByText(/最近一次实测：刚刚/)).not.toBeNull();
  });

  it('检索探测到可用：这一项转成「支持」，不再显示降级说明', async () => {
    recordSearchProbe(false);
    const dialog = await openPopover();
    expect(
      dialog.getByText('已实测：服务端全文检索可用，能搜到历史消息。'),
    ).not.toBeNull();
    expect(dialog.queryByText(/search_indexing_enabled/)).toBeNull();
  });

  it('表情回应归到控制台自己的缺口，不推给 homeserver', async () => {
    const dialog = await openPopover();
    const row = dialog.getByText('表情回应（reactions）').closest('li');
    expect(row).not.toBeNull();
    expect(
      within(row as HTMLElement).getByText(
        /这是控制台的实现缺口，不是 homeserver 的限制/,
      ),
    ).not.toBeNull();
  });

  it('折叠时在触发器上给出受限项数，让运营者知道该点开看', () => {
    mountBody(ServerCapabilityPopover);
    // threads 支持、其余三项固定受限、检索未探测 = 4 项。
    expect(getButton(/4 项受限/)).not.toBeNull();
  });
});
