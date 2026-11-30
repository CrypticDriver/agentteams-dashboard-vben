import type { SkillEntry } from '@/lib/skill-center-types';

import type { MaybeRefOrGetter } from 'vue';

import { computed, toValue } from 'vue';

import { agentteamsApi } from '@/lib/agentteams-api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';

export function useSkills(
  search?: MaybeRefOrGetter<string | undefined>,
  source?: MaybeRefOrGetter<'builtin' | 'custom' | 'nacos' | null | undefined>,
  page?: MaybeRefOrGetter<number | undefined>,
  pageSize?: MaybeRefOrGetter<number | undefined>,
) {
  const query = computed(() => {
    const params = new URLSearchParams();
    const searchValue = toValue(search);
    const sourceValue = toValue(source);
    if (searchValue) params.set('search', searchValue);
    if (sourceValue) params.set('source', sourceValue);
    params.set('page', String(toValue(page) || 1));
    params.set('pageSize', String(toValue(pageSize) || 200));
    return params.toString();
  });

  return useQuery<{ skills: SkillEntry[]; total: number }, Error>({
    queryKey: computed(() => ['agentteams-skills', query.value]),
    queryFn: () => agentteamsApi.listSkills(query.value),
    placeholderData: { skills: [], total: 0 },
    throwOnError: false,
  });
}

export function useSkill(name: MaybeRefOrGetter<string>) {
  return useQuery<null | SkillEntry>({
    queryKey: computed(() => ['agentteams-skill', toValue(name)]),
    queryFn: () => agentteamsApi.getSkill(toValue(name)).catch(() => null),
    enabled: () => !!toValue(name),
    placeholderData: null,
    throwOnError: false,
  });
}

export function useCreateSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      file,
      overwrite = false,
    }: {
      file: File;
      overwrite?: boolean;
    }) => agentteamsApi.createSkill(file, overwrite),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agentteams-skills'] });
    },
  });
}

export function useUpdateSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      name,
      data,
    }: {
      data: { description?: string; version?: string };
      name: string;
    }) => agentteamsApi.updateSkill(name, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agentteams-skills'] });
    },
  });
}

export function useDeleteSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => agentteamsApi.deleteSkill(name),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agentteams-skills'] });
    },
  });
}
