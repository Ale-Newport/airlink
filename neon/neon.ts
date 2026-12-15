/**
 * Neon infrastructure for the AirLink moderation backend (project "airlink",
 * aws-eu-central-1). Apply with `neon deploy --env .env.local` from this
 * directory; see docs/moderation/BACKEND.md.
 *
 * Only the Function and its triggers are declared here. Auth and the Data API
 * were provisioned with the CLI (Data API without default grants) and the
 * schema is applied with scripts/migrate.sh, so a deploy never changes them.
 */
import { defineConfig } from '@neon/config/v1';

export default defineConfig({
  functions: {
    moderation: {
      name: 'AirLink moderation API',
      source: 'src/index.ts',
      env: {
        // Least-privilege role (member of moderation_api), pooled connection.
        MODERATION_DATABASE_URL: { value: process.env.MODERATION_DATABASE_URL, required: true },
        MODERATION_LIST_SIGNING_KEY: { value: process.env.MODERATION_LIST_SIGNING_KEY, required: true },
        RATE_LIMIT_SALT: { value: process.env.RATE_LIMIT_SALT, required: true },
        // Notifications: at least one channel. Kept when unset locally.
        NTFY_TOPIC_URL: { value: process.env.NTFY_TOPIC_URL, required: false, onUndefined: 'skip' },
        NTFY_TOKEN: { value: process.env.NTFY_TOKEN, required: false, onUndefined: 'skip' },
        RESEND_API_KEY: { value: process.env.RESEND_API_KEY, required: false, onUndefined: 'skip' },
        MODERATION_ALERT_EMAIL: { value: process.env.MODERATION_ALERT_EMAIL, required: false, onUndefined: 'skip' },
        MODERATION_ALERT_FROM: { value: process.env.MODERATION_ALERT_FROM, required: false, onUndefined: 'skip' },
        MODERATION_ADMIN_URL: { value: process.env.MODERATION_ADMIN_URL, required: false, onUndefined: 'skip' },
        // Incident switch: '1' refuses website reports (503), the app is unaffected.
        WEB_FORM_DISABLED: { value: process.env.WEB_FORM_DISABLED, required: false, onUndefined: 'skip' },
      },
    },
  },
  triggers: {
    // Same minutes as the old pg_cron jobs.
    'moderation-sla-alerts': { type: 'schedule', function: 'moderation', cron: '5 * * * *', functionPath: '/triggers/sla-alerts' },
    'moderation-retention': { type: 'schedule', function: 'moderation', cron: '15 3 * * *', functionPath: '/triggers/retention' },
  },
});
