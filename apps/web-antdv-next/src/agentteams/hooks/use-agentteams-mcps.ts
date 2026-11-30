import type { McpServerConfig } from '@/lib/agentteams-api';
import type { UseQueryReturnType } from '@tanstack/vue-query';

import type { MaybeRefOrGetter } from 'vue';

import { computed, toValue } from 'vue';

import { agentteamsApi } from '@/lib/agentteams-api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';

export function useMcpServers(): UseQueryReturnType<McpServerConfig[], Error> {
  return useQuery<McpServerConfig[], Error>({
    queryKey: ['agentteams-mcps'],
    queryFn: async () => {
      const data = await agentteamsApi.listMcpServers();
      return data.servers;
    },
    placeholderData: [] as McpServerConfig[],
    throwOnError: false,
  });
}

export function useMcpServer(name: MaybeRefOrGetter<string>) {
  return useQuery<McpServerConfig | null>({
    queryKey: computed(() => ['agentteams-mcp', toValue(name)]),
    queryFn: () => agentteamsApi.getMcpServer(toValue(name)).catch(() => null),
    enabled: () => !!toValue(name),
    placeholderData: null,
    throwOnError: false,
  });
}

export function useCreateMcpServer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: {
      description?: string;
      headers?: Record<string, string>;
      name: string;
      timeout?: number;
      transport: string;
      type?: string;
      url: string;
    }) => agentteamsApi.createMcpServer(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agentteams-mcps'] });
    },
  });
}

export function useUpdateMcpServer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      name,
      data,
    }: {
      data: {
        description?: string;
        headers?: Record<string, string>;
        timeout?: number;
        transport?: string;
        type?: string;
        url?: string;
      };
      name: string;
    }) => agentteamsApi.updateMcpServer(name, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agentteams-mcps'] });
    },
  });
}

export function useDeleteMcpServer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => agentteamsApi.deleteMcpServer(name),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agentteams-mcps'] });
    },
  });
}

export function useTestMcpServer() {
  return useMutation({
    mutationFn: (data: {
      headers?: Record<string, string>;
      timeout?: number;
      transport: string;
      url: string;
    }) => agentteamsApi.testMcpServer(data),
  });
}
