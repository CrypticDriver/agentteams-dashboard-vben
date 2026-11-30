import type { UpdateTeamRequest } from '@/lib/agentteams-api';

/** 编辑团队表单（`team-edit-dialog.vue` 的 `v-model:value`；teams-section 也用）。 */
export type TeamEditForm = UpdateTeamRequest & { name?: string };
