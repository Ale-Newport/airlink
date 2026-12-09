# The website

The official AirLink website is a static site built from this repository and
served by GitHub Pages at **https://ale-newport.github.io/airlink/**. It has
no framework, no CDN and no third-party requests. Every page works without
JavaScript.

## What it serves

| Path under `/airlink/` | What | Source |
|---|---|---|
| `/` | Landing page | `site/src/pages/home.ts` |
| `/games/` | Catalogue of the 28 games, plus the full game index table (App Review guideline 4.7.4) | `site/src/pages/games.ts`, `gameIndex()` |
| `/games/<id>/` ×28 | One page per game. Its URL is the game's universal link | `gameIndex()` |
| `/games/index.json`, `/games/index.csv`, `/games/index.pdf` | The game index as data | `gameIndex()`, `docs/app-store/GAME_INDEX.pdf` |
| `/games/print/` | Print layout used to make the PDF. Not in the sitemap, noindex | `printPage()` |
| `/privacy/`, `/terms/`, `/community-guidelines/` and `/es/…` | Legal texts in English and Spanish, linked with hreflang | `packages/config/src/legal` |
| `/safety/`, `/report/`, `/support/`, `/contact/`, `/faq/`, `/privacy-choices/`, `/data-deletion/`, `/settings/` | Help and safety pages | `site/src/pages/info.ts`, `site/src/faq.ts` |
| `/licenses/` | MIT licence, every third-party package in the app, notes on the site's own fonts and images | `LICENSE`, `thirdParty.generated.ts` |
| `/changelog/` | `CHANGELOG.md` rendered | `site/src/markdown.ts` |
| `/demo/` | The live protocol demo | `demo/dist`, copied in |
| `/moderation/admin/` | The moderation console. noindex, not in the sitemap, not linked | `moderation/admin`, copied as committed |
| `/404.html`, `/sitemap.xml`, `/robots.txt`, `/manifest.webmanifest` | | `site/build.ts` |

## Layout of `site/`

```
site/
  build.ts            the build: pages, assets, sitemap, robots, demo, admin, game index
  serve.mjs           a small static server that mimics GitHub Pages (base path, 404.html, gzip, ranges)
  check-links.ts      internal link and anchor checker; --external also tries outside links
  media.ts            regenerates screenshots, posters, icons and the OG image (pnpm site:media)
  playwright.config.ts, tests/   the test suite
  src/
    content.ts        the only place content enters: games, legal, services, App Store state
    layout.ts         head, header, footer, App Store block, breadcrumbs
    html.ts           escaping, links, device frames, icons
    media.ts          the media manifest: which screenshot or recording goes in which slot
    gameArt.ts        the 28 game illustrations (ported from the app)
    faq.ts            the questions and answers (shared by /faq/ and the landing page)
    markdown.ts       the small Markdown renderer for the changelog
    pages/*.ts        one function per page
    styles.css        the one stylesheet (light and dark), noscript.css, print.css
    client.ts         the one script: recording loops, the radio lanes, the report form
  assets/
    badges/           Apple's official App Store badges (black and white, English and Spanish)
    icons/            favicon, apple-touch-icon, manifest icons (generated)
    media/clips/      short screen recordings (MP4 + AV1 WebM + poster)
    media/generated/  AVIF/WebP/PNG screenshots, posters, og.jpg, sources.json (generated)
```

`site/package.json` only marks the folder as ES modules. The site is not a
workspace package; everything runs from the repo root.

## Commands

From the repo root:

```sh
pnpm install
pnpm demo:build                 # the site copies demo/dist into /demo/
pnpm site:build                 # → site/dist
pnpm site:serve                 # http://127.0.0.1:4321/airlink/  (PORT=… to change)
pnpm site:links                 # internal links and #anchors; --external also checks outside links
pnpm exec playwright install chromium webkit firefox   # once
pnpm site:test                  # the Playwright suite (build first)
pnpm games:index                # rewrite docs/app-store/GAME_INDEX.{json,csv,pdf}
pnpm games:index --check        # fail if the committed JSON/CSV differ from the catalogue
pnpm licenses:generate          # rewrite packages/config/src/legal/thirdParty.generated.ts
pnpm licenses:generate --check  # fail if it is stale
pnpm site:media                 # regenerate screenshots, posters, icons, og.jpg (needs ImageMagick)
```

`site:build` flags: `--check` (also compare the App Review game index),
`--strict` (fail if the legal texts, the demo or the licence list are missing;
on automatically when `CI=true`), `--out <dir>` (build somewhere else).

`pnpm licenses` is a pnpm built-in, so the generator is called `licenses:generate`.

## How content flows

Nothing on the site is typed twice. `site/src/content.ts` reads:

- **Games:** `gameIndex()` from `packages/games/src/index.ts`. A new game in the
  registry gets a page, a catalogue card, a table row and a line in the JSON,
  CSV and PDF on the next build. Its artwork goes in `site/src/gameArt.ts`
  (the build fails without it). `games:index --check` fails CI until the
  committed `docs/app-store/GAME_INDEX.*` files are regenerated.
- **Legal texts:** `LEGAL` from `packages/config/src/legal`. The "Last updated"
  date, sections and table of contents come from there.
- **Services:** `site`, `siteUrl()`, `services.moderation`, `appStore` and
  `appStoreUrl()` from `packages/config/src/services.ts`.
- **Licences:** `THIRD_PARTY` from `thirdParty.generated.ts`, produced by
  `scripts/licenses.ts` from `pnpm licenses list --prod` for `@airlink/mobile`.
- **Changelog:** `CHANGELOG.md`.
- **Media:** `site/src/media.ts` names every screenshot and recording and the
  slot it fills. Screenshots live in `site/assets/media/screens/` and
  recordings in `site/assets/media/clips/`, all taken on two iOS simulators
  (an iPhone and an iPad) running the Release build against each other; no
  footage from a personal phone. `pnpm site:media` turns them into
  AVIF/WebP/PNG and records their hashes in `sources.json`; the build fails if a
  source changed and the generated files were not refreshed.

## The App Store switch

While AirLink is in App Review, every App Store spot says **Coming soon to the
App Store** and no badge is shown. When Apple approves the app, edit
`packages/config/src/services.ts`:

```ts
export const appStore = {
  appleId: '1234567890',   // the numeric Apple ID from App Store Connect
  released: true,
};
```

and push. The next build shows Apple's official black badge everywhere
(header of the game pages, landing page, support, footer), links it to
`https://apps.apple.com/app/id<appleId>` and adds the
`<meta name="apple-itunes-app">` Smart App Banner. The badge is never shown
unless both values are set. The test suite builds this state separately
(`site/.test-dist/released`) so it stays working while the app is unreleased.

## The report form

`/report/` posts to `${services.moderation.url}/functions/v1/moderation-report`
with the `apikey` header:

```json
{"v":1,"kind":"web","reference":"AL-XXXX-XXXX","category":"harassment","description":"…","subjectDescription":"…","contactEmail":"","website":""}
```

`website` is a honeypot. The reference (Crockford base32 from
`crypto.getRandomValues`) is shown only after a 200 or 201. While
`services.moderation.url` is empty the form is not shown; the page offers an
email report with the reference already in the subject line. With JavaScript
off, the email route still works (without a reference). The Content Security
Policy allows `connect-src` to the moderation origin only when it is set.

## Deployment

`.github/workflows/pages.yml` runs on pushes to `main` that touch the site, the
demo, the app's config/games/core sources, the moderation console, the media,
`CHANGELOG.md` or `LICENSE`:

1. `pnpm install --frozen-lockfile`
2. `pnpm harness all` (the demo shows the harness, so it must pass)
3. `pnpm demo:build`
4. `pnpm site:build --strict --check`
5. `pnpm site:links`
6. upload `site/dist` and deploy to Pages.

`.github/workflows/site-check.yml` runs on pull requests and pushes that touch
the same files: build, `licenses:generate --check`, `site:links`, the full
Playwright suite in Chromium, WebKit and Firefox, and an informational
external-link check that never fails the job.

GitHub Pages must be set to **Build and deployment → Source: GitHub Actions**.

## The moderation console

`moderation/admin/` is copied to `/airlink/moderation/admin/` exactly as
committed, `config.js` included. Fill the public project URL and anon key in
`moderation/admin/config.js` (see `docs/moderation/BACKEND.md`). The page is
noindex, disallowed in `robots.txt`, absent from the sitemap and not linked
from any public page. If the folder is missing, the build skips it.

## Universal links

Each game page's URL (`https://ale-newport.github.io/airlink/games/<id>/`) is
that game's universal link, and the "Open in AirLink" button links to it. The
`apple-app-site-association` file must be served from the host root, which a
project site cannot do; it lives in the separate user-site repository
`Ale-Newport/ale-newport.github.io` (paths `/airlink/games/*`). This site does
not ship one. Without the app installed, the link opens the game's page.

## Tests

`pnpm site:test` starts three servers: the real build (`site/dist`, port 4321),
a released build (4322) and a build with a mocked moderation URL (4323), both
in `site/.test-dist/`. It checks:

- every sitemap page returns 200 with one h1, a title, a description, a
  canonical URL, OG and Twitter tags and the CSP, with no console errors and no
  request leaving the site;
- the 404 page returns 404; JSON-LD types; hreflang and the language switch;
  robots, manifest, the demo and the moderation console;
- `/games/index.json` equals `gameIndex()`, the CSV has 28 rows, the committed
  `docs/app-store` copies match, and every table row links to a working page;
- Coming soon everywhere while unreleased, and the badge, link and Smart App
  Banner when released;
- the report page: email fallback with a reference, the no-JS route,
  validation, the exact JSON and headers posted, and the reference shown only
  after a 201;
- the keyboard reaches the skip link first and every header and footer link
  (Chromium and Firefox; WebKit skips links in Tab order by default on macOS);
- reduced motion: no running animations and still recordings; with motion,
  the hero animates and recordings get a pause button;
- axe (WCAG 2.2 AA + best practice) on every main page, light and dark: no
  serious or critical violations;
- no sideways scrolling at 390 and 1440 px, with full-page screenshots in
  `site/test-results/screenshots/`.

Cross-browser tests are tagged `@cross`; the rest run in Chromium.

## Lighthouse

Lighthouse 13.5.0, Chromium 1255 headless, against `pnpm site:serve` on this
machine (2026-12-09). Mobile is Lighthouse's default throttled phone;
desktop is `--preset=desktop`. Columns: Performance, Accessibility, Best
practices, SEO, then FCP / LCP / TBT / CLS.

| Page | Form | Perf | A11y | BP | SEO | FCP / LCP / TBT / CLS |
|---|---|---|---|---|---|---|
| / | mobile | 100 | 100 | 100 | 100 | 0.9 s / 1.5 s / 0 ms / 0 |
| / | desktop | 100 | 100 | 100 | 100 | 0.2 s / 0.3 s / 0 ms / 0 |
| /games/ | mobile | 100 | 100 | 100 | 100 | 0.9 s / 0.9 s / 0 ms / 0 |
| /games/ | desktop | 100 | 100 | 100 | 100 | 0.2 s / 0.2 s / 0 ms / 0 |
| /privacy/ | mobile | 100 | 100 | 100 | 100 | 0.9 s / 0.9 s / 0 ms / 0 |
| /privacy/ | desktop | 100 | 100 | 100 | 100 | 0.2 s / 0.2 s / 0 ms / 0 |
| /support/ | mobile | 100 | 100 | 100 | 100 | 0.9 s / 0.9 s / 0 ms / 0 |
| /support/ | desktop | 100 | 100 | 100 | 100 | 0.2 s / 0.2 s / 0 ms / 0 |

Notes:

- The home page first scored 78 on mobile: decoding the hero's AV1 WebM in
  software cost about 1.2 s of main-thread time. MP4 (H.264, hardware-decoded)
  is now listed first; the WebM is the fallback.
- In 1 of 11 later runs, the home page on mobile measured CLS 0.15
  (Performance 94). It did not reproduce in the other runs or in a
  layout-shift recording, so its cause is unknown.
- GitHub Pages adds its own caching and compression, so scores on the live site
  will differ. Measure again after deploying.
- Reports: `site/.lighthouse/*.json` (git-ignored).

## To confirm before launch

These are not on the site because they could not be confirmed from the
repository. Nothing on the site stands in for them.

- **Report handling time.** The site says every report is read by a person
  within 24 hours, as the brief states. Confirm this is a commitment you can keep.
- **Settings and in-app report steps.** `/settings/` and the steps on
  `/report/` and `/support/` follow the app's screens as of this build
  (Settings → Safety → My reports; Data management → Delete local data). Check
  them against the release build.
- **Range.** The FAQ says only "close enough for Bluetooth" and that walls
  shorten the range. Add a measured distance if you want one.
- **Retention periods and the EU trader address** come from the legal texts;
  the site shows whatever `LEGAL` says.
- **Universal links** need the associated-domains entitlement
  (`applinks:ale-newport.github.io`) in the app; it is not in the project yet.
- **The moderation function** may need an `Authorization: Bearer <anon key>`
  header besides `apikey`, depending on how it is deployed. The form sends only
  `apikey`, as specified.
- **OG image** is rendered in the system font of the machine that ran
  `pnpm site:media`.
