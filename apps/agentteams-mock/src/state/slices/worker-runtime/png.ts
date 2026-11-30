import { Buffer } from 'node:buffer';
import { crc32, deflateSync } from 'node:zlib';

/**
 * 生成一张真实可解码的 PNG（8 位灰度），图案是「看起来像二维码」的方块阵：
 * 三个定位角 + 由 `seed` 决定的伪随机模块。同一个 `seed` 得到逐字节相同的图。
 *
 * 用途：扫码登录接口的 `qrcode_img`、文件浏览器里可预览的 `diagram.png`。
 * 它不是可扫的二维码，只保证「是一张合法 PNG」。
 */
const MODULES = 29;
const QUIET = 2;
const SCALE = 4;
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.byteLength, 0);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, checksum]);
}

function inFinder(row: number, column: number): boolean {
  const near = (value: number) => value < 7;
  const far = (value: number) => value >= MODULES - 7;
  return (
    (near(row) && near(column)) ||
    (near(row) && far(column)) ||
    (far(row) && near(column))
  );
}

function finderDark(row: number, column: number): boolean {
  const local = (value: number) => (value < 7 ? value : value - (MODULES - 7));
  const y = local(row);
  const x = local(column);
  const ring = Math.max(Math.abs(y - 3), Math.abs(x - 3));
  return ring !== 2;
}

/** 小型确定性伪随机（线性同余），只用于画图。 */
function generator(seed: string): () => number {
  let state = 7;
  for (const char of seed) {
    state = (state * 31 + (char.codePointAt(0) ?? 0)) % 2_147_483_647;
  }
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state;
  };
}

export function fakeQrPng(seed: string): Uint8Array {
  const next = generator(seed);
  const dark: boolean[][] = [];
  for (let row = 0; row < MODULES; row += 1) {
    const line: boolean[] = [];
    for (let column = 0; column < MODULES; column += 1) {
      line.push(
        inFinder(row, column) ? finderDark(row, column) : next() % 2 === 0,
      );
    }
    dark.push(line);
  }

  const side = (MODULES + QUIET * 2) * SCALE;
  // 每行：1 字节过滤类型（0）+ side 个灰度像素。
  const raw = Buffer.alloc((side + 1) * side, 255);
  for (let y = 0; y < side; y += 1) {
    raw[y * (side + 1)] = 0;
    const row = Math.floor(y / SCALE) - QUIET;
    for (let x = 0; x < side; x += 1) {
      const column = Math.floor(x / SCALE) - QUIET;
      if (dark[row]?.[column] === true) raw[y * (side + 1) + 1 + x] = 0;
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  header[8] = 8; // 位深
  header[9] = 0; // 灰度
  return new Uint8Array(
    Buffer.concat([
      Buffer.from(SIGNATURE),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}
