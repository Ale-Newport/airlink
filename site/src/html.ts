/** Small, dependency-free HTML helpers shared by every page. */
import { CLIPS, SCREENS, SCREEN_WIDTHS, type ClipId, type ScreenId } from './media.ts';
import { site } from './content.ts';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value: unknown): string => String(value).replace(/[&<>"']/g, (c) => ESCAPES[c] as string);

/** A site-internal URL under the base path, e.g. u('games/') -> /airlink/games/ */
export const u = (path = ''): string => `${site.basePath}/${path.replace(/^\/+/, '')}`;

/** Asset URLs carry a content hash so a deploy never serves a stale file. */
let assetVersion: Record<string, string> = {};
export const setAssetVersions = (versions: Record<string, string>): void => {
  assetVersion = versions;
};
export const asset = (path: string): string => {
  const v = assetVersion[path];
  return v ? `${u(`assets/${path}`)}?v=${v}` : u(`assets/${path}`);
};

export const slug = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** [text](url) links inside otherwise plain text, escaped. */
export function inline(text: string): string {
  let out = '';
  let last = 0;
  const re = /\[([^\]]+)\]\(([^)\s]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    out += esc(text.slice(last, m.index));
    out += link(m[2] as string, esc(m[1]));
    last = m.index + m[0].length;
  }
  return out + esc(text.slice(last));
}

/** An anchor; site-relative paths get the base path, external ones are marked. */
export function link(href: string, html: string, attrs = ''): string {
  let target = href;
  if (href.startsWith('/') && !href.startsWith(`${site.basePath}/`)) target = u(href);
  const external = /^https?:\/\//.test(target) && !target.startsWith(site.origin + site.basePath);
  return `<a href="${esc(target)}"${external ? ' rel="noopener"' : ''}${attrs ? ` ${attrs}` : ''}>${html}</a>`;
}

/**
 * Simulator screenshots and recordings leave the Dynamic Island out, so the
 * frame draws it over the top of the screen, where the status bar leaves room.
 */
const ISLAND = '<span class="island" aria-hidden="true"></span>';

/** A real screenshot inside a CSS-drawn iPhone. */
export function phoneScreen(id: ScreenId, opts: { sizes?: string; eager?: boolean; className?: string } = {}): string {
  const s = SCREENS[id];
  const set = (ext: string): string =>
    SCREEN_WIDTHS.map((w) => `${asset(`media/generated/screen-${id}-${w}.${ext}`)} ${w}w`).join(', ');
  const sizes = opts.sizes ?? '(min-width: 1024px) 300px, 45vw';
  const loading = opts.eager ? 'eager" fetchpriority="high' : 'lazy';
  return `<div class="device phone${opts.className ? ` ${opts.className}` : ''}">${ISLAND}<picture>
<source type="image/avif" srcset="${set('avif')}" sizes="${sizes}">
<source type="image/webp" srcset="${set('webp')}" sizes="${sizes}">
<img src="${asset(`media/generated/screen-${id}-720.png`)}" width="1320" height="2868" alt="${esc(s.alt)}" loading="${loading}" decoding="async">
</picture></div>`;
}

/**
 * A real screen recording in a device frame. Without JavaScript, or with
 * reduced motion, it is a still poster with native controls; the script turns
 * it into a muted loop that plays only while on screen, with a pause button.
 */
export function deviceClip(id: ClipId, opts: { eager?: boolean; className?: string; label?: string } = {}): string {
  const c = CLIPS[id];
  const descId = `clip-${id}-desc`;
  // H.264 first: phones and Macs decode it in hardware. AV1 is decoded in software
  // and cost about a second of main-thread time on a throttled phone in Lighthouse.
  // The WebM stays as the fallback for browsers that cannot play H.264.
  const sources = [
    `<source src="${asset(`media/clips/${id}.mp4`)}" type="video/mp4">`,
    'webm' in c && c.webm ? `<source src="${asset(`media/clips/${id}.webm`)}" type="video/webm; codecs=av01.0.05M.08">` : '',
  ].join('');
  return `<figure class="device ${c.device === 'iphone' ? 'phone' : 'ipad'}${opts.className ? ` ${opts.className}` : ''}">${c.device === 'iphone' ? ISLAND : ''}
<video data-loop muted loop playsinline controls preload="${opts.eager ? 'metadata' : 'none'}" poster="${asset(`media/generated/poster-${id}.webp`)}" width="${c.width}" height="${c.height}" aria-describedby="${descId}">${sources}</video>
<button type="button" class="clip-toggle" data-clip-toggle hidden><span class="visually-hidden">Pause the ${esc(opts.label ?? 'screen recording')}</span></button>
<p class="visually-hidden" id="${descId}">${esc(c.description)}</p>
</figure>`;
}

export function slotMarkup(slot: { clip: ClipId } | { screen: ScreenId }, opts: { eager?: boolean; className?: string; label?: string; sizes?: string } = {}): string {
  return 'clip' in slot ? deviceClip(slot.clip, opts) : phoneScreen(slot.screen, opts);
}

/** Inline line icons, drawn on the app's 24-unit grid with one stroke weight. */
const ICONS: Record<string, string> = {
  message: '<path d="M4 5.5h16v10H9l-5 4z"/>',
  photo: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="m4 17 5-4.5 4 3.5 3-2.5 4 3.5"/>',
  mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>',
  reply: '<path d="M10 6 4.5 11.5 10 17M5 11.5h8.5a6 6 0 0 1 6 6v1"/>',
  heart: '<path d="M12 19.5s-7-4.3-7-9.4A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.1c0 5.1-7 9.4-7 9.4z"/>',
  file: '<path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4"/>',
  play: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="m10.5 9.2 4.5 2.8-4.5 2.8z"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  shield: '<path d="M12 3.5 5 6.5v5c0 4.4 3 7.6 7 9 4-1.4 7-4.6 7-9v-5z"/>',
  flag: '<path d="M6 21V4.5M6 5h11l-2.2 3.5L17 12H6"/>',
  block: '<circle cx="12" cy="12" r="8"/><path d="m6.5 6.5 11 11"/>',
  filter: '<path d="M4 5.5h16l-6 7.5v5.5l-4 1.5v-7z"/>',
  terms: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 8h7M8.5 11.5h7M8.5 15h4"/>',
  chart: '<path d="M4.5 19.5h15M7.5 16v-5M12 16V7M16.5 16v-8"/>',
  phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.8"/><path d="M10.5 5h3"/>',
  tablet: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.2"/><path d="M11 17h2"/>',
  laptop: '<rect x="5" y="5.5" width="14" height="10" rx="1.5"/><path d="M3 18.5h18"/>',
  text: '<path d="M3.5 19 8.5 5h1l5 14M5.4 14h7.2"/><path d="M15.5 19v-4.5a2.5 2.5 0 0 1 5 0V19M15.5 16.5h5"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m4 7 8 6 8-6"/>',
  github:
    '<path d="M9 19c-4 1.3-4-2-5.5-2.5M15 21v-3.2a2.8 2.8 0 0 0-.8-2.2c2.6-.3 5.3-1.3 5.3-5.8a4.5 4.5 0 0 0-1.2-3.1 4.2 4.2 0 0 0-.1-3.1s-1-.3-3.2 1.2a11 11 0 0 0-5.8 0C7 3.3 6 3.6 6 3.6a4.2 4.2 0 0 0-.1 3.1 4.5 4.5 0 0 0-1.2 3.1c0 4.5 2.7 5.5 5.3 5.8a2.8 2.8 0 0 0-.8 2.2V21"/>',
  bluetooth: '<path d="m7 7.5 10 9-5 4.5v-18l5 4.5-10 9"/>',
  wifi: '<path d="M3.5 9.5a12 12 0 0 1 17 0M6.5 12.8a7.5 7.5 0 0 1 11 0M9.5 16a3.2 3.2 0 0 1 5 0"/><circle cx="12" cy="19" r=".6"/>',
  router: '<rect x="3.5" y="13" width="17" height="6.5" rx="2"/><path d="M7.5 16.3h.01M11 16.3h.01M8 13V9.5M16 13V9.5M5.5 7a9 9 0 0 1 13 0"/>',
  plane: '<path d="M10.5 20.5 12 15.5l6.5 2v-2L12 12V6a1.5 1.5 0 0 0-3 0v6l-6.5 3.5v2l6.5-2 1.5 5-2 1.5h5z" transform="translate(1.5 -1)"/>',
  tunnel: '<path d="M3.5 20.5v-8a8.5 8.5 0 0 1 17 0v8M7.5 20.5v-8a4.5 4.5 0 0 1 9 0v8"/>',
  mountain: '<path d="m2.5 19.5 6.5-11 4 6.5 2.5-3.5 6 8z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8.5-8.5M16 7l2.5 2.5M14 9l2 2"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  arrowUpRight: '<path d="M7.5 16.5 16.5 7.5M9 7.5h7.5V15"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
};
export function icon(name: keyof typeof ICONS | string, className = 'ico'): string {
  const body = ICONS[name];
  if (!body) throw new Error(`icon: unknown "${name}"`);
  return `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
}

export const dateLabel = (iso: string, lang: 'en' | 'es' = 'en'): string =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
