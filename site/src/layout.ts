/** The frame every page shares: head, header, footer. */
import { appStore, isReleased, moderation, REPO, site, siteUrl, SUPPORT_EMAIL } from './content.ts';
import { asset, esc, icon, u } from './html.ts';

export type Lang = 'en' | 'es';

export interface Page {
  /** Output directory relative to dist, '' for the home page; or a file such as '404.html'. */
  readonly path: string;
  readonly lang?: Lang;
  readonly title: string;
  readonly description: string;
  readonly body: string;
  /** Which header link is current. */
  readonly section?: 'games' | 'how' | 'safety' | 'support' | 'faq';
  readonly jsonLd?: readonly object[];
  /** Language alternates: lang -> path. Adds hreflang links and the language switch. */
  readonly alternates?: Partial<Record<Lang, string>>;
  readonly noindex?: boolean;
  readonly inSitemap?: boolean;
  readonly bodyClass?: string;
  /** Extra stylesheet for print-only pages. */
  readonly bare?: boolean;
  readonly ogType?: 'website' | 'article';
}

const T = {
  en: {
    skip: 'Skip to content',
    home: 'AirLink home',
    nav: 'Main',
    games: 'Games',
    how: 'How it works',
    safety: 'Safety',
    support: 'Support',
    faq: 'FAQ',
    source: 'Source code',
    footer: 'Footer',
    product: 'Product',
    help: 'Help',
    safetyHeading: 'Safety and privacy',
    legal: 'Legal',
    catalogue: 'All 28 games',
    demo: 'Try the protocol',
    changelog: 'Changelog',
    settings: 'Settings help',
    contact: 'Contact',
    report: 'Report a problem',
    guidelines: 'Community guidelines',
    choices: 'Privacy choices',
    deletion: 'Data deletion',
    terms: 'Terms of use',
    privacy: 'Privacy policy',
    licences: 'Licences',
    spanish: 'Versión en español',
    made: `AirLink is made by Alejandro Newport Diaz, an independent developer. The source code is MIT-licensed.`,
    soon: 'Coming soon to the App Store',
  },
  es: {
    skip: 'Saltar al contenido',
    home: 'Inicio de AirLink',
    nav: 'Principal',
    games: 'Juegos',
    how: 'Cómo funciona',
    safety: 'Seguridad',
    support: 'Ayuda',
    faq: 'Preguntas',
    source: 'Código fuente',
    footer: 'Pie de página',
    product: 'Producto',
    help: 'Ayuda',
    safetyHeading: 'Seguridad y privacidad',
    legal: 'Legal',
    catalogue: 'Los 28 juegos',
    demo: 'Prueba el protocolo',
    changelog: 'Cambios',
    settings: 'Ayuda de Ajustes',
    contact: 'Contacto',
    report: 'Denunciar un problema',
    guidelines: 'Normas de la comunidad',
    choices: 'Opciones de privacidad',
    deletion: 'Borrado de datos',
    terms: 'Condiciones de uso',
    privacy: 'Política de privacidad',
    licences: 'Licencias',
    spanish: 'English version',
    made: 'AirLink está hecho por Alejandro Newport Diaz, desarrollador independiente. El código fuente tiene licencia MIT.',
    soon: 'Próximamente en el App Store',
  },
} as const;
export const chrome = (lang: Lang) => T[lang];

function csp(): string {
  const connect = ["'self'"];
  if (moderation.url) connect.push(new URL(moderation.url).origin);
  return [
    "default-src 'self'",
    "img-src 'self' data:",
    "media-src 'self'",
    "style-src 'self'",
    "script-src 'self'",
    "font-src 'self'",
    `connect-src ${connect.join(' ')}`,
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "manifest-src 'self'",
  ].join('; ');
}

const OG_IMAGE = () => siteUrl('assets/media/generated/og.jpg');

function head(page: Page, lang: Lang): string {
  const canonical = siteUrl(page.path);
  const alternates = page.alternates
    ? Object.entries(page.alternates)
        .map(([l, p]) => `<link rel="alternate" hreflang="${l}" href="${esc(siteUrl(p))}">`)
        .join('\n') +
      (page.alternates.en !== undefined ? `\n<link rel="alternate" hreflang="x-default" href="${esc(siteUrl(page.alternates.en))}">` : '')
    : '';
  const ld = (page.jsonLd ?? [])
    .map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`)
    .join('\n');
  return `<!doctype html>
<html lang="${lang}" class="no-js">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp()}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<title>${esc(page.title)}</title>
<meta name="description" content="${esc(page.description)}">
${page.noindex ? '<meta name="robots" content="noindex">\n' : ''}<link rel="canonical" href="${esc(canonical)}">
${alternates}
<meta name="color-scheme" content="light dark">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#FBFBFD">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0A0A0D">
<link rel="icon" href="${u('assets/icons/favicon.ico')}" sizes="48x48">
<link rel="icon" href="${u('assets/icons/icon.svg')}" type="image/svg+xml">
<link rel="apple-touch-icon" href="${u('assets/icons/apple-touch-icon.png')}">
<link rel="manifest" href="${u('manifest.webmanifest')}">
${isReleased && appStore.appleId ? `<meta name="apple-itunes-app" content="app-id=${esc(appStore.appleId)}">\n` : ''}<meta property="og:type" content="${page.ogType ?? 'website'}">
<meta property="og:site_name" content="AirLink">
<meta property="og:title" content="${esc(page.title)}">
<meta property="og:description" content="${esc(page.description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:locale" content="${lang === 'es' ? 'es_ES' : 'en_GB'}">
<meta property="og:image" content="${esc(OG_IMAGE())}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="AirLink: chat, play and share with the phone next to you. Two iPhone screens: a six-digit pairing code and a chat with a photo.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(page.title)}">
<meta name="twitter:description" content="${esc(page.description)}">
<meta name="twitter:image" content="${esc(OG_IMAGE())}">
${
  page.bare
    ? `<link rel="stylesheet" href="${asset('print.css')}">`
    : `<link rel="stylesheet" href="${asset('site.css')}">
<noscript><link rel="stylesheet" href="${asset('noscript.css')}"></noscript>
<script type="module" src="${asset('site.js')}"></script>`
}
${ld}
</head>`;
}

function header(page: Page, lang: Lang): string {
  const t = T[lang];
  const item = (key: NonNullable<Page['section']>, href: string, label: string): string =>
    `<li><a href="${href}"${page.section === key ? ' aria-current="page"' : ''}>${label}</a></li>`;
  return `<a class="skip-link" href="#main">${t.skip}</a>
<header class="masthead">
<div class="wrap masthead-bar">
<a class="brand" href="${u()}"><img src="${u('assets/icons/icon.svg')}" width="30" height="30" alt=""><span>AirLink</span><span class="visually-hidden"> (${t.home})</span></a>
<nav class="primary-nav" aria-label="${t.nav}"><ul>
${item('games', u('games/'), t.games)}
${item('how', u('#how'), t.how).replace('<li>', '<li class="nav-wide">')}
${item('safety', u('safety/'), t.safety)}
${item('support', u('support/'), t.support)}
${item('faq', u('faq/'), t.faq)}
</ul></nav>
<a class="masthead-source" href="${REPO}" rel="noopener">${icon('github')}<span>${t.source}</span></a>
</div>
</header>`;
}

/** The truthful App Store state: the official badge once released, plain text until then. */
export function appStoreBlock(lang: Lang = 'en', variant: 'onBrand' | 'onPlain' = 'onPlain'): string {
  const t = T[lang];
  if (isReleased && appStore.appleId) {
    const colour = variant === 'onBrand' ? 'white' : 'black';
    const locale = lang === 'es' ? 'es-es' : 'en-us';
    const label = lang === 'es' ? 'Consíguelo en el App Store' : 'Download on the App Store';
    return `<a class="store-badge store-badge-${colour}" data-app-store="released" href="${esc(`https://apps.apple.com/app/id${appStore.appleId}`)}" rel="noopener"><img src="${u(`assets/badges/app-store-${colour}-${locale}.svg`)}" width="150" height="50" alt="${label}"></a>`;
  }
  const sub = lang === 'es' ? 'AirLink está en revisión de Apple.' : 'AirLink is in App Review.';
  return `<p class="store-soon" data-app-store="coming-soon"><span class="store-soon-title">${t.soon}</span><span class="store-soon-sub">${sub}</span></p>`;
}

function footer(page: Page, lang: Lang): string {
  const t = T[lang];
  const a = (href: string, label: string, extra = ''): string => `<li><a href="${href}"${extra}>${label}</a></li>`;
  const esPath = (p: string): string => u(`es/${p}`);
  return `<footer class="site-footer">
<div class="wrap">
<div class="footer-top">
<div class="footer-brand">
<a class="brand" href="${u()}"><img src="${u('assets/icons/icon.svg')}" width="30" height="30" alt=""><span>AirLink</span><span class="visually-hidden"> (${t.home})</span></a>
<p>${t.made}</p>
${appStoreBlock(lang, 'onPlain')}
</div>
<nav class="footer-nav" aria-label="${t.footer}">
<div><h2>${t.product}</h2><ul>
${a(u('games/'), t.catalogue)}
${a(u('demo/'), t.demo)}
${a(u('changelog/'), t.changelog)}
${a(REPO, t.source, ' rel="noopener"')}
</ul></div>
<div><h2>${t.help}</h2><ul>
${a(u('support/'), t.support)}
${a(u('faq/'), t.faq)}
${a(u('settings/'), t.settings)}
${a(u('contact/'), t.contact)}
${a(`mailto:${SUPPORT_EMAIL}`, lang === 'es' ? 'Escríbenos' : 'Email support')}
</ul></div>
<div><h2>${t.safetyHeading}</h2><ul>
${a(u('safety/'), t.safety)}
${a(u('report/'), t.report)}
${a(lang === 'es' ? esPath('community-guidelines/') : u('community-guidelines/'), t.guidelines)}
${a(u('privacy-choices/'), t.choices)}
${a(u('data-deletion/'), t.deletion)}
</ul></div>
<div><h2>${t.legal}</h2><ul>
${a(lang === 'es' ? esPath('terms/') : u('terms/'), t.terms)}
${a(lang === 'es' ? esPath('privacy/') : u('privacy/'), t.privacy)}
${a(u('licenses/'), t.licences)}
${lang === 'en' ? a(esPath('privacy/'), 'Español: privacidad, condiciones y normas', ' hreflang="es" lang="es"') : a(u('privacy/'), 'English: privacy, terms and guidelines', ' hreflang="en" lang="en"')}
</ul></div>
</nav>
</div>
<p class="footer-legal"><span>© 2026 Alejandro Newport Diaz</span><span>iPhone, iPad and Mac are trademarks of Apple Inc. App Store is a service mark of Apple Inc.</span></p>
</div>
</footer>`;
}

export function render(page: Page): string {
  const lang = page.lang ?? 'en';
  if (page.bare) {
    return `${head(page, lang)}\n<body class="${page.bodyClass ?? ''}">\n<main id="main">\n${page.body}\n</main>\n</body>\n</html>\n`;
  }
  return `${head(page, lang)}
<body${page.bodyClass ? ` class="${page.bodyClass}"` : ''}>
${header(page, lang)}
<main id="main" tabindex="-1">
${page.body}
</main>
${footer(page, lang)}
</body>
</html>
`;
}

/** Breadcrumbs as visible navigation plus the matching BreadcrumbList data. */
export function breadcrumbs(trail: readonly { name: string; path: string }[]): { html: string; ld: object } {
  const html = `<nav class="crumbs" aria-label="Breadcrumb"><ol>${trail
    .map((c, i) =>
      i === trail.length - 1
        ? `<li><a href="${u(c.path)}" aria-current="page">${esc(c.name)}</a></li>`
        : `<li><a href="${u(c.path)}">${esc(c.name)}</a></li>`,
    )
    .join('')}</ol></nav>`;
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: siteUrl(c.path) })),
  };
  return { html, ld };
}

/** Standard top of a reading page. */
export function pageHeader(opts: { title: string; lede?: string; crumbs?: string; meta?: string; aside?: string }): string {
  return `<header class="page-head">
<div class="wrap page-head-inner">
${opts.crumbs ?? ''}
<h1>${opts.title}</h1>
${opts.lede ? `<p class="lede">${opts.lede}</p>` : ''}
${opts.meta ? `<div class="page-meta">${opts.meta}</div>` : ''}
${opts.aside ?? ''}
</div>
</header>`;
}

export { site };
