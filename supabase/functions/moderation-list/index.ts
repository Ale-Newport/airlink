/**
 * GET /functions/v1/moderation-list  (LEGACY PROXY, see ../_shared/neon.ts)
 *
 * Builds 11 and 12 verify the list with the key whose seed is this project's
 * MODERATION_LIST_SIGNING_KEY secret. The list now comes from Neon, signed
 * with Neon's key: this function checks Neon's signature first and only then
 * signs the same entries with the old key, so it can never vouch for a list
 * Neon did not sign. It never sees or stores anything but the list itself.
 *
 * It also runs one tiny query on this project's own database, so Supabase
 * sees activity and does not pause the project while old builds still need
 * it (the daily "Moderation keepalive" workflow calls this function).
 */
import { canonicalJson } from '../_shared/canonical.ts';
import { fromBase64, signerFromSeed, toBase64, verifyEd25519 } from '../_shared/crypto.ts';
import { jsonError, NEON_FUNCTION_URL, NEON_LIST_PUBLIC_KEY } from '../_shared/neon.ts';

const PUBLIC_CORS = { 'Access-Control-Allow-Origin': '*' };

/** Keeps the legacy project active: one indexed, empty-result RPC on its own database. */
async function touchLegacyDatabase(): Promise<void> {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/moderation_list_entries`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(5_000),
    });
    await res.body?.cancel();
  } catch {
    // Best effort only.
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...PUBLIC_CORS, 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'apikey, authorization' },
    });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return jsonError(405, 'method_not_allowed', { Allow: 'GET, HEAD, OPTIONS', ...PUBLIC_CORS });
  }

  const keepalive = touchLegacyDatabase();
  if (req.method === 'HEAD') {
    // The keepalive probe: activity on this project only, Neon is not woken.
    await keepalive;
    return new Response(null, { status: 200, headers: { 'Cache-Control': 'no-store', ...PUBLIC_CORS } });
  }

  const seed = fromBase64(Deno.env.get('MODERATION_LIST_SIGNING_KEY') ?? '');
  if (!seed || seed.length !== 32) {
    console.error('moderation-list (proxy): MODERATION_LIST_SIGNING_KEY is missing');
    return jsonError(503, 'not_configured', PUBLIC_CORS);
  }

  let upstream: { v: number; issuedAt: number; entries: unknown[]; signature: string };
  try {
    const res = await fetch(`${NEON_FUNCTION_URL}/functions/v1/moderation-list`, { signal: AbortSignal.timeout(25_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    upstream = await res.json();
  } catch (e) {
    console.error(`moderation-list (proxy): upstream failed: ${e instanceof Error ? e.message : 'error'}`);
    await keepalive;
    return jsonError(500, 'storage_failed', PUBLIC_CORS);
  }

  const list = { v: upstream.v, issuedAt: upstream.issuedAt, entries: upstream.entries };
  const message = new TextEncoder().encode(canonicalJson(list));
  const neonKey = fromBase64(NEON_LIST_PUBLIC_KEY)!;
  const neonSignature = fromBase64(String(upstream.signature ?? ''));
  if (list.v !== 1 || !Array.isArray(list.entries) || !neonSignature || !(await verifyEd25519(neonKey, neonSignature, message))) {
    console.error('moderation-list (proxy): the upstream list does not verify; refusing to re-sign it');
    await keepalive;
    return jsonError(502, 'bad_upstream', PUBLIC_CORS);
  }

  const signer = await signerFromSeed(seed);
  const signature = toBase64(await signer.sign(message));
  await keepalive;
  return new Response(JSON.stringify({ ...list, signature }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300', ...PUBLIC_CORS },
  });
});
