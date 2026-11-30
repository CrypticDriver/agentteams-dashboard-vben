import type { UpdateWorkerRequest } from '@/lib/agentteams-api';

export interface WorkerEditForm extends UpdateWorkerRequest {
  name?: string;
}
