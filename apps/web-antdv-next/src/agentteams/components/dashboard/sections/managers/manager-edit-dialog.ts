import type { UpdateManagerRequest } from '@/lib/agentteams-api';

export type ManagerEditForm = UpdateManagerRequest & { name?: string };
