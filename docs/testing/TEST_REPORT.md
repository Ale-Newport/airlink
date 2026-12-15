# Test report — 1.0.0 (11)

Date: 2026-12-09. Machine: macOS (Darwin 27.2), Xcode with iOS 27.2 simulator runtime, Node 22, pnpm 10.

## Automated suites

| Layer | Command | Result |
|---|---|---|
| Protocol, crypto, safety core (`@airlink/core`) | `pnpm test:core` | 641 / 641 pass |
| Games, catalogue, game index (`@airlink/games`) | `pnpm test:games` | 856 / 856 pass |
| Database (`@airlink/db`) incl. hidden-message migration | `pnpm --filter @airlink/db test` | 37 / 37 pass |
| Acceptance (two simulated phones, virtual clock) | `pnpm test:acceptance` | 36 / 36 pass |
| App (Jest + React Native Testing Library) | `pnpm --filter @airlink/mobile test` | 211 / 211 pass |
| — of which safety (terms, block, filter, reports, suspensions) | `__tests__/safety.test.tsx` | 13 / 13 |
| — of which build number, entitlement, universal-link parsing | `__tests__/appInfo.test.ts` | 5 / 5 |
| Moderation backend: SQL/RLS (pgTAP) | `supabase test db` | 78 / 78 pass (local Supabase; superseded, see below) |
| Moderation backend: Edge Functions end-to-end | `deno test` against local stack | 15 / 15 pass (superseded, see below) |
| App ↔ backend contract | reports signed by the app's `signReport`, verified by the backend's own parser and Ed25519 check | pass (report and block notice) |
| Website | `pnpm site:build --check`, `pnpm site:links`, `pnpm site:test` | see `docs/WEBSITE.md` |
| Typecheck | `pnpm typecheck` | clean |
| Lint | `pnpm lint` | 0 errors (warnings are the codebase's existing inline-style warnings) |

## Native build

`xcodebuild -configuration Release -sdk iphonesimulator` — **BUILD SUCCEEDED**, `CFBundleVersion` 11, `CFBundleShortVersionString` 1.0.0, entitlement `applinks:ale-newport.github.io`.

## Simulator smoke test (`scripts/sim-smoke.sh`)

Temporary simulators, created and deleted by the script (UDIDs in `evidence/simulators.log`):

| Device | Runtime | Launch | Universal-link URL handler | Crash reports |
|---|---|---|---|---|
| iPhone 17 Pro | iOS 27.2 | Welcome screen, running | no crash | none |
| iPad Air 11-inch (M3) — App Review's device | iOS 27.2 | Runs in iPhone compatibility window, running | no crash | none |

Screenshots: `evidence/iPhone-17-Pro-launch.png`, `evidence/iPad-Air-11-inch-M3-launch.png`. Both simulators were shut down and deleted afterwards; simulators that belonged to other sessions were not touched.

## Universal links (live)

- `https://ale-newport.github.io/.well-known/apple-app-site-association` → HTTP 200, no redirect, valid JSON, app ID `SM3MGV3PY8.com.alejandronewport.airlink`, path `/airlink/games/*`.
- Apple's CDN (`app-site-association.cdn-apple.com/a/v1/ale-newport.github.io`) → 200, same file.
- Opening a link into the installed app needs a signed build on a device; see `PHYSICAL_DEVICE_TESTS.md` #13.

## Not tested here (needs owner or devices)

- Real radios (Bluetooth, peer-to-peer Wi-Fi), interruptions, VoiceOver, Dynamic Type extremes on hardware — `PHYSICAL_DEVICE_TESTS.md`.
- Hosted Supabase project, real email/ntfy alerts, admin sign-in against production — not deployed (no project yet). (Since done: see the Neon section below.)

## Moderation backend on Neon — build 13 (2026-12-15)

| What | Command | Result |
|---|---|---|
| Function and shared code: unit tests | `pnpm --filter @airlink/neon-backend test:deno` | 30 / 30 pass |
| Function: type-check (Node 24) | `pnpm --filter @airlink/neon-backend typecheck` | clean |
| Legacy proxies and scripts: Deno lint + check | see `.github/workflows/moderation-backend.yml` | clean |
| SQL/RLS/roles (pgTAP) on a fresh Neon branch from `ci-base` | `neon/tests/run-db-tests.sh` | 88 / 88 pass |
| End to end over HTTPS on a fresh branch (Function, triggers' auth, Neon Auth, Data API RLS) | `neon/tests/run-e2e.sh` | 1 test, 15 / 15 steps pass |
| A real scheduled trigger delivery (temporary per-minute trigger, test branch) | function logs + `alerts_sent` | alert claimed, trigger removed |
| Data copied Supabase → Neon | per-table md5 of all rows | 5 / 5 tables identical, auth user id identical |
| Production smoke test | `GET /`, `GET moderation-list` (signed, verifies), bad `POST` | 200, 200, 400 `invalid_reference` |
| Admin page against a Neon branch (browser) | queue, evidence, "Mark in review" | works, audit rows written |
| Legacy proxies (locally, Deno) | re-signed list verifies with the old key; HEAD; report errors and CORS | pass |
| Workspace typecheck / all JS tests | `pnpm typecheck`, `pnpm test` | clean; core 649, games 912, db 37, acceptance 36, mobile 303 pass |
| Lint / harness / demo | `pnpm lint`, `pnpm harness all`, `pnpm demo:build` | 0 errors; 0 FAIL; built |
| Website | `pnpm site:build --check`, `pnpm site:links`, `pnpm site:test` | built; links ok; 123 pass, 3 skipped |
| iOS Release build (simulator) | `xcodebuild -configuration Release -sdk iphonesimulator` | BUILD SUCCEEDED, `CFBundleVersion` 13, bundle id unchanged; `main.jsbundle` has the Neon URL and new list key, no Supabase string |
| Cold start (database asleep after 5 min idle) | `GET moderation-list` | 200 in 3.0 s (then 0.9 s warm); app timeout is 15 s |

Bluetooth, chat and games have no server code path, so the migration cannot
change them; the acceptance suite (two simulated phones) and the mobile Jest
suite still pass. Real radios still need two physical devices
(`PHYSICAL_DEVICE_TESTS.md`).

Not run here: a sign-in to the production admin page with a real emailed code
(needs the owner's mailbox), real ntfy pushes from production (the topic is
the owner's), and builds 11/12 on a phone against the deployed proxies.
