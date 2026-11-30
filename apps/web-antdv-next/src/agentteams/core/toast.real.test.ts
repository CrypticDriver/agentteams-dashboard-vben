import { afterEach, describe, expect, it } from 'vitest';

import { toast } from './toast';

afterEach(() => {
  toast.dismiss();
});

describe('toast（真实 antdv-next）', () => {
  it('在 jsdom 下能加载并弹出消息', async () => {
    toast.success('已保存');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.body.textContent).toContain('已保存');
  });
});
