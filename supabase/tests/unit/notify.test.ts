import assert from 'node:assert/strict';
import { alertNotice, notify, reportNotice } from '../../functions/_shared/notify.ts';

const received = Date.UTC(2026, 11, 9, 10, 0, 0);

Deno.test('report notice: reference, kind, category, times and link; nothing else', () => {
  const n = reportNotice({ reference: 'AL-7K3M-Q9TZ', kind: 'report', category: 'threat', receivedAt: received }, 'https://admin/#ref=AL-7K3M-Q9TZ');
  assert.match(n.title, /AL-7K3M-Q9TZ/);
  assert.match(n.body, /Received: 2026-12-09T10:00:00Z/);
  assert.match(n.body, /Due: 2026-12-10T10:00:00Z/);
  assert.match(n.body, /https:\/\/admin\/#ref=AL-7K3M-Q9TZ/);
  assert.equal(n.urgent, true, 'threats are urgent');
  assert.equal(reportNotice({ reference: 'AL-7K3M-Q9TZ', kind: 'block', category: 'blocked', receivedAt: received }).urgent, false);
});

Deno.test('alert digest: one message, worst level in the title', () => {
  const n = alertNotice([
    { reference: 'AL-AAAA-AAAA', kind: 'report', category: 'spam', receivedAt: received, level: 1 },
    { reference: 'AL-BBBB-BBBB', kind: 'web', category: 'hate', receivedAt: received, level: 3 },
  ]);
  assert.match(n.title, /2 report\(s\), OVERDUE/);
  assert.match(n.body, /AL-AAAA-AAAA \(report, spam\): due in 12h/);
  assert.equal(n.urgent, true);
  assert.equal(alertNotice([{ reference: 'AL-AAAA-AAAA', kind: 'report', category: 'spam', receivedAt: received, level: 2 }]).title.includes('URGENT: due in 4h'), true);
});

Deno.test('notify: skipped without configuration, never throws on failure', async () => {
  const keys = ['RESEND_API_KEY', 'MODERATION_ALERT_EMAIL', 'NTFY_TOPIC_URL'];
  const saved = keys.map((k) => Deno.env.get(k));
  const realFetch = globalThis.fetch;
  const warn = console.warn;
  const error = console.error;
  console.warn = console.error = () => {};
  try {
    keys.forEach((k) => Deno.env.delete(k));
    assert.deepEqual(await notify(reportNotice({ reference: 'AL-AAAA-AAAA', kind: 'report', category: 'spam', receivedAt: received })), { email: 'skipped', push: 'skipped' });

    const sent: { url: string; body: string }[] = [];
    globalThis.fetch = (input, init) => {
      sent.push({ url: String(input), body: String(init?.body) });
      return String(input).includes("resend") ? Promise.resolve(new Response("{}", { status: 200 })) : Promise.reject(new TypeError('network down'));
    };
    Deno.env.set('RESEND_API_KEY', 'test');
    Deno.env.set('MODERATION_ALERT_EMAIL', 'owner@example.org');
    Deno.env.set('NTFY_TOPIC_URL', 'https://ntfy.example/topic');
    const result = await notify(reportNotice({ reference: 'AL-AAAA-AAAA', kind: 'report', category: 'spam', receivedAt: received }));
    assert.deepEqual(result, { email: 'sent', push: 'failed' });
    assert.equal(sent.length, 2);
  } finally {
    globalThis.fetch = realFetch;
    console.warn = warn;
    console.error = error;
    keys.forEach((k, i) => (saved[i] === undefined ? Deno.env.delete(k) : Deno.env.set(k, saved[i]!)));
  }
});
