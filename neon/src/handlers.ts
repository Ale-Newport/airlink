/**
 * The moderation API's request handlers, independent of the runtime: they take
 * a web-standard Request and the database as a parameter, so the same code is
 * unit-tested with a fake database and served by the Neon Function
 * (src/index.ts). Behaviour and wire format are those of the Supabase Edge
 * Functions they replace; the contract is docs/moderation/BACKEND.md.
 */
import { canonicalJson, signedBytes } from './shared/canonical.ts';
import { fromBase64, peerIdFromPublicKey, signerFromSeed, toBase64, verifyEd25519 } from './shared/crypto.ts';
import { clientIp, corsHeaders, ipHash, json, readBodyCapped } from './shared/http.ts';
import { type AlertItem, alertNotice, notify, reportNotice } from './shared/notify.ts';
import { checkCreatedAt, MAX_BODY_BYTES, parseSignedReport, parseWebReport, type ReportRow } from './shared/validate.ts';

export type SubmitResult =
  | { result: 'created' | 'duplicate'; reference: string; received_at: number }
  | { result: 'conflict' | 'rate_limited' };

export interface ListRow {
  peer_id: string;
  status: 'suspended' | 'banned';
  until_ms: number | null;
}

export interface ClaimedAlert {
  reference: string;
  kind: string;
  category: string;
  received_at_ms: number;
  level: 1 | 2 | 3;
}

/** The four database functions the API may call (role moderation_api). */
export interface ModerationDb {
  submitReport(row: ReportRow, rateKey: string | null): Promise<SubmitResult>;
  listEntries(): Promise<ListRow[]>;
  claimSlaAlerts(): Promise<ClaimedAlert[]>;
  purgeExpired(): Promise<number>;
}

export interface Deps {
  db: ModerationDb;
  env: Record<string, string | undefined>;
  /** Keeps work alive after the response where the runtime supports it. */
  waitUntil?: (p: Promise<unknown>) => void;
  now?: () => number;
}

const PUBLIC_CORS = { 'Access-Control-Allow-Origin': '*' };

/** POST /functions/v1/moderation-report */
export async function handleReport(req: Request, deps: Deps): Promise<Response> {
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
    const salt = deps.env.RATE_LIMIT_SALT;
    // WEB_FORM_DISABLED=1 is the incident switch for a spam wave on the form.
    if (!salt || deps.env.WEB_FORM_DISABLED === '1') {
      console.error('moderation-report: web form disabled or RATE_LIMIT_SALT missing; refusing web reports');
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
    const clock = checkCreatedAt(parsed.value.row.created_at!, (deps.now ?? Date.now)());
    if (clock) return error(400, clock);
    row = parsed.value.row;
  }

  let result: SubmitResult;
  try {
    result = await deps.db.submitReport(row, rateKey);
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
      if (deps.waitUntil) deps.waitUntil(pending);
      else await pending;
      return reply(201, { reference: result.reference, receivedAt: result.received_at, status: 'received' });
    }
  }
}

/** GET /functions/v1/moderation-list: the signed list of active suspensions and bans. */
export async function handleList(req: Request, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...PUBLIC_CORS, 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'apikey, authorization' },
    });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return json(405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD, OPTIONS', ...PUBLIC_CORS });
  }

  const seed = fromBase64(deps.env.MODERATION_LIST_SIGNING_KEY ?? '');
  if (!seed || seed.length !== 32) {
    console.error('moderation-list: MODERATION_LIST_SIGNING_KEY is missing or not a base64 32-byte seed');
    return json(503, { error: 'not_configured' }, PUBLIC_CORS);
  }

  let rows: ListRow[];
  try {
    rows = await deps.db.listEntries();
  } catch (e) {
    console.error(`moderation-list: ${e instanceof Error ? e.message : 'query failed'}`);
    return json(500, { error: 'storage_failed' }, PUBLIC_CORS);
  }

  const list = {
    v: 1,
    issuedAt: (deps.now ?? Date.now)(),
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
}

/** Hourly: claims the reports that crossed 12h/20h/24h and sends one digest. */
export async function runSlaAlerts(deps: Deps): Promise<Response> {
  let claimed: ClaimedAlert[];
  try {
    claimed = await deps.db.claimSlaAlerts();
  } catch (e) {
    console.error(`moderation-alerts: ${e instanceof Error ? e.message : 'claim failed'}`);
    return json(500, { error: 'storage_failed' });
  }
  if (claimed.length === 0) return json(200, { alerts: 0 });

  const items: AlertItem[] = claimed.map((c) => ({
    reference: c.reference,
    kind: c.kind,
    category: c.category,
    receivedAt: Number(c.received_at_ms),
    level: c.level,
  }));
  const delivery = await notify(alertNotice(items));
  console.log(`moderation-alerts: ${items.length} alert(s); email ${delivery.email}, push ${delivery.push}`);
  return json(200, { alerts: items.length, delivery });
}

/** Daily: the retention purge described in the Privacy Policy. */
export async function runRetention(deps: Deps): Promise<Response> {
  try {
    const erased = await deps.db.purgeExpired();
    console.log(`moderation-retention: erased the free text of ${erased} report(s)`);
    return json(200, { erased });
  } catch (e) {
    console.error(`moderation-retention: ${e instanceof Error ? e.message : 'purge failed'}`);
    return json(500, { error: 'storage_failed' });
  }
}
