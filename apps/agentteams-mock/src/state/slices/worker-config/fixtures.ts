import type { JsonObject } from '../../../types';
import type {
  LoopCustomMode,
  LoopModeInfo,
  RuntimeSurface,
  ToolEntry,
} from './types';

/**
 * 盘点 03 §4 / §11.7 的夹具。每个函数都返回一份新对象（各 Worker 独立副本）。
 */

export const CODING_CLI_IDS = ['qwen-code', 'opencode', 'qoder'] as const;

/** settings 文件路径：qoder 来自源夹具，另两条为自拟。 */
export const CODING_CLI_SETTINGS_PATH: Record<string, string> = {
  'qwen-code': '/root/.qwen/settings.json',
  opencode: '/root/.config/opencode/opencode.json',
  qoder: '/root/.qoder/settings.json',
};

/** 安装时不带 version 用的版本（自拟）。 */
export const CODING_CLI_DEFAULT_VERSION: Record<string, string> = {
  'qwen-code': '0.25.0',
  opencode: '0.9.0',
  qoder: '1.2.3',
};

/** 源夹具 `qwenpaw-runtime-config-panel.test.tsx:7-60`。 */
export function runtimeConfigFixture(): JsonObject {
  return {
    max_iters: 40,
    max_input_length: 131_072,
    loop: {
      iteration: { enabled: true, max_iterations: 40 },
      doom_loop: {
        enabled: false,
        window_size: 3,
        similarity_threshold: 1,
        stages: [
          { after: 3, action: 'modify_prompt', prompt: 'change strategy' },
        ],
      },
      rubric: { enabled: false, prompt: '', max_interventions: 3 },
      goal: { max_iterations: 30, max_tokens: 100_000 },
      mission: { max_iterations: 20, max_retries_per_story: 2 },
    },
    llm_retry_enabled: true,
    llm_max_retries: 3,
    llm_backoff_base: 1,
    llm_backoff_cap: 10,
    llm_max_concurrent: 10,
    llm_max_qpm: 600,
    llm_rate_limit_pause: 5,
    llm_rate_limit_jitter: 1,
    llm_acquire_timeout: 300,
    shell_command_timeout: 60,
    shell_command_executable: '',
    auto_title_config: { enabled: true },
    memory_manager_backend: 'remelight',
    context_manager_backend: 'light',
    light_context_config: {
      token_count_estimate_divisor: 4,
      context_compact_config: {
        enabled: true,
        compact_threshold_ratio: 0.8,
        reserve_threshold_ratio: 0.3,
      },
      tool_result_pruning_config: {
        enabled: true,
        pruning_recent_n: 10,
        pruning_old_msg_max_bytes: 1000,
        pruning_recent_msg_max_bytes: 2000,
        offload_retention_days: 7,
        exempt_file_extensions: ['.md'],
        exempt_tool_names: ['chat_with_agent'],
      },
    },
    reme_light_memory_config: {
      summarize_when_compact: true,
      inbox_push_enabled: false,
      auto_memory_interval: 60,
      dream_cron_enabled: false,
      dream_cron: '0 23 * * *',
      embedding_model_config: { api_key: 'sk-secret' },
    },
    adbpg_memory_config: { password: 'pg-secret' },
  };
}

export function toolsFixture(): ToolEntry[] {
  return [
    {
      name: 'execute_shell_command',
      enabled: true,
      description: 'Execute a shell command in the worker workspace',
      asyncExecution: false,
      requiresConfig: false,
    },
    {
      name: 'read_file',
      enabled: true,
      description: 'Read a file from the workspace',
      asyncExecution: false,
      requiresConfig: false,
    },
    {
      name: 'write_file',
      enabled: true,
      description: 'Write a file to the workspace',
      asyncExecution: false,
      requiresConfig: false,
    },
    {
      name: 'web_search',
      enabled: false,
      description: 'Search the web',
      asyncExecution: false,
      requiresConfig: true,
    },
    {
      name: 'spawn_subagent',
      enabled: true,
      description: 'Spawn a sub-agent for a delegated task',
      asyncExecution: true,
      requiresConfig: false,
    },
    {
      name: 'browser',
      enabled: false,
      description: 'Drive a headless browser',
      asyncExecution: false,
      requiresConfig: false,
    },
  ];
}

/** 内置 loop 模式目录（自拟：真实目录未确定）。 */
export function loopModesFixture(): LoopModeInfo[] {
  return [
    {
      id: 'goal',
      name: 'Goal',
      slash_command: 'goal',
      description: '目标驱动循环',
      source: 'builtin',
    },
    {
      id: 'mission',
      name: 'Mission',
      slash_command: 'mission',
      description: '多故事任务循环',
      source: 'builtin',
    },
  ];
}

/** 源夹具里唯一的自定义模式（补了 gate params）。 */
export function loopCustomFixture(): LoopCustomMode[] {
  return [
    {
      id: 'mode-a',
      name: '模式 A',
      slash_command: 'mode-a',
      enabled: true,
      gates: [
        {
          id: 'g1',
          type: 'iteration',
          enabled: true,
          params: { max_iterations: 40 },
        },
      ],
    },
  ];
}

/**
 * openclaw 的 gateway / models / mcp 三个 face 来自源夹具；其余 face 与 hermes 全部为自拟
 * （让详情面板的六个卡片桶都有内容，并覆盖 int / bool / string-list / enum 这些原始类型）。
 */
export function surfacesFixture(): Record<string, RuntimeSurface> {
  return {
    openclaw: {
      runtime: 'openclaw',
      runtimeVersion: '1.4.1',
      surfaceVersion: '1',
      faces: [
        {
          id: 'gateway',
          label: 'Gateway',
          fields: [
            {
              key: 'gateway.port',
              type: 'number',
              applies: 'restart',
              label: 'Gateway port',
            },
            {
              key: 'gateway.token',
              type: 'secret',
              applies: 'hot',
              sensitive: true,
              label: 'Gateway token',
            },
          ],
        },
        {
          id: 'models',
          label: 'Models',
          fields: [
            {
              key: 'models.default',
              type: 'string',
              applies: 'hot',
              label: 'Default model',
            },
            {
              key: 'models.retry_max',
              type: 'number',
              applies: 'hot',
              label: 'Retry max',
            },
          ],
        },
        {
          id: 'mcp',
          label: 'MCP',
          fields: [
            {
              key: 'mcp.enabled',
              type: 'boolean',
              applies: 'hot',
              label: 'MCP enabled',
            },
          ],
        },
        {
          id: 'tools',
          label: 'Tools',
          fields: [
            {
              key: 'tools.profile',
              type: 'enum',
              enum: ['minimal', 'standard', 'full'],
              applies: 'next-turn',
              label: 'Tool profile',
            },
            {
              key: 'tools.deny',
              type: 'string-list',
              applies: 'next-turn',
              label: 'Denied tools',
            },
          ],
        },
        {
          id: 'skills-plugins',
          label: 'Skills & Plugins',
          fields: [
            {
              key: 'skills.autoload',
              type: 'bool',
              applies: 'restart',
              label: 'Autoload skills',
            },
          ],
        },
        {
          id: 'channels',
          label: 'Channels',
          fields: [
            {
              key: 'channels.*.enabled',
              type: 'boolean',
              applies: 'restart',
              label: 'Enabled',
            },
            {
              key: 'channels.*.allow_from',
              type: 'array',
              applies: 'hot',
              label: 'Allow from',
            },
          ],
        },
        {
          id: 'security',
          label: 'Security',
          fields: [
            {
              key: 'security.approval',
              type: 'enum',
              enum: ['manual', 'smart', 'off'],
              applies: 'hot',
              label: 'Approval mode',
            },
          ],
        },
      ],
    },
    hermes: {
      runtime: 'hermes',
      runtimeVersion: '1.4.1',
      surfaceVersion: '1',
      faces: [
        {
          id: 'model',
          label: 'Model',
          fields: [
            {
              key: 'model.default',
              type: 'string',
              applies: 'next-turn',
              label: 'Default model',
            },
            {
              key: 'model.provider',
              type: 'enum',
              enum: ['higress', 'openai-compatible'],
              applies: 'restart',
              label: 'Provider',
            },
          ],
        },
        {
          id: 'mcp_servers',
          label: 'MCP Servers',
          fields: [
            {
              key: 'mcp_servers.enabled',
              type: 'bool',
              applies: 'hot',
              label: 'Enabled',
            },
          ],
        },
        {
          id: 'toolsets',
          label: 'Toolsets',
          fields: [
            {
              key: 'toolsets.enabled',
              type: 'string-list',
              applies: 'next-turn',
              label: 'Enabled toolsets',
            },
          ],
        },
        {
          id: 'terminal',
          label: 'Terminal',
          fields: [
            {
              key: 'terminal.timeout',
              type: 'int',
              unit: 's',
              applies: 'hot',
              advanced: true,
              label: 'Command timeout',
            },
          ],
        },
        {
          id: 'skills',
          label: 'Skills',
          fields: [
            {
              key: 'skills.auto_load',
              type: 'bool',
              applies: 'restart',
              label: 'Auto load',
            },
          ],
        },
        {
          id: 'messaging',
          label: 'Messaging',
          fields: [
            {
              key: 'messaging.matrix.enabled',
              type: 'bool',
              applies: 'restart',
              label: 'Matrix enabled',
            },
          ],
        },
        {
          id: 'approvals',
          label: 'Approvals',
          fields: [
            {
              key: 'approvals.mode',
              type: 'enum',
              enum: ['manual', 'smart', 'off'],
              applies: 'hot',
              label: 'Approval mode',
            },
          ],
        },
      ],
    },
  };
}

/** openclaw 缺省文档（盘点 §11.7 的 bob-qa）；`gateway.token` 存真实值，读时打码。 */
export function openclawValues(worker: string): JsonObject {
  return {
    gateway: { port: 8080, token: `gw-token-${worker}` },
    models: { default: 'gpt', retry_max: 3 },
    mcp: { enabled: false },
    tools: { profile: 'standard', deny: ['browser'] },
    skills: { autoload: true },
    channels: { telegram: { enabled: false, allow_from: [] } },
    security: { approval: 'smart' },
  };
}

/** 「待重启生效」变体（盘点 §11.7 的 erin-fail）：已写盘、尚未重启。 */
export function openclawPendingValues(worker: string): JsonObject {
  return {
    gateway: { port: 9090, token: `gw-token-${worker}` },
    models: { default: 'gpt', retry_max: 3 },
    mcp: { enabled: true },
    tools: { profile: 'minimal', deny: [] },
    skills: { autoload: false },
    channels: { telegram: { enabled: true, allow_from: ['@ops'] } },
    security: { approval: 'manual' },
  };
}

/** 上面那份文档对应的「运行中」快照：只在两个需重启的键上不同。 */
export function openclawPendingRunning(worker: string): JsonObject {
  return {
    gateway: { port: 8080, token: `gw-token-${worker}` },
    models: { default: 'gpt', retry_max: 3 },
    mcp: { enabled: true },
    tools: { profile: 'minimal', deny: [] },
    skills: { autoload: false },
    channels: { telegram: { enabled: false, allow_from: ['@ops'] } },
    security: { approval: 'manual' },
  };
}

/** hermes 缺省文档（盘点 §11.7 的 dave-lead，字段全部自拟）。 */
export function hermesValues(): JsonObject {
  return {
    model: { default: 'qwen3-max', provider: 'higress' },
    mcp_servers: { enabled: true },
    toolsets: { enabled: ['terminal', 'file', 'web'] },
    terminal: { timeout: 120 },
    skills: { auto_load: true },
    messaging: { matrix: { enabled: true } },
    approvals: { mode: 'smart' },
  };
}
