import type { Component, FunctionalComponent } from 'vue';

import type { ToolCallCardProps, ToolRendererProps } from './tool-call-card';

import { h } from 'vue';

import {
  FileCode2,
  FileSearch,
  FolderTree,
  Search,
  Terminal,
  Wrench,
} from '@lucide/vue';

import { parseArguments, pathFrom } from './tool-call-card';
import ToolCallCard from './tool-call-card.vue';

type CardOwnProps = Pick<
  ToolCallCardProps,
  'accent' | 'detail' | 'detailLabel' | 'icon' | 'title'
>;

function renderer(
  build: (props: ToolRendererProps) => CardOwnProps,
): FunctionalComponent<ToolRendererProps> {
  const component: FunctionalComponent<ToolRendererProps> = (props) =>
    h(ToolCallCard as Component, {
      ...build(props),
      payload: props.payload,
      runtime: props.runtime,
      eventId: props.eventId,
      revisionCount: props.revisionCount,
      embedded: props.embedded,
    });
  component.props = [
    'payload',
    'runtime',
    'eventId',
    'revisionCount',
    'embedded',
  ];
  return component;
}

export const ReadFileToolCall = renderer(({ payload }) => ({
  icon: FileSearch,
  title: `读取文件${pathFrom(payload) ? ` · ${String(pathFrom(payload))}` : ''}`,
  accent: 'border-l-emerald-500',
}));

export const WriteFileToolCall = renderer(({ payload }) => ({
  icon: FileCode2,
  title: `写入文件${pathFrom(payload) ? ` · ${String(pathFrom(payload))}` : ''}`,
  accent: 'border-l-amber-500',
}));

export const ApplyPatchToolCall = renderer(({ payload }) => {
  const args = parseArguments(payload);
  return {
    icon: FileCode2,
    title: '应用补丁',
    accent: 'border-l-violet-500',
    detailLabel: '补丁',
    detail: args.patch || args.patchText,
  };
});

export const WebSearchToolCall = renderer(({ payload }) => {
  const args = parseArguments(payload);
  return {
    icon: Search,
    title: `网页搜索${args.query ? ` · ${String(args.query)}` : ''}`,
    accent: 'border-l-sky-500',
  };
});

export const ExecuteCommandToolCall = renderer(({ payload }) => {
  const args = parseArguments(payload);
  return {
    icon: Terminal,
    title: `执行命令${args.command ? ` · ${String(args.command)}` : ''}`,
    accent: 'border-l-orange-500',
  };
});

export const ListDirectoryToolCall = renderer(({ payload }) => {
  const args = parseArguments(payload);
  return {
    icon: FolderTree,
    title: `列出目录${args.path ? ` · ${String(args.path)}` : ''}`,
    accent: 'border-l-cyan-500',
  };
});

export const FallbackToolCall = renderer(({ payload }) => ({
  icon: Wrench,
  title: payload.tool_name || '工具调用',
  accent: 'border-l-blue-500',
}));
