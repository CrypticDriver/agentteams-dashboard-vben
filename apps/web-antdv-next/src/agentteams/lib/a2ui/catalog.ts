import type { ComponentApi } from '@a2ui/web_core/v0_9';

import type { VueComponentImplementation } from './catalog-renderer';

import { Catalog } from '@a2ui/web_core/v0_9';
import { z } from 'zod';

import { basicCatalog } from './catalog-basic';
import CollapsibleBlockView from './catalog-collapsible-block.vue';
import MarkdownBlockView from './catalog-markdown-block.vue';
import { createComponentImplementation } from './catalog-renderer';
import StatusBadgeView from './catalog-status-badge.vue';
import StreamingTextView from './catalog-streaming-text.vue';
import ThinkingBlockView from './catalog-thinking-block.vue';
import ToolCallBlockView from './catalog-tool-call-block.vue';

function makeApi(name: string, schema: z.ZodTypeAny): ComponentApi {
  return { name, schema };
}

// ─── ThinkingBlock ───────────────────────────────────────────────────────────

const ThinkingBlockApi = makeApi(
  'ThinkingBlock',
  z.object({
    content: z.string(),
    title: z.optional(z.string()),
    isStreaming: z.optional(z.boolean()),
  }),
);

const ThinkingBlock = createComponentImplementation(
  ThinkingBlockApi,
  ThinkingBlockView,
);

// ─── ToolCallBlock ───────────────────────────────────────────────────────────

const ToolCallBlockApi = makeApi(
  'ToolCallBlock',
  z.object({
    toolName: z.string(),
    arguments: z.optional(z.union([z.string(), z.record(z.string(), z.any())])),
    result: z.optional(z.union([z.string(), z.record(z.string(), z.any())])),
    status: z.optional(z.enum(['success', 'error', 'running'])),
    isStreaming: z.optional(z.boolean()),
  }),
);

const ToolCallBlock = createComponentImplementation(
  ToolCallBlockApi,
  ToolCallBlockView,
);

// ─── StreamingText ───────────────────────────────────────────────────────────

const StreamingTextApi = makeApi(
  'StreamingText',
  z.object({
    text: z.string(),
    isStreaming: z.optional(z.boolean()),
  }),
);

const StreamingText = createComponentImplementation(
  StreamingTextApi,
  StreamingTextView,
);

// ─── MarkdownBlock ───────────────────────────────────────────────────────────

const MarkdownBlockApi = makeApi(
  'MarkdownBlock',
  z.object({
    content: z.string(),
  }),
);

const MarkdownBlock = createComponentImplementation(
  MarkdownBlockApi,
  MarkdownBlockView,
);

// ─── CollapsibleBlock ────────────────────────────────────────────────────────

const CollapsibleBlockApi = makeApi(
  'CollapsibleBlock',
  z.object({
    title: z.string(),
    defaultOpen: z.optional(z.boolean()),
  }),
);

const CollapsibleBlock = createComponentImplementation(
  CollapsibleBlockApi,
  CollapsibleBlockView,
);

// ─── StatusBadge ─────────────────────────────────────────────────────────────

const StatusBadgeApi = makeApi(
  'StatusBadge',
  z.object({
    status: z.enum(['success', 'error', 'running', 'warning', 'info']),
    label: z.string(),
  }),
);

const StatusBadge = createComponentImplementation(
  StatusBadgeApi,
  StatusBadgeView,
);

// ─── Create the catalog ──────────────────────────────────────────────────────

export const agentteamsChatCatalog = new Catalog<VueComponentImplementation>(
  'agentteams-chat',
  'v0.9',
  [
    ...basicCatalog.components.values(),
    ThinkingBlock,
    ToolCallBlock,
    StreamingText,
    MarkdownBlock,
    CollapsibleBlock,
    StatusBadge,
  ],
);
