import type { SkillEntry } from '@/lib/skill-center-types';

import type { FakeOptions } from './skills-test-server';

import {
  must,
  query,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import SkillEditDialog from './skill-edit-dialog.vue';
import {
  button,
  clean,
  DEPLOY,
  mountWithServer,
  RELEASE,
  unmountAll,
  waitFor,
} from './skills-test-server';

// 原版没有这个文件的测试；转写时补（真实 useUpdateSkill + 假服务端）。
// 保存后列表是否显示新值在 `../resource-center-section.test.ts`。

const SKILL = '/api/agentteams/skills/deploy-checklist';

afterEach(unmountAll);

const dialog = () => must('[role="dialog"]');
const descriptionInput = () =>
  must<HTMLInputElement>(
    '[role="dialog"] input[placeholder="输入技能描述..."]',
  );
const versionInput = () =>
  must<HTMLInputElement>('[role="dialog"] input[placeholder="例如: 1.0.0"]');
const errorText = () => query('[role="dialog"] p.text-destructive');

function render(skill: null | SkillEntry = DEPLOY, options: FakeOptions = {}) {
  return mountWithServer(SkillEditDialog, { open: true, skill }, options);
}

async function save(): Promise<void> {
  await settle(0);
  userClick(button('保存', dialog()));
}

describe('SkillEditDialog', () => {
  it('打开时带出技能的描述与版本；名称只读', async () => {
    await render();
    expect(clean(must('[data-slot="dialog-title"]'))).toBe('编辑技能');
    const name = must<HTMLInputElement>('[role="dialog"] input[disabled]');
    expect(name.value).toBe('deploy-checklist');
    expect(name.className).toContain('cursor-not-allowed');
    expect(descriptionInput().value).toBe('发布前检查清单');
    expect(versionInput().value).toBe('1.2.0');
    expect(button('保存', dialog()).disabled).toBe(false);
    expect(errorText()).toBeNull();
  });

  it('没有描述 / 版本的技能：两个输入框为空', async () => {
    await render(RELEASE);
    expect(descriptionInput().value).toBe('');
    expect(versionInput().value).toBe('');
  });

  it('只改描述：只提交 description；成功后先发 update:open(false) 再发 success，服务端已更新', async () => {
    const { server, wrapper } = await render();
    typeInto(descriptionInput(), '上线前逐项确认');
    await save();
    await waitFor(() => wrapper.emitted('success') !== undefined, 'success');

    expect(server.writes()).toEqual([
      expect.objectContaining({
        body: { description: '上线前逐项确认' },
        method: 'PUT',
        path: SKILL,
      }),
    ]);
    expect(wrapper.emitted('update:open')).toEqual([[false]]);
    expect(wrapper.emitted('success')).toEqual([[]]);
    expect(server.state.skills.get('deploy-checklist')).toMatchObject({
      description: '上线前逐项确认',
      version: '1.2.0',
    });
  });

  it('只改版本：只提交 version', async () => {
    const { server, wrapper } = await render();
    typeInto(versionInput(), '2.0.0');
    await save();
    await waitFor(() => wrapper.emitted('success') !== undefined, 'success');
    expect(server.writes()[0]?.body).toEqual({ version: '2.0.0' });
    expect(server.state.skills.get('deploy-checklist')?.version).toBe('2.0.0');
  });

  it('清空描述：提交空字符串，服务端描述被清空', async () => {
    const { server, wrapper } = await render();
    typeInto(descriptionInput(), '');
    await save();
    await waitFor(() => wrapper.emitted('success') !== undefined, 'success');
    expect(server.writes()[0]?.body).toEqual({ description: '' });
    expect(server.state.skills.get('deploy-checklist')?.description).toBe('');
  });

  it('清空版本：照样发一次 PUT 但请求体是空对象，服务端版本没有被清掉（原版行为）', async () => {
    const { server, wrapper } = await render();
    typeInto(versionInput(), '');
    await save();
    await waitFor(() => wrapper.emitted('success') !== undefined, 'success');
    expect(server.writes()).toHaveLength(1);
    expect(server.writes()[0]?.body).toEqual({});
    expect(server.state.skills.get('deploy-checklist')?.version).toBe('1.2.0');
    expect(wrapper.emitted('update:open')).toEqual([[false]]);
  });

  it('什么都没改：不发请求，直接发 update:open(false) 与 success', async () => {
    const { server, wrapper } = await render();
    await save();
    await settle();
    expect(server.writes()).toEqual([]);
    expect(wrapper.emitted('update:open')).toEqual([[false]]);
    expect(wrapper.emitted('success')).toEqual([[]]);
  });

  it('保存中：按钮禁用并显示转圈；完成后才发事件', async () => {
    const { server, wrapper } = await render();
    const release = server.hold((req) => req.method === 'PUT');
    typeInto(descriptionInput(), '改一下');
    await save();
    await waitFor(() => button('保存', dialog()).disabled, '进入保存中');
    expect(
      button('保存', dialog()).querySelector('svg.animate-spin'),
    ).not.toBeNull();
    expect(wrapper.emitted('success')).toBeUndefined();

    release();
    await waitFor(() => wrapper.emitted('success') !== undefined, 'success');
    expect(button('保存', dialog()).disabled).toBe(false);
  });

  it.each([1, 2])(
    '等级 %i：界面不拦，服务端 403 的原因显示在弹窗里，不发任何事件；再次保存前清掉旧错误',
    async (level) => {
      const { server, wrapper } = await render(DEPLOY, { level });
      expect(button('保存', dialog()).disabled).toBe(false);
      expect(descriptionInput().disabled).toBe(false);
      typeInto(descriptionInput(), '改不了');
      await save();
      await waitFor(() => errorText() !== null, '错误出现');

      expect(clean(must('[role="dialog"] p.text-destructive'))).toBe(
        `更新技能失败: 403 {"success":false,"error":"权限等级 ${level} 不允许 \\"update\\" skill 操作"}`,
      );
      expect(wrapper.emitted('update:open')).toBeUndefined();
      expect(wrapper.emitted('success')).toBeUndefined();
      expect(server.state.skills.get('deploy-checklist')?.description).toBe(
        '发布前检查清单',
      );

      const release = server.hold((req) => req.method === 'PUT');
      await save();
      await waitFor(() => errorText() === null, '旧错误清掉');
      release();
      await waitFor(() => errorText() !== null, '错误再次出现');
    },
  );

  it('Nacos 来源的技能被服务端拒绝：显示「Nacos 来源的技能不可编辑」', async () => {
    const { wrapper } = await render({
      ...DEPLOY,
      name: 'nacos-code-review',
      source: 'nacos',
    });
    typeInto(descriptionInput(), '改 Nacos 技能');
    await save();
    await waitFor(() => errorText() !== null, '错误出现');
    expect(clean(must('[role="dialog"] p.text-destructive'))).toBe(
      '更新技能失败: 403 {"error":"Nacos 来源的技能不可编辑"}',
    );
    expect(wrapper.emitted('success')).toBeUndefined();
  });

  it('skill 为空：名称为空，点保存什么都不做', async () => {
    const { server, wrapper } = await render(null);
    expect(
      must<HTMLInputElement>('[role="dialog"] input[disabled]').value,
    ).toBe('');
    await save();
    await settle();
    expect(server.writes()).toEqual([]);
    expect(wrapper.emitted('update:open')).toBeUndefined();
    expect(wrapper.emitted('success')).toBeUndefined();
  });

  it('点「取消」：只发 update:open(false)，不发请求', async () => {
    const { server, wrapper } = await render();
    typeInto(descriptionInput(), '不保存');
    await settle(0);
    userClick(button('取消', dialog()));
    await settle(0);
    expect(wrapper.emitted('update:open')).toEqual([[false]]);
    expect(wrapper.emitted('success')).toBeUndefined();
    expect(server.writes()).toEqual([]);
  });

  it('表单初值只在创建时取一次：换 skill 而不换 key 时输入框保持旧值（调用方要自己带 key，原版行为）', async () => {
    const { wrapper } = await render();
    await wrapper.setProps({ skill: RELEASE });
    await settle();
    expect(
      must<HTMLInputElement>('[role="dialog"] input[disabled]').value,
    ).toBe('release-notes');
    expect(descriptionInput().value).toBe('发布前检查清单');
    expect(versionInput().value).toBe('1.2.0');
  });

  it('关闭时不渲染', async () => {
    await mountWithServer(SkillEditDialog, { open: false, skill: DEPLOY });
    expect(query('[role="dialog"]')).toBeNull();
  });
});
