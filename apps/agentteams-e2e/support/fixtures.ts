import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

/** `fixtures/` 目录下文件的绝对路径。 */
export function fixturePath(name: string): string {
  return fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
}

/** 读出 `fixtures/` 目录下文件的原始字节。 */
export async function fixtureBytes(name: string) {
  return readFile(fixturePath(name));
}
