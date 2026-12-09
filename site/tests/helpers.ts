import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';

export const SITE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT = join(SITE_DIR, '..');
export const BASE = '/airlink/';
export const ORIGIN = 'https://ale-newport.github.io';

/** Every indexable page, as the sitemap lists it (paths under /airlink/). */
export function sitemapPaths(): string[] {
  const xml = readFileSync(join(SITE_DIR, 'dist', 'sitemap.xml'), 'utf8');
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => (m[1] as string).replace(`${ORIGIN}${BASE}`, ''));
}

/** The pages a person reads first; screenshotted and axe-checked. */
export const MAIN_PAGES = [
  '',
  'games/',
  'games/chess/',
  'privacy/',
  'terms/',
  'community-guidelines/',
  'es/privacy/',
  'es/terms/',
  'es/community-guidelines/',
  'safety/',
  'report/',
  'support/',
  'contact/',
  'faq/',
  'privacy-choices/',
  'data-deletion/',
  'settings/',
  'licenses/',
  'changelog/',
];

export const REFERENCE = /^AL-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

/** Collect console errors, page errors and any request that leaves the site's own origin. */
export function watch(page: Page): { errors: string[]; foreign: string[] } {
  const errors: string[] = [];
  const foreign: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (!['http:', 'https:'].includes(url.protocol)) return;
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') foreign.push(req.url());
  });
  return { errors, foreign };
}
