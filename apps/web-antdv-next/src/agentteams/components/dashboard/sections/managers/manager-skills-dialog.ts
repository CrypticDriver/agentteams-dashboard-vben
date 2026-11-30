/** 归一化：按逗号/空格拆、去空、保序去重。 */
export function normalizeSkillTags(raw: string[]): string[] {
  const out: string[] = [];
  for (const entry of raw) {
    for (const part of entry.split(/[,，\s]+/)) {
      const name = part.trim();
      if (name && !out.includes(name)) out.push(name);
    }
  }
  return out;
}
