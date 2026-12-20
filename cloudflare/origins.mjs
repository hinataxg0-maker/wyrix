// Exact host allowlist for the primary domain and the compatibility workers.dev hostname.
export const PRIMARY_ORIGIN = 'https://wyrix.online';
export const LEGACY_ORIGIN = 'https://wyrixx.hinataxg0.workers.dev';

export function isAllowedOrigin(origin, env = {}) {
  if (origin === PRIMARY_ORIGIN || origin === LEGACY_ORIGIN) return true;
  if (typeof env.BASE_URL !== 'string' || !env.BASE_URL) return false;
  try {
    return new URL(env.BASE_URL).origin === origin;
  } catch {
    return false;
  }
}
