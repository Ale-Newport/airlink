/**
 * GET /functions/v1/moderation-list
 *
 * The signed list of currently suspended or banned peer ids. Public and
 * cacheable: the app verifies the Ed25519 signature with the public key baked
 * into packages/config/src/services.ts, so the list can travel through any
 * cache or peer without being trusted.
 */
import { canonicalJson } from '../_shared/canonical.ts';
import { fromBase64, signerFromSeed, toBase64 } from '../_shared/crypto.ts';
import { rpc } from '../_shared/db.ts';
import { json } from '../_shared/http.ts';

const PUBLIC_CORS = { 'Access-Control-Allow-Origin': '*' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...PUBLIC_CORS, 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'apikey, authorization' },
    });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return json(405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD, OPTIONS', ...PUBLIC_CORS });
  }

  const seed = fromBase64(Deno.env.get('MODERATION_LIST_SIGNING_KEY') ?? '');
  if (!seed || seed.length !== 32) {
    console.error('moderation-list: MODERATION_LIST_SIGNING_KEY is missing or not a base64 32-byte seed');
    return json(503, { error: 'not_configured' }, PUBLIC_CORS);
  }

  let rows: { peer_id: string; status: 'suspended' | 'banned'; until_ms: number | null }[];
  try {
    rows = await rpc('moderation_list_entries', {});
  } catch (e) {
    console.error(`moderation-list: ${e instanceof Error ? e.message : 'query failed'}`);
    return json(500, { error: 'storage_failed' }, PUBLIC_CORS);
  }

  const list = {
    v: 1,
    issuedAt: Date.now(),
    entries: rows.map((r) => ({ peerId: r.peer_id, status: r.status, until: r.until_ms })),
  };
  const signer = await signerFromSeed(seed);
  const signature = toBase64(await signer.sign(new TextEncoder().encode(canonicalJson(list))));

  return new Response(req.method === 'HEAD' ? null : JSON.stringify({ ...list, signature }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      ...PUBLIC_CORS,
    },
  });
});
