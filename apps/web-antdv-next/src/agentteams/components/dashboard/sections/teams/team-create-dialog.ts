/** 逗号（中/英文）分隔的 Worker 名单 → 去空白、去空项。 */
export function parseWorkerNames(value: string): string[] {
  return value
    .split(/[,，]/)
    .map((name) => name.trim())
    .filter(Boolean);
}
