# Crash and error reports (Sentry)

Opt-in, like analytics: off until a DSN is configured **and** the person turns
on *Share Crash Reports* (onboarding or Settings → Privacy).

## What is sent

`apps/mobile/src/telemetry/diagnostics.ts` configures `@sentry/react-native`:

- crashes (native and JavaScript), handled errors passed to `reportError`, and app hangs;
- `sendDefaultPii: false`; screenshots, view hierarchy, failed-request capture, session replay and tracing all **off**;
- breadcrumbs: only the app's own `airlink` category and navigation, with their data stripped;
- `beforeSend` removes `user`, `request` and `server_name`, and scrubs anything that looks like an AirLink ID, an email address or a report reference from messages and exception text;
- environment `debug` / `testflight` / `production` (from `AirLinkDistribution`, written by `AppDelegate.swift`), release `com.alejandronewport.airlink@<version>+<build>`, dist `<build>`.

Never sent: message or chat content, report content, names, photos or screenshots, identifiers of other people.

## Setup (owner)

1. Create a free Sentry project (platform *React Native*), data region **EU**.
2. Project settings → Security & Privacy: enable *Data scrubber* and *Use default scrubbers*; set *Prevent storing of IP addresses*.
3. Copy the DSN into `packages/config/src/services.ts` → `services.sentry.dsn` (public by design).
4. Alerts: *Issues → Create alert* → "A new issue is created" → email; and "Number of events > 10 in 1h" for regressions.
5. Debug symbols, after each archive (needs a Sentry auth token with `project:releases` scope, kept **outside** the repo):

   ```bash
   SENTRY_AUTH_TOKEN=… SENTRY_ORG=… SENTRY_PROJECT=… ./scripts/sentry-upload.sh path/to/AirLink.xcarchive
   ```

   It uploads the archive's dSYMs. Without the token it does nothing.

## Controlled verification

Developer Mode (You → tap the version 7 times) has *Send Test Crash Report*. With diagnostics switched on it sends one info-level message, "AirLink diagnostics test event". Check it arrives under the right release and environment, then resolve it.

## Verification status

Unit-tested scrubbing and consent gating; native build verified locally. Not verified against a real Sentry project (none configured).
