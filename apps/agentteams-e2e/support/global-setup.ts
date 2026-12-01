import { WEB_ORIGIN } from './env';

/**
 * 开发服务器预热（best-effort，失败只打印，不让整轮失败）。
 *
 * 技能页点「解析预览」时才动态加载 `lib/skill-package.ts`，vite 开发服务器这时
 * 才发现并预构建 `fflate`，随后把已打开的页面整页重载（见 `parity/C1-assets.md`
 * 「发现的问题」）。这里在任何页面打开之前先把这个模块和它的依赖取一遍，
 * 让预构建提前完成，上传技能的用例就不会被这次重载打断。
 */
const LAZY_MODULES = ['/src/agentteams/lib/skill-package.ts'];
const DEP_IMPORT = /["'](\/node_modules\/\.vite\/deps\/[^"']+)["']/g;

async function fetchText(path: string): Promise<string> {
  const response = await fetch(`${WEB_ORIGIN}${path}`);
  if (!response.ok) throw new Error(`${path} -> HTTP ${response.status}`);
  return response.text();
}

async function warm(modulePath: string): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const source = await fetchText(modulePath);
      const deps = [...source.matchAll(DEP_IMPORT)].map((match) => match[1]);
      for (const dep of deps) {
        if (dep) await fetchText(dep);
      }
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  console.warn(`[agentteams-e2e] 预热 ${modulePath} 失败：`, lastError);
}

export default async function globalSetup(): Promise<void> {
  for (const modulePath of LAZY_MODULES) {
    await warm(modulePath);
  }
}
