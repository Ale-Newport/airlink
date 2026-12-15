// Fakes stand in for async database calls, so many have nothing to await.
// deno-lint-ignore-file require-await
// The Neon Function's handlers against a fake database: the HTTP contract of
// docs/moderation/BACKEND.md, unchanged from the Supabase Edge Functions.
import assert from 'node:assert/strict';
import { canonicalJson } from '../../src/shared/canonical.ts';
import { fromBase64, fromHex, signerFromSeed, toBase64, verifyEd25519 } from '../../src/shared/crypto.ts';
import type { ReportRow } from '../../src/shared/validate.ts';
import { type Deps, handleList, handleReport, type ModerationDb, runRetention, runSlaAlerts, type SubmitResult } from '../../src/handlers.ts';
import vector from '../../src/shared/canonical.test-vector.json' with { type: 'json' };

const NOW = vector.report.body.createdAt + 60_000;
const LIST_SEED = toBase64(fromHex(vector.list.testSeedHex));

function fakeDb(overrides: Partial<ModerationDb> = {}) {
  const calls: { row: ReportRow; key: string | null }[] = [];
  const stored = new Map<string, ReportRow>();
  const db: ModerationDb = {
    async submitReport(row, key) {
      calls.push({ row, key });
      const prev = stored.get(row.reference);
      if (prev) {
        return (prev.kind === row.kind && prev.reporter_peer_id === row.reporter_peer_id
          ? { result: 'duplicate', reference: row.reference, received_at: 1 }
          : { result: 'conflict' }) as SubmitResult;
      }
      stored.set(row.reference, row);
      return { result: 'created', reference: row.reference, received_at: 1 };
    },
    listEntries: async () => [{ peer_id: 'PZC9B7VR4AJKDKFD', status: 'suspended', until_ms: 1734304800000 }],
    claimSlaAlerts: async () => [],
    purgeExpired: async () => 0,
    ...overrides,
  };
  return { db, calls };
}

const deps = (db: ModerationDb, env: Record<string, string> = {}): Deps => ({
  db,
  env: { RATE_LIMIT_SALT: 'salt', MODERATION_LIST_SIGNING_KEY: LIST_SEED, ...env },
  now: () => NOW,
  waitUntil: () => {},
});

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://fn.example/functions/v1/moderation-report', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

Deno.test('report: a signed report is verified, stored once, and a resend is idempotent', async () => {
  const { db, calls } = fakeDb();
  const first = await handleReport(post(vector.report.body), deps(db));
  assert.equal(first.status, 201);
  assert.deepEqual(await first.json(), { reference: vector.report.body.reference, receivedAt: 1, status: 'received' });
  assert.equal(calls[0].key, null, 'signed reports carry no address-based key');
  assert.equal(calls[0].row.reporter_peer_id, vector.peerId.peerId);
  const again = await handleReport(post(vector.report.body), deps(db));
  assert.equal(again.status, 200);
});

Deno.test('report: a tampered body fails the signature and never reaches the database', async () => {
  const { db, calls } = fakeDb();
  const body = structuredClone(vector.report.body) as Record<string, unknown>;
  body.category = 'spam';
  const res = await handleReport(post(body), deps(db));
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: 'bad_signature' });
  assert.equal(calls.length, 0);
});

Deno.test('report: schema, size, method and clock errors', async () => {
  const { db } = fakeDb();
  assert.equal((await handleReport(post('{nope'), deps(db))).status, 400);
  assert.equal((await handleReport(post('x'.repeat(17 * 1024)), deps(db))).status, 413);
  const get = await handleReport(new Request('https://fn.example/functions/v1/moderation-report'), deps(db));
  assert.equal(get.status, 405);
  const late = { ...deps(db), now: () => vector.report.body.createdAt + 31 * 24 * 3600 * 1000 };
  assert.deepEqual(await (await handleReport(post(vector.report.body), late)).json(), { error: 'created_at_too_old' });
});

Deno.test('report: database failure is a 500 the app retries with the same reference', async () => {
  const { db } = fakeDb({ submitReport: () => Promise.reject(new Error('submit_report failed: code 57P01')) });
  const res = await handleReport(post(vector.report.body), deps(db));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: 'storage_failed' });
});

Deno.test('report: rate limit and conflict map to 429 and 409', async () => {
  const limited = fakeDb({ submitReport: async () => ({ result: 'rate_limited' }) });
  const res = await handleReport(post(vector.report.body), deps(limited.db));
  assert.equal(res.status, 429);
  assert.equal(res.headers.get('retry-after'), '3600');
  const conflict = fakeDb({ submitReport: async () => ({ result: 'conflict' }) });
  assert.equal((await handleReport(post(vector.report.body), deps(conflict.db))).status, 409);
});

Deno.test('web form: CORS for the site, salted address hash, honeypot, needs the salt', async () => {
  const { db, calls } = fakeDb();
  const web = { v: 1, kind: 'web', reference: 'AL-WEB0-0001', category: 'spam', description: 'it happened' };
  const res = await handleReport(post(web, { origin: 'https://ale-newport.github.io', 'x-forwarded-for': '203.0.113.9' }), deps(db));
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://ale-newport.github.io');
  assert.match(calls[0].key ?? '', /^[0-9a-f]{64}$/);
  assert.ok(!(calls[0].key ?? '').includes('203'));
  assert.equal((await handleReport(post({ ...web, reference: 'AL-WEB0-0002', website: 'spam' }), deps(db))).status, 400);
  const noSalt = { ...deps(db), env: {} };
  assert.equal((await handleReport(post({ ...web, reference: 'AL-WEB0-0003' }), noSalt)).status, 503);
  const switchedOff = deps(db, { WEB_FORM_DISABLED: '1' });
  assert.equal((await handleReport(post({ ...web, reference: 'AL-WEB0-0004' }), switchedOff)).status, 503);
  assert.equal(calls.length, 1, 'refused web reports are never stored');
  const other = await handleReport(post(web, { origin: 'https://evil.example' }), deps(db));
  assert.equal(other.headers.get('access-control-allow-origin'), null);
});

Deno.test('list: signed canonical JSON the app can verify; refuses to run unsigned', async () => {
  const { db } = fakeDb();
  const res = await handleList(new Request('https://fn.example/functions/v1/moderation-list'), deps(db));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=300');
  const { signature, ...list } = await res.json();
  assert.deepEqual(list, { v: 1, issuedAt: NOW, entries: [{ peerId: 'PZC9B7VR4AJKDKFD', status: 'suspended', until: 1734304800000 }] });
  const publicKey = (await signerFromSeed(fromBase64(LIST_SEED)!)).publicKey;
  assert.equal(toBase64(publicKey), vector.list.publicKeyBase64);
  assert.ok(await verifyEd25519(publicKey, fromBase64(signature)!, new TextEncoder().encode(canonicalJson(list))));
  const unsigned = await handleList(new Request('https://fn.example/'), { ...deps(db), env: {} });
  assert.equal(unsigned.status, 503);
});

Deno.test('SLA alerts and retention report what they did', async () => {
  const { db } = fakeDb({
    claimSlaAlerts: async () => [{ reference: 'AL-0000-0001', kind: 'report', category: 'threat', received_at_ms: 1, level: 3 }],
    purgeExpired: async () => 2,
  });
  const alerts = await (await runSlaAlerts(deps(db))).json();
  assert.equal(alerts.alerts, 1);
  assert.deepEqual(await (await runRetention(deps(db))).json(), { erased: 2 });
  const none = fakeDb();
  assert.deepEqual(await (await runSlaAlerts(deps(none.db))).json(), { alerts: 0 });
});
