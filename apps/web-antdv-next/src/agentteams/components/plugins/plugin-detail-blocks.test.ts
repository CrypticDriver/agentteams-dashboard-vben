import type {
  DetailBlockContribution,
  DetailBlockProps,
} from '@/lib/plugins/types';

import { h } from 'vue';

import {
  cleanup,
  mountBody,
  query,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import PluginDetailBlocks from './plugin-detail-blocks.vue';

function makeBlock(
  id: string,
  entity: DetailBlockContribution['entity'],
): DetailBlockContribution {
  const component = ({ entity: data }: DetailBlockProps<{ name: string }>) =>
    h('div', { 'data-testid': 'block' }, `block for ${data.name}`);
  return {
    id,
    entity,
    component: component as unknown as DetailBlockContribution['component'],
  };
}

describe('pluginDetailBlocks', () => {
  beforeEach(() => {
    useExtensionStore.getState().clear();
  });
  afterEach(cleanup);

  it('renders nothing when no blocks target the entity', async () => {
    mountBody(PluginDetailBlocks, { entity: 'worker', data: { name: 'w' } });
    await settle(0);
    expect(query('[data-testid="plugin-detail-blocks"]')).toBeNull();
  });

  it('renders blocks registered for the entity and passes the entity through', async () => {
    useExtensionStore
      .getState()
      .add('detailBlocks', 'demo', makeBlock('extra', 'worker'));
    mountBody(PluginDetailBlocks, {
      entity: 'worker',
      data: { name: 'worker-1' },
    });
    await settle(0);
    expect(query('[data-testid="block"]')?.textContent).toBe(
      'block for worker-1',
    );
  });

  it('does not render blocks registered for a different entity', async () => {
    useExtensionStore
      .getState()
      .add('detailBlocks', 'demo', makeBlock('team-block', 'team'));
    mountBody(PluginDetailBlocks, { entity: 'worker', data: { name: 'w' } });
    await settle(0);
    expect(query('[data-testid="plugin-detail-blocks"]')).toBeNull();
  });

  it('picks up blocks registered after mount and drops them when removed', async () => {
    mountBody(PluginDetailBlocks, { entity: 'worker', data: { name: 'w' } });
    await settle(0);
    expect(query('[data-testid="plugin-detail-blocks"]')).toBeNull();

    useExtensionStore
      .getState()
      .add('detailBlocks', 'demo', makeBlock('late', 'worker'));
    await settle(0);
    expect(query('[data-testid="block"]')?.textContent).toBe('block for w');

    useExtensionStore.getState().removePlugin('demo');
    await settle(0);
    expect(query('[data-testid="plugin-detail-blocks"]')).toBeNull();
  });
});
