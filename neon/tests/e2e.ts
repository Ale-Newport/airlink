/**
 * End to end against a DEPLOYED Neon branch: the Function over HTTPS, Neon
 * Auth, the Data API and Postgres. Run it through run-e2e.sh, which creates a
 * throwaway branch, applies the migrations, deploys the Function with
 * throwaway secrets, runs this file and deletes the branch:
 *
 *   neon/tests/run-e2e.sh
 *
 * Needs: FN_URL, AUTH_URL, REST_URL (ending in /rest/v1), OWNER_DB_URL,
 * LIST_SEED (base64, the deployed MODERATION_LIST_SIGNING_KEY).
 * Never point it at production: it signs up users and resets tables.
 */
import assert from 'node:assert/strict';
import pg from 'npm:pg@8.23.1';
import { canonicalJson, signedBytes } from '../src/shared/canonical.ts';
import { fromBase64, peerIdFromPublicKey, signerFromSeed, toBase64, verifyEd25519 } from '../src/shared/crypto.ts';

const env = (k: string) => {
  const v = Deno.env.get(k);
  if (!v) throw new Error(`${k} is not set (run neon/tests/run-e2e.sh)`);
  return v;
};
const FN = `${env('FN_URL').replace(/\/+$/, '')}/functions/v1`;
const FN_ROOT = env('FN_URL').replace(/\/+$/, '');
const AUTH = env('AUTH_URL').replace(/\/+$/, '');
const REST = env('REST_URL').replace(/\/+$/, '');
const ORIGIN = 'http://localhost:5173'; // pre-approved by Neon Auth, like the admin page's origin once trusted
const owner = new pg.Client({ connectionString: env('OWNER_DB_URL') });
await owner.connect();

const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const rand = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => B32[b & 31]).join('');
const newReference = () => `AL-${rand(4)}-${rand(4)}`;
const SECRET_TEXT = `private-description-${crypto.randomUUID()}`;
const EVIDENCE_TEXT = `private-evidence-${crypto.randomUUID()}`;

async function newDevice() {
  const signer = await signerFromSeed(crypto.getRandomValues(new Uint8Array(32)));
  return { signer, peerId: await peerIdFromPublicKey(signer.publicKey), publicKey: toBase64(signer.publicKey) };
}
type Device = Awaited<ReturnType<typeof newDevice>>;

async function signedReport(reporter: Device, subjectPeerId: string, extra: Record<string, unknown> = {}) {
  const body: Record<string, unknown> = {
    v: 1,
    reference: newReference(),
    kind: 'report',
    category: 'harassment',
    description: SECRET_TEXT,
    reporter: { peerId: reporter.peerId, publicKey: reporter.publicKey },
    subject: { peerId: subjectPeerId, displayName: 'Mallory' },
    content: { kind: 'message', text: EVIDENCE_TEXT, sentAt: Date.now() - 60_000 },
    app: { version: '1.0.0', build: '13', platform: 'ios' },
    createdAt: Date.now(),
    ...extra,
  };
  body.signature = toBase64(await reporter.signer.sign(signedBytes(body)));
  return body;
}

const submit = (body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${FN}/moderation-report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
async function expectStatus(res: Response, status: number, error?: string) {
  const json = await res.json().catch(() => null);
  assert.equal(res.status, status, `expected ${status}, got ${res.status} ${JSON.stringify(json)}`);
  if (error) assert.equal(json?.error, error);
  return json;
}

/** Signs up with email + password (test branches only) and returns a Data API JWT. */
async function signUp(email: string): Promise<{ id: string; jwt: () => Promise<string> }> {
  const res = await fetch(`${AUTH}/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ email, password: crypto.randomUUID(), name: email.split('@')[0] }),
  });
  const body = await expectStatus(res, 200);
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return {
    id: body.user.id,
    jwt: async () => {
      const t = await fetch(`${AUTH}/token`, { headers: { cookie, origin: ORIGIN } });
      return (await expectStatus(t, 200)).token;
    },
  };
}
const asUser = (jwt: string) => ({ Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' });
const rest = (path: string, init: RequestInit = {}) => fetch(`${REST}/${path}`, init);
const rpc = (name: string, jwt: string, args: unknown = {}) =>
  rest(`rpc/${name}`, { method: 'POST', headers: asUser(jwt), body: JSON.stringify(args) });

Deno.test('moderation backend on Neon, end to end', async (t) => {
  try {
    // A test branch is a copy of production: start from empty tables.
    await owner.query(`begin;
      select set_config('moderation.retention_purge', 'on', true);
      delete from public.moderation_actions; delete from public.reports; delete from public.suspensions;
      delete from public.rate_limits; delete from public.moderators;
      commit;`);

    const reporter = await newDevice();
    const subject = await newDevice();
    let reportBody: Record<string, unknown> = {};

    await t.step('liveness does not need the database', async () => {
      assert.deepEqual(await expectStatus(await fetch(`${FN_ROOT}/`), 200), { service: 'airlink-moderation', ok: true });
    });

    await t.step('a signed report is accepted with a receipt', async () => {
      reportBody = await signedReport(reporter, subject.peerId);
      const json = await expectStatus(await submit(reportBody), 201);
      assert.equal(json.reference, reportBody.reference);
      assert.equal(json.status, 'received');
      assert.ok(Math.abs(json.receivedAt - Date.now()) < 120_000);
    });

    await t.step('resending the same report is idempotent', async () => {
      await expectStatus(await submit(reportBody), 200);
      const { rows } = await owner.query('select count(*)::int as n from public.reports where reference = $1', [reportBody.reference]);
      assert.equal(rows[0].n, 1);
    });

    await t.step('a block is accepted', async () => {
      await expectStatus(await submit(await signedReport(reporter, subject.peerId, { kind: 'block', category: 'blocked' })), 201);
    });

    await t.step('bad signature, wrong peer id, bad schema, clock, size and method are refused', async () => {
      const tampered = { ...(await signedReport(reporter, subject.peerId)), category: 'spam' };
      await expectStatus(await submit(tampered), 401, 'bad_signature');
      const other = await newDevice();
      const wrongId = await signedReport(reporter, subject.peerId);
      (wrongId.reporter as Record<string, string>).publicKey = other.publicKey;
      await expectStatus(await submit(wrongId), 401, 'peer_id_mismatch');
      await expectStatus(await submit({ ...(await signedReport(reporter, subject.peerId)), extra: 1 }), 400, 'unknown_field');
      await expectStatus(await submit(await signedReport(reporter, subject.peerId, { createdAt: Date.now() - 31 * 86_400_000 })), 400, 'created_at_too_old');
      await expectStatus(await submit('x'.repeat(17 * 1024)), 413, 'too_large');
      await expectStatus(await fetch(`${FN}/moderation-report`), 405, 'method_not_allowed');
      await expectStatus(await fetch(`${FN}/nothing-here`), 404, 'not_found');
    });

    await t.step('a flood from one device is rate-limited at 30 per 24h', async () => {
      const flooder = await newDevice();
      for (let i = 0; i < 30; i++) await expectStatus(await submit(await signedReport(flooder, subject.peerId)), 201);
      await expectStatus(await submit(await signedReport(flooder, subject.peerId)), 429, 'rate_limited');
    });

    await t.step('the website form: CORS, honeypot, accepted, rate-limited per client address', async () => {
      const web = (extra: Record<string, unknown> = {}) => ({
        v: 1, kind: 'web', reference: newReference(), category: 'spam', description: SECRET_TEXT, ...extra,
      });
      const site = { origin: 'https://ale-newport.github.io' };
      const preflight = await fetch(`${FN}/moderation-report`, { method: 'OPTIONS', headers: site });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://ale-newport.github.io');
      await expectStatus(await submit(web({ website: 'http://spam' }), site), 400, 'rejected');
      // Neon overwrites x-forwarded-for with the real address, so a spoofed
      // header does not open a new bucket: the 6th report in an hour is refused.
      for (let i = 0; i < 5; i++) {
        await expectStatus(await submit(web(), { ...site, 'x-forwarded-for': `198.51.100.${i + 1}` }), 201);
      }
      await expectStatus(await submit(web(), { ...site, 'x-forwarded-for': '198.51.100.99' }), 429, 'rate_limited');
      const { rows } = await owner.query('select key from public.rate_limits');
      assert.ok(rows.length >= 5 && rows.every((r: { key: string }) => /^[0-9a-f]{64}$/.test(r.key)), 'only salted hashes stored');
    });

    await t.step('anonymous callers cannot reach the tables or RPCs through the Data API', async () => {
      for (const path of ['reports?select=id', 'suspensions?select=*', 'moderation_actions?select=*', 'moderators?select=*', 'rate_limits?select=*']) {
        const res = await rest(path);
        assert.equal(res.status, 401, `${path} without a token`);
        await res.body?.cancel();
      }
      const res = await rest('rpc/submit_report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"p_report":{}}' });
      assert.equal(res.status, 401);
      await res.body?.cancel();
    });

    const stranger = await signUp(`e2e-stranger-${rand(6).toLowerCase()}@example.com`);
    const moderator = await signUp(`e2e-moderator-${rand(6).toLowerCase()}@example.com`);
    await owner.query('insert into public.moderators (user_id) values ($1)', [moderator.id]);

    await t.step('a signed-in user who is not a moderator sees nothing and can do nothing', async () => {
      const jwt = await stranger.jwt();
      assert.deepEqual(await expectStatus(await rest('reports?select=id', { headers: asUser(jwt) }), 200), []);
      assert.deepEqual(await expectStatus(await rest('moderation_actions?select=id', { headers: asUser(jwt) }), 200), []);
      assert.equal(await expectStatus(await rpc('is_moderator', jwt), 200), false);
      assert.deepEqual(await expectStatus(await rpc('report_queue', jwt), 200), []);
      const evidence = await rpc('get_report_evidence', jwt, { p_report_id: crypto.randomUUID() });
      assert.equal(evidence.status, 403);
      await evidence.body?.cancel();
      const write = await rest('reports', { method: 'POST', headers: asUser(jwt), body: '{"reference":"AL-0000-0000"}' });
      assert.ok([401, 403].includes(write.status), `direct insert refused (${write.status})`);
      await write.body?.cancel();
      const submitRpc = await rpc('submit_report', jwt, { p_report: {} });
      assert.equal(submitRpc.status, 403);
      await submitRpc.body?.cancel();
    });

    let reportId = '';
    await t.step('a moderator reads the queue without evidence columns', async () => {
      const jwt = await moderator.jwt();
      assert.equal(await expectStatus(await rpc('is_moderator', jwt), 200), true);
      const queue = await expectStatus(await rpc('report_queue', jwt), 200);
      const row = queue.find((r: { reference: string }) => r.reference === reportBody.reference);
      assert.ok(row, 'the report is in the queue');
      reportId = row.id;
      const denied = await rest(`reports?select=description&id=eq.${reportId}`, { headers: asUser(jwt) });
      assert.equal(denied.status, 403, 'evidence columns are not granted');
      await denied.body?.cancel();
    });

    await t.step('opening the evidence is audited', async () => {
      const jwt = await moderator.jwt();
      const [evidence] = await expectStatus(await rpc('get_report_evidence', jwt, { p_report_id: reportId }), 200);
      assert.equal(evidence.description, SECRET_TEXT);
      assert.equal(evidence.content_text, EVIDENCE_TEXT);
      const actions = await expectStatus(await rest(`moderation_actions?select=action,actor&report_id=eq.${reportId}`, { headers: asUser(jwt) }), 200);
      assert.deepEqual(actions, [{ action: 'view_evidence', actor: moderator.id }]);
    });

    await t.step('the moderator suspends the subject and closes the report', async () => {
      const jwt = await moderator.jwt();
      const until = new Date(Date.now() + 7 * 86_400_000).toISOString();
      await expectStatus(await rpc('suspend_peer', jwt, { p_peer_id: subject.peerId, p_status: 'suspended', p_reason: 'e2e', p_until: until, p_report_id: reportId }), 204);
      await expectStatus(await rpc('set_report_status', jwt, { p_report_id: reportId, p_status: 'actioned', p_resolution: 'e2e' }), 204);
      await expectStatus(await rpc('add_note', jwt, { p_report_id: reportId, p_note: 'e2e note' }), 204);
      const missing = await rpc('set_report_status', jwt, { p_report_id: reportId, p_status: 'dismissed' });
      assert.equal(missing.status, 400, 'closing needs a resolution');
      await missing.body?.cancel();
    });

    await t.step('the signed moderation list carries the suspension and verifies', async () => {
      const res = await fetch(`${FN}/moderation-list`);
      const { signature, ...list } = await expectStatus(res, 200);
      assert.equal(res.headers.get('cache-control'), 'public, max-age=300');
      assert.ok(list.entries.some((e: { peerId: string; status: string }) => e.peerId === subject.peerId && e.status === 'suspended'));
      const publicKey = (await signerFromSeed(fromBase64(env('LIST_SEED'))!)).publicKey;
      assert.ok(await verifyEd25519(publicKey, fromBase64(signature)!, new TextEncoder().encode(canonicalJson(list))));
    });

    await t.step('the audit trail has every action and cannot be changed', async () => {
      const jwt = await moderator.jwt();
      const actions = await expectStatus(await rest(`moderation_actions?select=action&report_id=eq.${reportId}&order=id`, { headers: asUser(jwt) }), 200);
      assert.deepEqual(actions.map((a: { action: string }) => a.action), ['view_evidence', 'suspend', 'action_taken', 'note']);
      await assert.rejects(owner.query(`update public.moderation_actions set detail = '{}' where report_id = $1`, [reportId]), /append-only/);
      await assert.rejects(owner.query('delete from public.moderation_actions where report_id = $1', [reportId]), /append-only/);
    });

    await t.step('trigger routes refuse anything but a genuine Neon trigger delivery', async () => {
      for (const path of ['/triggers/sla-alerts', '/triggers/retention']) {
        const forged = await fetch(`${FN_ROOT}${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-neon-trigger-invocation-id': 'forged' },
          body: JSON.stringify({ version: 1, invocation_id: 'forged', trigger: { type: 'schedule', id: 'x', name: 'x' }, data: { scheduled_at: new Date().toISOString() } }),
        });
        assert.equal(forged.status, 401, `${path} with a forged header`);
        await forged.body?.cancel();
      }
    });
  } finally {
    await owner.end();
  }
});
