/**
 * LEGACY COMPATIBILITY LAYER. Since 2026-12-15 the moderation backend lives on
 * Neon (neon/, docs/moderation/BACKEND.md). Builds 11 and 12 of the app, and
 * any cached copy of the website, have this Supabase project's URL compiled
 * in, so its two public functions stay deployed as thin proxies to the Neon
 * Function. They hold no data of their own: every report lands in Neon.
 *
 * Retire this project only when no supported build calls it any more (see
 * docs/moderation/MIGRATION_NEON.md).
 */

/** The Neon Function (project airlink, branch main). Public URL, not a secret. */
export const NEON_FUNCTION_URL = 'https://br-little-mouse-bhns7lx4-moderation.compute.c-10.eu-central-1.aws.neon.tech';

/** Public key of the list Neon signs (services.moderation.listPublicKey in build 13+). */
export const NEON_LIST_PUBLIC_KEY = 'jtY8CvYqjWu4Z/qBqhyHpiues0hMgMUPlr7rHx7t0io=';

/** Response headers worth passing back to the caller. */
const PASS_HEADERS = [
  'content-type', 'cache-control', 'retry-after', 'allow', 'vary',
  'access-control-allow-origin', 'access-control-allow-methods', 'access-control-allow-headers', 'access-control-max-age',
];

export function passHeaders(from: Headers): Headers {
  const out = new Headers();
  for (const name of PASS_HEADERS) {
    const value = from.get(name);
    if (value !== null) out.set(name, value);
  }
  return out;
}

export function jsonError(status: number, code: string, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ error: code }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  });
}
