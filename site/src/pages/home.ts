import { games, isReleased, REPO, siteUrl, appStoreLink, DEVELOPER, SUPPORT_EMAIL } from '../content.ts';
import { ALL_FAQ } from '../faq.ts';
import { gameArtSvg } from '../gameArt.ts';
import { esc, icon, inline, slotMarkup, u } from '../html.ts';
import { appStoreBlock, type Page } from '../layout.ts';
import { SLOTS } from '../media.ts';
import { categoryKey, CATEGORY_ORDER } from './games.ts';

/** The icon's three arcs, drawn at any size. Opacities follow the icon: 1, .72, .44. */
export function arcs(className: string): string {
  return `<svg class="${className}" viewBox="0 0 120 200" aria-hidden="true" focusable="false">
<path class="arc arc-1" d="M20 66 A 42 42 0 0 1 20 134"/>
<path class="arc arc-2" d="M44 45 A 68 68 0 0 1 44 155"/>
<path class="arc arc-3" d="M68 24 A 94 94 0 0 1 68 176"/>
</svg>`;
}

function hero(): string {
  return `<section class="hero" aria-labelledby="hero-title">
<div class="hero-stage">
<div class="hero-node hero-node-a">${slotMarkup(SLOTS.heroPhone, { eager: true, label: 'recording of AirLink in airplane mode' })}${arcs('hero-arcs')}</div>
<div class="hero-copy">
<h1 id="hero-title"><span>Two phones.</span> <span>No signal.</span> <span>Still together.</span></h1>
<p class="hero-lede">AirLink lets two iPhones find each other and chat, send photos and voice notes, play 28 two-player games, share files and watch a video in sync. It runs over Bluetooth and Apple’s peer-to-peer Wi-Fi, with no internet, no account and no server.</p>
<div class="hero-actions">
${isReleased ? appStoreBlock('en', 'onBrand') : ''}
<a class="button button-on-brand" href="${u('demo/')}">Try the real protocol in your browser</a>
${isReleased ? '' : appStoreBlock('en', 'onBrand')}
</div>
</div>
<div class="hero-node hero-node-b"><span class="hero-ring" aria-hidden="true"></span>${slotMarkup(SLOTS.heroCompanion, { eager: true, sizes: '(min-width: 1024px) 280px, 38vw' })}</div>
</div>
</section>`;
}

function offline(): string {
  const lanes = [
    {
      id: 'ble',
      icon: 'bluetooth',
      name: 'Bluetooth Low Energy',
      when: 'Always on the path',
      text: 'The phones find each other over Bluetooth, and everything works over it alone, only slower: a photo can take minutes, and the app tells you so.',
    },
    {
      id: 'awdl',
      icon: 'wifi',
      name: 'Apple peer-to-peer Wi-Fi',
      when: 'Between iPhones, when Wi-Fi is switched on',
      text: 'A direct Wi-Fi link from one iPhone to the other, with no router and no network to join. Photos and files move in seconds instead of minutes.',
    },
    {
      id: 'lan',
      icon: 'router',
      name: 'The local network',
      when: 'When both phones are on the same one',
      text: 'At home or in a hotel, AirLink can use the Wi-Fi network you are both on. It stays inside that network; nothing goes out to the internet.',
    },
  ];
  return `<section class="band band-night" id="how" aria-labelledby="offline-title">
<div class="wrap">
<div class="split split-media-first">
<div class="split-media">${slotMarkup(SLOTS.offline, { label: 'recording of airplane mode being switched on' })}</div>
<div class="split-copy">
<h2 id="offline-title">Airplane mode on. Still connected.</h2>
<p class="section-lede">In the recording, airplane mode goes on and the friend nearby stays connected. iOS lets you switch Bluetooth back on in airplane mode, and that is all AirLink needs.</p>
<ul class="places">
<li>${icon('plane')}<div><h3>On a plane</h3><p>Chat and play with the person in the next seat, with the cabin Wi-Fi switched off.</p></div></li>
<li>${icon('tunnel')}<div><h3>Underground</h3><p>Metro tunnels, basements and car parks, where there are no bars at all.</p></div></li>
<li>${icon('mountain')}<div><h3>Out of coverage</h3><p>Valleys, campsites and trips abroad with no data plan, or a network that has given up.</p></div></li>
</ul>
</div>
</div>
<div class="radios" data-radios>
<h3 class="radios-title">How the two phones reach each other</h3>
<ol class="radio-lanes">
${lanes
  .map(
    (l) => `<li class="lane lane-${l.id}">
<div class="lane-head">${icon(l.icon)}<p><strong>${l.name}</strong><span>${l.when}</span></p></div>
<div class="lane-line" aria-hidden="true"><span class="lane-node"></span><span class="lane-track"><span class="lane-pulse"></span></span><span class="lane-node"></span></div>
<p class="lane-text">${l.text}</p>
</li>`,
  )
  .join('\n')}
</ol>
<p class="radios-note">AirLink picks the best link that is available and moves between them without dropping the conversation. There is no AirLink server on any of these paths.</p>
</div>
</div>
</section>`;
}

function pairing(): string {
  return `<section class="band band-plain" aria-labelledby="pair-title">
<div class="wrap">
<div class="split">
<div class="split-copy">
<h2 id="pair-title">Six digits, the first time you meet.</h2>
<p class="section-lede">When two phones meet for the first time, both show the same six-digit code. If the codes match, nobody is listening in between. You can scan the other phone’s QR code instead.</p>
<p class="code-moment" aria-label="Example code from the recording: 080 705"><span>080</span><span>705</span></p>
<dl class="spec">
<div><dt>Identity</dt><dd>Ed25519 key, made on your phone</dd></div>
<div><dt>Key exchange</dt><dd>X25519</dd></div>
<div><dt>Encryption</dt><dd>ChaCha20-Poly1305, end to end</dd></div>
<div><dt>Account</dt><dd>None. No phone number, no email.</dd></div>
</dl>
</div>
<div class="split-media">${slotMarkup(SLOTS.pairing, { label: 'recording of two phones pairing' })}</div>
</div>
</div>
</section>`;
}

function chat(): string {
  const things = [
    ['message', 'Messages', 'Text, with replies and reactions.'],
    ['photo', 'Photos', 'Pick one from your library or take one with the camera.'],
    ['mic', 'Voice notes', 'Record a message and send it in the chat.'],
    ['file', 'Files', 'Send a file from your phone in Share.'],
    ['play', 'Watch together', 'Sync plays a video from one phone in step on both.'],
  ] as const;
  return `<section class="band band-surface" aria-labelledby="chat-title">
<div class="wrap">
<div class="split split-media-first">
<div class="split-media">${slotMarkup(SLOTS.chat, { sizes: '(min-width: 1024px) 300px, 60vw' })}</div>
<div class="split-copy">
<h2 id="chat-title">Everything you would send anyway, sent next door.</h2>
<p class="section-lede">Chat works the way you expect from a messaging app. The difference is where it goes: to the other phone, and nowhere else.</p>
<ul class="features">
${things.map(([i, h, p]) => `<li>${icon(i)}<div><h3>${h}</h3><p>${p}</p></div></li>`).join('\n')}
</ul>
</div>
</div>
</div>
</section>`;
}

function gamesWall(): string {
  const byCat = new Map<string, typeof games[number][]>();
  for (const g of games) {
    const list = byCat.get(g.category) ?? [];
    list.push(g);
    byCat.set(g.category, list);
  }
  const groups = CATEGORY_ORDER.filter((c) => byCat.has(c));
  return `<section class="band band-plain" id="games" aria-labelledby="games-title">
<div class="wrap">
<div class="games-head">
<h2 id="games-title">28 games for two, built into the app.</h2>
<p class="section-lede">Board games, quick duels, word games, trivia and real-time games like Air Hockey. Every one is written for AirLink, ships inside the app and plays with no connection to anything but the other phone.</p>
<a class="button" href="${u('games/')}">Browse all 28 games</a>
</div>
<div class="games-layout">
<div class="games-clip">${slotMarkup(SLOTS.games, { label: 'recording of a game of tic-tac-toe' })}</div>
<div class="game-wall">
${groups
  .map(
    (cat) => `<div class="wall-group" data-cat="${categoryKey(cat)}"><h3>${esc(cat)}</h3><ul>
${(byCat.get(cat) ?? [])
  .map(
    (g) =>
      `<li><a class="tile" href="${u(`games/${g.id}/`)}"><span class="tile-art">${gameArtSvg(g.id)}</span><span class="tile-name">${esc(g.name)}</span><span class="tile-meta">${g.typicalMinutes} min</span></a></li>`,
  )
  .join('')}
</ul></div>`,
  )
  .join('\n')}
</div>
</div>
</div>
</section>`;
}

function safety(): string {
  return `<section class="band band-surface" id="safety" aria-labelledby="safety-title">
<div class="wrap">
<h2 id="safety-title">Private by construction, safe by default.</h2>
<div class="ledger">
<div class="ledger-col">
<h3>Privacy</h3>
<ul>
<li>${icon('lock')}<p><strong>No server in the middle.</strong> Messages, photos and moves go from one phone to the other, encrypted end to end.</p></li>
<li>${icon('key')}<p><strong>No account.</strong> No phone number, no email, no password. Your identity is a key on your phone.</p></li>
<li>${icon('chart')}<p><strong>Analytics off by default.</strong> Anonymous usage analytics only if you turn them on.</p></li>
<li>${icon('bug')}<p><strong>Crash reports off by default.</strong> Sent only if you opt in, and you can change your mind in Settings.</p></li>
</ul>
<p class="ledger-links"><a href="${u('privacy/')}">Privacy policy</a><a href="${u('privacy-choices/')}">Privacy choices</a></p>
</div>
<div class="ledger-col">
<h3>Safety</h3>
<ul>
<li>${icon('terms')}<p><strong>Terms first.</strong> Chat and the other social features open after you accept the Terms of Use.</p></li>
<li>${icon('filter')}<p><strong>A filter on the phone.</strong> Abusive text in English and Spanish is blocked on the device, with no network.</p></li>
<li>${icon('flag')}<p><strong>Report a message or a person.</strong> The report is saved at once and sent to moderation when your phone next has internet.</p></li>
<li>${icon('block')}<p><strong>Block anyone.</strong> Immediate, on your phone, and it stays until you undo it.</p></li>
</ul>
<p class="ledger-links"><a href="${u('safety/')}">How safety works</a><a href="${u('report/')}">Report a problem</a></p>
</div>
</div>
</div>
</section>`;
}

function devices(): string {
  return `<section class="band band-plain" aria-labelledby="devices-title">
<div class="wrap">
<h2 id="devices-title">Made for iPhone.</h2>
<div class="devices">
<div class="devices-media">${slotMarkup(SLOTS.ipad, { label: 'recording of AirLink on an iPad' })}</div>
<ul class="device-list">
<li>${icon('phone')}<div><h3>iPhone</h3><p>iOS 18 or later. This is what AirLink is designed for.</p></div></li>
<li>${icon('tablet')}<div><h3>iPad</h3><p>Runs the iPhone app in compatibility mode, in a phone-sized window, as in the recording.</p></div></li>
<li>${icon('laptop')}<div><h3>Mac with Apple silicon</h3><p>Runs the iPhone app in compatibility mode too.</p></div></li>
</ul>
</div>
</div>
</section>`;
}

function demoBand(): string {
  return `<section class="band band-brand band-compact" aria-labelledby="demo-title">
<div class="wrap demo-band">
${arcs('demo-arcs')}
<div>
<h2 id="demo-title">Run the real protocol in your browser.</h2>
<p>The live demo runs AirLink’s own protocol code between simulated phones: the handshake, encryption, packet loss, reconnects and the move from Bluetooth to Wi-Fi. Nothing in it touches a network.</p>
</div>
<a class="button button-on-brand" href="${u('demo/')}">Open the live demo</a>
</div>
</section>`;
}

function faqTeaser(): string {
  const picks = ALL_FAQ.filter((f) => f.teaser);
  return `<section class="band band-plain" aria-labelledby="faq-title">
<div class="wrap faq-teaser">
<div>
<h2 id="faq-title">Questions people ask first.</h2>
<p><a class="text-link" href="${u('faq/')}">Read all the questions</a></p>
</div>
<div class="faq-list">
${picks.map((f) => `<details><summary>${esc(f.q)}</summary>${f.a.map((p) => `<p>${inline(p)}</p>`).join('')}</details>`).join('\n')}
</div>
</div>
</section>`;
}

function close(): string {
  return `<section class="band band-close" aria-labelledby="close-title">
<div class="wrap close">
<h2 id="close-title">${isReleased ? 'AirLink is on the App Store.' : 'Coming to the App Store.'}</h2>
<p>${isReleased ? 'Download it on two iPhones and open it side by side.' : 'AirLink is in Apple’s App Review. Until then, read the code, try the protocol, or ask a question.'}</p>
<div class="close-actions">
${isReleased ? appStoreBlock('en', 'onPlain') : ''}
<a class="button button-quiet" href="${REPO}" rel="noopener">${icon('github')}Read the source on GitHub</a>
<a class="button button-quiet" href="${u('support/')}">Get help</a>
</div>
</div>
</section>`;
}

export function homePage(): Page {
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'AirLink',
    applicationCategory: 'SocialNetworkingApplication',
    operatingSystem: 'iOS 18 or later',
    description:
      'Two nearby iPhones chat, play 28 two-player games, share files and watch a video in sync over Bluetooth and peer-to-peer Wi-Fi, with no internet, no account and no server. End-to-end encrypted.',
    url: siteUrl(),
    image: siteUrl('assets/media/generated/og.jpg'),
    screenshot: siteUrl('assets/media/generated/screen-chat-720.png'),
    author: { '@type': 'Person', name: DEVELOPER },
    license: 'https://opensource.org/licenses/MIT',
    ...(isReleased && appStoreLink ? { downloadUrl: appStoreLink, installUrl: appStoreLink } : {}),
    sameAs: [REPO],
    email: SUPPORT_EMAIL,
  };
  return {
    path: '',
    title: 'AirLink: chat and play with the phone next to you, no signal needed',
    description:
      'Two nearby iPhones chat, send photos and voice notes, play 28 two-player games, share files and watch a video in sync over Bluetooth and peer-to-peer Wi-Fi. No internet, no account, end-to-end encrypted.',
    body: [hero(), offline(), pairing(), chat(), gamesWall(), safety(), devices(), demoBand(), faqTeaser(), close()].join('\n'),
    jsonLd: [ld],
    bodyClass: 'home',
    inSitemap: true,
  };
}
