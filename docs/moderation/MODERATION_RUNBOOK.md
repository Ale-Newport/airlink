# Moderation runbook

How AirLink reports are handled, day to day. Commitment: **every report is
acted on within 24 hours of being received.** The admin page shows each
report's deadline; the backend emails/pushes at 12h, 20h and 24h if a report
is still open. Setup is in [BACKEND.md](BACKEND.md); emergencies in
[INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md).

Placeholders in `[BRACKETS]` must be filled in by the owner before launch. Do
not guess them.

## What a moderator can and cannot do

AirLink has no servers in the conversation. Messages, names and games travel
directly between two phones and live only on those phones. So:

- **"Remove content" means:** when a person reports and/or blocks someone, the
  app hides or deletes the reporter's local copy of that content and stops
  showing that person to them. There is no server copy to delete. The reported
  text in the report is the only copy the developer ever sees.
- **The developer's lever is the identity.** Suspending or banning a peer id
  puts it on the signed moderation list; every AirLink install that downloads
  the list refuses to connect to that identity (for the suspension period, or
  for good).
- **There is no way to message the person reported.** No accounts, no email,
  no phone number. A "warning" can only be a note on file that makes the next
  decision stricter.
- A suspension reaches a phone when it next goes online. Someone who wipes the
  app gets a new identity. Say so honestly if a reporter asks.

## Daily routine (about 10 minutes)

1. **Morning and evening**, open the admin page and sign in with the emailed
   code. Push/email alerts are the safety net, not the routine.
2. **Queue tab, top to bottom.** It is sorted by deadline. Badges: red
   *Overdue*, orange *Due in ≤4h*, yellow *Due in ≤12h*, green otherwise.
3. For each report: open it (this records that you viewed the evidence), read
   the **subject history** (other reports and blocks about the same peer id,
   earlier actions), decide using the guidelines below, act, and close it
   (**Mark actioned** or **Dismiss**, each with a short reason). If you need
   more time, **Mark in review** and add a note: the 24h deadline still counts.
4. **Blocks tab.** Blocks are informational (no deadline) but they count toward
   the subject's totals. Skim them; several blocks of the same peer id from
   different people is a signal worth a look. Dismiss them in bulk with
   "acknowledged" when reviewed.
5. **Suspensions tab** once a week: check nothing is wrong, lift anything
   decided on appeal.
6. Any `threat` report: read it **immediately** when the alert arrives (threat
   alerts are sent as urgent), then follow [Escalation](#imminent-harm-and-law-enforcement).

Away for more than a day? Someone else must cover the queue, or the 24h
commitment is broken. Add a second moderator (BACKEND.md step 9) before going
away.

## Reading the evidence

- **Reporter's description**: what the reporter wrote.
- **Reported content**: the text the reporter's app attached (a message, a
  display name, a game, a profile), with the time it was sent.
- **Subject display name**: the name the reported person used.
- **Counts**: reports and blocks about the same peer id, from all reporters.

The reported content is supplied and signed by the **reporter's** device, not
by the person reported. It is very likely genuine, but one report from one
person is one person's word. Things that raise confidence: several reporters
(different reporter peer ids) about the same subject; blocks from other people;
content that matches the category. Things that lower it: the reporter has
filed many reports about many people; the content does not match the
description; a dispute between two people who report each other.

## Decision guidelines

| Outcome | When | Action in the admin page |
|---|---|---|
| **Dismiss** | No violation (disagreement, banter, a misunderstanding), not enough to act on, or a duplicate | *Dismiss* with a reason ("no violation: ordinary disagreement") |
| **Note on file ("warning")** | Borderline or first, mild issue (one rude message, mild spam) | *Add note* "warning on file: ...", then *Dismiss* or *Mark actioned* with "noted, no suspension". A second actioned report means a suspension. |
| **Suspend 7 days** | A clear first violation: harassment, hate speech, sexual or graphic content sent to someone who did not want it, repeated spam | *Suspend subject* (end date 7 days ahead, the default), reason; then *Mark actioned* "suspended 7 days" |
| **Suspend 30 days** | A second violation after a 7-day suspension, or a severe first violation that is not a ban case | Same, with a 30-day end date |
| **Ban** | Threats of violence, sexual content involving minors, sharing someone's private information (doxxing), severe or targeted hate, a third violation, or evading a suspension with a new identity in an obviously linked way | *Ban subject*, reason; *Mark actioned* "banned" |

Rules of thumb: act on the behaviour, not the person's opinions; be consistent
(read past decisions in the subject history); when unsure between two
outcomes, pick the milder one and add a note, unless someone may be in danger.

### By category

- **harassment**: targeted insults, repeated unwanted contact, intimidation.
  One heated exchange between two people is usually *dismiss* or *note*; a
  pattern or several reporters is *suspend*.
- **hate**: attacks on people for a protected characteristic (ethnicity,
  religion, nationality, gender, sexual orientation, disability and so on).
  Slurs aimed at a person: *suspend 7 days*; dehumanising or violent hate:
  *ban*.
- **inappropriate**: sexual, graphic or otherwise unsuitable content (AirLink
  is used by young people nearby). Unwanted sexual content: *suspend* or *ban*.
  **Anything sexual involving a minor: ban and escalate** (below). Do not
  copy, save, forward or screenshot such material, even as evidence.
- **threat**: threats of violence or self-harm. Read immediately. Credible
  threat to a specific person or place, or self-harm risk: **escalate first**,
  then *ban* (threat to others) or handle with care (self-harm: do not suspend
  the person at risk just for asking for help).
- **spam**: advertising, scams, mass messages. Repeated: *suspend 7 days*;
  scams or phishing: *ban*.
- **other**: read and map to the closest category.
- **blocked** (blocks): informational; no decision required unless a pattern
  appears.
- **web** reports (from the website form): there is no peer id, only what the
  person wrote and maybe a contact email. Use it to find matching app reports
  (same name, same time) or reply by email asking for the AirLink ID shown in
  the app (template below). If it describes imminent harm, escalate.

## Acting within 24 hours

- Deadline = received time + 24h, shown on every report.
- Alerts: 12h "due in 12h", 20h "URGENT: due in 4h", 24h "OVERDUE". An overdue
  report is a broken promise to Apple and to the reporter: handle it before
  anything else and add a note explaining the delay.
- "Acted on" means a decision is recorded: *actioned* or *dismissed* with a
  reason. *In review* alone does not meet the deadline.
- Blocks have no deadline but must still be looked at regularly.

## Evidence handling and privacy

- Open only the reports you are handling. Every evidence view is recorded.
- Do not copy report text, names or peer ids into email, chat, notes apps,
  tickets or AI tools. The admin page and the audit log are the record.
- Notifications deliberately contain only the reference and category; keep it
  that way.
- Resolutions and notes should describe the decision, not repeat the content
  ("threat of violence, banned", not the threat itself).
- The free text of resolved reports is erased automatically 180 days after
  resolution, and the whole report one year after it (see BACKEND.md). If a report is needed longer
  (for example, police asked for it), record that in a note and export only
  what was asked, through the process below.
- A web reporter's contact email is only for replying about that report.

## Imminent harm and law enforcement

If a report suggests someone is in **immediate danger** (a credible threat of
violence, a self-harm risk, a child at risk):

1. Contact emergency services in the relevant country: **[EMERGENCY NUMBER /
   SERVICE FOR YOUR COUNTRY]**. AirLink usually cannot tell where a person is;
   give what you have (the reporter's own description, any place mentioned).
2. If it involves child sexual abuse material or exploitation: report to
   **[NATIONAL CHILD-PROTECTION HOTLINE: e.g. the INHOPE member hotline for
   your country, or NCMEC's CyberTipline if US law applies to you; owner to
   confirm which applies and how to file]**. Do not download, copy or forward
   the material.
3. Ban the subject's peer id. Mark the report *actioned* with a neutral
   resolution ("escalated to authorities, banned").
4. Add a note with the date, who was contacted and any case number.
5. Preserve the report: note in the audit log that it must not be purged; if
   the retention purge is close, export the row through the SQL editor to an
   encrypted location **[OWNER: where]** and record that you did.

Requests **from** law enforcement:

- Contact for requests: **[LAW-ENFORCEMENT CONTACT EMAIL]**. Legal entity
  responding: **[LEGAL ENTITY NAME AND COUNTRY]**.
- Verify the request is genuine (call the agency back through a number you
  find yourself, not one in the request).
- Disclose only what the request legally requires and what exists: peer ids,
  report text, times, decisions. There are no IP addresses, phone numbers or
  real names to give.
- Get legal advice before disclosing: **[LEGAL ADVISER CONTACT]**.
- Record every request and disclosure as a note on the related report.

## Appeals

Someone suspended may write in (through the website form or support email,
quoting their AirLink ID). Review the original reports and the audit trail.
If the decision was wrong, *Lift* the suspension with the reason "appeal
accepted: ...". Otherwise reply that the decision stands and when it ends.

## Templates

Resolutions (short, no content quoted):

- `No violation found: ordinary disagreement.`
- `Insufficient evidence; note on file.`
- `Harassment, first violation: suspended 7 days.`
- `Second violation after suspension: suspended 30 days.`
- `Threat of violence: banned; escalated to [AUTHORITY], case [NUMBER].`
- `Spam/scam: banned.`
- `Duplicate of AL-XXXX-XXXX.`
- `Acknowledged (block, no action needed).`

Reply to a web reporter (from your own mailbox, only if they gave an email):

> Thank you for your report (reference AL-XXXX-XXXX). We have reviewed it and
> [took action against the account involved / could not identify the account
> involved]. If you can, please send us the AirLink ID shown on that person's
> profile in the app, which lets us act on it. We do not share details of the
> action taken. If you or someone else is in immediate danger, contact your
> local emergency services.

Reply to an appeal:

> We reviewed the decision on AirLink ID [ID] (reference AL-XXXX-XXXX). [The
> suspension has been lifted. / The decision stands; the suspension ends on
> DATE.] [OWNER: support contact]

Note after escalation:

> Escalated on [DATE TIME UTC] to [AUTHORITY] by [NAME]; case number [NUMBER];
> report preserved at [LOCATION]; do not purge.
