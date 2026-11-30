import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useSectionStore } from '@/lib/section-store';

/** 从设置里跳到某个页面：先关设置弹窗，再切 section。 */
export function navigateFromSettings(section: string) {
  useAgentTeamsStore.getState().closeSettings();
  useSectionStore.getState().setActiveSection(section);
}
