import { games, type GameIndexEntry } from '../content.ts';
import { gameArtSvg } from '../gameArt.ts';
import { esc, link, u } from '../html.ts';
import { appStoreBlock, breadcrumbs, pageHeader, type Page } from '../layout.ts';

/** The order the Play tab groups games in. */
export const CATEGORY_ORDER = ['Quick', 'Strategy', 'Real-time', 'Words', 'Trivia', 'Puzzles', 'Party', 'Just the two of you'];
const KEYS: Record<string, string> = {
  Quick: 'quick',
  Strategy: 'strategy',
  'Real-time': 'realtime',
  Words: 'words',
  Trivia: 'trivia',
  Puzzles: 'puzzles',
  Party: 'party',
  'Just the two of you': 'together',
};
export const categoryKey = (label: string): string => KEYS[label] ?? 'quick';

/** Human labels for every index field, in the index's own column order. */
export const FIELD_LABELS: Readonly<Record<keyof GameIndexEntry, string>> = {
  id: 'ID',
  name: 'Name',
  description: 'Description',
  summary: 'Summary',
  developer: 'Developer',
  url: 'Web page',
  universalLink: 'Universal link',
  license: 'Licence',
  attribution: 'Origin and attribution',
  category: 'Category',
  ageRating: 'Age rating',
  players: 'Players',
  modes: 'Modes',
  connection: 'Connection',
  externalDependencies: 'External dependencies',
  offline: 'Works offline',
  includedInBinary: 'Included in the app binary',
  bundledContent: 'Bundled content',
  typicalMinutes: 'Typical length (minutes)',
};
const FIELDS = Object.keys(FIELD_LABELS) as (keyof GameIndexEntry)[];

// ---------------------------------------------------------------------------
// Machine-readable index: the same bytes go to /games/index.* and docs/app-store/.

export function indexJson(): string {
  return `${JSON.stringify(games, null, 2)}\n`;
}

const csvCell = (v: unknown): string => {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function indexCsv(): string {
  const rows = [FIELDS.join(','), ...games.map((g) => FIELDS.map((f) => csvCell(g[f])).join(','))];
  return `${rows.join('\n')}\n`;
}

const yesNo = (b: boolean): string => (b ? 'Yes' : 'No');
const cell = (g: GameIndexEntry, f: keyof GameIndexEntry): string => {
  const v = g[f];
  if (typeof v === 'boolean') return yesNo(v);
  if (f === 'url' || f === 'universalLink') return `<a href="${esc(v)}">${esc(String(v).replace(/^https:\/\//, ''))}</a>`;
  return esc(v);
};

function grouped(): [string, GameIndexEntry[]][] {
  return CATEGORY_ORDER.map((c) => [c, games.filter((g) => g.category === c)] as [string, GameIndexEntry[]]).filter(([, l]) => l.length);
}

// ---------------------------------------------------------------------------

export function cataloguePage(hasPdf: boolean): Page {
  const crumbs = breadcrumbs([
    { name: 'Home', path: '' },
    { name: 'Games', path: 'games/' },
  ]);
  const cards = grouped()
    .map(
      ([cat, list]) => `<section class="cat-group" data-cat="${categoryKey(cat)}" aria-labelledby="cat-${categoryKey(cat)}">
<h2 id="cat-${categoryKey(cat)}">${esc(cat)} <span class="count">${list.length}</span></h2>
<ul class="game-cards">
${list
  .map(
    (g) => `<li><a class="game-card" href="${u(`games/${g.id}/`)}">
<span class="tile-art">${gameArtSvg(g.id)}</span>
<span class="game-card-text"><span class="game-card-name">${esc(g.name)}</span><span class="game-card-blurb">${esc(g.description)}</span><span class="game-card-meta">${g.typicalMinutes} min</span></span>
</a></li>`,
  )
  .join('\n')}
</ul>
</section>`,
    )
    .join('\n');

  const table = `<section class="index-section" id="index" aria-labelledby="index-title">
<div class="wrap">
<h2 id="index-title">The full game index</h2>
<div class="prose">
<p>This is the index App Store guideline 4.7.4 asks for: every game in AirLink, who made it, where its rules come from, what it contains and what it needs. It is generated from the same catalogue the app is built from, so the two cannot disagree.</p>
</div>
<ul class="downloads">
<li><a href="${u('games/index.json')}" download>Download the index as JSON</a></li>
<li><a href="${u('games/index.csv')}" download>Download the index as CSV</a></li>
${hasPdf ? `<li><a href="${u('games/index.pdf')}" download>Download the index as PDF</a></li>` : ''}
</ul>
<div class="table-scroll" role="region" aria-labelledby="index-caption" tabindex="0">
<table class="index-table">
<caption id="index-caption">AirLink game index: ${games.length} games, ${FIELDS.length} fields each. Scroll sideways to see every column.</caption>
<thead><tr>${FIELDS.map((f) => `<th scope="col">${esc(FIELD_LABELS[f])}</th>`).join('')}</tr></thead>
<tbody>
${games
  .map(
    (g) =>
      `<tr data-game="${esc(g.id)}">${FIELDS.map((f) =>
        f === 'id'
          ? `<td><code>${esc(g.id)}</code></td>`
          : f === 'name'
            ? `<th scope="row"><a href="${u(`games/${g.id}/`)}">${esc(g.name)}</a></th>`
            : `<td>${cell(g, f)}</td>`,
      ).join('')}</tr>`,
  )
  .join('\n')}
</tbody>
</table>
</div>
</div>
</section>`;

  return {
    path: 'games/',
    section: 'games',
    title: 'All 28 two-player games in AirLink',
    description:
      'Every game in AirLink: board games, quick duels, word games, trivia and real-time games for two nearby iPhones. All built into the app, all offline, with the full App Store game index as a table, JSON and CSV.',
    body: `${pageHeader({
      crumbs: crumbs.html,
      title: '28 games for two phones',
      lede: 'Every game is original code written for AirLink, ships inside the app and plays between two phones with no internet. Pick one to see how it plays and what it needs.',
    })}
<div class="wrap catalogue">${cards}</div>
${table}`,
    jsonLd: [crumbs.ld],
    inSitemap: true,
  };
}

export function gamePage(g: GameIndexEntry): Page {
  const crumbs = breadcrumbs([
    { name: 'Home', path: '' },
    { name: 'Games', path: 'games/' },
    { name: g.name, path: `games/${g.id}/` },
  ]);
  const cat = categoryKey(g.category);
  const others = games.filter((o) => o.category === g.category && o.id !== g.id);
  const facts: [string, string][] = [
    ['Players', `${esc(g.players)}, one per phone`],
    ['How it plays', esc(g.modes)],
    ['Connection', esc(g.connection)],
    ['Typical length', `About ${g.typicalMinutes} minute${g.typicalMinutes === 1 ? '' : 's'}`],
    ['Category', esc(g.category)],
    ['Age rating', esc(g.ageRating)],
    ['Works offline', g.offline ? 'Yes. It needs no internet, only the other phone.' : 'No'],
    ['Included in the app', g.includedInBinary ? 'Yes. It ships inside AirLink; nothing is downloaded.' : 'No'],
    ['Bundled content', esc(g.bundledContent)],
    ['External dependencies', esc(g.externalDependencies)],
    ['Licence', esc(g.license)],
    ['Origin and attribution', esc(g.attribution)],
    ['Developer', esc(g.developer)],
  ];
  const body = `<article class="game-page" data-cat="${cat}">
<header class="page-head game-head">
<div class="wrap game-head-inner">
${crumbs.html}
<div class="game-hero">
<span class="game-art-large">${gameArtSvg(g.id)}</span>
<div>
<h1>${esc(g.name)}</h1>
<p class="lede">${esc(g.description)}</p>
<p class="game-summary">${esc(g.summary)}</p>
</div>
</div>
<div class="game-actions">
<a class="button button-primary" href="${esc(g.universalLink)}" data-universal-link>Open in AirLink</a>
${appStoreBlock('en', 'onPlain')}
</div>
<p class="game-actions-note">Open in AirLink is this game’s universal link. Share it with a friend: it brings them here, to what the game is and how to start it.</p>
</div>
</header>
<div class="wrap game-body">
<section aria-labelledby="facts-title">
<h2 id="facts-title">The details</h2>
<dl class="facts">
${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('\n')}
</dl>
</section>
<section aria-labelledby="start-title">
<h2 id="start-title">How to start a game</h2>
<ol class="steps">
<li>Open AirLink on both phones and connect to your friend on the Home tab.</li>
<li>Tap Play on their card, or open the Play tab, and choose ${esc(g.name)}.</li>
<li>Your friend gets an invitation and taps Play. The game opens on both phones.</li>
</ol>
</section>
${
  others.length
    ? `<section aria-labelledby="more-title">
<h2 id="more-title">More ${esc(g.category.toLowerCase())} games</h2>
<ul class="more-games">${others.map((o) => `<li><a class="tile" href="${u(`games/${o.id}/`)}"><span class="tile-art">${gameArtSvg(o.id)}</span><span class="tile-name">${esc(o.name)}</span><span class="tile-meta">${o.typicalMinutes} min</span></a></li>`).join('')}</ul>
<p>${link('/games/', 'See all 28 games')}</p>
</section>`
    : ''
}
</div>
</article>`;
  return {
    path: `games/${g.id}/`,
    section: 'games',
    title: `${g.name}: a two-player game in AirLink`,
    description: `${g.summary} ${g.name} is one of 28 games built into AirLink, played between two nearby iPhones with no internet.`,
    body,
    jsonLd: [crumbs.ld],
    inSitemap: true,
  };
}

/** A print-only page that becomes docs/app-store/GAME_INDEX.pdf. */
export function printPage(): Page {
  const body = `<div class="print-index">
<header>
<h1>AirLink game index</h1>
<p>Every game included in AirLink for iPhone, as App Store Review Guideline 4.7.4 asks. ${games.length} games. Generated from the app’s own catalogue (packages/games/src/catalog.ts). Online: ${esc(games[0]?.url.replace(/[^/]+\/$/, '') ?? '')}</p>
</header>
${games
  .map(
    (g, i) => `<section class="print-game">
<h2>${i + 1}. ${esc(g.name)}</h2>
<dl>${FIELDS.filter((f) => f !== 'name')
      .map((f) => `<dt>${esc(FIELD_LABELS[f])}</dt><dd>${typeof g[f] === 'boolean' ? yesNo(g[f] as boolean) : esc(g[f])}</dd>`)
      .join('')}</dl>
</section>`,
  )
  .join('\n')}
</div>`;
  return {
    path: 'games/print/',
    title: 'AirLink game index (print)',
    description: 'Printable index of every game in AirLink, for App Review.',
    body,
    noindex: true,
    inSitemap: false,
    bare: true,
    bodyClass: 'print-page',
  };
}
