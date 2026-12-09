/**
 * Questions and answers. Shared by the home page teaser, /faq/ and its
 * FAQPage structured data, so the three never disagree. Answers may contain
 * [text](/path/) links; every statement here must be true of the app today.
 */
export interface Faq {
  readonly q: string;
  readonly a: readonly string[];
  /** Shown on the home page. */
  readonly teaser?: boolean;
}

export const FAQ_GROUPS: readonly { readonly title: string; readonly id: string; readonly items: readonly Faq[] }[] = [
  {
    title: 'The basics',
    id: 'basics',
    items: [
      {
        q: 'Does AirLink really work with no signal?',
        teaser: true,
        a: [
          'Yes. The two phones talk to each other directly: over Bluetooth Low Energy, and between iPhones also over Apple’s peer-to-peer Wi-Fi. When both phones are on the same Wi-Fi network, AirLink can use that too. None of it needs the internet, a mobile network or a server.',
        ],
      },
      {
        q: 'Can I use it in airplane mode?',
        teaser: true,
        a: [
          'Yes. Turn on airplane mode, then switch Bluetooth back on from Control Center or Settings; iOS lets you do that. AirLink needs Bluetooth. Switching Wi-Fi back on as well is optional and gives the phones a faster link, without joining any network.',
        ],
      },
      {
        q: 'How close do the phones need to be?',
        a: [
          'Close enough for Bluetooth: AirLink is made for people who are together, such as two friends in the same room or sitting side by side. Walls and other obstacles shorten the range. If the link drops, move closer; the conversation picks up where it left off.',
        ],
      },
      {
        q: 'Which devices can run it?',
        teaser: true,
        a: [
          'An iPhone with iOS 18 or later. The same iPhone app also runs on iPad, and on a Mac with Apple silicon, in iPhone compatibility mode: in a phone-sized window rather than a layout made for those screens.',
          'AirLink is not available for Android.',
        ],
      },
      {
        q: 'When can I download it?',
        a: ['AirLink is in Apple’s App Review. This site will link to the App Store listing the day it is live.'],
      },
    ],
  },
  {
    title: 'Privacy and security',
    id: 'privacy',
    items: [
      {
        q: 'Is it encrypted?',
        teaser: true,
        a: [
          'Yes, end to end. Each phone has its own Ed25519 identity key; two phones agree a session key with X25519 and encrypt everything with ChaCha20-Poly1305. The first time two phones meet, both show the same six-digit code (or one scans the other’s QR code), so you can be sure nobody is in the middle.',
        ],
      },
      {
        q: 'Do I need an account or a phone number?',
        a: ['No. You choose a name and a colour on your phone. There is no sign-up, no phone number and no email address.'],
      },
      {
        q: 'Does AirLink collect data about me?',
        a: [
          'Your chats, photos, games and files stay on the two phones involved; there is no AirLink server they go through. AirLink has no analytics and no crash reporting. We only receive what you send us when you report or block someone. See the [privacy policy](/privacy/).',
        ],
      },
      {
        q: 'How do I delete my data?',
        a: ['Use Delete All Data on This Phone in Settings → Your Data, or delete the app. If you sent a report to moderation, you can ask for it to be deleted by email. Details are on [Data deletion](/data-deletion/).'],
      },
    ],
  },
  {
    title: 'Safety',
    id: 'safety',
    items: [
      {
        q: 'What if someone is abusive?',
        a: [
          'Block them: it takes effect at once, on your phone, and lasts until you unblock them. You can also report a message or a person. AirLink filters abusive text in English and Spanish on the device. See [Safety](/safety/).',
        ],
      },
      {
        q: 'Do reports work offline?',
        a: [
          'A report is saved on your phone straight away and sent to the developer’s moderation service the next time your phone has internet. Until then the app shows it as waiting. Reports are reviewed within 24 hours of arriving.',
        ],
      },
    ],
  },
  {
    title: 'Games, chat and sharing',
    id: 'features',
    items: [
      {
        q: 'How many games are there?',
        a: ['28 two-player games, from Tic-Tac-Toe and Chess to Air Hockey and trivia. Every one is built into the app and plays offline. The [catalogue](/games/) lists them all.'],
      },
      {
        q: 'Can more than two people play?',
        a: ['Every game is for exactly two phones.'],
      },
      {
        q: 'What can I send?',
        a: ['Text, photos, voice notes, replies and reactions in chat, and files of your choice in Share. Sync lets you both watch a video from one phone, in step.'],
      },
      {
        q: 'Is the code open?',
        a: ['Yes. AirLink’s source is on [GitHub](https://github.com/Ale-Newport/airlink) under the MIT licence, and the [live demo](/demo/) runs the real protocol in your browser.'],
      },
    ],
  },
];

export const ALL_FAQ: readonly Faq[] = FAQ_GROUPS.flatMap((g) => g.items);
