import type { LegalDocument } from './types.js';

const UPDATED = '2026-12-09';
const EMAIL = 'airlinkapp.support@gmail.com';

export const termsEn: LegalDocument = {
  id: 'terms',
  lang: 'en',
  title: 'Terms of Use',
  summary:
    'The rules for using AirLink. There is zero tolerance for objectionable content and abusive behaviour, and you must accept these terms before you can talk to or play with anyone.',
  updated: UPDATED,
  sections: [
    {
      heading: '1. Who we are and what these terms cover',
      body: [
        `AirLink is made by Alejandro Newport Diaz, an individual developer ("we", "us"). You can reach us at [${EMAIL}](mailto:${EMAIL}).`,
        'These Terms of Use (the "Terms") are an agreement between you and us about your use of the AirLink app and its website. They add to Apple\'s Licensed Application End User License Agreement, which also applies when you download AirLink from the App Store. If the two conflict on something specific to AirLink\'s community rules, these Terms apply.',
        'You must accept these Terms before you can use AirLink\'s social features: finding people nearby, chatting, sharing files, watching together or playing games with someone else. If you do not agree, do not use those features.',
      ],
    },
    {
      heading: '2. Who can use AirLink',
      body: [
        'You must be at least 13 years old. If you are under the age of majority where you live, you may use AirLink only with the permission of a parent or guardian, who accepts these Terms on your behalf.',
        'You may not use AirLink if we have suspended or banned you, or if you are barred from using it under the laws that apply to you.',
      ],
    },
    {
      heading: '3. How AirLink works, and what that means for you',
      body: [
        'AirLink connects your device directly to devices near you, over Bluetooth and Wi-Fi, without a server. Your messages, photos, voice notes, files and game moves travel end-to-end encrypted to the person you chose, and we never receive a copy of them.',
        'Your display name is broadcast to AirLink users near you so that they can find you. Choose a name you are comfortable with strangers nearby seeing.',
        'Because we cannot see your conversations, we rely on you to report what breaks these Terms. When you send us a report, we receive only what is in it (see the Privacy Policy).',
      ],
    },
    {
      heading: '4. Zero tolerance: content and behaviour that are not allowed',
      body: [
        'There is no tolerance for objectionable content or abusive users. You must not use AirLink to send, share, display or encourage:',
        '- harassment, bullying, intimidation or repeated unwanted contact, including continuing to contact someone who has asked you to stop;',
        '- threats of violence or harm, or content that encourages self-harm or suicide;',
        '- hate speech: content that attacks or demeans people because of race, ethnicity, national origin, religion, disability, sex, gender identity, sexual orientation, age or any similar characteristic;',
        '- sexual content, nudity, sexual solicitation, or any sexual content involving minors (which we report to the authorities);',
        '- spam, flooding, scams, or impersonation of another person;',
        '- content or activity that is illegal, infringes someone else\'s rights (including copyright and privacy), or shares someone\'s personal information without their consent;',
        '- display names that contain any of the above or that are offensive.',
        'You must not try to get around a block, a suspension or the content filter, for example by creating a new identity, changing your name, or disguising words.',
        'You must not interfere with AirLink or other people\'s devices: no modified clients, no sending malformed data, no attempts to break the encryption or the pairing check, and no automated use.',
      ],
    },
    {
      heading: '5. Filtering, reporting and blocking',
      body: [
        'AirLink filters text on your device. Messages, names and game entries that contain abusive language, threats, hate speech or sexual content are not sent, and the same check hides such content when it arrives from someone else. The filter cannot understand everything, which is why reporting and blocking exist.',
        'You can report a message or a person from the conversation, from their profile, from a game, or from the list of people nearby. A report includes a category, anything you choose to add, and the content you are reporting.',
        'You can block anyone at any time. Blocking takes effect immediately on your device: their messages disappear from your screen, they can no longer connect to you, message you, invite you to games or see you as available, and the block stays in place after the app is closed or the device restarts. When you block someone, we are also notified, so that we can look into abuse.',
        'If your device has no internet connection, your report is kept securely on your device and is sent automatically the next time AirLink is open with a connection. The app always shows whether a report is waiting or has been received by us.',
      ],
    },
    {
      heading: '6. What we do with reports, and our 24-hour commitment',
      body: [
        'We review every report within 24 hours of receiving it. We may remove a user from AirLink, by suspending or permanently banning their identity, when they break these Terms.',
        'A suspension or ban is published to every AirLink installation the next time it is online. A suspended or banned identity cannot use AirLink\'s social features, and other devices refuse to connect to it.',
        'Content you send lives only on your device and the device of the person you sent it to, so we cannot delete it from someone else\'s phone. What we can and do remove is the sender: their access to AirLink.',
        'Where content suggests a risk to someone\'s life or safety, or involves the sexual exploitation of a child, we may report it to the competent authorities.',
      ],
    },
    {
      heading: '7. Consequences of breaking these Terms',
      body: [
        'Depending on how serious the breach is, we may: warn you; suspend your identity for a period; permanently ban your identity; and report illegal content to the authorities. A serious breach, such as threats, hate speech or sexual content involving minors, leads to an immediate permanent ban.',
        'If you believe a decision was wrong, email us with your report reference or your AirLink ID (shown in Settings → Data Management) and we will review it.',
      ],
    },
    {
      heading: '8. Your content and your responsibilities',
      body: [
        'You keep the rights to what you send. You are responsible for it, and you confirm that you have the right to share it.',
        'You are responsible for the people you choose to connect to. Confirm the six-digit code on first meeting, and do not connect to people you do not trust.',
      ],
    },
    {
      heading: '9. The app and its source code',
      body: [
        'AirLink\'s source code is published under the MIT License. That licence covers the code; these Terms cover your use of the app and of the community. The names "AirLink" and its icon are not licensed for use by others in a way that suggests they are us.',
      ],
    },
    {
      heading: '10. Optional services',
      body: [
        'If you turn them on in Settings, AirLink sends anonymous usage analytics and crash reports to help us improve it. Both are off unless you switch them on and can be switched off at any time. Details are in the Privacy Policy.',
      ],
    },
    {
      heading: '11. No warranty and limits of liability',
      body: [
        'AirLink is provided "as is". Radio conditions, other devices and the operating system are outside our control, so we cannot promise that a connection will always work, that every message will arrive, or that the filter will catch everything.',
        'To the extent the law allows, we are not liable for indirect or consequential loss, or for content sent by other users. Nothing in these Terms limits liability that cannot be limited by law, or your statutory rights as a consumer.',
      ],
    },
    {
      heading: '12. Ending your use',
      body: [
        'You can stop using AirLink at any time and delete your data in Settings → Data Management, or by deleting the app. We can suspend or end your access if you break these Terms.',
      ],
    },
    {
      heading: '13. Changes to these Terms',
      body: [
        'When we change these Terms in a way that matters, the version date changes and AirLink asks you to accept the new version before you use its social features again. Past versions are listed in the changelog on our website.',
      ],
    },
    {
      heading: '14. Law and contact',
      body: [
        'These Terms are governed by the laws that apply to the developer\'s place of residence, without depriving you of the protection of mandatory consumer laws of the country where you live, whose courts you may also use.',
        `Questions, appeals or legal notices: [${EMAIL}](mailto:${EMAIL}).`,
      ],
    },
  ],
};

export const communityEn: LegalDocument = {
  id: 'community',
  lang: 'en',
  title: 'Community Guidelines',
  summary: 'AirLink is for people near each other. Treat them the way you would face to face.',
  updated: UPDATED,
  sections: [
    {
      heading: 'Be someone people are glad to sit next to',
      body: [
        'AirLink connects you to people who are physically near you: on the same plane, train, campsite or classroom. These guidelines are part of the Terms of Use, and breaking them can get you suspended or banned.',
      ],
    },
    {
      heading: 'Not allowed, ever',
      body: [
        '- Harassment or bullying, including messaging someone who has asked you to stop.',
        '- Hate speech against any group of people.',
        '- Threats, violence, or encouraging anyone to hurt themselves.',
        '- Sexual content, nudity or sexual requests. Anything sexual involving a minor is reported to the authorities.',
        '- Spam, flooding, scams and pretending to be someone else.',
        '- Sharing someone\'s private information or photos without their consent.',
        '- Offensive display names.',
        '- Getting around a block, a suspension or the filter.',
      ],
    },
    {
      heading: 'If something goes wrong',
      body: [
        '- Block: from a message, a conversation, a game or the nearby list. It is instant and permanent until you undo it in Settings → Blocked Users.',
        '- Report: tell us what happened. Reports are reviewed within 24 hours of reaching us. With no internet, the report waits on your phone and is sent as soon as you are back online; the app shows you which.',
        '- If you are in danger, contact local emergency services first.',
      ],
    },
    {
      heading: 'What happens to people who break the rules',
      body: [
        'A warning, a temporary suspension or a permanent ban, depending on what happened. A suspended identity is refused by every AirLink device once that device has been online.',
      ],
    },
  ],
};

export const privacyEn: LegalDocument = {
  id: 'privacy',
  lang: 'en',
  title: 'Privacy Policy',
  summary:
    'AirLink has no accounts and no servers for your conversations. What you send goes straight to the person you chose. We only receive data when you report or block someone, and, if you switch them on, anonymous analytics and crash reports.',
  updated: UPDATED,
  sections: [
    {
      heading: '1. Who is responsible',
      body: [
        `The controller of the personal data described here is Alejandro Newport Diaz, the developer of AirLink. Contact: [${EMAIL}](mailto:${EMAIL}).`,
      ],
    },
    {
      heading: '2. What stays on your device',
      body: [
        'These are stored only on your device and are never sent to us:',
        '- your display name and avatar colour;',
        '- your identity key, kept in the iOS Keychain, from which your AirLink ID is derived;',
        '- your messages, photos, voice notes and files, your friends list, game history, blocked users, pending reports and settings.',
        'Deleting the app, or using Settings → Data Management → Delete Local Data, removes them. iOS may keep Keychain items after the app is deleted; Delete Local Data removes the identity key too.',
      ],
    },
    {
      heading: '3. What goes to people near you',
      body: [
        '- Your display name and a random identifier that changes every time the app starts are broadcast over Bluetooth and the local network so nearby AirLink users can find you.',
        '- When you connect to someone, your AirLink ID, public key, display name and app version are exchanged with them, and everything you send them (messages, photos, voice notes, files, game moves) goes directly to their device, end-to-end encrypted. We are not a party to it and receive no copy.',
      ],
    },
    {
      heading: '4. Reports and blocks (sent to us)',
      body: [
        'When you report someone or block them, AirLink sends our moderation service: a report reference; the category; anything you write; the content you are reporting (for example the text of the message); the AirLink ID and display name of the person reported; your AirLink ID and public key, with a signature proving the report came from your device; the app version and platform; and the time.',
        'We use this only to keep AirLink safe: to review the report, to suspend or ban people who break the Terms of Use, to handle appeals, and, where the law requires or someone is in danger, to inform the authorities. The legal basis is our legitimate interest in, and our obligation to, provide a safe service.',
        'Report content (your description and the reported text) is deleted 180 days after the report is closed. The record of a decision (the AirLink ID concerned, the decision and its date) is kept while a suspension or ban is in force and for one year afterwards, so that repeated abuse can be recognised.',
        'If your device is offline, the report is stored on your device and sent when it is next online. We do not store the IP address a report comes from. For reports sent from the website form, a salted one-way hash of it is kept for 24 hours to limit abuse, then deleted.',
        'Reports from the website form may include an email address you choose to give us, used only to reply to you.',
      ],
    },
    {
      heading: '5. The list of suspended identities',
      body: [
        'When online, AirLink downloads a signed list of suspended or banned AirLink IDs from our moderation service, so that your device refuses them. The request carries no personal data beyond what any internet request carries.',
      ],
    },
    {
      heading: '6. Optional analytics (off unless you turn it on)',
      body: [
        'If you switch on "Share Usage Analytics", AirLink sends PostHog, our analytics provider, anonymous events about how the app is used: which screens and features are opened, which games are started and finished, whether connections succeed, and how long things take, together with a random installation identifier, the app version, the iOS version, the device model and the language.',
        'Analytics never include your name, your AirLink ID, the names of people you meet, the content of anything you send, reports, contacts, Bluetooth identifiers or your location. Session recording and automatic capture of what you type are switched off, and the provider is asked not to record location from your IP address.',
        'The legal basis is your consent, which you can withdraw at any time in Settings → Privacy; switching it off stops sending immediately and resets the random identifier. Analytics events are kept for up to 12 months.',
      ],
    },
    {
      heading: '7. Optional crash reports (off unless you turn it on)',
      body: [
        'If you switch on "Share Crash Reports", AirLink sends Sentry, our error-monitoring provider, technical reports when the app crashes, freezes or hits an error: the error and where in the code it happened, the device model, the iOS version, the app version, memory and battery state, and a trail of recent app events with no content in it.',
        'Crash reports never include your messages, names, AirLink IDs, reports, photos or screenshots of the app. The legal basis is your consent, which you can withdraw in Settings → Privacy. Crash reports are kept for up to 90 days.',
      ],
    },
    {
      heading: '8. Permissions',
      body: [
        '- Bluetooth and Local Network: to find and talk to devices near you.',
        '- Camera: to scan a friend\'s QR code and take photos you choose to send.',
        '- Microphone: to record voice messages you choose to send.',
        '- Photos: to pick photos you choose to send.',
        '- Notifications: to tell you about new messages and invitations.',
        'Each is asked for only when needed and can be changed in iOS Settings. AirLink does not use your location.',
      ],
    },
    {
      heading: '9. Who processes data for us',
      body: [
        '- Supabase (moderation service: reports, decisions, suspension list), hosted in the European Union.',
        '- PostHog (optional analytics), EU cloud.',
        '- Sentry (optional crash reports), EU data region.',
        'They process data only on our instructions. Notifications we receive about new reports contain only the reference and category, never the report content. We do not sell personal data, show ads, or track you across other apps or websites.',
      ],
    },
    {
      heading: '10. Your rights',
      body: [
        'You can ask us to access, correct or delete personal data we hold about you, to restrict or object to its use, or for a copy of it, and you can withdraw consent at any time. Because there are no accounts, include your AirLink ID (Settings → Data Management) or your report reference so that we can find it.',
        `Write to [${EMAIL}](mailto:${EMAIL}); we answer within one month. You can also complain to your data protection authority.`,
      ],
    },
    {
      heading: '11. Children',
      body: [
        'AirLink is not directed to children under 13 and we do not knowingly collect their data. If you believe a child has sent us a report or other data, contact us and we will delete it.',
      ],
    },
    {
      heading: '12. Security',
      body: [
        'Connections between devices use modern end-to-end encryption, and the first meeting is confirmed with a six-digit code or a QR code. Reports travel over HTTPS and are stored with access limited to the developer.',
      ],
    },
    {
      heading: '13. Changes',
      body: [
        'If this policy changes, the date above changes and the app tells you about anything significant. This policy always describes what the current version of the app does.',
      ],
    },
  ],
};
