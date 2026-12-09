/**
 * Regenerates the site's optimised images from their real sources.
 *
 *   pnpm site:media
 *
 * Needs ImageMagick 7 (`magick`, with AVIF support) and Playwright's Chromium.
 * Run it by hand after changing a source in site/src/media.ts or the app icon,
 * and commit what it writes; the build and CI never run it, so neither needs
 * image tools. It records a hash of every source in generated/sources.json and
 * the build refuses to run if a source has changed since.
 *
 * Writes:
 *   site/assets/media/generated/  screenshots (AVIF, WebP, PNG) and posters
 *   site/assets/icons/            favicons, touch icon, web-manifest icons
 *   site/assets/media/generated/og.png  the Open Graph / Twitter card image
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { CLIPS, SCREENS, SCREEN_WIDTHS } from './src/media.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const gen = join(here, 'assets', 'media', 'generated');
const icons = join(here, 'assets', 'icons');
mkdirSync(gen, { recursive: true });
mkdirSync(icons, { recursive: true });

const magick = (...args: string[]): void => {
  execFileSync('magick', args, { stdio: 'inherit' });
};
const sha = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');

export function sourceHashes(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of Object.values(SCREENS)) out[s.source] = sha(join(root, s.source));
  for (const c of Object.values(CLIPS)) out[c.poster] = sha(join(root, c.poster));
  out['assets/icon-source.svg'] = sha(join(root, 'assets/icon-source.svg'));
  return out;
}

async function main(): Promise<void> {
  // Screenshots: two widths, three formats. Lanczos keeps the UI text crisp.
  for (const [id, s] of Object.entries(SCREENS)) {
    const src = join(root, s.source);
    for (const w of SCREEN_WIDTHS) {
      const base = join(gen, `screen-${id}-${w}`);
      magick(src, '-filter', 'Lanczos', '-resize', `${w}x`, '-strip', '-quality', '60', `${base}.avif`);
      magick(src, '-filter', 'Lanczos', '-resize', `${w}x`, '-strip', '-quality', '82', `${base}.webp`);
      magick(src, '-filter', 'Lanczos', '-resize', `${w}x`, '-strip', '-define', 'png:compression-level=9', '-colors', '256', `${base}.png`);
    }
    console.log('screen', id);
  }

  // Posters: one WebP and one JPEG at the clip's own size.
  for (const [id, c] of Object.entries(CLIPS)) {
    const src = join(root, c.poster);
    magick(src, '-resize', `${c.width}x${c.height}!`, '-strip', '-quality', '78', join(gen, `poster-${id}.webp`));
    magick(src, '-resize', `${c.width}x${c.height}!`, '-strip', '-quality', '80', join(gen, `poster-${id}.jpg`));
    console.log('poster', id);
  }

  // Icons, rasterised by Chromium so the gradients match the SVG exactly.
  const iconSvg = readFileSync(join(root, 'assets', 'icon-source.svg'), 'utf8');
  // The tab icon gets the iOS-style rounded corners; the touch icon stays full
  // bleed because iOS masks it itself.
  const rounded = iconSvg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace('<defs>', '<defs><clipPath id="r"><rect width="1024" height="1024" rx="230"/></clipPath>')
    .replace(/(<rect width="1024" height="1024" fill="url\(#bg\)"\/>)/, '<g clip-path="url(#r)">$1')
    .replace(/<\/svg>\s*$/, '</g></svg>');
  writeFileSync(join(icons, 'icon.svg'), rounded.replace(/\n\s*\n/g, '\n'));

  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const shoot = async (svg: string, size: number, out: string): Promise<void> => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<!doctype html><html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
    );
    await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  };
  await shoot(iconSvg, 180, join(icons, 'apple-touch-icon.png'));
  await shoot(iconSvg, 512, join(icons, 'icon-512-maskable.png'));
  await shoot(rounded, 192, join(icons, 'icon-192.png'));
  await shoot(rounded, 512, join(icons, 'icon-512.png'));
  await shoot(rounded, 48, join(gen, 'fav-48.png'));
  await shoot(rounded, 32, join(gen, 'fav-32.png'));
  await shoot(rounded, 16, join(gen, 'fav-16.png'));
  magick(join(gen, 'fav-16.png'), join(gen, 'fav-32.png'), join(gen, 'fav-48.png'), join(icons, 'favicon.ico'));
  for (const s of [16, 32, 48]) execFileSync('rm', [join(gen, `fav-${s}.png`)]);

  // Open Graph card: the icon, the name, one line, and two real screens.
  const shot = (id: string): string =>
    `data:image/png;base64,${readFileSync(join(gen, `screen-${id}-720.png`)).toString('base64')}`;
  const svgData = `data:image/svg+xml;base64,${Buffer.from(rounded).toString('base64')}`;
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(`<!doctype html><html><head><style>
    body{margin:0;width:1200px;height:630px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,system-ui,sans-serif;
      background:linear-gradient(155deg,#0B63F0 0%,#0A55D6 48%,#0838A8 100%);color:#fff;position:relative}
    .copy{position:absolute;left:72px;top:96px;width:560px}
    img.i{width:104px;height:104px;border-radius:24px;box-shadow:0 10px 30px rgba(2,10,40,.35)}
    h1{font-size:84px;letter-spacing:-0.04em;margin:28px 0 12px;line-height:1}
    p{font-size:34px;line-height:1.22;margin:0;letter-spacing:-0.01em;max-width:520px}
    .ph{position:absolute;width:260px;border-radius:40px;padding:9px;background:#0a0a0d;box-shadow:0 30px 60px rgba(2,10,40,.45)}
    .ph img{display:block;width:100%;border-radius:32px}
    .a{left:660px;top:120px;transform:rotate(-4deg)}.b{left:900px;top:60px;transform:rotate(3deg)}
  </style></head><body><div class="copy"><img class="i" src="${svgData}"><h1>AirLink</h1>
    <p>Chat, play and share with the phone next to you. No signal needed.</p></div>
    <div class="ph a"><img src="${shot('pairing')}"></div><div class="ph b"><img src="${shot('chat')}"></div></body></html>`);
  await page.screenshot({ path: join(gen, 'og.png') });
  await browser.close();
  magick(join(gen, 'og.png'), '-strip', '-quality', '84', join(gen, 'og.jpg'));
  execFileSync('rm', [join(gen, 'og.png')]);

  writeFileSync(join(gen, 'sources.json'), `${JSON.stringify(sourceHashes(), null, 2)}\n`);
  console.log('media regenerated in', gen);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
