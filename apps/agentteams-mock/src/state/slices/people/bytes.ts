import type { FileObject } from './types';

import { Buffer } from 'node:buffer';

/** 没有存内容的对象（种子里的大文件）按大小生成确定性字节。 */
const PATTERN_PERIOD = 251;

export function generatedBytes(size: number): Uint8Array {
  const out = new Uint8Array(Math.max(0, size));
  for (let index = 0; index < out.length; index += 1) {
    out[index] = index % PATTERN_PERIOD;
  }
  return out;
}

export function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

export function fromBase64(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, 'base64'));
}

export function utf8Bytes(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, 'utf8'));
}

/** 对象的完整字节。 */
export function bytesOfObject(
  object: Pick<FileObject, 'content' | 'size'>,
): Uint8Array {
  return object.content === undefined
    ? generatedBytes(object.size)
    : fromBase64(object.content);
}

/** 把一段文本补到恰好 `size` 个字节（ASCII 填充行），种子里用来凑夹具给定的大小。 */
export function paddedText(head: string, size: number): Uint8Array {
  const out = new Uint8Array(size);
  const prefix = utf8Bytes(head).subarray(0, size);
  out.set(prefix);
  const filler = utf8Bytes('lorem ipsum dolor sit amet\n');
  for (let index = prefix.length; index < size; index += 1) {
    out[index] = filler[(index - prefix.length) % filler.length] ?? 10;
  }
  return out;
}
