// tracing-settings-dialog.vue 与其子组件共用的非组件部分。
// ObservabilityConfig / ObservabilityView 原在 `@/lib/observability-config`
// （该文件其余内容是服务端逻辑，本模块没有对应文件），这里只保留前端用到的类型。
import { atFetch } from '@/core/request';
import { apiUrl } from '@/lib/api-base';

export interface ObservabilityConfig {
  backend: 'agentloop' | 'langfuse';
  agentloop: {
    logstore: string;
    project: string;
    region: string;
    workspace: string;
  };
  enabled: boolean;
  captureContent: boolean;
  mode: 'collector';
  langfuseUrl: string;
  publicUrl: string;
  projectId: string;
  publicKey: string;
  secretKey: string;
  collectorEndpoint: string;
  collectorHeaders: string;
  revision: string;
}

export type ObservabilityView = Omit<
  ObservabilityConfig,
  'collectorHeaders' | 'secretKey'
> & {
  collectorHeadersConfigured: boolean;
  secretKeyConfigured: boolean;
};

export async function configuration<T>(
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const response = await atFetch(apiUrl('/api/agentteams/observability'), {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? '可观测操作失败');
  return data as T;
}
