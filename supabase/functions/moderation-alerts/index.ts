/**
 * POST /functions/v1/moderation-alerts  (called hourly by pg_cron + pg_net)
 *
 * Claims every open report that crossed 12h, 20h or 24h since the last run and
 * sends the developer one digest. Each threshold is claimed once per report in
 * the database, so a report is never alerted twice for the same level.
 * Authenticated by the shared secret MODERATION_CRON_SECRET (header
 * x-moderation-cron-secret), which the cron job reads from Vault.
 */
import { timingSafeEqual } from '../_shared/crypto.ts';
import { rpc } from '../_shared/db.ts';
import { json } from '../_shared/http.ts';
import { type AlertItem, alertNotice, notify } from '../_shared/notify.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' }, { Allow: 'POST' });

  const secret = Deno.env.get('MODERATION_CRON_SECRET') ?? '';
  if (secret.length < 32) {
    console.error('moderation-alerts: MODERATION_CRON_SECRET is missing or shorter than 32 characters');
    return json(503, { error: 'not_configured' });
  }
  if (!timingSafeEqual(req.headers.get('x-moderation-cron-secret') ?? '', secret)) {
    return json(401, { error: 'unauthorized' });
  }
  await req.body?.cancel();

  let claimed: { reference: string; kind: string; category: string; received_at_ms: number; level: 1 | 2 | 3 }[];
  try {
    claimed = await rpc('claim_sla_alerts', {});
  } catch (e) {
    console.error(`moderation-alerts: ${e instanceof Error ? e.message : 'claim failed'}`);
    return json(500, { error: 'storage_failed' });
  }

  if (claimed.length === 0) return json(200, { alerts: 0 });

  const items: AlertItem[] = claimed.map((c) => ({
    reference: c.reference,
    kind: c.kind,
    category: c.category,
    receivedAt: c.received_at_ms,
    level: c.level,
  }));
  const delivery = await notify(alertNotice(items));
  console.log(`moderation-alerts: ${items.length} alert(s); email ${delivery.email}, push ${delivery.push}`);
  return json(200, { alerts: items.length, delivery });
});
