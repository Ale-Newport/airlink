/**
 * ModerationDb on node-postgres. Connects as a LOGIN role that is a member of
 * moderation_api, which may only execute these four functions (see
 * neon/migrations). Errors carry only the SQLSTATE code: a Postgres message
 * can quote row values, and report text must never reach the logs.
 */
import type { Pool } from 'pg';
import type { ClaimedAlert, ListRow, ModerationDb, SubmitResult } from './handlers.ts';
import type { ReportRow } from './shared/validate.ts';

async function query<T>(pool: Pool, name: string, sql: string, params: unknown[] = []): Promise<T[]> {
  try {
    const res = await pool.query(sql, params);
    return res.rows as T[];
  } catch (e) {
    const code = (e as { code?: string })?.code ?? 'unknown';
    throw new Error(`${name} failed: code ${code}`);
  }
}

export function pgModerationDb(pool: Pool): ModerationDb {
  return {
    async submitReport(row: ReportRow, rateKey: string | null) {
      const [r] = await query<{ r: SubmitResult }>(pool, 'submit_report',
        'select public.submit_report($1::jsonb, $2::text) as r', [JSON.stringify(row), rateKey]);
      return r.r;
    },
    async listEntries() {
      const rows = await query<{ peer_id: string; status: ListRow['status']; until_ms: string | null }>(
        pool, 'moderation_list_entries', 'select peer_id, status, until_ms from public.moderation_list_entries()');
      return rows.map((r) => ({ peer_id: r.peer_id, status: r.status, until_ms: r.until_ms === null ? null : Number(r.until_ms) }));
    },
    async claimSlaAlerts() {
      const rows = await query<ClaimedAlert & { received_at_ms: string }>(pool, 'claim_sla_alerts',
        'select reference, kind, category, received_at_ms, level from public.claim_sla_alerts()');
      return rows.map((r) => ({ ...r, received_at_ms: Number(r.received_at_ms) }));
    },
    async purgeExpired() {
      const [r] = await query<{ n: number }>(pool, 'purge_expired', 'select moderation_private.purge_expired() as n');
      return r.n;
    },
  };
}
