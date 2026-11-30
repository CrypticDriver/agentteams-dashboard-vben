import { useViewMode } from '@/lib/use-view-mode';
import { describe, expect, it } from 'vitest';

describe('useViewMode', () => {
  it('defaults to card view', () => {
    expect(useViewMode().viewMode.value).toBe('card');
  });

  it('honors provided initial value', () => {
    expect(useViewMode('table').viewMode.value).toBe('table');
  });

  it('updates viewMode through handleViewModeChange', () => {
    const { viewMode, handleViewModeChange } = useViewMode('card');
    handleViewModeChange('table');
    expect(viewMode.value).toBe('table');
    handleViewModeChange('card');
    expect(viewMode.value).toBe('card');
  });

  it('setViewMode accepts a value or an updater', () => {
    const { viewMode, setViewMode } = useViewMode('card');
    setViewMode('compact');
    expect(viewMode.value).toBe('compact');
    setViewMode((prev) => (prev === 'compact' ? 'table' : 'card'));
    expect(viewMode.value).toBe('table');
  });

  it('persists the preference to localStorage when a storageKey is given', () => {
    window.localStorage.removeItem('test-view-mode');
    const { viewMode, handleViewModeChange } = useViewMode(
      'card',
      'test-view-mode',
    );
    handleViewModeChange('compact');
    expect(viewMode.value).toBe('compact');
    expect(window.localStorage.getItem('test-view-mode')).toBe('compact');
  });

  it('restores a stored preference', () => {
    window.localStorage.setItem('test-view-mode-restore', 'table');
    const { viewMode } = useViewMode('card', 'test-view-mode-restore');
    expect(viewMode.value).toBe('table');
    window.localStorage.removeItem('test-view-mode-restore');
  });

  it('ignores invalid stored values and invalid mode changes', () => {
    window.localStorage.setItem('test-view-mode-invalid', 'grid');
    const { viewMode, handleViewModeChange } = useViewMode(
      'card',
      'test-view-mode-invalid',
    );
    expect(viewMode.value).toBe('card');
    handleViewModeChange('grid');
    expect(viewMode.value).toBe('card');
    window.localStorage.removeItem('test-view-mode-invalid');
  });
});
