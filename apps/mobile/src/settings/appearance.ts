import { Appearance } from 'react-native';

/**
 * Light, Dark, or whatever the system says. Stored on this phone only; the
 * override goes through `Appearance.setColorScheme`, so every
 * `useColorScheme()` in the app - and the system controls React Native draws -
 * follow it without a theme of their own.
 */
export type AppearanceMode = 'system' | 'light' | 'dark';

export const APPEARANCE_KEY = 'appearance.mode';

interface KeyValue {
  getJson<T>(key: string, fallback: T): T;
  setJson(key: string, value: unknown, now: number): void;
}

export function readAppearance(settings: KeyValue): AppearanceMode {
  const stored = settings.getJson<string>(APPEARANCE_KEY, 'system');
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

export function applyAppearance(mode: AppearanceMode): void {
  // 'unspecified' hands the decision back to the system.
  Appearance.setColorScheme(mode === 'system' ? 'unspecified' : mode);
}

export function setAppearance(settings: KeyValue, mode: AppearanceMode): void {
  settings.setJson(APPEARANCE_KEY, mode, Date.now());
  applyAppearance(mode);
}
