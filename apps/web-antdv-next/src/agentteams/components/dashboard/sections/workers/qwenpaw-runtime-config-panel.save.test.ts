import type { Rc } from '@/lib/qwenpaw-runtime-config-model';

import { nextTick } from 'vue';

import { cleanup } from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  banners,
  baseConfig,
  button,
  callsOf,
  changedBadge,
  checked,
  click,
  CONFIG,
  deferred,
  field,
  findBanner,
  findField,
  footerNote,
  hasText,
  installServer,
  intercept,
  invalidLine,
  json,
  lastCall,
  openTab,
  pick,
  queryField,
  ready,
  render,
  RESTART,
  save,
  selected,
  toggle,
  type,
} from './qwenpaw-runtime-config-panel.fixtures';

const SAVED = '已保存——重启后生效';

function putBody(): Rc {
  return lastCall('PUT', CONFIG).body as Rc;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('QwenPaw 运行配置：保存后实际生效（ReAct 智能体）', () => {
  it('PUT 路径、方法、请求头与请求体：只发改动的顶层键；保存后重读，表单与重新打开的面板都是新值', async () => {
    const server = installServer();
    const wrapper = render();
    await ready();
    expect(footerNote()).toBe('配置版本 "rev-1"');

    await type('最大输入长度', '160000');
    await type('Shell 超时', '120');
    await type('Shell 可执行文件', ' /bin/bash ');
    await toggle('自动标题');
    await pick('记忆后端', 'adbpg');
    expect(changedBadge()).toBe('已改 5 项');

    await save();
    await findBanner(SAVED);

    const put = lastCall('PUT', CONFIG);
    expect(put.url).toBe('/api/agentteams/workers/w1/runtime-config/');
    expect(put.headers).toEqual({
      'content-type': 'application/json',
      'If-Match': '"rev-1"',
    });
    expect(put.body).toEqual({
      max_input_length: 160_000,
      shell_command_timeout: 120,
      shell_command_executable: '/bin/bash',
      auto_title_config: { enabled: false },
      memory_manager_backend: 'adbpg',
    });
    expect(callsOf('PUT', CONFIG)).toHaveLength(1);
    expect(callsOf('GET', CONFIG)).toHaveLength(2);
    expect(wrapper.emitted('changed')).toHaveLength(1);

    expect(field('最大输入长度').value).toBe('160000');
    expect(field('Shell 超时').value).toBe('120');
    expect(field('Shell 可执行文件').value).toBe('/bin/bash');
    expect(checked('自动标题')).toBe(false);
    await vi.waitFor(() =>
      expect(selected('记忆后端')).toBe('adbpg（AnalyticDB PG）'),
    );
    expect(changedBadge()).toBe('');
    expect(footerNote()).toBe('配置版本 "rev-2"');
    expect(button('保存改动').disabled).toBe(true);
    expect(button('重置').disabled).toBe(true);
    expect(hasText('已写入，重启后生效')).toBe(true);
    expect(server.config.max_input_length).toBe(160_000);

    cleanup();
    render();
    await ready();
    expect(field('最大输入长度').value).toBe('160000');
    expect(field('Shell 超时').value).toBe('120');
    expect(field('Shell 可执行文件').value).toBe('/bin/bash');
    expect(checked('自动标题')).toBe(false);
    expect(selected('记忆后端')).toBe('adbpg（AnalyticDB PG）');
    expect(hasText('已写入，重启后生效')).toBe(false);
    expect(banners()).toEqual([]);
  });

  it('第二次保存带上重读拿到的新 ETag', async () => {
    installServer();
    render();
    await ready();
    await type('最大输入长度', '160000');
    await save();
    await findBanner(SAVED);

    await type('最大输入长度', '170000');
    expect(banners()).toEqual([]);
    await save();
    await findBanner(SAVED);
    const puts = callsOf('PUT', CONFIG);
    expect(puts).toHaveLength(2);
    expect(puts[1]?.headers['If-Match']).toBe('"rev-2"');
    expect(puts[1]?.body).toEqual({ max_input_length: 170_000 });
    expect(footerNote()).toBe('配置版本 "rev-3"');
  });

  it('读取没有 ETag：PUT 不带 If-Match，页脚显示"QwenPaw 运行配置"', async () => {
    installServer({ withEtag: false });
    render();
    await ready();
    expect(footerNote()).toBe('QwenPaw 运行配置');
    await type('Shell 超时', '90');
    await save();
    await findBanner(SAVED);
    expect(lastCall('PUT', CONFIG).headers).toEqual({
      'content-type': 'application/json',
    });
    expect(putBody()).toEqual({ shell_command_timeout: 90 });
  });

  it('ETag 超过 8 位时页脚只显示前 8 位', async () => {
    installServer();
    intercept('GET', CONFIG, () =>
      json(baseConfig(), 200, { ETag: '"abcdef0123456789"' }),
    );
    render();
    await ready();
    expect(footerNote()).toBe('配置版本 "abcdef0');
  });

  it('改回原值不算改动：不计数、保存与重置保持禁用、不发请求', async () => {
    installServer();
    render();
    await ready();
    await type('最大输入长度', '160000');
    expect(changedBadge()).toBe('已改 1 项');
    expect(button('重置').disabled).toBe(false);
    await type('最大输入长度', '131072');
    await toggle('自动标题');
    await toggle('自动标题');
    expect(changedBadge()).toBe('');
    expect(button('保存改动').disabled).toBe(true);
    expect(button('重置').disabled).toBe(true);
    expect(callsOf('PUT', CONFIG)).toHaveLength(0);
  });

  it('无改动时保存分支：提示"无改动"且不发请求（按钮此时禁用，真实浏览器不可达；测试环境直接派发点击验证分支）', async () => {
    installServer();
    render();
    await ready();
    await click(button('保存改动'));
    expect(await findBanner('无改动')).toEqual({
      kind: 'info',
      text: '无改动',
    });
    expect(callsOf('PUT', CONFIG)).toHaveLength(0);
    expect(hasText('已写入，重启后生效')).toBe(false);
  });

  it('auto_title_config 整体合并：保留原有的其他键', async () => {
    const config = baseConfig();
    config.auto_title_config = { enabled: false, model: 'm1', max_len: 12 };
    installServer({ config });
    render();
    await ready();
    expect(checked('自动标题')).toBe(false);
    await toggle('自动标题');
    await save();
    await findBanner(SAVED);
    expect(putBody()).toEqual({
      auto_title_config: { enabled: true, model: 'm1', max_len: 12 },
    });
    expect(checked('自动标题')).toBe(true);
  });

  it('跨 tab 的改动合并成一次 PUT；切换 tab 不丢草稿', async () => {
    installServer();
    render();
    await ready();
    await type('最大输入长度', '160000');
    await openTab('LLM 自动重试');
    await type('最大重试次数', '5');
    await openTab('LLM 并发限流');
    await type('LLM QPM', '900');
    await openTab('ReAct 智能体');
    expect(field('最大输入长度').value).toBe('160000');
    expect(changedBadge()).toBe('已改 3 项');
    await save();
    await findBanner(SAVED);
    expect(callsOf('PUT', CONFIG)).toHaveLength(1);
    expect(putBody()).toEqual({
      max_input_length: 160_000,
      llm_max_retries: 5,
      llm_max_qpm: 900,
    });
  });
});

describe('QwenPaw 运行配置：保存后实际生效（重试 / 限流 / 上下文 / 长期记忆）', () => {
  it('LLM 自动重试：三个数值各自成键；保存后回显', async () => {
    installServer();
    render();
    await ready();
    await openTab('LLM 自动重试');
    await type('最大重试次数', '5');
    await type('退避基数', '2.5');
    await type('退避上限', '20');
    await save();
    await findBanner(SAVED);
    expect(putBody()).toEqual({
      llm_max_retries: 5,
      llm_backoff_base: 2.5,
      llm_backoff_cap: 20,
    });
    expect(field('最大重试次数').value).toBe('5');
    expect(field('退避基数').value).toBe('2.5');
    expect(field('退避上限').value).toBe('20');
  });

  it('LLM 自动重试：关闭开关只发 llm_retry_enabled=false；保存后三项输入禁用', async () => {
    installServer();
    render();
    await ready();
    await openTab('LLM 自动重试');
    await toggle('启用自动重试');
    await save();
    await findBanner(SAVED);
    expect(putBody()).toEqual({ llm_retry_enabled: false });
    expect(checked('启用自动重试')).toBe(false);
    expect(field('最大重试次数').disabled).toBe(true);
  });

  it('LLM 并发限流：五个键按整数发送', async () => {
    installServer();
    render();
    await ready();
    await openTab('LLM 并发限流');
    await type('LLM 并发上限', '20');
    await type('LLM QPM', '0');
    await type('限速等待', '8');
    await type('限速抖动', '2');
    await type('槽位获取超时', '120');
    expect(changedBadge()).toBe('已改 5 项');
    await save();
    await findBanner(SAVED);
    expect(putBody()).toEqual({
      llm_max_concurrent: 20,
      llm_max_qpm: 0,
      llm_rate_limit_pause: 8,
      llm_rate_limit_jitter: 2,
      llm_acquire_timeout: 120,
    });
    expect(field('LLM QPM').value).toBe('0');
    expect(field('槽位获取超时').value).toBe('120');
  });

  it('上下文管理：light_context_config 整体合并发送（未改的嵌套键原样带上），逗号列表拆成数组', async () => {
    installServer();
    render();
    await ready();
    await openTab('上下文管理');
    await type('词元估算除数', '3.5');
    await toggle('压缩启用');
    await type('压缩阈值比例', '0.7');
    await type('保留阈值比例', '0.2');
    await toggle('工具结果裁剪');
    await type('近期保留条数', '12');
    await type('旧消息上限', '1500');
    await type('近期消息上限', '2500');
    await type('offload 保留天数', '14');
    await type('裁剪豁免扩展名', ' .md, .json ,, ');
    await type('裁剪豁免工具', 'chat_with_agent,read_file');
    expect(changedBadge()).toBe('已改 1 项');
    await save();
    await findBanner(SAVED);
    expect(putBody()).toEqual({
      light_context_config: {
        token_count_estimate_divisor: 3.5,
        context_compact_config: {
          enabled: false,
          compact_threshold_ratio: 0.7,
          reserve_threshold_ratio: 0.2,
        },
        tool_result_pruning_config: {
          enabled: false,
          pruning_recent_n: 12,
          pruning_old_msg_max_bytes: 1500,
          pruning_recent_msg_max_bytes: 2500,
          offload_retention_days: 14,
          exempt_file_extensions: ['.md', '.json'],
          exempt_tool_names: ['chat_with_agent', 'read_file'],
        },
      },
    });
    expect(field('词元估算除数').value).toBe('3.5');
    expect(checked('压缩启用')).toBe(false);
    expect(checked('工具结果裁剪')).toBe(false);
    expect(field('裁剪豁免扩展名').value).toBe('.md, .json');
    expect(field('裁剪豁免工具').value).toBe('chat_with_agent, read_file');
  });

  it('上下文管理：只改一个嵌套键时，其余嵌套对象原样带上', async () => {
    installServer();
    render();
    await ready();
    await openTab('上下文管理');
    await type('近期保留条数', '11');
    await save();
    await findBanner(SAVED);
    const expected = baseConfig().light_context_config as Rc;
    (expected.tool_result_pruning_config as Rc).pruning_recent_n = 11;
    expect(putBody()).toEqual({ light_context_config: expected });
  });

  it('长期记忆：reme_light_memory_config 整体合并发送（含未展示的 embedding 配置），后端单独成键', async () => {
    installServer();
    render();
    await ready();
    await openTab('长期记忆');
    await pick('长期记忆后端', 'adbpg');
    await toggle('压缩时摘要');
    await toggle('收件箱推送');
    await type('自动记忆间隔', '30');
    await toggle('启用 Dream 定时任务');
    await type('Dream cron 表达式', ' 0 3 * * * ');
    expect(changedBadge()).toBe('已改 2 项');
    await save();
    await findBanner(SAVED);
    expect(putBody()).toEqual({
      memory_manager_backend: 'adbpg',
      reme_light_memory_config: {
        summarize_when_compact: false,
        inbox_push_enabled: true,
        auto_memory_interval: 30,
        dream_cron_enabled: true,
        dream_cron: '0 3 * * *',
        embedding_model_config: { api_key: 'sk-secret' },
      },
    });
    expect(checked('压缩时摘要')).toBe(false);
    expect(checked('收件箱推送')).toBe(true);
    expect(field('自动记忆间隔').value).toBe('30');
    expect(checked('启用 Dream 定时任务')).toBe(true);
    expect(field('Dream cron 表达式').value).toBe('0 3 * * *');
    expect(selected('长期记忆后端')).toBe('adbpg（AnalyticDB PG）');
    await openTab('ReAct 智能体');
    expect(selected('记忆后端')).toBe('adbpg（AnalyticDB PG）');
  });
});

describe('QwenPaw 运行配置：保存结果与失败处理', () => {
  it('保存成功但重读失败：保留旧快照与旧 ETag，仍提示已保存、出现重启条并通知上层（同原版）', async () => {
    installServer();
    const wrapper = render();
    await ready();
    await type('最大输入长度', '160000');
    let reads = 0;
    intercept('GET', CONFIG, () => {
      reads += 1;
      return json({ error: 'boom' }, 500);
    });
    await save();
    expect(await findBanner(SAVED)).toEqual({ kind: 'ok', text: SAVED });
    expect(reads).toBe(1);
    expect(field('最大输入长度').value).toBe('131072');
    expect(changedBadge()).toBe('');
    expect(footerNote()).toBe('配置版本 "rev-1"');
    expect(hasText('已写入，重启后生效')).toBe(true);
    expect(wrapper.emitted('changed')).toHaveLength(1);
    expect(queryField('最大输入长度')).not.toBeNull();
  });

  it('保存进行中：保存 / 重置 / 刷新禁用，输入框不禁用；完成后恢复', async () => {
    installServer();
    render();
    await ready();
    await type('最大输入长度', '160000');
    const gate = deferred<undefined>();
    intercept('PUT', CONFIG, () => gate.promise);
    await save();
    await vi.waitFor(() => expect(callsOf('PUT', CONFIG)).toHaveLength(1));
    expect(button('保存改动').disabled).toBe(true);
    expect(button('重置').disabled).toBe(true);
    expect(button('刷新').disabled).toBe(true);
    expect(field('最大输入长度').disabled).toBe(false);
    expect(
      button('保存改动')
        .querySelector('svg')
        ?.classList.contains('animate-spin'),
    ).toBe(true);
    await click(button('保存改动'));
    expect(callsOf('PUT', CONFIG)).toHaveLength(1);
    gate.resolve(undefined);
    await findBanner(SAVED);
    expect(button('刷新').disabled).toBe(false);
    expect(
      button('保存改动')
        .querySelector('svg')
        ?.classList.contains('animate-spin'),
    ).toBe(false);
  });

  it.each([
    [
      409,
      { error: 'conflict' },
      'warn',
      '配置已在别处更新，请重新加载后再保存',
    ],
    [412, { error: 'stale' }, 'warn', '配置已在别处更新，请重新加载后再保存'],
    [428, { error: 'missing' }, 'warn', '配置已在别处更新，请重新加载后再保存'],
    [400, { message: 'bad key' }, 'err', '保存被拒绝：bad key'],
    [
      403,
      { error: 'forbidden' },
      'err',
      '无权限保存该配置（需要 Controller 管理 token，或字段超出 L2 白名单）',
    ],
    [404, { error: 'gone' }, 'err', '保存失败：该 Worker 或运行配置端点不存在'],
    [
      503,
      { error: 'embedded only' },
      'err',
      '当前部署模式不支持保存运行配置（需嵌入式模式）',
    ],
    [500, { error: 'boom' }, 'err', '保存失败：boom'],
    [502, {}, 'err', '保存失败：HTTP 502'],
  ] as const)(
    '保存失败 %s：横幅文案与类型一致，草稿保留、不重读、不出重启条、不通知上层',
    async (status, body, kind, text) => {
      installServer();
      const wrapper = render();
      await ready();
      await type('最大输入长度', '160000');
      intercept('PUT', CONFIG, () => json(body, status));
      await save();
      expect(await findBanner(text)).toEqual({ kind, text });
      expect(field('最大输入长度').value).toBe('160000');
      expect(changedBadge()).toBe('已改 1 项');
      expect(callsOf('GET', CONFIG)).toHaveLength(1);
      expect(hasText('已写入，重启后生效')).toBe(false);
      expect(wrapper.emitted('changed')).toBeUndefined();
      expect(button('保存改动').disabled).toBe(false);
      expect(footerNote()).toBe('');
    },
  );

  it('保存时网络异常：显示网络错误文案，草稿保留', async () => {
    installServer();
    render();
    await ready();
    await type('最大输入长度', '160000');
    intercept('PUT', CONFIG, () => {
      throw new TypeError('fetch failed');
    });
    await save();
    expect(await findBanner('保存失败：网络请求失败，请检查连接')).toEqual({
      kind: 'err',
      text: '保存失败：网络请求失败，请检查连接',
    });
    expect(field('最大输入长度').value).toBe('160000');
  });

  it('版本冲突后点刷新：重读最新配置与 ETag、丢弃草稿、清横幅；再保存带新 ETag', async () => {
    const server = installServer();
    render();
    await ready();
    await type('最大输入长度', '160000');
    intercept('PUT', CONFIG, (call) =>
      call.headers['If-Match'] === '"rev-1"'
        ? json({ error: 'conflict' }, 409)
        : undefined,
    );
    await save();
    await findBanner('配置已在别处更新，请重新加载后再保存');

    server.config = { ...server.config, max_input_length: 150_000 };
    server.rev = 7;
    await click(button('刷新'));
    await vi.waitFor(() => expect(field('最大输入长度').value).toBe('150000'));
    expect(banners()).toEqual([]);
    expect(changedBadge()).toBe('');
    expect(footerNote()).toBe('配置版本 "rev-7"');

    await type('最大输入长度', '160000');
    await save();
    await findBanner(SAVED);
    expect(lastCall('PUT', CONFIG).headers['If-Match']).toBe('"rev-7"');
    expect(field('最大输入长度').value).toBe('160000');
  });

  it('保存成功后再编辑字段会清掉横幅，重启条保留', async () => {
    installServer();
    render();
    await ready();
    await type('最大输入长度', '160000');
    await save();
    await findBanner(SAVED);
    await type('Shell 超时', '61');
    expect(banners()).toEqual([]);
    expect(hasText('已写入，重启后生效')).toBe(true);
  });
});

describe('QwenPaw 运行配置：立即重启', () => {
  async function saved(props: Record<string, unknown> = {}) {
    installServer();
    const wrapper = render(props);
    await ready();
    await type('最大输入长度', '160000');
    await save();
    await findBanner(SAVED);
    return wrapper;
  }

  it('POST 重启端点（无请求体），成功后重启条消失并再次通知上层', async () => {
    const wrapper = await saved();
    await click(button('立即重启'));
    expect(await findBanner('已发送重启，配置将重新加载')).toEqual({
      kind: 'ok',
      text: '已发送重启，配置将重新加载',
    });
    const post = lastCall('POST', RESTART);
    expect(post.url).toBe('/api/agentteams/workers/w1/runtime-config/restart/');
    expect(post.body).toBeUndefined();
    expect(callsOf('POST', RESTART)).toHaveLength(1);
    expect(hasText('已写入，重启后生效')).toBe(false);
    expect(wrapper.emitted('changed')).toHaveLength(2);
    expect(callsOf('GET', CONFIG)).toHaveLength(2);
  });

  it.each([
    [404, { error: 'x' }, 'Worker 不存在或已被删除，请刷新列表后重试'],
    [409, { error: 'x' }, 'Worker 正在被其他操作更新，请稍后重试'],
    [503, { error: 'x' }, '当前部署模式不支持重启 Worker（需嵌入式模式）'],
    [500, { error: 'exec failed' }, 'exec failed'],
  ] as const)(
    '重启失败 %s：错误横幅，重启条保留，不通知上层',
    async (status, body, text) => {
      const wrapper = await saved();
      intercept('POST', RESTART, () => json(body, status));
      await click(button('立即重启'));
      expect(await findBanner(text)).toEqual({ kind: 'err', text });
      expect(hasText('已写入，重启后生效')).toBe(true);
      expect(wrapper.emitted('changed')).toHaveLength(1);
      expect(button('立即重启').disabled).toBe(false);
    },
  );

  it('重启时网络异常：显示网络错误文案', async () => {
    await saved();
    intercept('POST', RESTART, () => {
      throw new TypeError('fetch failed');
    });
    await click(button('立即重启'));
    await findBanner('网络请求失败，请检查连接');
    expect(hasText('已写入，重启后生效')).toBe(true);
  });

  it('重启进行中按钮禁用且不重复发请求；只读后重启按钮仍可用（同原版：不受写权限控制）', async () => {
    const wrapper = await saved();
    await wrapper.setProps({ canWrite: false });
    await nextTick();
    expect(button('保存改动').disabled).toBe(true);
    expect(button('立即重启').disabled).toBe(false);

    const gate = deferred<undefined>();
    intercept('POST', RESTART, () => gate.promise);
    await click(button('立即重启'));
    await vi.waitFor(() => expect(callsOf('POST', RESTART)).toHaveLength(1));
    expect(button('立即重启').disabled).toBe(true);
    expect(banners()).toEqual([]);
    await click(button('立即重启'));
    expect(callsOf('POST', RESTART)).toHaveLength(1);
    gate.resolve(undefined);
    await findBanner('已发送重启，配置将重新加载');
  });

  it('刷新不会收起重启条（同原版：只有重启成功才清除）', async () => {
    await saved();
    await click(button('刷新'));
    await vi.waitFor(() => expect(callsOf('GET', CONFIG)).toHaveLength(3));
    await findField('最大输入长度');
    await vi.waitFor(() => expect(banners()).toEqual([]));
    expect(hasText('已写入，重启后生效')).toBe(true);
  });
});

describe('QwenPaw 运行配置：校验拦截', () => {
  it.each([
    ['ReAct 智能体', '最大输入长度', '999', '最大输入长度须为 ≥1000 的整数'],
    ['ReAct 智能体', '最大输入长度', '1000.5', '最大输入长度须为 ≥1000 的整数'],
    [
      'ReAct 智能体',
      'Shell 超时',
      '0',
      'Shell 命令超时须为 1..86400 的整数（秒）',
    ],
    [
      'ReAct 智能体',
      'Shell 超时',
      '86401',
      'Shell 命令超时须为 1..86400 的整数（秒）',
    ],
    ['LLM 自动重试', '最大重试次数', '0', '最大重试次数须为正整数'],
    ['LLM 自动重试', '退避基数', '0', '退避基数须为正数（秒）'],
    ['LLM 自动重试', '退避上限', '-1', '退避上限须为正数（秒）'],
    ['LLM 自动重试', '退避上限', '0.5', '退避上限须 ≥ 退避基数'],
    ['LLM 自动重试', '退避基数', '11', '退避上限须 ≥ 退避基数'],
    [
      'LLM 并发限流',
      'LLM 并发上限',
      '0',
      'llm_max_concurrent 须为 1..10000 的整数',
    ],
    [
      'LLM 并发限流',
      'LLM QPM',
      '1000001',
      'llm_max_qpm 须为 0..1000000 的整数',
    ],
    [
      'LLM 并发限流',
      '限速等待',
      '3601',
      'llm_rate_limit_pause 须为 0..3600 的整数',
    ],
    [
      'LLM 并发限流',
      '限速抖动',
      '1.5',
      'llm_rate_limit_jitter 须为 0..3600 的整数',
    ],
    [
      'LLM 并发限流',
      '槽位获取超时',
      '0',
      'llm_acquire_timeout 须为 1..3600 的整数',
    ],
    ['上下文管理', '词元估算除数', '0', '上下文管理：词元估算除数须为正数'],
    ['上下文管理', '压缩阈值比例', '1', '上下文管理：比例须为 (0,1) 的数'],
    ['上下文管理', '保留阈值比例', '0', '上下文管理：比例须为 (0,1) 的数'],
    ['上下文管理', '近期保留条数', '-1', '上下文管理：须为 0..100000 的整数'],
    ['上下文管理', 'offload 保留天数', '0', '上下文管理：须为 1..3650 的整数'],
    [
      '长期记忆',
      '自动记忆间隔',
      '1441',
      '长期记忆：自动记忆间隔须为 1..1440 的整数',
    ],
    [
      '长期记忆',
      'Dream cron 表达式',
      'x'.repeat(201),
      '长期记忆：cron 表达式过长（上限 200 字）',
    ],
    ['智能体 Loop 设置', '迭代上限', '501', '迭代上限须为 1..500 的整数'],
    ['智能体 Loop 设置', '重复检测窗口', '1', '重复检测窗口须为 ≥2 的整数'],
    ['智能体 Loop 设置', '相似度阈值', '1.1', '相似度阈值须为 0..1 的数'],
    [
      '智能体 Loop 设置',
      '重复规则 1 重复次数',
      '0',
      '重复规则：重复次数须为 ≥1 的整数',
    ],
    [
      '智能体 Loop 设置',
      'Rubric 提示词',
      'x'.repeat(4001),
      'Rubric 提示词过长（上限 4000 字）',
    ],
    [
      '智能体 Loop 设置',
      'Rubric 最大干预次数',
      '11',
      'Rubric 最大干预次数须为 1..10 的整数',
    ],
    [
      '智能体 Loop 设置',
      'Goal 最大迭代',
      '0',
      'Goal 最大迭代须为 1..500 的整数',
    ],
    ['智能体 Loop 设置', 'Goal 词元预算', '0', 'Goal 词元预算须为正整数'],
    [
      '智能体 Loop 设置',
      'Mission 最大迭代',
      '101',
      'Mission 最大迭代须为 1..100 的整数',
    ],
    [
      '智能体 Loop 设置',
      'Mission 每个 Story 最大重试次数',
      '11',
      'Mission 每个 Story 最大重试次数须为 0..10 的整数',
    ],
  ] as const)('%s / %s = %s → %s', async (tab, label, value, message) => {
    installServer();
    render();
    await ready();
    if (tab !== 'ReAct 智能体') await openTab(tab);
    await type(label, value);
    expect(invalidLine()).toBe(message);
    await click(button('保存改动'));
    expect(callsOf('PUT', CONFIG)).toHaveLength(0);
  });

  it('Shell 可执行文件清成空白：提示不可为空', async () => {
    const config = baseConfig();
    config.shell_command_executable = '/bin/zsh';
    installServer({ config });
    render();
    await ready();
    await type('Shell 可执行文件', '   ');
    expect(invalidLine()).toBe('Shell 可执行文件不可为空');
  });

  it('已有合法改动再出现非法值：保存按钮可点，点击后横幅与底部提示同时显示该文案（同原版），不发请求', async () => {
    installServer();
    render();
    await ready();
    await type('最大输入长度', '160000');
    await openTab('LLM 并发限流');
    await type('LLM 并发上限', '0');
    const message = 'llm_max_concurrent 须为 1..10000 的整数';
    expect(invalidLine()).toBe(message);
    expect(changedBadge()).toBe('已改 1 项');
    expect(button('保存改动').disabled).toBe(false);
    await click(button('保存改动'));
    expect(await findBanner(message)).toEqual({ kind: 'err', text: message });
    expect(invalidLine()).toBe(message);
    expect(callsOf('PUT', CONFIG)).toHaveLength(0);

    await type('LLM 并发上限', '12');
    expect(invalidLine()).toBe('');
    expect(banners()).toEqual([]);
    await save();
    await findBanner(SAVED);
    expect(putBody()).toEqual({
      max_input_length: 160_000,
      llm_max_concurrent: 12,
    });
  });
});

describe('QwenPaw 运行配置：重置与刷新', () => {
  it('重置：丢弃全部草稿（字段、重复规则），清横幅，不发请求', async () => {
    installServer();
    render();
    await ready();
    await type('最大输入长度', '160000');
    await openTab('智能体 Loop 设置');
    await type('迭代上限', '55');
    await type('重复规则 1 提示词', 'new prompt');
    expect(changedBadge()).toBe('已改 3 项');
    await click(button('重置'));
    expect(changedBadge()).toBe('');
    expect(field('迭代上限').value).toBe('40');
    expect(field('重复规则 1 提示词').value).toBe('change strategy');
    await openTab('ReAct 智能体');
    expect(field('最大输入长度').value).toBe('131072');
    expect(callsOf('PUT', CONFIG)).toHaveLength(0);
    expect(callsOf('GET', CONFIG)).toHaveLength(1);
  });

  it('刷新：重新 GET，期间表单禁用但不回到加载态；完成后丢弃草稿并显示服务端新值', async () => {
    const server = installServer();
    render();
    await ready();
    await type('最大输入长度', '160000');
    server.config = { ...server.config, max_input_length: 140_000 };
    const gate = deferred<undefined>();
    intercept('GET', CONFIG, () => gate.promise);
    await click(button('刷新'));
    await vi.waitFor(() => expect(callsOf('GET', CONFIG)).toHaveLength(2));
    expect(hasText('运行配置加载中…')).toBe(false);
    expect(field('最大输入长度').disabled).toBe(true);
    expect(field('最大输入长度').value).toBe('160000');
    expect(button('保存改动').disabled).toBe(true);
    gate.resolve(undefined);
    await vi.waitFor(() => expect(field('最大输入长度').value).toBe('140000'));
    expect(field('最大输入长度').disabled).toBe(false);
    expect(changedBadge()).toBe('');
  });

  it('刷新失败：整块换成读取失败提示（同原版：失败时清空配置，"刷新失败"横幅分支不可达）；重试后恢复', async () => {
    installServer();
    render();
    await ready();
    intercept('GET', CONFIG, () => json({ error: 'boom' }, 500));
    await click(button('刷新'));
    await vi.waitFor(() =>
      expect(hasText('读取运行配置失败：读取配置失败：boom')).toBe(true),
    );
    expect(queryField('最大输入长度')).toBeNull();
    expect(hasText(/刷新失败/)).toBe(false);
    installServer();
    await click(button('重试'));
    await ready();
    expect(hasText(/读取运行配置失败/)).toBe(false);
  });

  it('workerName 变化：按新 Worker 重新读取并丢弃草稿', async () => {
    installServer();
    const wrapper = render();
    await ready();
    await type('最大输入长度', '160000');
    await wrapper.setProps({ workerName: 'w2' });
    await vi.waitFor(() =>
      expect(
        callsOf('GET', CONFIG).some((call) =>
          call.url.includes('/workers/w2/runtime-config/'),
        ),
      ).toBe(true),
    );
    await vi.waitFor(() => expect(changedBadge()).toBe(''));
    expect(field('最大输入长度').value).toBe('131072');
  });
});
