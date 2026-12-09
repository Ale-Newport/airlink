# Physical-device test plan

Things a simulator cannot prove: radios, the Keychain across reinstalls, interruptions, real notifications. Run on two iPhones (A, B) with the TestFlight build before each submission. Record pass/fail, device model, iOS version and build number.

| # | Area | Steps | Expected |
|---|---|---|---|
| 1 | Clean install | Delete app, install, open | Welcome → Terms → Name → Avatar → Permissions; nothing nearby is shown before Terms are accepted |
| 2 | Terms | Try *Agree and Continue* unticked; tick; continue | Disabled until ticked; Settings → Legal shows the same version |
| 3 | Bluetooth only | Wi-Fi off, airplane mode + Bluetooth on, both phones | Discover, pair with six-digit code, chat, play Tic-Tac-Toe |
| 4 | Local Wi-Fi | Same Wi-Fi, send a 20 MB video | Transfer uses Wi-Fi (Developer Mode shows the transport), ETA sensible |
| 5 | Filter | B sends an abusive message and an abusive name | B is refused before sending; if forced (old build), A shows "Message hidden", no notification |
| 6 | Report online | A reports a message from B | Confirmation with reference; My Reports → "Received by AirLink"; admin page shows it with the right category |
| 7 | Report offline | Airplane mode on A, report, then go online | "Saved on this phone"; turns "Received" within a minute of being online (or on *Try Sending Now*) |
| 8 | Block | A blocks B from the conversation menu | Conversation and messages disappear; B cannot connect, message, invite or send a file; admin page shows the block notice |
| 9 | Block persistence | Force-quit and reopen A; reboot A | Still blocked; Blocked Users lists B |
| 10 | Rename evasion | B renames itself and comes back | Still refused (identity-based) |
| 11 | Unblock | Blocked Users → Unblock | B can connect again; old messages visible again |
| 12 | Suspension | Suspend B's ID in admin; reopen B online | B shows the suspended screen; A refuses B |
| 13 | Universal link | Safari on A → `/airlink/games/chess/` → Open | AirLink opens Chess's info screen (cold start and warm) |
| 14 | Interruptions | Mid-game: receive a call, an alarm, a notification; lock the phone; switch apps | The system UI always appears; the game pauses and resumes or ends cleanly; no crash |
| 15 | Background | Lock A for 5 minutes with a connection open | On unlock, reconnects or shows "reconnecting"; no data loss |
| 16 | Low Power / Reduce Motion / Bold Text / largest Dynamic Type | Turn each on | Layout holds, text not clipped, animations reduced |
| 17 | VoiceOver | Onboarding, Report, Blocked Users, a turn-based game | Every control has a label; focus order is logical |
| 18 | Dark/Light | Settings → Appearance each option | Applies immediately and after restart |
| 19 | Delete All Data | Settings → Your Data → Delete | Returns to Welcome; AirLink ID differs after onboarding; friends gone |
| 20 | iPad | Install on an iPad; use it in portrait and landscape; connect to an iPhone, chat, play a game | Runs full screen; text sits in a centred column, never edge to edge; sheets and dialogs stay narrow; Bluetooth discovery and pairing work |
| 21 | Apple Watch | With A's Watch paired and A locked, B sends a message; answer with Reply (dictation or a quick reply). B invites A to a game; answer with Decline | The notification shows on the Watch with Reply; the reply appears in A's conversation and reaches B (or waits and is sent when the link is back); Decline reaches B as a no |
| 22 | Lock-screen answers | Same as 21 from A's lock screen; then Accept an invitation | Reply and Decline work without opening the app; Accept opens the game |
| 23 | Mac with Apple silicon (only if the Mac availability stays on in App Store Connect) | Install from TestFlight on a Mac; onboarding, connect to an iPhone, chat | Window resizes cleanly; Bluetooth works. If it does not, turn Mac availability off before release |
