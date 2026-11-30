import { usePersistentState } from '@/lib/use-persistent-state';
import { afterEach, describe, expect, it, vi } from 'vitest';

const KEYS = [
  'test-ps-basic',
  'test-ps-restore',
  'test-ps-invalid',
  'test-ps-corrupt',
  'test-ps-deeplink',
  'test-ps-nostorage',
];
const isOneOf =
  (allowed: string[]) =>
  (raw: unknown): raw is string =>
    typeof raw === 'string' && allowed.includes(raw);

afterEach(() => {
  KEYS.forEach((k) => window.localStorage.removeItem(k));
});

describe('usePersistentState', () => {
  it('starts at the initial value when nothing is stored', () => {
    const [value] = usePersistentState<string>(
      'test-ps-basic',
      'kanban',
      isOneOf(['kanban', 'projects']),
    );
    expect(value.value).toBe('kanban');
  });

  it('restores a valid stored value', () => {
    window.localStorage.setItem('test-ps-restore', JSON.stringify('projects'));
    const [value] = usePersistentState<string>(
      'test-ps-restore',
      'kanban',
      isOneOf(['kanban', 'projects']),
    );
    expect(value.value).toBe('projects');
  });

  it('ignores stored values that fail validation', () => {
    window.localStorage.setItem('test-ps-invalid', JSON.stringify('grid'));
    const [value] = usePersistentState<string>(
      'test-ps-invalid',
      'kanban',
      isOneOf(['kanban', 'projects']),
    );
    expect(value.value).toBe('kanban');
  });

  it('ignores corrupt stored JSON', () => {
    window.localStorage.setItem('test-ps-corrupt', '{{not json');
    const [value] = usePersistentState<string>(
      'test-ps-corrupt',
      'kanban',
      isOneOf(['kanban', 'projects']),
    );
    expect(value.value).toBe('kanban');
  });

  it('persists through the setter as JSON', () => {
    const [value, setValue] = usePersistentState<string>(
      'test-ps-basic',
      'kanban',
      isOneOf(['kanban', 'projects']),
    );
    setValue('projects');
    expect(value.value).toBe('projects');
    expect(window.localStorage.getItem('test-ps-basic')).toBe('"projects"');
  });

  it('supports functional updates against the latest value', () => {
    const [value, setValue] = usePersistentState<number>(
      'test-ps-basic',
      1,
      (raw): raw is number => typeof raw === 'number',
    );
    setValue((prev) => prev + 1);
    setValue((prev) => prev + 1);
    expect(value.value).toBe(3);
    expect(window.localStorage.getItem('test-ps-basic')).toBe('3');
  });

  it('supports null values (explicit "no selection")', () => {
    const [, setValue] = usePersistentState<null | string>(
      'test-ps-basic',
      null,
      (raw): raw is null | string => raw === null || typeof raw === 'string',
    );
    setValue('proj-1');
    expect(window.localStorage.getItem('test-ps-basic')).toBe('"proj-1"');
    setValue(null);
    expect(window.localStorage.getItem('test-ps-basic')).toBe('null');
  });

  it('still updates state when storage writes throw', () => {
    const spy = vi
      .spyOn(window.localStorage, 'setItem')
      .mockImplementation(() => {
        throw new Error('quota');
      });
    const [value, setValue] = usePersistentState<string>(
      'test-ps-nostorage',
      'kanban',
      isOneOf(['kanban', 'projects']),
    );
    expect(() => setValue('projects')).not.toThrow();
    expect(value.value).toBe('projects');
    spy.mockRestore();
  });

  it('a value set during setup (deep link) wins over the stored preference', () => {
    // Stored preference from a previous visit…
    window.localStorage.setItem('test-ps-deeplink', JSON.stringify('proj-old'));
    // …but a pending project deep link (HITL inbox card) is consumed during
    // setup, exactly like takePendingProjectKey() in tasks-section.
    const [sel, setSel] = usePersistentState<null | string>(
      'test-ps-deeplink',
      null,
      (raw): raw is null | string =>
        raw === null || (typeof raw === 'string' && raw.length > 0),
    );
    setSel('proj-new');
    expect(sel.value).toBe('proj-new');
    expect(window.localStorage.getItem('test-ps-deeplink')).toBe('"proj-new"');
  });
});
