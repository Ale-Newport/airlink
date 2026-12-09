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
| Moderation backend: SQL/RLS (pgTAP) | `supabase test db` | 78 / 78 pass (local Supabase) |
| Moderation backend: Edge Functions end-to-end | `deno test` against local stack | 15 / 15 pass |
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
- Hosted Supabase project, real email/ntfy alerts, admin sign-in against production — not deployed (no project yet).
- PostHog and Sentry against real projects — no keys configured.
