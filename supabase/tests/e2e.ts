/**
 * End-to-end test against the LOCAL stack. Run it through run-e2e.sh, which
 * starts the stack, generates fake secrets and serves the functions:
 *
 *   supabase/tests/run-e2e.sh
 *
 * Needs: API_URL, ANON_KEY, SERVICE_ROLE_KEY, E2E_ENV_FILE (the functions' env
 * file, for the list seed and the cron secret) and NTFY_MOCK_PORT.
 */
import assert from 'node:assert/strict';
import { canonicalJson, signedBytes } from '../functions/_shared/canonical.ts';
import { fromBase64, peerIdFromPublicKey, signerFromSeed, toBase64, verifyEd25519 } from '../functions/_shared/crypto.ts';

const env = (k: string) => {
  const v = Deno.env.get(k);
  if (!v) throw new Error(`${k} is not set (run supabase/tests/run-e2e.sh)`);
  return v;
};
const API = env('API_URL');
const ANON = env('ANON_KEY');
const SERVICE = env('SERVICE_ROLE_KEY');
const secrets = Object.fromEntries(
  (await Deno.readTextFile(env('E2E_ENV_FILE'))).split('\n').filter((l) => l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const FN = `${API}/functions/v1`;
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const rand = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => B32[b & 31]).join('');
const newReference = () => `AL-${rand(4)}-${rand(4)}`;
const SECRET_TEXT = `private-description-${crypto.randomUUID()}`;
const EVIDENCE_TEXT = `private-evidence-${crypto.randomUUID()}`;

// ---- a mock ntfy server that records every push the functions send
const pushes: { title: string; body: string }[] = [];
const ntfy = Deno.serve({ port: Number(env('NTFY_MOCK_PORT')), hostname: '0.0.0.0', onListen() {} }, async (req) => {
  pushes.push({ title: req.headers.get('title') ?? '', body: await req.text() });
  return new Response('{}');
});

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
    app: { version: '1.0.0', build: '11', platform: 'ios' },
    createdAt: Date.now(),
    ...extra,
  };
  body.signature = toBase64(await reporter.signer.sign(signedBytes(body)));
  return body;
}

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const submit = (body: unknown, headers?: Record<string, string>) => post(`${FN}/moderation-report`, body, headers);
async function expectStatus(res: Response, status: number, error?: string) {
  const json = await res.json().catch(() => null);
  assert.equal(res.status, status, `expected ${status}, got ${res.status} ${JSON.stringify(json)}`);
  if (error) assert.equal(json?.error, error);
  return json;
}

const service = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' };
const asUser = (token: string) => ({ apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });
const rest = (path: string, init: RequestInit = {}) => fetch(`${API}/rest/v1/${path}`, init);
const rpc = (name: string, token: string, args: unknown = {}) =>
  rest(`rpc/${name}`, { method: 'POST', headers: asUser(token), body: JSON.stringify(args) });

async function createUser(email: string): Promise<string> {
  const res = await fetch(`${API}/auth/v1/admin/users`, {
    method: 'POST',
    headers: service,
    body: JSON.stringify({ email, email_confirm: true }),
  });
  const user = await expectStatus(res, 200);
  return user.id;
}

/** The admin page's flow: an emailed 6-digit code, verified at /auth/v1/verify. */
async function signInWithCode(email: string): Promise<string> {
  // Locally no mail is sent, so read the code the way the email template would show it.
  const link = await expectStatus(
    await fetch(`${API}/auth/v1/admin/generate_link`, { method: 'POST', headers: service, body: JSON.stringify({ type: 'magiclink', email }) }),
    200,
  );
  const code = link.email_otp ?? link.properties?.email_otp;
  assert.match(code, /^\d{6}$/);
  const session = await expectStatus(
    await fetch(`${API}/auth/v1/verify`, {
      method: 'POST',
      headers: { apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'email', email, token: code }),
    }),
    200,
  );
  return session.access_token;
}

Deno.test('moderation backend end to end', async (t) => {
  const reporter = await newDevice();
  const subject = await newDevice();
  let first: Record<string, unknown>;
  let receipt: { reference: string; receivedAt: number; status: string };

  try {
    await t.step('a signed report is accepted with a receipt', async () => {
      first = await signedReport(reporter, subject.peerId);
      receipt = await expectStatus(await submit(first), 201);
      assert.equal(receipt.reference, first.reference);
      assert.equal(receipt.status, 'received');
      assert.ok(Math.abs(receipt.receivedAt - Date.now()) < 60_000);
    });

    await t.step('resending the same report is idempotent', async () => {
      const again = await expectStatus(await submit(first), 200);
      assert.deepEqual(again, receipt);
      const rows = await (await rest(`reports?reference=eq.${first.reference}&select=id`, { headers: service })).json();
      assert.equal(rows.length, 1);
    });

    await t.step('a block is accepted', async () => {
      const block = await signedReport(reporter, subject.peerId, { kind: 'block', category: 'blocked', description: undefined, content: undefined });
      await expectStatus(await submit(block), 201);
    });

    await t.step('bad signature, wrong peer id, bad schema, clock, size and method are refused', async () => {
      const tampered = await signedReport(reporter, subject.peerId);
      tampered.description = 'changed after signing';
      await expectStatus(await submit(tampered), 401, 'bad_signature');

      const other = await newDevice();
      const wrongPeer = await signedReport(reporter, subject.peerId);
      (wrongPeer.reporter as Record<string, string>).peerId = other.peerId;
      await expectStatus(await submit(wrongPeer), 401, 'peer_id_mismatch');

      await expectStatus(await submit({ ...(await signedReport(reporter, subject.peerId)), category: 'rude' }), 400, 'invalid_category');
      await expectStatus(await submit('{not json'), 400, 'invalid_json');
      await expectStatus(await submit(await signedReport(reporter, subject.peerId, { createdAt: Date.now() - 31 * 86_400_000 })), 400, 'created_at_too_old');
      await expectStatus(await submit(await signedReport(reporter, subject.peerId, { createdAt: Date.now() + 3_600_000 })), 400, 'created_at_in_future');
      await expectStatus(await submit('x'.repeat(17 * 1024)), 413, 'too_large');
      await expectStatus(await fetch(`${FN}/moderation-report`, { headers: { apikey: ANON } }), 405, 'method_not_allowed');
    });

    await t.step('a flood from one device is rate-limited at 30 per 24h', async () => {
      const flooder = await newDevice();
      for (let i = 0; i < 30; i++) await expectStatus(await submit(await signedReport(flooder, subject.peerId)), 201);
      await expectStatus(await submit(await signedReport(flooder, subject.peerId)), 429, 'rate_limited');
    });

    let webReference = '';
    await t.step('the website form: honeypot, accepted, rate-limited per client', async () => {
      // CORS is covered by unit tests only: the local API gateway (Kong) answers
      // preflights itself and adds "Access-Control-Allow-Origin: *", which the
      // hosted platform does not.
      const client = {
        Origin: 'http://localhost:55480',
        'X-Forwarded-For': `198.51.100.${Math.floor(Math.random() * 250)}, 10.9.9.${Math.floor(Math.random() * 250)}`,
      };
      const web = () => ({ v: 1, kind: 'web', reference: newReference(), category: 'threat', description: SECRET_TEXT, contactEmail: 'me@example.test', subjectDescription: 'the person called Mallory', website: '' });
      await expectStatus(await submit({ ...web(), website: 'http://spam.example' }, client), 400, 'rejected');
      const first = web();
      webReference = first.reference;
      assert.deepEqual(Object.keys(await expectStatus(await submit(first, client), 201)).sort(), ['receivedAt', 'reference', 'status']);
      await expectStatus(await submit(first, client), 200);
      for (let i = 0; i < 4; i++) await expectStatus(await submit(web(), client), 201);
      await expectStatus(await submit(web(), client), 429, 'rate_limited');
      const rows = await (await rest(`rate_limits?select=key`, { headers: service })).json();
      assert.ok(rows.every((r: { key: string }) => /^[0-9a-f]{64}$/.test(r.key)), 'only hashes are stored');
    });

    await t.step('anon cannot read or write the tables directly', async () => {
      for (const table of ['reports', 'suspensions', 'moderation_actions', 'moderators', 'rate_limits']) {
        const res = await rest(`${table}?select=*`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
        await res.body?.cancel();
        assert.ok(res.status === 401 || res.status === 403, `${table}: ${res.status}`);
      }
      const write = await rest('suspensions', { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ peer_id: subject.peerId, status: 'banned', reason: 'x' }) });
      await write.body?.cancel();
      assert.ok(write.status === 401 || write.status === 403);
    });

    const stamp = Date.now();
    const modEmail = `moderator-${stamp}@example.test`;
    let mod = '';
    let reportId = '';

    await t.step('a signed-in user who is not a moderator sees nothing', async () => {
      await createUser(`someone-${stamp}@example.test`);
      const token = await signInWithCode(`someone-${stamp}@example.test`);
      assert.deepEqual(await expectStatus(await rpc('report_queue', token), 200), []);
      assert.equal(await (await rpc('is_moderator', token)).json(), false);
      await expectStatus(await rpc('suspend_peer', token, { p_peer_id: subject.peerId, p_status: 'banned', p_reason: 'x' }), 403);
    });

    await t.step('a moderator signs in with an email code and reads the queue', async () => {
      const userId = await createUser(modEmail);
      await expectStatus(await rest('moderators', { method: 'POST', headers: service, body: JSON.stringify({ user_id: userId }) }), 201);
      mod = await signInWithCode(modEmail);
      assert.equal(await (await rpc('is_moderator', mod)).json(), true);
      const queue = await expectStatus(await rpc('report_queue', mod), 200);
      const row = queue.find((r: { reference: string }) => r.reference === first.reference);
      assert.ok(row, 'the report is in the queue');
      assert.equal(row.subject_block_count, 1);
      assert.equal(row.subject_report_count, 32, 'report + block + 30 from the flood');
      assert.ok(queue.some((r: { reference: string }) => r.reference === webReference));
      reportId = row.id;
      const due = queue.map((r: { due_at: string }) => Date.parse(r.due_at));
      assert.deepEqual(due, [...due].sort((a, b) => a - b), 'sorted by due time');
      // Evidence columns are not readable directly, only through the audited RPC.
      await expectStatus(await rest(`reports?select=description&id=eq.${reportId}`, { headers: asUser(mod) }), 403);
    });

    await t.step('opening the evidence is audited', async () => {
      const [evidence] = await expectStatus(await rpc('get_report_evidence', mod, { p_report_id: reportId }), 200);
      assert.equal(evidence.description, SECRET_TEXT);
      assert.equal(evidence.content_text, EVIDENCE_TEXT);
    });

    await t.step('the moderator suspends the subject and closes the report', async () => {
      await expectStatus(await rpc('add_note', mod, { p_report_id: reportId, p_note: 'clear harassment' }), 204);
      const until = new Date(Date.now() + 7 * 86_400_000).toISOString();
      await expectStatus(await rpc('suspend_peer', mod, { p_peer_id: subject.peerId, p_status: 'suspended', p_reason: 'harassment', p_until: until, p_report_id: reportId }), 204);
      await expectStatus(await rpc('set_report_status', mod, { p_report_id: reportId, p_status: 'actioned', p_resolution: 'suspended 7 days' }), 204);
    });

    await t.step('the signed moderation list carries the suspension and verifies', async () => {
      const res = await fetch(`${FN}/moderation-list`, { headers: { apikey: ANON } });
      assert.equal(res.headers.get('cache-control'), 'public, max-age=300');
      const list = await expectStatus(res, 200);
      const listSigner = await signerFromSeed(fromBase64(secrets.MODERATION_LIST_SIGNING_KEY)!);
      const { signature, ...unsigned } = list;
      assert.ok(await verifyEd25519(listSigner.publicKey, fromBase64(signature)!, new TextEncoder().encode(canonicalJson(unsigned))));
      assert.equal(list.v, 1);
      const entry = list.entries.find((e: { peerId: string }) => e.peerId === subject.peerId);
      assert.equal(entry.status, 'suspended');
      assert.ok(entry.until > Date.now() + 6 * 86_400_000);
      list.entries.push({ peerId: reporter.peerId, status: 'banned', until: null });
      const { signature: _s, ...forged } = list;
      assert.equal(await verifyEd25519(listSigner.publicKey, fromBase64(signature)!, new TextEncoder().encode(canonicalJson(forged))), false);
    });

    await t.step('the audit trail has every action and cannot be changed', async () => {
      const actions = await expectStatus(await rest(`moderation_actions?report_id=eq.${reportId}&order=id&select=action,actor`, { headers: asUser(mod) }), 200);
      assert.deepEqual(actions.map((a: { action: string }) => a.action), ['view_evidence', 'note', 'suspend', 'action_taken']);
      const bySubject = await expectStatus(await rest(`moderation_actions?subject_peer_id=eq.${subject.peerId}&select=action`, { headers: asUser(mod) }), 200);
      assert.ok(bySubject.length >= 4);
      for (const headers of [asUser(mod), service]) {
        const res = await rest(`moderation_actions?report_id=eq.${reportId}`, { method: 'DELETE', headers });
        await res.body?.cancel();
        assert.ok(res.status === 401 || res.status === 403, `delete refused (${res.status})`);
      }
      const after = await expectStatus(await rest(`moderation_actions?report_id=eq.${reportId}&select=id`, { headers: asUser(mod) }), 200);
      assert.equal(after.length, 4);
    });

    await t.step('SLA alerts fire once per threshold and need the cron secret', async () => {
      const backdate = new Date(Date.now() - 13 * 3_600_000).toISOString();
      await expectStatus(await rest(`reports?reference=eq.${webReference}`, { method: 'PATCH', headers: service, body: JSON.stringify({ received_at: backdate }) }), 204);
      await expectStatus(await post(`${FN}/moderation-alerts`, {}, { 'x-moderation-cron-secret': 'wrong'.padEnd(40, 'x') }), 401, 'unauthorized');
      const cron = { 'x-moderation-cron-secret': secrets.MODERATION_CRON_SECRET };
      const run1 = await expectStatus(await post(`${FN}/moderation-alerts`, {}, cron), 200);
      assert.ok(run1.alerts >= 1);
      assert.equal(run1.delivery.push, 'sent');
      assert.equal((await expectStatus(await post(`${FN}/moderation-alerts`, {}, cron), 200)).alerts, 0, 'no repeat');
      assert.ok(pushes.some((p) => p.body.includes(`${webReference} (web, threat): due in 12h`)));
    });

    await t.step('notifications reached the developer and never carried report text', async () => {
      await new Promise((r) => setTimeout(r, 500));
      assert.ok(pushes.some((p) => p.title.includes(String(first.reference))), 'a push for the first report');
      for (const p of pushes) {
        for (const secret of [SECRET_TEXT, EVIDENCE_TEXT, 'Mallory', 'me@example.test']) {
          assert.ok(!p.body.includes(secret) && !p.title.includes(secret), `push leaked ${secret}`);
        }
      }
    });
  } finally {
    await ntfy.shutdown();
  }
});
