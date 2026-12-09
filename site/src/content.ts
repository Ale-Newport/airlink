/**
 * Where every fact on the site comes from. Pages never hold their own copy of
 * a game, a legal text or a service setting; they read it from here, and this
 * reads it from the same modules the app is built from.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gameIndex, type GameIndexEntry } from '../../packages/games/src/index.ts';
import * as config from '../../packages/config/src/services.ts';
import type { LegalDocId, LegalDocument, LegalLanguage } from '../../packages/config/src/legal/types.ts';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export type { GameIndexEntry, LegalDocId, LegalDocument, LegalLanguage };

export interface ThirdParty {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly url: string;
}

/**
 * Test-only overrides, so the Playwright suite can build the site as it will
 * look once the App Store listing and the moderation backend exist without
 * touching the real config. Never set in CI's deploy job.
 */
interface Overrides {
  moderationUrl?: string;
  moderationAnonKey?: string;
  appleId?: string;
  released?: boolean;
}
const overrides: Overrides = process.env.AIRLINK_SITE_OVERRIDES ? JSON.parse(process.env.AIRLINK_SITE_OVERRIDES) : {};
if (process.env.AIRLINK_SITE_OVERRIDES) console.warn('site: building with test overrides', overrides);

export const site = config.site;
export const siteUrl = config.siteUrl;

export const moderation = {
  url: (overrides.moderationUrl ?? config.services.moderation.url).replace(/\/+$/, ''),
  anonKey: overrides.moderationAnonKey ?? config.services.moderation.anonKey,
};

export const appStore = {
  appleId: overrides.appleId ?? config.appStore.appleId,
  released: overrides.released ?? config.appStore.released,
};
/** The download badge shows only when both are true; otherwise "Coming soon". */
export const isReleased = Boolean(appStore.released && appStore.appleId);
export const appStoreLink = appStore.appleId ? `https://apps.apple.com/app/id${appStore.appleId}` : null;

export const SUPPORT_EMAIL = 'airlinkapp.support@gmail.com';
export const DEVELOPER = 'Alejandro Newport Diaz';
export const REPO = 'https://github.com/Ale-Newport/airlink';

export const games: readonly GameIndexEntry[] = gameIndex();

// The catalogue keeps its own copy of the site address (the games package
// cannot import config); make sure the two still agree.
for (const g of games) {
  if (g.url !== siteUrl(`games/${g.id}/`)) {
    throw new Error(`site: game "${g.id}" says its page is ${g.url}, but the site would put it at ${siteUrl(`games/${g.id}/`)}`);
  }
}

/**
 * The legal texts. While the module is being written they may not exist yet;
 * the build then renders what there is and says so, unless --strict.
 */
export type LegalSet = Partial<Record<LegalLanguage, Partial<Record<LegalDocId, LegalDocument>>>>;
export async function loadLegal(strict: boolean): Promise<LegalSet> {
  try {
    const mod = (await import('../../packages/config/src/legal/index.ts')) as { LEGAL?: LegalSet };
    if (!mod.LEGAL) throw new Error('packages/config/src/legal/index.ts does not export LEGAL');
    return mod.LEGAL;
  } catch (error) {
    if (strict) throw error;
    console.warn(`site: legal texts not available yet (${(error as Error).message.split('\n')[0]}); legal pages will say so`);
    return {};
  }
}

export async function loadThirdParty(): Promise<readonly ThirdParty[]> {
  try {
    const mod = (await import('../../packages/config/src/legal/thirdParty.generated.ts')) as { THIRD_PARTY: readonly ThirdParty[] };
    return mod.THIRD_PARTY;
  } catch {
    console.warn('site: thirdParty.generated.ts missing; run pnpm licenses:generate');
    return [];
  }
}

export const readRepoFile = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
