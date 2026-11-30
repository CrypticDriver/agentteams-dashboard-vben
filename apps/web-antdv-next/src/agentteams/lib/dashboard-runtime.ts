import { APP_VERSION } from '@/lib/app-version';

const startedAt = Date.now();

export const DASHBOARD_REPOSITORY =
  'https://github.com/agentteams-group/agentteams-dashboard';

export function getDashboardRuntimeInfo() {
  return {
    repository: DASHBOARD_REPOSITORY,
    version: APP_VERSION,
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    startedAt: new Date(startedAt).toISOString(),
  };
}
