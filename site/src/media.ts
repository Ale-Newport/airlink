/**
 * Every picture and recording the site shows, in one place.
 *
 * Swapping a screenshot is a data change: put the new PNG anywhere in the repo
 * (new screens belong in site/assets/media/screens/), point an entry's
 * `source` at it, fix its `alt`, run `pnpm site:media` to regenerate the
 * optimised copies, and commit them. The build refuses to run when a source
 * has changed since its copies were made.
 *
 * Which picture appears where is decided by SLOTS below, not by the pages.
 *
 * Everything here is real and made on the iOS Simulator: two simulated devices
 * (an iPhone 17 Pro and an iPad Air 11") running the Release build and
 * talking to each other over the local network, captured with `xcrun simctl
 * io`. The simulator has no Bluetooth radio, which is why the Home tab says so.
 * Raw recordings are kept out of git.
 */

export interface ScreenImage {
  /** Repo-relative path of the full-size PNG (portrait iPhone screenshot). */
  readonly source: string;
  readonly alt: string;
}

export interface Clip {
  /** Repo-relative H.264 MP4 (no audio). */
  readonly mp4: string;
  /** Optional AV1 WebM of the same footage, offered first. */
  readonly webm?: string;
  /** Repo-relative poster image; optimised copies are generated. */
  readonly poster: string;
  readonly width: number;
  readonly height: number;
  /** Text equivalent of the footage. Loops are silent, so this is the whole story. */
  readonly description: string;
  readonly device: 'iphone' | 'ipad';
}

export const SCREENS = {
  welcome: {
    source: 'site/assets/media/screens/welcome.png',
    alt: 'AirLink’s welcome screen: “Stay connected wherever you go. No signal. No Wi-Fi. No problem.” with a Get started button.',
  },
  pairing: {
    source: 'site/assets/media/screens/pairing.png',
    alt: 'First meeting with Lola: the screen shows the six-digit code 553 611 and asks “Do these numbers match?”, with the buttons They match and They don’t match.',
  },
  chat: {
    source: 'site/assets/media/screens/chat.png',
    alt: 'A chat with Lola, connected locally: “Hey Lola”, her reply “Hi Maria, want to play?” and the answer “Sure thing”, each marked Read.',
  },
  play: {
    source: 'site/assets/media/screens/play.png',
    alt: 'The Play tab: a Surprise us button, length filters, and game tiles such as Tic-Tac-Toe, Reaction, Darts and Rock Paper Scissors in the Quick group.',
  },
  fourInARow: {
    source: 'site/assets/media/screens/fourInARow.png',
    alt: 'A game of Four in a Row against Lola: three blue discs in the bottom row, black discs beside and above them, and the prompt “Tap a column to drop a disc.”',
  },
} as const satisfies Record<string, ScreenImage>;

export type ScreenId = keyof typeof SCREENS;

export const CLIPS = {
  hero: {
    mp4: 'site/assets/media/clips/hero.mp4',
    webm: 'site/assets/media/clips/hero.webm',
    poster: 'site/assets/media/clips/hero-poster.png',
    width: 590,
    height: 1282,
    device: 'iphone',
    description:
      'Screen recording of a chat with Lola, connected locally. A typing indicator appears, her message “Hi Maria, want to play?” arrives, and the reply “Sure thing” is typed and sent and marked Read.',
  },
  pair: {
    mp4: 'site/assets/media/clips/pair.mp4',
    webm: 'site/assets/media/clips/pair.webm',
    poster: 'site/assets/media/clips/pair-poster.png',
    width: 400,
    height: 870,
    device: 'iphone',
    description:
      'Screen recording: the Home tab lists Lola as a new device; tapping Connect shows “This is the first time these two phones have met”, then the six-digit code 553 611 and “Do these numbers match?”, with They match and They don’t match.',
  },
  game: {
    mp4: 'site/assets/media/clips/game.mp4',
    webm: 'site/assets/media/clips/game.webm',
    poster: 'site/assets/media/clips/game-poster.png',
    width: 400,
    height: 870,
    device: 'iphone',
    description:
      'Screen recording: from the Play tab Four in a Row is chosen, the invitation reaches Lola and is accepted, and both players drop discs in turn until four blue discs line up along the bottom and the screen says You won, with Rematch and Leave game.',
  },
  ipad: {
    mp4: 'site/assets/media/clips/ipad.mp4',
    webm: 'site/assets/media/clips/ipad.webm',
    poster: 'site/assets/media/clips/ipad-poster.png',
    width: 960,
    height: 668,
    device: 'ipad',
    description:
      'Screen recording on an iPad held landscape, with AirLink full screen. Lola connects to Maria from the Home tab, picks Tic-Tac-Toe from the game list, Maria accepts on her iPhone, and the game ends with three noughts down the middle and You won.',
  },
} as const satisfies Record<string, Clip>;

export type ClipId = keyof typeof CLIPS;

/** Which media fills which place on the site. Change a slot, not a page. */
export const SLOTS = {
  heroPhone: { clip: 'hero' },
  heroCompanion: { screen: 'fourInARow' },
  offline: { screen: 'welcome' },
  pairing: { clip: 'pair' },
  chat: { screen: 'chat' },
  games: { clip: 'game' },
  ipad: { clip: 'ipad' },
  supportPairing: { screen: 'pairing' },
} as const satisfies Record<string, { clip: ClipId } | { screen: ScreenId }>;

/** Widths generated for each screenshot, in CSS-pixel-doubled steps. */
export const SCREEN_WIDTHS = [360, 720] as const;
