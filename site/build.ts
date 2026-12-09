/**
 * Builds the official website into site/dist/ (served at /airlink/ on GitHub Pages).
 *
 *   pnpm site:build                 build the site
 *   pnpm site:build --check         also fail if docs/app-store/GAME_INDEX.json|csv are stale
 *   pnpm site:build --strict        fail if any content source is missing (CI)
 *   pnpm games:index                rebuild, then write docs/app-store/GAME_INDEX.{json,csv,pdf}
 *   pnpm games:index --check        only compare the committed JSON/CSV with the catalogue
 *
 * No framework: pages are TypeScript functions returning HTML (site/src/pages),
 * one stylesheet, one small script. Content comes from the app's own modules,
 * see site/src/content.ts and docs/WEBSITE.md.
 */
import { build as esbuild, transform } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { games, loadLegal, loadThirdParty, ROOT, site, siteUrl } from './src/content.ts';
import { setAssetVersions } from './src/html.ts';
import { render, type Page } from './src/layout.ts';
import { CLIPS, SCREENS } from './src/media.ts';
import { cataloguePage, gamePage, indexCsv, indexJson, printPage } from './src/pages/games.ts';
import { homePage } from './src/pages/home.ts';
import {
  changelogPage,
  contactPage,
  dataDeletionPage,
  faqPage,
  licensesPage,
  notFoundPage,
  privacyChoicesPage,
  reportPage,
  safetyPage,
  settingsPage,
  supportPage,
} from './src/pages/info.ts';
import { legalPages } from './src/pages/legal.ts';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name: string): boolean => args.includes(name);
const outArg = args.indexOf('--out');
const OUT = outArg >= 0 ? join(process.cwd(), args[outArg + 1] as string) : join(here, 'dist');
const STRICT = flag('--strict') || process.env.CI === 'true';
const INDEX_DIR = join(ROOT, 'docs', 'app-store');

const sha = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
const short = (data: string | Buffer): string => sha(data).slice(0, 10);

function fail(message: string): never {
  console.error(`site: ${message}`);
  process.exit(1);
}

/** The committed index must be exactly what the catalogue generates. */
function checkIndex(): boolean {
  const pairs: [string, string][] = [
    ['GAME_INDEX.json', indexJson()],
    ['GAME_INDEX.csv', indexCsv()],
  ];
  let ok = true;
  for (const [file, expected] of pairs) {
    const path = join(INDEX_DIR, file);
    if (!existsSync(path)) {
      console.error(`site: docs/app-store/${file} is missing. Run: pnpm games:index`);
      ok = false;
    } else if (readFileSync(path, 'utf8') !== expected) {
      console.error(`site: docs/app-store/${file} is out of date with the game catalogue. Run: pnpm games:index`);
      ok = false;
    }
  }
  if (ok) console.log('site: docs/app-store game index matches the catalogue');
  return ok;
}

// `pnpm games:index --check` compares without writing anything.
if (flag('--index-check-only') || (flag('--write-index') && flag('--check'))) process.exit(checkIndex() ? 0 : 1);

/** Optimised media must have been regenerated after any source changed. */
function checkMedia(): void {
  const recorded = JSON.parse(readFileSync(join(here, 'assets/media/generated/sources.json'), 'utf8')) as Record<string, string>;
  const sources = [
    ...Object.values(SCREENS).map((s) => s.source),
    ...Object.values(CLIPS).map((c) => c.poster),
    'assets/icon-source.svg',
  ];
  for (const source of sources) {
    const current = sha(readFileSync(join(ROOT, source)));
    if (recorded[source] !== current) fail(`${source} changed since its optimised copies were made. Run: pnpm site:media`);
  }
}

async function bundleAssets(): Promise<Record<string, string>> {
  const assets = join(OUT, 'assets');
  mkdirSync(assets, { recursive: true });
  const js = await esbuild({
    entryPoints: [join(here, 'src', 'client.ts')],
    bundle: true,
    format: 'esm',
    target: ['es2020', 'safari15'],
    minify: true,
    write: false,
    logLevel: 'warning',
  });
  const jsText = js.outputFiles[0]?.text ?? '';
  writeFileSync(join(assets, 'site.js'), jsText);
  const versions: Record<string, string> = { 'site.js': short(jsText) };
  for (const name of ['styles.css', 'noscript.css', 'print.css']) {
    const css = await transform(readFileSync(join(here, 'src', name), 'utf8'), { loader: 'css', minify: true, target: ['safari15', 'chrome100', 'firefox100'] });
    const outName = name === 'styles.css' ? 'site.css' : name;
    writeFileSync(join(assets, outName), css.code);
    versions[outName] = short(css.code);
  }
  return versions;
}

function copyStatic(): void {
  const assets = join(OUT, 'assets');
  cpSync(join(here, 'assets', 'icons'), join(assets, 'icons'), { recursive: true });
  cpSync(join(here, 'assets', 'badges'), join(assets, 'badges'), { recursive: true });
  cpSync(join(here, 'assets', 'media', 'generated'), join(assets, 'media', 'generated'), {
    recursive: true,
    filter: (src) => !src.endsWith('sources.json'),
  });
  mkdirSync(join(assets, 'media', 'clips'), { recursive: true });
  for (const [id, clip] of Object.entries(CLIPS)) {
    cpSync(join(ROOT, clip.mp4), join(assets, 'media', 'clips', `${id}.mp4`));
    if ('webm' in clip && clip.webm) cpSync(join(ROOT, clip.webm), join(assets, 'media', 'clips', `${id}.webm`));
  }
}

/** The live demo (pnpm demo:build) moves under /demo/. Its own paths are relative. */
function copyDemo(): void {
  const demo = join(ROOT, 'demo', 'dist');
  if (!existsSync(join(demo, 'index.html'))) {
    if (STRICT) fail('demo/dist is missing. Run: pnpm demo:build');
    console.warn('site: demo/dist is missing (run pnpm demo:build); /demo/ will not be in this build');
    return;
  }
  const target = join(OUT, 'demo');
  cpSync(demo, target, { recursive: true });
  // Its canonical and share URLs still name the site root; point them at /demo/.
  const indexPath = join(target, 'index.html');
  const html = readFileSync(indexPath, 'utf8')
    .replaceAll(`content="${siteUrl()}"`, `content="${siteUrl('demo/')}"`)
    .replaceAll(`href="${siteUrl()}"`, `href="${siteUrl('demo/')}"`)
    .replaceAll(`${siteUrl()}media/`, `${siteUrl('demo/')}media/`);
  writeFileSync(indexPath, html);
}

/**
 * The moderation console, served at /airlink/moderation/admin/. Copied as committed,
 * config.js included (its public URL and anon key are the owner's to fill in).
 * noindex, never in the sitemap, never linked from a public page.
 */
function copyAdmin(): void {
  const admin = join(ROOT, 'moderation', 'admin');
  if (!existsSync(admin)) {
    console.log('site: moderation/admin not present; /moderation/admin/ skipped');
    return;
  }
  const target = join(OUT, 'moderation', 'admin');
  cpSync(admin, target, { recursive: true });
  const indexPath = join(target, 'index.html');
  if (existsSync(indexPath)) {
    const html = readFileSync(indexPath, 'utf8');
    if (!/name=["']robots["']/.test(html)) {
      writeFileSync(indexPath, html.replace(/<head([^>]*)>/i, '<head$1>\n<meta name="robots" content="noindex, nofollow">'));
    }
  }
}

function writePage(page: Page): void {
  const file = page.path.endsWith('.html') ? join(OUT, page.path) : join(OUT, page.path, 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, render(page));
}

function sitemap(pages: readonly Page[]): string {
  const urls = pages
    .filter((p) => p.inSitemap)
    .map((p) => {
      const alts = p.alternates
        ? Object.entries(p.alternates)
            .map(([l, path]) => `\n    <xhtml:link rel="alternate" hreflang="${l}" href="${siteUrl(path)}"/>`)
            .join('')
        : '';
      return `  <url>\n    <loc>${siteUrl(p.path)}</loc>${alts}\n  </url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>\n`;
}

async function writeIndexPdf(): Promise<void> {
  const { chromium } = await import('@playwright/test');
  const { startServer } = (await import('./serve.mjs')) as {
    startServer: (o: { root: string; port: number }) => Promise<{ close: () => void; address: () => { port: number } }>;
  };
  const server = await startServer({ root: OUT, port: 0 });
  const { port } = server.address();
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}${site.basePath}/games/print/`, { waitUntil: 'networkidle' });
  await page.pdf({
    path: join(INDEX_DIR, 'GAME_INDEX.pdf'),
    format: 'A4',
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate:
      '<div style="font-size:8px;width:100%;text-align:center;color:#666">AirLink game index · page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
    margin: { top: '16mm', bottom: '18mm', left: '14mm', right: '14mm' },
  });
  await browser.close();
  server.close();
  cpSync(join(INDEX_DIR, 'GAME_INDEX.pdf'), join(OUT, 'games', 'index.pdf'));
  console.log('site: wrote docs/app-store/GAME_INDEX.pdf');
}

async function main(): Promise<void> {
  const started = Date.now();
  checkMedia();
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  setAssetVersions(await bundleAssets());
  copyStatic();

  const legal = await loadLegal(STRICT);
  const { pages: legalList, missing } = legalPages(legal);
  if (missing.length) {
    const message = `legal texts missing: ${missing.join(', ')}`;
    if (STRICT) fail(message);
    console.warn(`site: ${message}; those pages are not built`);
  }
  const thirdParty = await loadThirdParty();
  if (STRICT && thirdParty.length === 0) fail('no third-party licence list. Run: pnpm licenses:generate');

  const pdfPath = join(INDEX_DIR, 'GAME_INDEX.pdf');
  const hasPdf = existsSync(pdfPath) || flag('--write-index');
  const pages: Page[] = [
    homePage(),
    cataloguePage(hasPdf),
    ...games.map(gamePage),
    printPage(),
    ...legalList,
    safetyPage(),
    reportPage(),
    supportPage(),
    contactPage(),
    faqPage(),
    privacyChoicesPage(),
    dataDeletionPage(),
    settingsPage(),
    licensesPage(thirdParty),
    changelogPage(),
    notFoundPage(),
  ];
  for (const page of pages) writePage(page);

  mkdirSync(join(OUT, 'games'), { recursive: true });
  writeFileSync(join(OUT, 'games', 'index.json'), indexJson());
  writeFileSync(join(OUT, 'games', 'index.csv'), indexCsv());
  if (existsSync(pdfPath)) cpSync(pdfPath, join(OUT, 'games', 'index.pdf'));

  writeFileSync(join(OUT, 'sitemap.xml'), sitemap(pages));
  // On a GitHub project site crawlers read the domain's robots.txt, not this
  // one; it takes effect with a custom domain. See docs/WEBSITE.md.
  writeFileSync(
    join(OUT, 'robots.txt'),
    `User-agent: *\nDisallow: ${site.basePath}/moderation/\nDisallow: ${site.basePath}/games/print/\n\nSitemap: ${siteUrl('sitemap.xml')}\n`,
  );
  writeFileSync(
    join(OUT, 'manifest.webmanifest'),
    `${JSON.stringify(
      {
        name: 'AirLink',
        short_name: 'AirLink',
        description: 'Chat and play with the phone next to you. No signal needed.',
        start_url: `${site.basePath}/`,
        scope: `${site.basePath}/`,
        display: 'browser',
        background_color: '#FBFBFD',
        theme_color: '#0A6CFF',
        icons: [
          { src: `${site.basePath}/assets/icons/icon-192.png`, sizes: '192x192', type: 'image/png' },
          { src: `${site.basePath}/assets/icons/icon-512.png`, sizes: '512x512', type: 'image/png' },
          { src: `${site.basePath}/assets/icons/icon-512-maskable.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      null,
      2,
    )}\n`,
  );
  // GitHub Pages must not run Jekyll over the output.
  writeFileSync(join(OUT, '.nojekyll'), '');

  copyDemo();
  copyAdmin();

  console.log(`site: ${pages.length} pages in ${OUT} (${Date.now() - started} ms)`);

  if (flag('--write-index')) {
    mkdirSync(INDEX_DIR, { recursive: true });
    writeFileSync(join(INDEX_DIR, 'GAME_INDEX.json'), indexJson());
    writeFileSync(join(INDEX_DIR, 'GAME_INDEX.csv'), indexCsv());
    console.log('site: wrote docs/app-store/GAME_INDEX.json and GAME_INDEX.csv');
    if (!flag('--no-pdf')) await writeIndexPdf();
  }
  if (flag('--check') && !checkIndex()) process.exit(1);
}

await main();
