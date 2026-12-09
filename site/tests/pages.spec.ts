import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { BASE, MAIN_PAGES, ORIGIN, ROOT, SITE_DIR, sitemapPaths, watch } from './helpers.ts';

const paths = sitemapPaths();

test('the sitemap lists the main pages, all 28 games and no hidden pages', () => {
  for (const p of MAIN_PAGES) expect(paths).toContain(p);
  expect(paths.filter((p) => /^games\/[a-z-]+\/$/.test(p))).toHaveLength(28);
  expect(paths.some((p) => p.startsWith('moderation') || p.includes('print') || p.includes('404'))).toBe(false);
});

for (const path of paths) {
  test(`/${path} is a complete page with no errors and no third-party requests`, async ({ page }) => {
    const seen = watch(page);
    const response = await page.goto(BASE + path, { waitUntil: 'networkidle' });
    expect(response?.status()).toBe(200);
    await expect(page.locator('h1')).toHaveCount(1);
    expect((await page.title()).length).toBeGreaterThan(10);
    const description = await page.locator('meta[name="description"]').getAttribute('content');
    expect(description?.length ?? 0).toBeGreaterThan(50);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${ORIGIN}${BASE}${path}`);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /^https:\/\//);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute('content', /default-src 'self'/);
    expect(seen.errors).toEqual([]);
    expect(seen.foreign).toEqual([]);
  });
}

test('key pages work in every browser @cross', async ({ page }) => {
  test.slow();
  for (const path of ['', 'games/', 'games/pong/', 'privacy/', 'es/privacy/', 'report/', 'support/']) {
    const seen = watch(page);
    const response = await page.goto(BASE + path, { waitUntil: 'networkidle' });
    expect(response?.status(), path).toBe(200);
    await expect(page.locator('h1')).toHaveCount(1);
    expect(seen.errors, path).toEqual([]);
    expect(seen.foreign, path).toEqual([]);
  }
});

test('unknown addresses get the 404 page with a 404 status @cross', async ({ page }) => {
  const response = await page.goto(`${BASE}no-such-page/`);
  expect(response?.status()).toBe(404);
  await expect(page.locator('h1')).toHaveText('Nothing at this address.');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
});

test('structured data: SoftwareApplication, FAQPage and BreadcrumbList', async ({ page }) => {
  const types = async (path: string): Promise<string[]> => {
    await page.goto(BASE + path);
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    return blocks.map((b) => (JSON.parse(b) as { '@type': string })['@type']);
  };
  expect(await types('')).toContain('SoftwareApplication');
  expect(await types('faq/')).toContain('FAQPage');
  expect(await types('games/reversi/')).toContain('BreadcrumbList');
});

test('legal pages link English and Spanish versions with hreflang', async ({ page }) => {
  await page.goto(`${BASE}privacy/`);
  await expect(page.locator('link[rel="alternate"][hreflang="es"]')).toHaveAttribute('href', `${ORIGIN}${BASE}es/privacy/`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByRole('link', { name: 'Leer en español' }).click();
  await expect(page).toHaveURL(/\/airlink\/es\/privacy\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute('href', `${ORIGIN}${BASE}privacy/`);
});

test('robots.txt keeps the moderation console out and the sitemap is linked', async ({ request }) => {
  const robots = await (await request.get(`${BASE}robots.txt`)).text();
  expect(robots).toContain('Disallow: /airlink/moderation/');
  expect(robots).toContain(`Sitemap: ${ORIGIN}${BASE}sitemap.xml`);
  const manifest = await (await request.get(`${BASE}manifest.webmanifest`)).json();
  expect(manifest.name).toBe('AirLink');
});

test('the live demo is served under /demo/ with its assets', async ({ page }) => {
  const seen = watch(page);
  const failed: string[] = [];
  page.on('response', (r) => {
    if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
  });
  await page.goto(`${BASE}demo/`, { waitUntil: 'networkidle' });
  expect(failed).toEqual([]);
  expect(seen.foreign).toEqual([]);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${ORIGIN}${BASE}demo/`);
  await page.goto(BASE);
  await expect(page.getByRole('link', { name: 'Try the real protocol in your browser' })).toHaveAttribute('href', `${BASE}demo/`);
});

test('the moderation console is published, noindex, as committed and unlinked', async ({ page, request }) => {
  test.slow();
  const response = await page.goto(`${BASE}moderation/admin/`);
  expect(response?.status()).toBe(200);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  for (const file of ['config.js', 'app.js', 'style.css']) {
    const served = await (await request.get(`${BASE}moderation/admin/${file}`)).text();
    expect(served, file).toBe(readFileSync(join(ROOT, 'moderation/admin', file), 'utf8'));
  }
  for (const path of sitemapPaths()) {
    const html = await (await request.get(BASE + path)).text();
    expect(html.includes('moderation/admin'), path).toBe(false);
  }
});

// ---------------------------------------------------------------- games

/** The catalogue straight from the app's source, not from the built site. */
function catalogue(): { id: string; name: string }[] {
  const out = execFileSync(
    'pnpm',
    ['exec', 'tsx', '-e', "import('./packages/games/src/index.ts').then(m => process.stdout.write(JSON.stringify(m.gameIndex())))"],
    { cwd: ROOT, encoding: 'utf8' },
  );
  return JSON.parse(out);
}

test('/games/index.json is exactly gameIndex(), and the CSV has a row per game', async ({ request }) => {
  const expected = catalogue();
  expect(expected).toHaveLength(28);
  const json = await (await request.get(`${BASE}games/index.json`)).json();
  expect(json).toEqual(expected);
  const csv = await (await request.get(`${BASE}games/index.csv`)).text();
  const lines = csv.trim().split('\n');
  expect(lines[0]).toBe(Object.keys(expected[0] as object).join(','));
  expect(lines).toHaveLength(29);
  // The committed App Review copies are the same bytes.
  expect(readFileSync(join(ROOT, 'docs/app-store/GAME_INDEX.json'), 'utf8')).toBe(readFileSync(join(SITE_DIR, 'dist/games/index.json'), 'utf8'));
  expect(readFileSync(join(ROOT, 'docs/app-store/GAME_INDEX.csv'), 'utf8')).toBe(readFileSync(join(SITE_DIR, 'dist/games/index.csv'), 'utf8'));
});

test('every row of the game index links to its game page, and every page exists', async ({ page, request }) => {
  test.slow();
  const games = catalogue();
  await page.goto(`${BASE}games/`);
  const rows = page.locator('.index-table tbody tr');
  await expect(rows).toHaveCount(28);
  await expect(page.locator('.index-table thead th')).toHaveCount(19);
  for (const game of games) {
    const row = page.locator(`.index-table tr[data-game="${game.id}"]`);
    await expect(row.locator('th a')).toHaveAttribute('href', `${BASE}games/${game.id}/`);
    await expect(row.locator('th a')).toHaveText(game.name);
    const response = await request.get(`${BASE}games/${game.id}/`);
    expect(response.status(), game.id).toBe(200);
    expect(await response.text()).toContain(`<h1>${game.name.replace('&', '&amp;')}</h1>`);
  }
});

test('a game page offers its universal link and the App Store state', async ({ page }) => {
  await page.goto(`${BASE}games/air-hockey/`);
  await expect(page.getByRole('link', { name: 'Open in AirLink' })).toHaveAttribute('href', `${ORIGIN}${BASE}games/air-hockey/`);
  await expect(page.locator('.game-head [data-app-store="coming-soon"]')).toBeVisible();
  await expect(page.locator('.crumbs a[aria-current="page"]')).toHaveText('Air Hockey');
});
