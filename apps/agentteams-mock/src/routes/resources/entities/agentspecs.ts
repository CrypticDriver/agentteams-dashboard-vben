import type { MockContext } from '../../../context';

import { json } from '../../../http/respond';

/** 源 detail 路由对 name / version 共用的字符集。 */
const SEGMENT_PATTERN = /^[A-Z0-9][\w.-]*$/i;

/**
 * 盘点 03 §9.2 agentspecs：BFF 本地直连 Nacos 的 Agent 模板目录。
 * 两条路由都没有权限门，也不经 Controller（Controller 挂了照常可用）。
 */
export function registerAgentspecs(ctx: MockContext): void {
  const { state } = ctx;

  ctx.api.get(
    '/api/agentteams/agentspecs/nacos/list',
    (c) => {
      const specs = state.catalog.agentspecs;
      if (!specs.nacosConfigured) {
        return json(c, { error: 'Nacos 未配置' }, 400);
      }
      const items = Array.isArray(specs.items) ? specs.items : [];
      // 上游失败也是 200：带上 note，前端把它当提示条。
      if (typeof specs.note === 'string' && specs.note !== '') {
        return json(c, { items, note: specs.note });
      }
      return json(c, { items });
    },
    { name: 'agentspecs.list' },
  );

  ctx.api.get(
    '/api/agentteams/agentspecs/nacos/detail',
    (c) => {
      // 源用 `searchParams.get`：缺失与空串同样算「缺少」。
      const name = c.req.query('name') ?? '';
      const version = c.req.query('version') ?? '';
      if (name === '' || version === '') {
        return json(c, { error: '缺少 name 或 version 参数' }, 400);
      }
      if (!SEGMENT_PATTERN.test(name)) {
        return json(c, { error: '非法 AgentSpec 名称' }, 400);
      }
      if (!SEGMENT_PATTERN.test(version)) {
        return json(c, { error: '非法版本号' }, 400);
      }
      const specs = state.catalog.agentspecs;
      // detail 路由自己不查配置：未配置的报错来自 fetcher，所以是 502 而不是 400。
      if (!specs.nacosConfigured) {
        return json(c, { error: 'Nacos 未配置' }, 502);
      }
      const mapping = specs.detail[`${name}@${version}`];
      if (!mapping) return json(c, { error: 'AgentSpec 内容为空' }, 502);
      return json(c, mapping);
    },
    { name: 'agentspecs.detail' },
  );
}
