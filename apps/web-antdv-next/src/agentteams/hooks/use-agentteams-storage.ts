import type { BucketResponse, StorageObject } from '@/lib/agentteams-api';

import type { MaybeRefOrGetter } from 'vue';

import { computed, toValue } from 'vue';

import { agentteamsApi } from '@/lib/agentteams-api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';

export function useBuckets() {
  return useQuery<BucketResponse[]>({
    queryKey: ['agentteams-buckets'],
    queryFn: () => agentteamsApi.listBuckets(),
    retry: 1,
    placeholderData: (previousData) => previousData,
    throwOnError: false,
  });
}

export function useObjects(
  bucket: MaybeRefOrGetter<null | string>,
  prefix?: MaybeRefOrGetter<string | undefined>,
) {
  return useQuery<StorageObject[]>({
    queryKey: computed(() => [
      'agentteams-objects',
      toValue(bucket),
      toValue(prefix),
    ]),
    queryFn: () => agentteamsApi.listObjects(toValue(bucket)!, toValue(prefix)),
    enabled: () => !!toValue(bucket),
    retry: 1,
    placeholderData: (previousData) => previousData,
    throwOnError: false,
  });
}

export function useWorkerFiles(
  workerName: MaybeRefOrGetter<string>,
  prefix?: MaybeRefOrGetter<string | undefined>,
) {
  return useQuery<StorageObject[]>({
    queryKey: computed(() => [
      'agentteams-worker-files',
      toValue(workerName),
      toValue(prefix) ?? '',
    ]),
    queryFn: () =>
      agentteamsApi.listWorkerFiles(
        toValue(workerName),
        toValue(prefix) || undefined,
      ),
    enabled: () => !!toValue(workerName),
    retry: 1,
    placeholderData: (previousData) => previousData,
    throwOnError: false,
  });
}

export function useTeamFiles(
  teamName: MaybeRefOrGetter<string>,
  prefix?: MaybeRefOrGetter<string | undefined>,
) {
  return useQuery<StorageObject[]>({
    queryKey: computed(() => [
      'agentteams-team-files',
      toValue(teamName),
      toValue(prefix) ?? '',
    ]),
    queryFn: () =>
      agentteamsApi.listTeamFiles(
        toValue(teamName),
        toValue(prefix) || undefined,
      ),
    enabled: () => !!toValue(teamName),
    retry: 1,
    placeholderData: (previousData) => previousData,
    throwOnError: false,
  });
}

export function useUploadTeamFile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      teamName,
      file,
      prefix,
    }: {
      file: File;
      prefix?: string;
      teamName: string;
    }) => agentteamsApi.uploadTeamFile(teamName, file, prefix),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['agentteams-team-files', variables.teamName],
      });
    },
  });
}

export function useUploadWorkerFile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      workerName,
      file,
      prefix,
    }: {
      file: File;
      prefix?: string;
      workerName: string;
    }) => agentteamsApi.uploadWorkerFile(workerName, file, prefix),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['agentteams-worker-files', variables.workerName],
      });
    },
  });
}

export function useDeleteObject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ bucket, key }: { bucket: string; key: string }) =>
      agentteamsApi.deleteObject(bucket, key),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['agentteams-objects', variables.bucket],
      });
    },
  });
}

export function useDownloadObjectUrl() {
  return useMutation({
    mutationFn: ({ bucket, key }: { bucket: string; key: string }) =>
      Promise.resolve(agentteamsApi.downloadObjectUrl(bucket, key)),
  });
}

export function useUploadObject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      bucket,
      key,
      file,
    }: {
      bucket: string;
      file: File;
      key: string;
    }) => agentteamsApi.uploadObject(bucket, key, file),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['agentteams-objects', variables.bucket],
      });
    },
  });
}

export function useCreateBucket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => agentteamsApi.createBucket(name),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-buckets'] });
    },
  });
}

export function useDeleteBucket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => agentteamsApi.deleteBucket(name),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-buckets'] });
    },
  });
}

export function useBucketStats(bucket: MaybeRefOrGetter<null | string>) {
  return useQuery<{ bucket: string; objectCount: number; totalSize: number }>({
    queryKey: computed(() => ['agentteams-bucket-stats', toValue(bucket)]),
    queryFn: () => agentteamsApi.getBucketStats(toValue(bucket)!),
    enabled: () => !!toValue(bucket),
    refetchInterval: 30_000,
    placeholderData: (prev) => prev,
    throwOnError: false,
  });
}

export function useBulkDeleteObjects() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ bucket, keys }: { bucket: string; keys: string[] }) =>
      agentteamsApi.bulkDeleteObjects(bucket, keys),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['agentteams-objects', variables.bucket],
      });
      queryClient.invalidateQueries({
        queryKey: ['agentteams-bucket-stats', variables.bucket],
      });
    },
  });
}
