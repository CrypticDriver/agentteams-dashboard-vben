import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import DragDropOverlay from './DragDropOverlay.vue';

afterEach(cleanup);

function byText(text: string): HTMLElement | undefined {
  return queryAll('span').find((el) => el.textContent?.trim() === text);
}

describe('DragDropOverlay', () => {
  it('renders nothing when inactive', () => {
    const wrapper = mountBody(DragDropOverlay, { active: false });
    expect(wrapper.element.nodeType).toBe(Node.COMMENT_NODE);
    expect(query('[data-testid="chat-drop-overlay"]')).toBeNull();
    expect(document.body.textContent).toBe('');
  });

  it('shows the overlay with default label when active', () => {
    mountBody(DragDropOverlay, { active: true });
    expect(must('[data-testid="chat-drop-overlay"]')).toBeTruthy();
    expect(byText('拖入文件以上传')).toBeTruthy();
  });

  it('accepts a custom label', () => {
    mountBody(DragDropOverlay, { active: true, label: 'Drop to upload' });
    expect(byText('Drop to upload')).toBeTruthy();
  });
});
