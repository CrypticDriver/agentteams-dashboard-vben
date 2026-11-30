import { getCurrentScope, onScopeDispose, ref } from 'vue';

interface UseCopyToClipboardOptions {
  resetMs?: number;
  onCopy?: (_text: string) => void;
}

/**
 * 写剪贴板，如实返回成没成。
 *
 * `navigator.clipboard` 只在安全上下文（https 或 localhost）里存在，而本产品的
 * 常见部署是公司内网的 http 地址：那种环境下 `navigator.clipboard` 是
 * undefined，原来那句 `await navigator.clipboard.writeText(...)` 直接抛
 * TypeError 被 catch 吞掉，于是「复制」按钮点了没有任何反应也看不出失败
 * （方案 v3 B-4）。所以留一条 textarea + execCommand 的兜底。
 */
async function writeClipboardText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 权限被拒或页面失去焦点，落到下面的兜底。
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function useCopyToClipboard({
  resetMs = 2000,
  onCopy,
}: UseCopyToClipboardOptions = {}) {
  const copied = ref(false);
  let timeout: null | ReturnType<typeof setTimeout> = null;

  if (getCurrentScope()) {
    onScopeDispose(() => {
      if (timeout) clearTimeout(timeout);
    });
  }

  const copy = async (text: string) => {
    const ok = await writeClipboardText(text);
    if (!ok) {
      copied.value = false;
      return false;
    }
    copied.value = true;
    if (timeout) clearTimeout(timeout);
    timeout = setTimeout(() => {
      copied.value = false;
    }, resetMs);
    onCopy?.(text);
    return true;
  };

  return { copied, copy };
}
