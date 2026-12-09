/**
 * Link checker for the built site (site/dist).
 *
 *   pnpm site:links              every internal link and #anchor must resolve (fails the build)
 *   pnpm site:links --external   also requests each external URL once (reported, never fails)
 *
 * Internal means under /airlink/ (or relative). /airlink/demo/ and /airlink/moderation/admin/ are
 * copied apps: links into them are checked, links inside them are not.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = join(dirname(fileURLToPath(import.meta.url)), 'dist');
const BASE = '/airlink/';
const SKIP = ['demo', 'moderation'];

if (!existsSync(DIST)) {
  console.error('site/dist does not exist: run pnpm site:build first.');
  process.exit(1);
}

function htmlFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (dir === DIST && SKIP.includes(name)) continue;
      out.push(...htmlFiles(full));
    } else if (name.endsWith('.html')) out.push(full);
  }
  return out;
}

/** /airlink/x/ → dist/x/index.html (or the file itself). */
function fileFor(pathname: string): string | null {
  const rel = decodeURIComponent(pathname.slice(BASE.length));
  const candidates = rel === '' || rel.endsWith('/') ? [join(DIST, rel, 'index.html')] : [join(DIST, rel), join(DIST, rel, 'index.html')];
  return candidates.find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
}

const idCache = new Map<string, Set<string>>();
function idsIn(file: string): Set<string> {
  let ids = idCache.get(file);
  if (!ids) {
    const html = readFileSync(file, 'utf8');
    ids = new Set([...html.matchAll(/\s(?:id|name)="([^"]+)"/g)].map((m) => m[1] as string));
    idCache.set(file, ids);
  }
  return ids;
}

const errors: string[] = [];
const external = new Map<string, string>(); // url → first page that links it
let checked = 0;

for (const file of htmlFiles(DIST)) {
  const html = readFileSync(file, 'utf8');
  const page = '/' + relative(DIST, file).replace(/index\.html$/, '');
  const pageUrl = new URL(`https://site.test${BASE}${relative(DIST, file).replace(/index\.html$/, '')}`);
  for (const m of html.matchAll(/\s(href|src|srcset|poster)="([^"]+)"/g)) {
    const attr = m[1] as string;
    const values = attr === 'srcset' ? (m[2] as string).split(',').map((s) => s.trim().split(/\s+/)[0] as string) : [m[2] as string];
    for (const raw of values) {
      const value = raw.replace(/&amp;/g, '&');
      if (/^(mailto|tel|data|javascript):/.test(value)) continue;
      const url = new URL(value, pageUrl);
      if (url.host !== 'site.test') {
        if (url.host === 'ale-newport.github.io' && url.pathname.startsWith(BASE)) {
          // canonical/og/universal links: must exist in this build
          if (!fileFor(url.pathname)) errors.push(`${page}: ${value} (absolute link to a page this build does not have)`);
        } else if (!external.has(url.href)) external.set(url.href, page);
        continue;
      }
      checked++;
      if (!url.pathname.startsWith(BASE)) {
        errors.push(`${page}: ${value} (outside ${BASE})`);
        continue;
      }
      const target = fileFor(url.pathname);
      if (!target) {
        errors.push(`${page}: ${value} (no such file)`);
        continue;
      }
      if (url.hash && url.hash !== '#' && target.endsWith('.html')) {
        const id = decodeURIComponent(url.hash.slice(1));
        if (!idsIn(target).has(id)) errors.push(`${page}: ${value} (no element with id "${id}")`);
      }
    }
  }
}

console.log(`links: ${checked} internal links and anchors checked, ${external.size} distinct external URLs`);
if (errors.length) {
  console.error(errors.map((e) => `  broken: ${e}`).join('\n'));
  process.exitCode = 1;
}

if (process.argv.includes('--external')) {
  const bad: string[] = [];
  await Promise.all(
    [...external].map(async ([url, page]) => {
      try {
        let res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(15_000) });
        if (res.status === 405 || res.status === 403) res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15_000) });
        if (res.status >= 400) bad.push(`${res.status} ${url} (from ${page})`);
      } catch (err) {
        bad.push(`${(err as Error).name} ${url} (from ${page})`);
      }
    }),
  );
  console.log(`external: ${external.size - bad.length} of ${external.size} answered`);
  if (bad.length) console.warn(bad.map((b) => `  warning: ${b}`).join('\n'));
}
