export type WorkerStatus =
  | 'done'
  | 'failed'
  | 'pending'
  | 'restarting'
  | 'spec-failed'
  | 'uploading'
  | 'uploading-done';

export interface WorkerDistributeState {
  name: string;
  status: WorkerStatus;
  note?: string;
}

export type DistributeStep =
  | 'done'
  | 'downloading'
  | 'idle'
  | 'restarting'
  | 'uploading';

export function workerStateLabel(status: WorkerStatus): string {
  switch (status) {
    case 'done': {
      return '完成';
    }
    case 'failed': {
      return '失败';
    }
    case 'restarting': {
      return '重启中';
    }
    case 'spec-failed': {
      return '部分失败';
    }
    case 'uploading': {
      return '上传中';
    }
    case 'uploading-done': {
      return '已上传';
    }
    default: {
      return '等待';
    }
  }
}

export function workerStateClass(status: WorkerStatus): string {
  switch (status) {
    case 'done':
    case 'uploading-done': {
      return 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300';
    }
    case 'failed': {
      return 'bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300';
    }
    case 'spec-failed': {
      return 'bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300';
    }
    default: {
      return 'bg-muted text-muted-foreground';
    }
  }
}
