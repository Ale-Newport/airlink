import { communityEn, privacyEn, termsEn } from './en.js';
import { communityEs, privacyEs, termsEs } from './es.js';
import type { LegalDocId, LegalDocument, LegalLanguage } from './types.js';

export type { LegalDocId, LegalDocument, LegalLanguage, LegalSection } from './types.js';

/**
 * The version of the Terms of Use a person accepts. Bump it (to the date the
 * text changed) only when the change matters enough that everybody must accept
 * again before using social features; the app compares the stored acceptance
 * against this value at every launch.
 */
export const TERMS_VERSION = '2026-12-09';

export const LEGAL: Readonly<Record<LegalLanguage, Readonly<Record<LegalDocId, LegalDocument>>>> = {
  en: { terms: termsEn, privacy: privacyEn, community: communityEn },
  es: { terms: termsEs, privacy: privacyEs, community: communityEs },
};

/** Spanish for Spanish-language devices, English for everyone else. */
export function legalLanguageFor(locale: string | null | undefined): LegalLanguage {
  return (locale ?? '').toLowerCase().startsWith('es') ? 'es' : 'en';
}
export { THIRD_PARTY, type ThirdParty } from './thirdParty.generated.js';
