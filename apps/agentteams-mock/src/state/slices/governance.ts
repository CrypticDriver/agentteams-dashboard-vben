import type { SeedEnv } from '../seed-env';
import type { GovernanceSlice } from './governance/types';

import { seedGovernanceSlice } from './governance/seed';

/**
 * 盘点 04 G–J 组：本地审计日志（含 HITL 审计）、会话回放包、Tracing / 可观测配置、
 * 组件日志与诊断、语音识别配置。
 *
 * **审计是跨域共用的**：
 * - 经 `proxyToAgentTeams` 转发的写路由，注册时带 `{ audit: 'proxy' }`，管线自动记一条
 *   （规则见 `governance/audit.ts` 的 `auditMutationFromPath` 与 docs/b5b-projects-governance.md）；
 * - 源里显式调用 `appendAuditEvent` 的路由，用下面导出的 `appendAudit()`：
 *   `appendAudit(ctx.state, ctx.clock.now(), { ...actorOf(ctx.identity(c)), entity_type, entity_name, action, details })`；
 * - `ctx.rbac.levelOnly` / `serverSide` 拒绝时的 `rbac.deny.*` 由守卫自动记。
 */
export function seedGovernance(env: SeedEnv): GovernanceSlice {
  return seedGovernanceSlice(env);
}

export {
  actorOf,
  appendAudit,
  auditForRoom,
  auditMutationFromPath,
  isAuditedMethod,
  listAudit,
  parseAuditRef,
  recordProxyAudit,
  recordRbacDenial,
} from './governance/audit';
export type { AuditQuery, AuditRef } from './governance/audit';
export type {
  AuditEntityType,
  AuditEventRecord,
  AuditInput,
  AuditSeverity,
  AuditState,
  ControllerAuditEvent,
  ControllerAuditMode,
  DiagnosticsState,
  GovernanceSlice,
  LogLine,
  ObservabilityConfig,
  ObservabilityState,
  ReplayBundle,
  ReplayState,
  SpeechFailure,
  SpeechState,
  TraceObservation,
  TraceRecord,
} from './governance/types';
