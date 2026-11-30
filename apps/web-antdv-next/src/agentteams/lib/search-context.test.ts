import { mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';

import { provideSearch, useSearch } from '@/lib/search-context';
import { describe, expect, it } from 'vitest';

describe('search context', () => {
  it('shares one query between the provider and its descendants', async () => {
    // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义父子组件
    const Child = defineComponent({
      setup() {
        const { searchQuery, setSearchQuery } = useSearch();
        return () =>
          h(
            'button',
            { onClick: () => setSearchQuery('worker') },
            searchQuery.value,
          );
      },
    });
    let provided!: ReturnType<typeof provideSearch>;
    // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义父子组件
    const Parent = defineComponent({
      setup() {
        provided = provideSearch();
        return () => h(Child);
      },
    });

    const wrapper = mount(Parent);
    expect(wrapper.text()).toBe('');
    await wrapper.find('button').trigger('click');
    expect(provided.searchQuery.value).toBe('worker');
    expect(wrapper.text()).toBe('worker');
    provided.setSearchQuery('team');
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('team');
  });

  it('falls back to an empty query and a no-op setter without a provider', () => {
    // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义父子组件
    const Lonely = defineComponent({
      setup() {
        const { searchQuery, setSearchQuery } = useSearch();
        setSearchQuery('ignored');
        return () => h('span', searchQuery.value);
      },
    });
    expect(mount(Lonely).text()).toBe('');

    const outside = useSearch();
    outside.setSearchQuery('ignored');
    expect(outside.searchQuery.value).toBe('');
  });
});
