import type { ChannelFieldSpec } from '@/lib/channel-field-templates';

export type LocalizedText = Record<string, string> | string;

export function localize(t: LocalizedText | undefined): string {
  if (t === null || t === undefined) return '';
  if (typeof t === 'string') return t;
  return t.zh ?? t['zh-CN'] ?? t.en ?? t['en-US'] ?? Object.values(t)[0] ?? '';
}

export interface ChannelField {
  help?: LocalizedText;
  label?: LocalizedText;
  name: string;
  options?: string[];
  placeholder?: LocalizedText;
  required?: boolean;
  type: ChannelFieldSpec['type'];
}

export interface HealthInfo {
  channel: string;
  detail?: string;
  status: 'disabled' | 'healthy' | 'unhealthy';
}

export interface PanelMessage {
  kind: 'err' | 'ok';
  text: string;
}
