/**
 * Tells the developer that something needs attention, by email (Resend) and/or
 * push (ntfy). Messages carry only the reference, kind, category and times:
 * never report text or names, which must not pass through third parties.
 * Never throws: a failed notification must not fail the request that caused it.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_ADMIN_URL = 'https://ale-newport.github.io/airlink/moderation/admin/';

export interface Notice {
  title: string;
  body: string;
  urgent: boolean;
  link: string;
}

export interface ReportSummary {
  reference: string;
  kind: string;
  category: string;
  receivedAt: number;
}

export interface AlertItem extends ReportSummary {
  level: 1 | 2 | 3;
}

export function adminUrl(reference?: string): string {
  const base = Deno.env.get('MODERATION_ADMIN_URL') || DEFAULT_ADMIN_URL;
  return reference ? `${base}#ref=${encodeURIComponent(reference)}` : base;
}

const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');

export function reportNotice(r: ReportSummary, link = adminUrl(r.reference)): Notice {
  const label = r.kind === 'block' ? 'Block' : r.kind === 'web' ? 'Web report' : 'Report';
  return {
    title: `AirLink: new ${label.toLowerCase()} ${r.reference} (${r.category})`,
    body: [
      `${label} ${r.reference}`,
      `Kind: ${r.kind}`,
      `Category: ${r.category}`,
      `Received: ${iso(r.receivedAt)}`,
      `Due: ${iso(r.receivedAt + DAY_MS)}`,
      `Review: ${link}`,
    ].join('\n'),
    urgent: r.kind !== 'block' && r.category === 'threat',
    link,
  };
}

const LEVEL_TEXT = { 1: 'due in 12h', 2: 'URGENT: due in 4h', 3: 'OVERDUE' } as const;

/** One digest for every report that crossed an SLA threshold since the last run. */
export function alertNotice(items: AlertItem[], link = adminUrl()): Notice {
  const worst = Math.max(...items.map((i) => i.level)) as 1 | 2 | 3;
  const lines = items.map((i) =>
    `${i.reference} (${i.kind}, ${i.category}): ${LEVEL_TEXT[i.level]}. Received ${iso(i.receivedAt)}, due ${
      iso(i.receivedAt + DAY_MS)
    }`
  );
  return {
    title: `AirLink moderation: ${items.length} report(s), ${LEVEL_TEXT[worst]}`,
    body: [...lines, '', `Review: ${link}`].join('\n'),
    urgent: worst >= 2,
    link,
  };
}

type Outcome = 'sent' | 'skipped' | 'failed';

export async function notify(notice: Notice): Promise<{ email: Outcome; push: Outcome }> {
  const resendKey = Deno.env.get('RESEND_API_KEY');
  const to = Deno.env.get('MODERATION_ALERT_EMAIL');
  const ntfyUrl = Deno.env.get('NTFY_TOPIC_URL');
  const ntfyToken = Deno.env.get('NTFY_TOKEN');

  const email: Promise<Outcome> = resendKey && to
    ? send('email', 'https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: Deno.env.get('MODERATION_ALERT_FROM') || 'AirLink Moderation <onboarding@resend.dev>',
        to: [to],
        subject: notice.title,
        text: notice.body,
      }),
    })
    : Promise.resolve('skipped');

  const push: Promise<Outcome> = ntfyUrl
    ? send('push', ntfyUrl, {
      method: 'POST',
      headers: {
        Title: notice.title,
        Priority: notice.urgent ? 'urgent' : 'high',
        Tags: notice.urgent ? 'rotating_light' : 'warning',
        Click: notice.link,
        ...(ntfyToken ? { Authorization: `Bearer ${ntfyToken}` } : {}),
      },
      body: notice.body,
    })
    : Promise.resolve('skipped');

  const result = { email: await email, push: await push };
  if (result.email === 'skipped' && result.push === 'skipped') {
    console.warn('notify: no channel configured (set RESEND_API_KEY + MODERATION_ALERT_EMAIL and/or NTFY_TOPIC_URL)');
  }
  return result;
}

async function send(channel: string, url: string, init: RequestInit): Promise<Outcome> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(5000) });
    await res.body?.cancel();
    if (res.ok) return 'sent';
    console.error(`notify: ${channel} failed with HTTP ${res.status}`);
  } catch (e) {
    console.error(`notify: ${channel} failed: ${e instanceof Error ? e.name : 'error'}`);
  }
  return 'failed';
}
