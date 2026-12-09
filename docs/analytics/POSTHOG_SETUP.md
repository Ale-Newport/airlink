# Usage analytics (PostHog)

AirLink can send **anonymous, opt-in** usage events to PostHog. It is off by
default, off in every build until a key is configured, and off for every person
until they switch it on (during onboarding, or in Settings → Privacy). The app
works identically with it off.

## What is sent

Only the explicit events in `apps/mobile/src/telemetry/analytics.ts`:

| Event | When | Properties |
|---|---|---|
| `app_opened` | launch | – |
| `onboarding_started` / `onboarding_completed` | first run | – |
| `terms_accepted` | Terms accepted | `terms_version` |
| `discovery_started` | radios started | – |
| `peer_discovered` | a nearby device first seen this run (max 500/run) | – |
| `connection_attempted` / `_succeeded` / `_failed` / `_lost` / `_restored` | session state changes | – |
| `game_opened` / `game_started` / `game_completed` / `game_abandoned` | game room | `game_id`, `game_mode`, `outcome`, `duration_ms` |
| `multiplayer_session_started` / `_completed` | game room | `game_id`, `outcome`, `duration_ms` |
| `feature_used` | first use of a feature per launch | `feature` |
| `report_submitted` | a safety report | `category`, `content_kind` |
| `user_blocked` | a block | – |
| `recoverable_error` | a handled error | `area` |

Every property passes an allowlist of keys **and** a value pattern
(`^[a-z0-9_.:-]{1,48}$`), so free text cannot leak through a property.

Never sent: names, messages, file names, report contents, AirLink IDs, peer
keys, Bluetooth identifiers, contacts, location (GeoIP is disabled), the
device name. No session replay, no autocapture, no screen recording, no
feature flags, no app-lifecycle autocapture.

## Setup (owner)

1. Create a free PostHog project, **EU Cloud** (`https://eu.posthog.com`).
2. Project settings:
   - *Autocapture*, *Session replay*, *Heatmaps*, *Surveys*: off.
   - *Discard client IP data*: on.
   - Data retention: as short as the plan allows (the Privacy Policy states 12 months at most).
3. Copy the **Project API key** (starts `phc_`; it is write-only and public by design).
4. Put it in `packages/config/src/services.ts` → `services.posthog.apiKey`
   (and `host` if the project is in the US cloud). Commit; it is not a secret.
5. Build, opt in on a test phone, and check *Activity* in PostHog.

## Suggested dashboard

- Funnel: `app_opened` → `onboarding_completed` → `discovery_started` → `connection_succeeded` → `game_started`.
- Connection health: `connection_succeeded` ÷ `connection_attempted`; `connection_lost` vs `connection_restored`.
- Games: `game_started` by `game_id`; completion rate `game_completed` ÷ `game_started`; median `duration_ms`.
- Safety volume: `report_submitted` by `category`, `user_blocked` (counts only).

## Verification status

The integration is unit-tested for consent gating and property sanitising. It
has **not** been verified against a real PostHog project, because none is
configured; do not describe it as live until step 5 has been done.
