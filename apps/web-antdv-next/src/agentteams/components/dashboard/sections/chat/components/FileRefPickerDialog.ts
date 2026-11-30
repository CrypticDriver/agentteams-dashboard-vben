/**
 * Compose the next listing prefix when entering a directory. The worker/team
 * list endpoints return keys relative to the current prefix, so navigation
 * appends rather than replaces (mirrors computeNextPrefix in the files panel).
 */
export function computeRefPrefix(current: string, relativeKey: string): string {
  const cleanRel = relativeKey.endsWith('/')
    ? relativeKey.slice(0, -1)
    : relativeKey;
  if (!cleanRel || cleanRel.includes('//')) return current;
  return current && !`${cleanRel}/`.startsWith(current)
    ? `${current}${cleanRel}/`
    : `${cleanRel}/`;
}

/** Parent directory of a listing prefix ('' at the root). */
export function parentRefPrefix(current: string): string {
  const trimmed = current.endsWith('/') ? current.slice(0, -1) : current;
  const parts = trimmed.split('/');
  parts.pop();
  return parts.length > 0 ? `${parts.join('/')}/` : '';
}
