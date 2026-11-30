import type { InjectionKey, Ref } from 'vue';

export type AvatarImageStatus = 'error' | 'idle' | 'loaded' | 'loading';

export interface AvatarContext {
  status: Ref<AvatarImageStatus>;
}

export const AVATAR_KEY: InjectionKey<AvatarContext> = Symbol('at-ui-avatar');
