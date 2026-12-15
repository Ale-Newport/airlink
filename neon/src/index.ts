/**
 * The AirLink moderation API, served by a Neon Function next to the database.
 *
 *   POST /functions/v1/moderation-report   reports and block notices (app), web form (site)
 *   GET  /functions/v1/moderation-list     signed list of suspensions and bans
 *   POST /triggers/sla-alerts              hourly Function Trigger: SLA digests
 *   POST /triggers/retention               daily Function Trigger: retention purge
 *   GET  /                                 liveness, never touches the database
 *
 * The paths of the first two are the ones the Supabase Edge Functions used, so
 * a client only changes its base URL. Trigger routes accept only genuine Neon
 * trigger deliveries (Neon strips client-supplied x-neon-* headers).
 *
 * The pool is created lazily: requests that never query (liveness, CORS
 * preflights, refused bodies) do not open a connection, so they never wake
 * the database from scale-to-zero.
 */
import { attachDatabasePool, waitUntil } from '@neon/functions';
import { parseTriggerDelivery } from '@neon/functions/triggers';
import { Pool } from 'pg';
import { pgModerationDb } from './db.ts';
import { type Deps, handleList, handleReport, type ModerationDb, runRetention, runSlaAlerts } from './handlers.ts';
import { json } from './shared/http.ts';

let db: ModerationDb | null = null;

function database(): ModerationDb {
  if (db) return db;
  const connectionString = process.env.MODERATION_DATABASE_URL;
  if (!connectionString) throw new Error('MODERATION_DATABASE_URL is not set');
  const pool = new Pool({
    connectionString,
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 15_000, // a cold start of a suspended compute takes a few hundred ms
    statement_timeout: 10_000,
  });
  attachDatabasePool(pool);
  db = pgModerationDb(pool);
  return db;
}

/** The database is resolved on first use, not when the request arrives. */
const lazyDb: ModerationDb = {
  submitReport: (row, key) => database().submitReport(row, key),
  listEntries: () => database().listEntries(),
  claimSlaAlerts: () => database().claimSlaAlerts(),
  purgeExpired: () => database().purgeExpired(),
};

const deps = (): Deps => ({ db: lazyDb, env: process.env, waitUntil });

async function trigger(req: Request, run: (d: Deps) => Promise<Response>): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' }, { Allow: 'POST' });
  const delivery = await parseTriggerDelivery(req);
  if (!delivery.ok) return json(delivery.error === 'invalid_body' ? 400 : 401, { error: 'unauthorized' });
  return run(deps());
}

export default function handler(req: Request): Response | Promise<Response> {
  const { pathname } = new URL(req.url);
  switch (pathname.replace(/\/+$/, '')) {
    case '/functions/v1/moderation-report':
      return handleReport(req, deps());
    case '/functions/v1/moderation-list':
      return handleList(req, deps());
    case '/triggers/sla-alerts':
      return trigger(req, runSlaAlerts);
    case '/triggers/retention':
      return trigger(req, runRetention);
    case '':
      return json(200, { service: 'airlink-moderation', ok: true });
    default:
      return json(404, { error: 'not_found' });
  }
}
