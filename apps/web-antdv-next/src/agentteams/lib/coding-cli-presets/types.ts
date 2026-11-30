export const CODING_CLI_IDS = ['qwen-code', 'opencode', 'qoder'] as const;
export type CodingCliId = (typeof CODING_CLI_IDS)[number];

export function isCodingCliId(value: string): value is CodingCliId {
  return (CODING_CLI_IDS as readonly string[]).includes(value);
}

export type Localized = string | { 'en-US'?: string; 'zh-CN': string };

export type Redacted = { has_value: boolean; redacted: true };

export type SettingsValue =
  | boolean
  | null
  | number
  | Redacted
  | SettingsObject
  | SettingsValue[]
  | string;

export interface SettingsObject {
  [key: string]: SettingsValue;
}

export interface CodingCliProbeItem {
  id: CodingCliId;
  installed: boolean;
  version?: string;
  auth_configured?: boolean;
}

export interface InstallRequest {
  action: 'install' | 'uninstall';
  version?: string;
}

export interface InstallTask {
  task_id: string;
  state?: 'done' | 'failed' | 'running';
  status?: 'done' | 'failed' | 'running';
  exit_code?: number;
  stderr_tail?: string;
  stderr?: string;
}

export interface PresetTeamMapping {
  team: string;
  workers: string[];
  note?: Localized;
}

export interface CodingCliPreset {
  id: string;
  name: Localized;
  description?: Localized;
  team_mapping?: PresetTeamMapping;
  settings_patch: SettingsObject;
  toolchain: {
    env?: Record<string, string>;
    human_confirm: boolean;
    install?: Localized;
    note?: Localized | null;
    shared_volume?: null | string;
  };
  mcp: {
    human_confirm: boolean;
    note?: Localized | null;
    suggested: string[];
  };
  artifacts?: { minio_path?: string; note?: string };
  arch_note?: Localized;
  discipline?: Localized;
}

export function localizedText(value: Localized | null | undefined): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value['zh-CN'] || value['en-US'] || '';
}

export function isRedacted(value: unknown): value is Redacted {
  return (
    !!value &&
    typeof value === 'object' &&
    (value as Redacted).redacted === true
  );
}
