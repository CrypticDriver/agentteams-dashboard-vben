/**
 * Dashboard version. The source imports `version` from package.json; here it is
 * injected at build time (Vite `define`, see `@/core/env`). The fallback keeps
 * unit tests and unconfigured hosts on the ported release.
 */
export const APP_VERSION: string =
  process.env.NEXT_PUBLIC_APP_VERSION || '1.4.1';
