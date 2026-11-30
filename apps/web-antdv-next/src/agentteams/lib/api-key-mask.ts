/** Split out of `hooks/use-agentteams-mutations.ts` (the hook re-exports it). */

// Persisted notifications are stored in localStorage, so only a masked
// credential should ever be written into them. The full key is surfaced
// once via a non-persisted toast at creation time.
export function maskApiKey(apiKey: string): string {
  if (apiKey.length <= 8) return '••••••••';
  return `${apiKey.slice(0, 4)}••••${apiKey.slice(-4)}`;
}
