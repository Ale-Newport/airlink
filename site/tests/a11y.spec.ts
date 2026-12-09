import AxeBuilder from '@axe-core/playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { BASE, MAIN_PAGES, SITE_DIR } from './helpers.ts';

const SHOTS = join(SITE_DIR, 'test-results', 'screenshots');
mkdirSync(SHOTS, { recursive: true });
const name = (path: string): string => (path.replace(/\/$/, '').replace(/\//g, '-') || 'home');

for (const scheme of ['light', 'dark'] as const) {
  for (const path of [...MAIN_PAGES, 'no-such-page/']) {
    if (scheme === 'dark' && !['', 'games/', 'privacy/', 'report/', 'games/chess/'].includes(path)) continue;
    test(`axe: /${path} (${scheme}) has no serious or critical violations`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto(BASE + path, { waitUntil: 'networkidle' });
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
      const blocking = results.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 4).map((n) => n.target.join(' ')).join('\n  ')}`);
      expect(blocking, blocking.join('\n')).toEqual([]);
    });
  }
}

for (const path of [...MAIN_PAGES, 'no-such-page/']) {
  test(`screenshots: /${path} at 390×844 and 1440×900`, async ({ browser }) => {
    test.slow();
    for (const [label, viewport] of [
      ['mobile', { width: 390, height: 844 }],
      ['desktop', { width: 1440, height: 900 }],
    ] as const) {
      const context = await browser.newContext({ viewport, reducedMotion: 'reduce', baseURL: 'http://127.0.0.1:4321' });
      const page = await context.newPage();
      await page.goto(BASE + path, { waitUntil: 'networkidle' });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} scrolls sideways at ${viewport.width}px`).toBeLessThanOrEqual(0);
      await page.screenshot({ path: join(SHOTS, `${name(path)}-${label}.png`), fullPage: true });
      await context.close();
    }
  });
}
