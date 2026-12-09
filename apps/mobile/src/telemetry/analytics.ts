/**
 * Product analytics (PostHog), opt-in and minimal.
 *
 * Explicit events only: no autocapture of touches or screens, no session
 * replay, no feature flags, no surveys, no geo-IP. Every property passes an
 * allow-list, so a name, a message, an AirLink ID or a Bluetooth identifier
 * cannot reach PostHog even by mistake - the list below is the whole of what
 * can be sent, and `analytics.test.ts` pins it.
 *
 * With no API key configured, or without the person's consent, every call is a
 * no-op, and nothing here is ever on the path of chat, games or transfers.
 */
import PostHog from 'posthog-react-native';
import { Platform } from 'react-native';
import { isConfigured, services } from '@airlink/config';
import { APP_BUILD, APP_VERSION } from '../appInfo.js';
import { ANALYTICS_CONSENT_KEY, readConsent, writeConsent, type KeyValueStore } from './consent.js';

export type AnalyticsEvent =
  | 'app_opened'
  | 'onboarding_started'
  | 'onboarding_completed'
  | 'terms_accepted'
  | 'discovery_started'
  | 'peer_discovered'
  | 'connection_attempted'
  | 'connection_succeeded'
  | 'connection_failed'
  | 'connection_lost'
  | 'connection_restored'
  | 'game_opened'
  | 'game_started'
  | 'game_completed'
  | 'game_abandoned'
  | 'multiplayer_session_started'
  | 'multiplayer_session_completed'
  | 'feature_used'
  | 'report_submitted'
  | 'user_blocked'
  | 'recoverable_error';

/** Every property key that may be sent, and nothing else. */
const ALLOWED_KEYS = new Set([
  'game_id',
  'game_mode',
  'outcome',
  'duration_ms',
  'time_to_start_ms',
  'transport',
  'reason',
  'feature',
  'category',
  'content_kind',
  'step',
  'terms_version',
  'is_friend',
  'attempt',
  'area',
]);

/** Short machine values only: a property can never carry free text. */
const SAFE_VALUE = /^[a-z0-9_.:-]{1,48}$/i;

export type AnalyticsProps = Record<string, string | number | boolean>;

export function sanitiseProps(props: AnalyticsProps): AnalyticsProps {
  const out: AnalyticsProps = {};
  for (const [key, value] of Object.entries(props)) {
    if (!ALLOWED_KEYS.has(key)) continue;
    if (typeof value === 'number') {
      if (Number.isFinite(value)) out[key] = Math.round(value);
      continue;
    }
    if (typeof value === 'boolean') {
      out[key] = value;
      continue;
    }
    if (SAFE_VALUE.test(value)) out[key] = value;
  }
  return out;
}

let posthog: PostHog | null = null;
let store: KeyValueStore | null = null;

function storageFor(kv: KeyValueStore) {
  return {
    getItem: (key: string) => kv.get(`posthog.${key}`),
    setItem: (key: string, value: string) => kv.set(`posthog.${key}`, value, Date.now()),
  };
}

function start(kv: KeyValueStore): void {
  if (posthog || !isConfigured(services.posthog.apiKey)) return;
  posthog = new PostHog(services.posthog.apiKey, {
    host: services.posthog.host,
    persistence: 'file',
    customStorage: storageFor(kv),
    captureAppLifecycleEvents: false,
    enableSessionReplay: false,
    preloadFeatureFlags: false,
    disableGeoip: true,
    flushAt: 20,
    flushInterval: 30_000,
    customAppProperties: (defaults) => ({
      ...defaults,
      $app_version: APP_VERSION,
      $app_build: APP_BUILD,
      // The device's own name ("Ada's iPhone") is personal; the model is not.
      $device_name: null,
    }),
  });
  posthog.register({ platform: Platform.OS });
}

/** Read the stored consent and start or stay off accordingly. */
export function initAnalytics(kv: KeyValueStore): void {
  store = kv;
  if (readConsent(kv, ANALYTICS_CONSENT_KEY)) start(kv);
}

export function analyticsEnabled(): boolean {
  return store ? readConsent(store, ANALYTICS_CONSENT_KEY) : false;
}

/** Switch analytics on or off. Off resets the random install id. */
export function setAnalyticsEnabled(on: boolean): void {
  if (!store) return;
  writeConsent(store, ANALYTICS_CONSENT_KEY, on);
  if (on) {
    start(store);
    posthog?.optIn();
    return;
  }
  if (posthog) {
    posthog.optOut();
    posthog.reset();
    void posthog.shutdown().catch(() => undefined);
  }
  posthog = null;
}

export function track(event: AnalyticsEvent, props: AnalyticsProps = {}): void {
  if (!posthog) return;
  try {
    posthog.capture(event, sanitiseProps(props));
  } catch {
    // Analytics must never be the reason anything else fails.
  }
}

/** True when an API key is compiled in, so the Settings switch can say so. */
export function analyticsAvailable(): boolean {
  return isConfigured(services.posthog.apiKey);
}

const featuresThisRun = new Set<string>();

/** "This feature was used", once per launch: usage, not activity volume. */
export function trackFeature(feature: string): void {
  if (featuresThisRun.has(feature)) return;
  featuresThisRun.add(feature);
  track('feature_used', { feature });
}
