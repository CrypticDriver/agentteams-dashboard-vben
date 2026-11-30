import { ref } from 'vue';

import { cleanup, renderComposable } from '@/hooks/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { usePersistedDraft } from './usePersistedDraft';

const KEY_PREFIX = 'agentteams-chat-draft:';

beforeEach(() => {
  localStorage.clear();
});

afterEach(cleanup);

describe('usePersistedDraft', () => {
  it('starts empty when no draft is stored', () => {
    const { result } = renderComposable(() => usePersistedDraft('room-a'));
    expect(result.value.value).toBe('');
  });

  it('restores the draft saved for the matching room', () => {
    localStorage.setItem(`${KEY_PREFIX}room-a`, 'half-typed message');
    const { result } = renderComposable(() => usePersistedDraft('room-a'));
    expect(result.value.value).toBe('half-typed message');
  });

  it('does not persist whitespace-only drafts', () => {
    const { result } = renderComposable(() => usePersistedDraft('room-a'));
    result.setValue('   ');
    expect(localStorage.getItem(`${KEY_PREFIX}room-a`)).toBeNull();
  });

  it('switches drafts when roomId changes', () => {
    localStorage.setItem(`${KEY_PREFIX}room-a`, 'alpha draft');
    localStorage.setItem(`${KEY_PREFIX}room-b`, 'beta draft');

    const roomId = ref('room-a');
    const { result } = renderComposable(() => usePersistedDraft(roomId));
    expect(result.value.value).toBe('alpha draft');

    roomId.value = 'room-b';
    expect(result.value.value).toBe('beta draft');
  });

  it('clear() removes the persisted entry and resets the in-memory value', () => {
    localStorage.setItem(`${KEY_PREFIX}room-a`, 'will be cleared');
    const { result } = renderComposable(() => usePersistedDraft('room-a'));
    expect(result.value.value).toBe('will be cleared');

    result.clear();
    expect(result.value.value).toBe('');
    expect(localStorage.getItem(`${KEY_PREFIX}room-a`)).toBeNull();
  });

  it('setValueLocal does not write to storage (edit session reuse)', () => {
    const { result } = renderComposable(() => usePersistedDraft('room-a'));
    result.setValueLocal('editing existing message');
    expect(result.value.value).toBe('editing existing message');
    expect(localStorage.getItem(`${KEY_PREFIX}room-a`)).toBeNull();
  });

  it('survives a broken localStorage without throwing', () => {
    const original = localStorage.getItem;
    localStorage.getItem = () => {
      throw new Error('storage disabled');
    };
    try {
      const { result } = renderComposable(() => usePersistedDraft('room-a'));
      expect(result.value.value).toBe('');
      result.setValue('typed');
      expect(result.value.value).toBe('typed');
    } finally {
      localStorage.getItem = original;
    }
  });
});
