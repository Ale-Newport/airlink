/**
 * POST /functions/v1/moderation-report  (LEGACY PROXY, see ../_shared/neon.ts)
 *
 * Forwards the request unchanged to the Neon Function, which validates,
 * verifies the signature, stores and notifies, and passes its answer back.
 * The body is capped at the same 16 KB the API accepts. Nothing is stored or
 * logged here beyond the outcome status.
 */
import { jsonError, NEON_FUNCTION_URL, passHeaders } from '../_shared/neon.ts';

const MAX_BODY_BYTES = 16 * 1024;

Deno.serve(async (req) => {
  const headers: Record<string, string> = { 'Content-Type': req.headers.get('content-type') ?? 'application/json' };
  const origin = req.headers.get('origin');
  if (origin) headers.Origin = origin;
  for (const name of ['access-control-request-method', 'access-control-request-headers']) {
    const value = req.headers.get(name);
    if (value) headers[name] = value;
  }

  let body: ArrayBuffer | undefined;
  if (req.method === 'POST') {
    body = await req.arrayBuffer();
    if (body.byteLength > MAX_BODY_BYTES) return jsonError(413, 'too_large');
  }

  try {
    const res = await fetch(`${NEON_FUNCTION_URL}/functions/v1/moderation-report`, {
      method: req.method,
      headers,
      body,
      signal: AbortSignal.timeout(25_000), // includes waking a suspended database
    });
    console.log(`moderation-report (proxy): ${req.method} -> ${res.status}`);
    return new Response(res.body, { status: res.status, headers: passHeaders(res.headers) });
  } catch (e) {
    console.error(`moderation-report (proxy): upstream failed: ${e instanceof Error ? e.name : 'error'}`);
    // Same code as a database outage: the app keeps the report and retries it.
    return jsonError(500, 'storage_failed');
  }
});
