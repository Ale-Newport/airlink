/**
 * Lists the open-source packages that ship inside the iPhone app: the
 * production dependency tree of @airlink/mobile, with each package's version,
 * licence and repository. Writes packages/config/src/legal/thirdParty.generated.ts,
 * which the website renders at /licenses/.
 *
 *   pnpm licenses:generate            regenerate the file
 *   pnpm licenses:generate --check    fail if the committed file is out of date
 *
 * (Not `pnpm licenses`: that name is pnpm's own built-in command.)
 *
 * Deterministic: sorted by name then version, no dates, so it only changes
 * when the dependencies do.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

interface PnpmLicenseEntry {
  name: string;
  versions: string[];
  paths: string[];
  license: string;
  homepage?: string;
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'packages', 'config', 'src', 'legal', 'thirdParty.generated.ts');

const raw = execFileSync('pnpm', ['licenses', 'list', '--prod', '--json', '--filter', '@airlink/mobile'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
const byLicence = JSON.parse(raw) as Record<string, PnpmLicenseEntry[]>;

/**
 * With node-linker=hoisted the paths pnpm reports do not exist on disk, so
 * find each package.json by walking the real node_modules trees once.
 */
const installed = new Map<string, string>(); // "name@version" -> directory
function scan(dir: string, depth = 0): void {
  if (depth > 6 || !existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const scoped = entry.name.startsWith('@');
    const dirs = scoped
      ? readdirSync(join(dir, entry.name), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(dir, entry.name, e.name))
      : [join(dir, entry.name)];
    for (const pkgDir of dirs) {
      const manifest = join(pkgDir, 'package.json');
      if (existsSync(manifest)) {
        try {
          const { name, version } = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string; version?: string };
          if (name && version && !installed.has(`${name}@${version}`)) installed.set(`${name}@${version}`, pkgDir);
        } catch {
          // not a package
        }
      }
      scan(join(pkgDir, 'node_modules'), depth + 1);
    }
  }
}
scan(join(root, 'node_modules'));
scan(join(root, 'apps', 'mobile', 'node_modules'));

function repositoryUrl(dir: string | undefined, homepage: string | undefined): string {
  let repo: unknown;
  if (dir && existsSync(join(dir, 'package.json'))) {
    try {
      repo = (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { repository?: unknown }).repository;
    } catch {
      repo = undefined;
    }
  }
  let url = typeof repo === 'string' ? repo : typeof repo === 'object' && repo && 'url' in repo ? String((repo as { url: unknown }).url) : '';
  if (url) {
    url = url
      .replace(/^git\+/, '')
      .replace(/^git:\/\//, 'https://')
      .replace(/^ssh:\/\/git@github\.com\//, 'https://github.com/')
      .replace(/^git@github\.com:/, 'https://github.com/')
      .replace(/^github:/, 'https://github.com/')
      .replace(/\.git$/, '')
      .replace(/#.*$/, '');
    if (/^[\w.-]+\/[\w.-]+$/.test(url)) url = `https://github.com/${url}`;
    if (url.startsWith('http://')) url = `https://${url.slice('http://'.length)}`;
    if (url.startsWith('https://')) return url;
  }
  return homepage && /^https?:\/\//.test(homepage) ? homepage.replace(/^http:/, 'https:') : '';
}

function isPlatformBinary(dir: string | undefined): boolean {
  if (!dir || !existsSync(join(dir, 'package.json'))) return false;
  try {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { os?: unknown; cpu?: unknown };
    return pkg.os !== undefined || pkg.cpu !== undefined;
  } catch {
    return false;
  }
}

const rows: { name: string; version: string; license: string; url: string }[] = [];
for (const [licence, entries] of Object.entries(byLicence)) {
  for (const entry of entries) {
    if (entry.name.startsWith('@airlink/')) continue; // our own workspace packages
    entry.versions.forEach((version, i) => {
      const dir = installed.get(`${entry.name}@${version}`) ?? entry.paths[i] ?? entry.paths[0];
      // Platform-specific binaries (a package declaring `os` or `cpu`, such as
      // @sentry/cli-darwin) are tools for the machine running the build, differ
      // between macOS and Linux, and never ship inside the app.
      if (isPlatformBinary(dir)) return;
      rows.push({ name: entry.name, version, license: entry.license || licence, url: repositoryUrl(dir, entry.homepage) });
    });
  }
}
rows.sort((a, b) => (a.name === b.name ? a.version.localeCompare(b.version, 'en', { numeric: true }) : a.name < b.name ? -1 : 1));

const body = rows
  .map((r) => `  { name: ${JSON.stringify(r.name)}, version: ${JSON.stringify(r.version)}, license: ${JSON.stringify(r.license)}, url: ${JSON.stringify(r.url)} },`)
  .join('\n');
const output = `/**
 * GENERATED by scripts/licenses.ts (pnpm licenses:generate). Do not edit by hand.
 *
 * The open-source packages in the production dependency tree of the iPhone
 * app (@airlink/mobile), with the licence each declares. Rendered on the
 * website at /licenses/.
 */
export interface ThirdParty {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  /** Source repository, or the package's homepage when it names no repository. */
  readonly url: string;
}

export const THIRD_PARTY: readonly ThirdParty[] = [
${body}
];
`;

if (process.argv.includes('--check')) {
  const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
  if (current !== output) {
    console.error('licenses: thirdParty.generated.ts is out of date. Run: pnpm licenses:generate');
    process.exit(1);
  }
  console.log(`licenses: up to date (${rows.length} packages)`);
} else {
  writeFileSync(target, output);
  console.log(`licenses: wrote ${rows.length} packages to ${target.slice(root.length + 1)}`);
}
