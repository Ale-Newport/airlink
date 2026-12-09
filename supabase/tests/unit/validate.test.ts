// deno-lint-ignore-file no-explicit-any -- tests mutate an untyped JSON body on purpose
import assert from 'node:assert/strict';
import { checkCreatedAt, MAX_AGE_MS, parseSignedReport, parseWebReport, REFERENCE_RE } from '../../functions/_shared/validate.ts';
import vector from '../../functions/_shared/canonical.test-vector.json' with { type: 'json' };

const valid = () => structuredClone(vector.report.body) as Record<string, any>;
const code = (r: { ok: boolean; code?: string }) => (r.ok ? 'ok' : r.code);

Deno.test('reference format: AL- plus two groups of 4 Crockford base32 characters', () => {
  for (const ok of ['AL-0000-ZZZZ', 'AL-7K3M-Q9TZ', 'AL-ABCD-EFGH']) assert.match(ok, REFERENCE_RE);
  for (const bad of ['AL-7K3M-Q9T', 'al-7k3m-q9tz', 'AL-7K3M-Q9TI', 'AL-OOOO-0000', 'AL-UUUU-0000', 'XL-7K3M-Q9TZ', 'AL-7K3MQ9TZ', ' AL-7K3M-Q9TZ']) {
    assert.doesNotMatch(bad, REFERENCE_RE, bad);
  }
});

Deno.test('signed report: the vector body is valid and maps to a row', () => {
  const r = parseSignedReport(valid());
  assert.ok(r.ok);
  assert.equal(r.value.row.reporter_peer_id, vector.peerId.peerId);
  assert.equal(r.value.row.subject_display_name, 'Zoë');
  assert.equal(r.value.row.content_kind, 'message');
  assert.equal(r.value.row.created_at, 1733700000000);
});

Deno.test('signed report: optional fields may be absent', () => {
  const b = valid();
  delete b.description;
  delete b.content;
  delete b.subject.displayName;
  const r = parseSignedReport(b);
  assert.ok(r.ok);
  assert.equal(r.value.row.description, null);
  assert.equal(r.value.row.content_kind, null);
});

Deno.test('signed report: a block may use "blocked", a report may not', () => {
  const block = { ...valid(), kind: 'block', category: 'blocked' };
  assert.equal(code(parseSignedReport(block)), 'ok');
  assert.equal(code(parseSignedReport({ ...valid(), category: 'blocked' })), 'invalid_category');
});

Deno.test('signed report: each malformed field yields its own code', () => {
  const cases: [string, (b: Record<string, any>) => void][] = [
    ['unsupported_version', (b) => (b.v = 2)],
    ['invalid_reference', (b) => (b.reference = 'AL-1234')],
    ['invalid_kind', (b) => (b.kind = 'web-ish')],
    ['invalid_category', (b) => (b.category = 'rude')],
    ['invalid_description', (b) => (b.description = 'x'.repeat(1001))],
    ['invalid_reporter', (b) => (b.reporter.peerId = 'a'.repeat(64))],
    ['invalid_reporter', (b) => (b.reporter.publicKey = 'short')],
    ['invalid_subject', (b) => (b.subject.peerId = 'ILOU000000000000')],
    ['invalid_subject', (b) => (b.subject.displayName = 'n'.repeat(65))],
    ['self_report', (b) => (b.subject.peerId = b.reporter.peerId)],
    ['invalid_content', (b) => (b.content.kind = 'video')],
    ['invalid_content', (b) => (b.content.text = 't'.repeat(2001))],
    ['invalid_content', (b) => (b.content.sentAt = 'yesterday')],
    ['invalid_app', (b) => delete b.app.build],
    ['invalid_created_at', (b) => (b.createdAt = 1.5)],
    ['invalid_signature_format', (b) => (b.signature = 'abc')],
    ['unknown_field', (b) => (b.extra = 1)],
    ['unknown_field', (b) => (b.reporter.extra = 1)],
    ['invalid_body', (b) => Object.keys(b).forEach((k) => delete b[k])],
  ];
  for (const [expected, mutate] of cases) {
    const b = valid();
    mutate(b);
    const got = code(parseSignedReport(Object.keys(b).length ? b : []));
    assert.equal(got, expected, `${expected} via ${mutate}`);
  }
  assert.equal(code(parseSignedReport(null)), 'invalid_body');
  assert.equal(code(parseSignedReport('text')), 'invalid_body');
});

Deno.test('web report: valid, honeypot, required description, email', () => {
  const web = { v: 1, kind: 'web', reference: 'AL-WEB0-0001', category: 'threat', description: 'Someone threatened me', website: '' };
  const ok = parseWebReport(web);
  assert.ok(ok.ok);
  assert.equal(ok.value.reporter_peer_id, null);
  assert.equal(code(parseWebReport({ ...web, contactEmail: 'me@example.org', subjectDescription: 'the user called X' })), 'ok');
  assert.equal(code(parseWebReport({ ...web, website: 'http://spam' })), 'rejected');
  assert.equal(code(parseWebReport({ ...web, description: '   ' })), 'invalid_description');
  assert.equal(code(parseWebReport({ ...web, description: 'd'.repeat(2001) })), 'invalid_description');
  assert.equal(code(parseWebReport({ ...web, contactEmail: 'nope' })), 'invalid_email');
  assert.equal(code(parseWebReport({ ...web, subjectDescription: 's'.repeat(501) })), 'invalid_subject');
  assert.equal(code(parseWebReport({ ...web, category: 'blocked' })), 'invalid_category');
  assert.equal(code(parseWebReport({ ...web, ip: '1.2.3.4' })), 'unknown_field');
});

Deno.test('createdAt window: 30 days back, 10 minutes ahead', () => {
  const now = 1_800_000_000_000;
  assert.equal(checkCreatedAt(now, now), null);
  assert.equal(checkCreatedAt(now - MAX_AGE_MS + 1000, now), null);
  assert.equal(checkCreatedAt(now - MAX_AGE_MS - 1, now), 'created_at_too_old');
  assert.equal(checkCreatedAt(now + 9 * 60_000, now), null);
  assert.equal(checkCreatedAt(now + 11 * 60_000, now), 'created_at_in_future');
});
