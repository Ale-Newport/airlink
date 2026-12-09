/**
 * The person's choices about optional data, stored on the device.
 *
 * Both default to OFF. Nothing optional leaves the phone until the person
 * switches it on, in onboarding or in Settings → Privacy, and switching it off
 * stops it at once.
 */
export const ANALYTICS_CONSENT_KEY = 'privacy.analytics';
export const DIAGNOSTICS_CONSENT_KEY = 'privacy.crashReports';

export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string, now: number): void;
}

export function readConsent(store: KeyValueStore, key: string): boolean {
  try {
    return store.get(key) === 'true';
  } catch {
    return false;
  }
}

export function writeConsent(store: KeyValueStore, key: string, on: boolean): void {
  store.set(key, on ? 'true' : 'false', Date.now());
}
