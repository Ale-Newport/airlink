# Changelog

All notable changes to AirLink are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). The version matches the iOS app's
marketing version.

## [Unreleased]

### Changed — friends stay connected by themselves (build 14)

- **Nobody taps Connect twice for the same person.** A friend who is in range is
  connected to automatically, and a connection that drops is put back without
  giving up and without saying so. Friends now look connected, nearby or away,
  and never "reconnecting", "securing" or "failed". Disconnecting on purpose is
  respected on both phones until somebody connects again.
- **Leaving the app no longer ends the connection.** Conversations on Wi-Fi move
  to Bluetooth as the app leaves the screen, and back when both are on screen.
- **Friends nearby are listed with their app off screen**, and messages and game
  invitations reach them as notifications. Tapping a nearby friend opens the
  conversation straight away; what is written goes as soon as it can.
- Game invitations wait two minutes instead of forty-five seconds, long enough
  for a phone in a pocket.
- AirLink asks about notifications the first time a friend connects. The question
  used to be only in Settings, where few found it.

### Security — dependency alerts (build 15)

- Patched releases of `ws`, `terser`, `minimatch`, `semver`, `glob`, `css-what`,
  `image-size` and `test-exclude` are forced through pnpm overrides; Metro is
  patched to hand `image-size` 2 the bytes it now expects.
- React Navigation moves to 7.5 / 7.21 / 7.23, which no longer depends on
  `query-string` or `decode-uri-component`.
- The Gemfile asks for `activesupport` 7.2.3.1+ and `concurrent-ruby` 1.3.7+.

### Fixed — connections that kept dropping

- A reconnection over Bluetooth was handed back the same link and closed it.
- A phone returning from the background declared healthy connections dead,
  because the time it spent suspended was counted as silence.
- When one app restarted, the other could throw away the new session and keep
  the dead one.
- A friend's row was swept from the list just as their connection dropped, which
  left nothing to redial.
- With a conversation left open, messages arriving after leaving the app raised
  no notification. Neither did the first message of a new conversation.
- The identity key could not be read on a locked phone, so iOS could not bring
  the app back to answer a friend.

### Changed — moderation backend moved to Neon (build 13)

- The moderation service (reports, block notices, the signed suspension list,
  the 24-hour SLA alerts and the admin console) now runs on a free Neon
  project in Frankfurt instead of Supabase. Every report, decision and
  moderator was copied with its original ids and verified row by row. The
  app sends no API key any more, and the suspension list is signed with a new
  key. Nothing else changed: Bluetooth, chat and games never used a server and
  still work offline. See `docs/moderation/MIGRATION_NEON.md`.
- Supabase is retired: its functions, jobs and secrets are deleted, and the
  `supabase/` folder and the keepalive workflow are gone. Builds 11 and 12
  can no longer reach the moderation service (they still work offline);
  testers use build 13.
- The admin console signs in with Neon Auth (a 6-digit code by email).
- Privacy Policy (15 December 2026): Neon (Frankfurt) is the only moderation
  processor. The Terms are unchanged.
- An incident switch, `WEB_FORM_DISABLED=1`, turns the website report form off
  without touching the app.

### Fixed — games, game invitations and Bluetooth transfers (build 12)

- **Two phones always end on one board.** Moves made within one radio trip of
  each other (a guess crossing "End round", both finishing the slide race, an
  answer crossing "Next") used to leave each phone with its own result; the
  host's order now settles it. Darts and Reaction stay in step after a resync,
  realtime matches now end on the guest too, and a host correction can no
  longer be overtaken by an older board.
- **Invitations and rematches**: a cancelled or expired invitation leaves the
  other phone; both tapping Rematch (or opening the same game for each other)
  ends in one game; a double tap asks once; the sheet no longer doubles the
  room's own banner; leaving is recorded as over on both phones; a resumed game
  asks the other player back; a reconnect no longer restarts or un-finishes a
  game; realtime games are no longer offered as resumable.
- **Simultaneous games** (quizzes, Rock Paper Scissors, placing a fleet…) no
  longer say "their turn" while both can answer.
- **Per game**: Chess is no longer drawn upside down, counts promotions
  correctly and spots threefold repetition after a double pawn push; Reversi,
  Memory Duel and Tic-Tac-Toe no longer wrap a column; Dots & Boxes takes every
  tap; Four in a Row ends a draw properly; Fleet Hunt fits the screen, scores
  ships sunk and fires at the square tapped; Draw & Guess has a round clock,
  shows the last word, keeps the guess field above the keyboard and draws long
  strokes; Sliding Puzzle freezes only the player out of moves; Word Duel drags
  work and accept plurals and past tenses; Word Chain no longer ends on an
  unanswerable letter and keeps the keyboard up; Code Breaker hides the
  opponent's colours until the end; Quick Math never repeats a problem; Paddle
  Rally and Air Hockey are smoother, draw your own paddle without delay and fit
  small phones; Pool animates the right shot; Reaction times the touch, not the
  lift; Tap Race stops counting at 20 seconds. Boards fit iPhone SE and large
  text.
- **Faster files and voice notes over Bluetooth only**: about three times
  faster on a plain Bluetooth link (a 30-second voice note in about 3 s instead
  of 9 s in the model), chat messages no longer queue behind a file, and saving
  a received file no longer copies it piece by piece. Compatible with build 11.
- Chess, Paddle Rally, Air Hockey, Quick Math, Geography Duel, Sliding Puzzle,
  Word Chain and Word Duel changed their rules or encoding: build 11 and build
  12 will not offer those games to each other.

### Added — App Review 1.2 and 4.7.4 (build 11)

- **Terms of Use and Community Guidelines** accepted in onboarding (unticked box)
  and through a gate for existing installs; nothing social, not even the radios,
  starts before. Legal texts in English and Spanish, in the app and on the web.
- **On-device content filter** for names, messages, file names and Draw & Guess
  guesses, on both the sender and the receiver, plus a flood guard.
- **Report** from a message, a conversation, a game, a nearby card or Friends,
  with six categories, optional details and a reference number. Reports are
  signed, queued offline, delivered to the moderation backend when online, and
  their real status is shown in Settings → My Reports.
- **Block** everywhere: immediate, persistent, tied to the AirLink ID; hides the
  person's messages and conversation and refuses messages, typing, reactions,
  invitations and files. Settings → Blocked Users.
- **Moderation backend** (Supabase): Edge Functions, RLS, audit log, 24-hour SLA
  alerts, admin console, and a signed suspension list every install honours.
- **Game index** for every bundled game (web, JSON, CSV, PDF), a page per game
  and **universal links** that open the game in the app.
- **Settings**: Appearance, Privacy, Safety, Legal, Acknowledgements, Your Data
  (Delete All Data on This Phone), Support.
- **Official website** with support, privacy, terms, safety, FAQ and game pages;
  the live demo moves to `/airlink/demo/`.
- **iPad, natively**: full screen in every orientation, with a readable column
  for text, wider grids for games, and narrow sheets and dialogs.
- **Answer notifications** from the lock screen or Apple Watch: Reply to a
  message (keyboard, dictation or quick replies), Accept or Decline a game
  invitation. No Watch app and no push service.

### Changed

- "Pong" is now **Paddle Rally** (the game id is unchanged).
- Permission and privacy wording no longer says nothing is ever sent to the
  internet: safety reports, and the suspension list, are. AirLink still has no
  analytics, crash reporting, ads or tracking.
- Build number 11.
- Dynamic Type: avatar initials stay inside their circle, the unread badge
  grows with its number, and text on game boards grows up to 1.35×.
- The launch screen is a plain background instead of the template's
  "Powered by React Native". Settings is titled "Settings".
- No analytics or crash reporting (PostHog and Sentry removed).
- Moderation decisions and closed reports are deleted a year after they end.
- The moderation backend is configured (Supabase, EU): the app and the website
  send reports to it, and the admin console also signs in from Supabase's
  default sign-in link, so no custom SMTP is needed.


### Fixed

- **Both people tapping Connect** no longer destroys both sessions: dial ties
  are decided by a direction recorded when each attempt starts, and the winning
  session can always be found again.
- **The reliable stream can no longer wedge.** A message that ran out of
  attempts used to be dropped, leaving the receiver waiting for it for the rest
  of the session while everything after it sat undelivered.
- **A link that goes quiet and recovers is used again** instead of carrying
  nothing until a new dial replaced it.
- **A six-digit check whose link dies** redials and resumes, instead of
  hanging for two minutes with Connect refusing to dial; and moving it to a new
  link no longer marks it connected before both people confirm.
- **Games:** a guest's input sent just before a host snapshot is no longer
  dropped as a duplicate (Pong paddles that never stopped, moves that vanished
  after a reconnect); a late snapshot can no longer wind a realtime game back
  (#6); the host pauses a realtime game while the link is down; Pool's table
  repaints after the host's shot; "Try again" invitations are shown again; and a
  stale "No" can no longer end a game in progress.
- **iOS radio:** late L2CAP channels are no longer adopted by the wrong link,
  iPhone friends' tokens are re-read so they are recognised over Bluetooth
  alone, and peers that left no longer stay on the Wi-Fi list after the Bonjour
  browser restarts.
- **Local network behind a VPN:** on the simulator a satisfied path is enough
  to advertise and browse, so two simulators find each other even when the Mac
  routes through a VPN tunnel. Devices still require Wi-Fi or Ethernet.
- **iPad layout:** the player bar under a game title is as wide as the board,
  the result card and the "Waiting for…" view are dialog-width and centred, the
  "Choose a game" sheet sizes its tiles to the sheet instead of the window, and
  the onboarding progress bar keeps a solid background over scrolled content.
- **Bigger boards on iPad:** Tic-Tac-Toe, Four in a Row, Chess, Dots and Boxes,
  Memory Duel, Gomoku, Reversi and the sliding puzzle grow up to 1.6× their
  phone size on a tablet, as far as the height allows; phones are unchanged.
- Docs use the shipped game names (#1); Code Breaker's styles and five other
  lint warnings cleaned up (#2, #3); `gradlew.bat` no longer shows as modified
  in fresh clones.

### Added

- A bit-for-bit golden test of the pool physics across 50 games (#5).
- Regression tests for every fix above, each shown to fail on the old code.
- Dependabot patch and minor updates arm auto-merge; they still need CI and
  the code owner's approval.

### Changed

- Removed AI co-author trailers from the commit history. Trees, authors and
  dates are unchanged; v1.0.0 points at the same content.

## [1.0.0] - 2026-11-19

The first public release: two phones with no signal, no Wi-Fi and no server can
find each other, pair securely, chat, share files, play together and watch a
video in sync.

### Connecting

- Discovery and connection over **Bluetooth Low Energy**, Apple peer-to-peer
  Wi-Fi, Wi-Fi Direct, and Bonjour / NSD on a shared local network, behind one
  transport abstraction.
- A session **outlives its link**: it survives a dropped connection and moves
  from Bluetooth to Wi-Fi mid-conversation with no new handshake and no lost
  messages.
- Reliable, ordered delivery over lossy links: retransmission, reordering,
  duplicate suppression and fragmentation down to a 180-byte Bluetooth MTU.
- Presence as a heartbeat, so the Home screen list reflects who is really in
  range. An incoming Bluetooth link is routed by what it says rather than by
  who happens to be disconnected.
- A Mac's Bluetooth radio can act as a second phone for testing
  (`scripts/ble-mac-peer.sh`), speaking the real protocol.

### Security

- Ed25519 identity generated on the device; nothing derived from hardware.
- SIGMA-I authenticated key exchange over X25519, then ChaCha20-Poly1305 with
  per-direction keys and an RFC 6479 replay window.
- First meeting confirmed by a QR code or a matching six-digit code; a test
  runs the man-in-the-middle attack it defeats. Every later meeting is silent
  and pinned to the stored identity key.
- A per-run discovery id in advertisements: a device recognises its own
  broadcast, and nothing links it across launches.

### Features

- **Chat** with photos, voice notes, replies, reactions, read receipts and
  typing indicators, stored locally in SQLite, with a familiar message bar.
- **28 two-player games**, from chess with the full rules to real-time air
  hockey and 8-ball, sorted by what the current link can carry. Every game
  passes a shared determinism and anti-cheat conformance suite.
- **File sharing**: chunked, resumable, verified transfer with an honest ETA.
- **Watch together**: the same local video on both phones, kept in step to
  within tens of milliseconds.
- Block and report from any message; developer mode with a copyable diagnostics
  report for bug reports.

### Platforms

- iOS app built with React Native 0.87 and Swift (CoreBluetooth,
  Network.framework), prepared for the App Store, with scripts to install a
  standalone Release build on your own iPhone with a free Apple ID.
- Android transport written in Kotlin (BLE, NSD, Wi-Fi Direct); not yet
  compiled on a real Android toolchain (see `docs/ANDROID.md`).

### Fixed during device testing

- Voice notes and Bluetooth-only connections on two real iPhones.
- A crash on Connect, self-discovery, safe-area and tab-icon defects.
- Lost metadata in the reorder buffer; packet loss during connect and clock
  sync; BLOB columns normalised at the database driver boundary.
- Attachments no longer render greyed out in the chat.

### Project

- MIT licence, contribution guide, code of conduct and security policy.
- A **live demo** that runs the real protocol in the browser on GitHub Pages,
  and a README demo recorded on an iPhone in airplane mode.
- CI on every push and pull request: typecheck and ~1,700 tests on Node 22 and
  24, ESLint, a dependency audit, a full-history secret scan, CodeQL, and an
  iOS Simulator build.
- Empty BLOBs (an incoming file's hash before its bytes arrive) are stored as
  empty rather than failing `NOT NULL` on a driver that binds a zero-length
  buffer as NULL, as Node 22's `node:sqlite` does. Found by the new Node 22 CI
  job.
- Base64 decoding strips padding with a loop instead of `/=+$/`, which took
  18 seconds on a 200 KB run of `=` from a peer or a QR code; it now rejects
  that input at once. Found by CodeQL.
- Branch rulesets: every outside contribution needs the code owner's approval.
- The network harness now exits non-zero when a check fails and is covered by
  its own tests; the 8-ball conformance test has a timeout that fits its work.
- Patched the dev-tooling advisories reported by `pnpm audit` (Vitest 4,
  Vite 7.3.8 and scoped overrides). Two remaining ones are documented in
  `SECURITY.md`.
- The repository is now `Ale-Newport/airlink`; the old `BluetoothConect` URLs
  redirect.

[Unreleased]: https://github.com/Ale-Newport/airlink/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/Ale-Newport/airlink/releases/tag/v1.0.0
