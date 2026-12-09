/**
 * Crash and error reports (Sentry), opt-in and scrubbed.
 *
 * Off until the person switches it on. When on: crashes, app hangs and the
 * errors AirLink reports itself, tagged by where they happened. Never: screen
 * shots, the view hierarchy, session replay, network bodies, console logs,
 * user identity, or route parameters (which carry names). Every event passes
 * `scrubEvent`, which also blanks anything that looks like an AirLink ID or an
 * email address in messages and exception text.
 */
import * as Sentry from '@sentry/react-native';
import { Settings } from 'react-native';
import { isConfigured, services } from '@airlink/config';
import { APP_BUILD, APP_VERSION } from '../appInfo.js';
import { track } from './analytics.js';
import { DIAGNOSTICS_CONSENT_KEY, readConsent, writeConsent, type KeyValueStore } from './consent.js';

let store: KeyValueStore | null = null;
let running = false;

const PEER_ID = /\b[0-9A-HJKMNP-TV-Z]{16}\b/g;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g;
const REPORT_REF = /\bAL-[0-9A-Z]{4}-[0-9A-Z]{4}\b/g;

export function scrubText(text: string): string {
  return text.replace(EMAIL, '[email]').replace(PEER_ID, '[id]').replace(REPORT_REF, '[ref]');
}

type SentryEvent = Parameters<NonNullable<Sentry.ReactNativeOptions['beforeSend']>>[0];

export function scrubEvent<T extends SentryEvent>(event: T): T {
  delete event.user;
  delete event.request;
  delete event.server_name;
  if (event.message) event.message = scrubText(event.message);
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = scrubText(exception.value);
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs
      .filter((crumb) => crumb.category === 'airlink' || crumb.category === 'navigation')
      .map((crumb) => ({
        ...crumb,
        message: crumb.message ? scrubText(crumb.message) : crumb.message,
        data: undefined,
      }));
  }
  return event;
}

/** Debug, TestFlight or App Store, so reports from each stay apart. */
function environment(): string {
  if (__DEV__) return 'development';
  const channel = Settings.get('AirLinkDistribution') as string | undefined;
  return channel === 'testflight' ? 'testflight' : 'production';
}

function start(): void {
  if (running || !isConfigured(services.sentry.dsn)) return;
  Sentry.init({
    dsn: services.sentry.dsn,
    environment: environment(),
    release: `com.alejandronewport.airlink@${APP_VERSION}+${APP_BUILD}`,
    dist: APP_BUILD,
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableCaptureFailedRequests: false,
    enableAppHangTracking: true,
    enableAutoPerformanceTracing: false,
    enableUserInteractionTracing: false,
    tracesSampleRate: 0,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    maxBreadcrumbs: 30,
    beforeBreadcrumb: (crumb) => (crumb.category === 'airlink' || crumb.category === 'navigation' ? { ...crumb, data: undefined } : null),
    beforeSend: (event) => scrubEvent(event),
  });
  running = true;
}

export function initDiagnostics(kv: KeyValueStore): void {
  store = kv;
  if (readConsent(kv, DIAGNOSTICS_CONSENT_KEY)) start();
}

export function diagnosticsEnabled(): boolean {
  return store ? readConsent(store, DIAGNOSTICS_CONSENT_KEY) : false;
}

export function diagnosticsAvailable(): boolean {
  return isConfigured(services.sentry.dsn);
}

export function setDiagnosticsEnabled(on: boolean): void {
  if (!store) return;
  writeConsent(store, DIAGNOSTICS_CONSENT_KEY, on);
  if (on) {
    start();
    return;
  }
  if (running) void Sentry.close().catch(() => undefined);
  running = false;
}

/** Report a handled error, tagged with where it happened. Never throws. */
export function reportError(error: unknown, where: string): void {
  // The analytics side counts it (by area only) if analytics is on.
  track('recoverable_error', { area: where.split('.')[0] ?? where });
  if (!running) return;
  try {
    Sentry.captureException(error instanceof Error ? error : new Error(String(error)), { tags: { where } });
  } catch {
    // Never let reporting a problem become one.
  }
}

/** A breadcrumb with no content in it: what happened, not to whom. */
export function breadcrumb(message: string): void {
  if (!running) return;
  Sentry.addBreadcrumb({ category: 'airlink', message, level: 'info' });
}

/**
 * The controlled check that reports arrive: a single message event, no crash.
 * Offered only in Developer Mode, and only while crash reports are switched on.
 */
export function sendDiagnosticsTestEvent(): boolean {
  if (!running) return false;
  Sentry.captureMessage('AirLink diagnostics test event', 'info');
  return true;
}
