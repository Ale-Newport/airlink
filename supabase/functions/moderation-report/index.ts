/**
 * POST /functions/v1/moderation-report
 *
 * Receives a signed report/block from the app, or an unsigned report from the
 * website form, stores it with the service role, and notifies the developer.
 * Never stores the client IP (web reports keep only a salted hash, 24h, for
 * rate limiting) and never logs report text. Contract: docs/moderation/BACKEND.md.
 */
import { signedBytes } from '../_shared/canonical.ts';
import { fromBase64, peerIdFromPublicKey, verifyEd25519 } from '../_shared/crypto.ts';
import { rpc } from '../_shared/db.ts';
import { clientIp, corsHeaders, ipHash, json, readBodyCapped } from '../_shared/http.ts';
import { notify, reportNotice } from '../_shared/notify.ts';
import { checkCreatedAt, MAX_BODY_BYTES, parseSignedReport, parseWebReport, type ReportRow } from '../_shared/validate.ts';

type SubmitResult =
  | { result: 'created' | 'duplicate'; reference: string; received_at: number }
  | { result: 'conflict' | 'rate_limited' };

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get('origin'));
  const reply = (status: number, body: unknown, extra: Record<string, string> = {}) =>
    json(status, body, { ...cors, ...extra });
  const error = (status: number, code: string, extra: Record<string, string> = {}) =>
    reply(status, { error: code }, extra);

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return error(405, 'method_not_allowed', { Allow: 'POST, OPTIONS' });

  const bytes = await readBodyCapped(req, MAX_BODY_BYTES);
  if (!bytes) return error(413, 'too_large');
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return error(400, 'invalid_json');
  }

  let row: ReportRow;
  let rateKey: string | null = null;

  if ((body as { kind?: unknown } | null)?.kind === 'web') {
    const parsed = parseWebReport(body);
    if (!parsed.ok) return error(400, parsed.code);
    const salt = Deno.env.get('RATE_LIMIT_SALT');
    if (!salt) {
      console.error('moderation-report: RATE_LIMIT_SALT is not set; refusing web reports');
      return error(503, 'not_configured');
    }
    row = parsed.value;
    rateKey = await ipHash(clientIp(req.headers), salt);
  } else {
    const parsed = parseSignedReport(body);
    if (!parsed.ok) return error(400, parsed.code);
    const publicKey = fromBase64(parsed.value.publicKey);
    const signature = fromBase64(parsed.value.signature);
    if (!publicKey || publicKey.length !== 32 || !signature) return error(400, 'invalid_reporter');
    if ((await peerIdFromPublicKey(publicKey)) !== parsed.value.row.reporter_peer_id) {
      return error(401, 'peer_id_mismatch');
    }
    if (!(await verifyEd25519(publicKey, signature, signedBytes(body as Record<string, unknown>)))) {
      return error(401, 'bad_signature');
    }
    const clock = checkCreatedAt(parsed.value.row.created_at!, Date.now());
    if (clock) return error(400, clock);
    row = parsed.value.row;
  }

  let result: SubmitResult;
  try {
    result = await rpc<SubmitResult>('submit_report', { p_report: row, p_rate_key: rateKey });
  } catch (e) {
    console.error(`moderation-report: ${e instanceof Error ? e.message : 'storage failed'}`);
    return error(500, 'storage_failed');
  }
  console.log(`moderation-report: ${row.reference} ${row.kind}/${row.category} -> ${result.result}`);

  switch (result.result) {
    case 'conflict':
      return error(409, 'reference_conflict');
    case 'rate_limited':
      return error(429, 'rate_limited', { 'Retry-After': '3600' });
    case 'duplicate':
      return reply(200, { reference: result.reference, receivedAt: result.received_at, status: 'received' });
    case 'created': {
      const pending = notify(
        reportNotice({ reference: row.reference, kind: row.kind, category: row.category, receivedAt: result.received_at }),
      ).catch(() => {});
      // Let the response go out first where the runtime supports it.
      const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
      if (runtime?.waitUntil) runtime.waitUntil(pending);
      else await pending;
      return reply(201, { reference: result.reference, receivedAt: result.received_at, status: 'received' });
    }
  }
});
