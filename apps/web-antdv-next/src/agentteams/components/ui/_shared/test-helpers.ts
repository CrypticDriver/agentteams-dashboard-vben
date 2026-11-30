import type { VueWrapper } from '@vue/test-utils';
import type { Component } from 'vue';

import { mount } from '@vue/test-utils';
import { defineComponent, nextTick } from 'vue';

/**
 * 单测辅助（只给 `*.test.ts` 用）。
 *
 * 弹层都传送到 body，所以一律挂到 `document.body` 上、用 `document` 查询。
 */
const mounted: VueWrapper[] = [];

export function mountBody(
  component: Component,
  props?: Record<string, unknown>,
): VueWrapper {
  const wrapper = mount(component, { attachTo: document.body, props });
  mounted.push(wrapper);
  return wrapper;
}

interface HostOptions {
  components: Record<string, Component>;
  setup?: () => Record<string, unknown>;
  template: string;
}

/**
 * 用一段模板当宿主页面来挂载（等价于页面里的 SFC 写法）。
 * 模板里的组件名取 `components` 的键，与页面里 import 的名字保持一致。
 */
export function mountHost(options: HostOptions): VueWrapper {
  return mountBody(defineComponent(options));
}

/** 卸载本用例挂过的所有组件，并清掉传送到 body 的残留节点。 */
export function cleanup(): void {
  while (mounted.length > 0) mounted.pop()?.unmount();
  document.body.innerHTML = '';
}

/** 等 Vue 渲染 + antd 弹层的异步挂载（Portal / 动效准备）落定。 */
export async function settle(ms = 20): Promise<void> {
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await nextTick();
}

export function query<T extends HTMLElement = HTMLElement>(
  selector: string,
): null | T {
  return document.querySelector<T>(selector);
}

export function must<T extends HTMLElement = HTMLElement>(selector: string): T {
  const el = query<T>(selector);
  if (!el) throw new Error(`找不到元素：${selector}`);
  return el;
}

export function queryAll<T extends HTMLElement = HTMLElement>(
  selector: string,
): T[] {
  return [...document.querySelectorAll<T>(selector)];
}

/** 真实点击的事件序列：pointerdown → mousedown → mouseup → click。 */
export function userClick(el: Element): void {
  for (const type of ['pointerdown', 'mousedown', 'mouseup']) {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
  }
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }),
  );
}

export function keydown(el: Element, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    key,
  });
  el.dispatchEvent(event);
  return event;
}

/** 等价于 testing-library 的 `fireEvent.change(input, { target: { value } })`。 */
export function typeInto(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
