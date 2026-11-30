/**
 * 列表式弹层（DropdownMenu / Select）共用的键盘导航：方向键 / Home / End 移动焦点、
 * 首字母定位（typeahead）。条目是 `tabindex="-1"` 的元素，"高亮"即 DOM 焦点
 * （原版的 `focus:bg-accent` 类靠它生效）。
 */

/** 容器内可用（未禁用）的条目，按 DOM 顺序。 */
export function enabledItems(root: Element, selector: string): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const node of root.querySelectorAll<HTMLElement>(selector)) {
    if (!Object.hasOwn(node.dataset, 'disabled')) out.push(node);
  }
  return out;
}

/** 方向键 / Home / End 对应的下一个条目；不是导航键时返回 undefined。 */
export function itemForKey(
  items: HTMLElement[],
  current: Element | null,
  key: string,
): HTMLElement | undefined {
  if (items.length === 0) return undefined;
  const index = current ? items.indexOf(current as HTMLElement) : -1;
  const last = items.length - 1;
  switch (key) {
    case 'ArrowDown': {
      return items[Math.min(index + 1, last)];
    }
    case 'ArrowUp': {
      return index === -1 ? items[last] : items[Math.max(index - 1, 0)];
    }
    case 'End':
    case 'PageDown': {
      return items[last];
    }
    case 'Home':
    case 'PageUp': {
      return items[0];
    }
    default: {
      return undefined;
    }
  }
}

function textOf(node: HTMLElement): string {
  return (node.dataset.textValue ?? node.textContent ?? '')
    .trim()
    .toLowerCase();
}

/**
 * 首字母定位：1 秒内连续键入的字符拼成前缀；反复按同一个字符则在同前缀的条目间轮转。
 */
export function createTypeahead(): (
  items: HTMLElement[],
  current: Element | null,
  key: string,
) => HTMLElement | undefined {
  let search = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (items, current, key) => {
    search += key.toLowerCase();
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      search = '';
    }, 1000);
    const repeated = [...search].every((char) => char === search[0]);
    const query = repeated ? (search[0] ?? '') : search;
    const start = current ? items.indexOf(current as HTMLElement) : -1;
    const ordered = [...items.slice(start + 1), ...items.slice(0, start + 1)];
    // 只键入了一个字符时跳过当前项（轮转到下一个同前缀的）；多字符前缀则允许停在当前项。
    const pool =
      query.length === 1 ? ordered.filter((node) => node !== current) : ordered;
    return pool.find((node) => textOf(node).startsWith(query));
  };
}
