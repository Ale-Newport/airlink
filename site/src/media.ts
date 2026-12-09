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
 * Everything here is real: App Store screenshots of the shipping app, and
 * screen recordings made on an iPhone and an iPad (raw files kept out of git).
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
    source: 'docs/app-store-screenshots/1-no-signal-no-problem.png',
    alt: 'AirLink’s welcome screen: “Stay connected wherever you go. No signal. No Wi-Fi. No problem.” with a Get started button.',
  },
  pairing: {
    source: 'docs/app-store-screenshots/2-private-by-construction.png',
    alt: 'First meeting with Maria: the screen shows the six-digit code 124 920 and asks “Do these numbers match?”, with the buttons They match and They don’t match.',
  },
  chat: {
    source: 'docs/app-store-screenshots/3-chat-with-photos.png',
    alt: 'A chat with Maria, connected locally: she writes “No signal up here at all. Look at this view!” with a photo of a waterfall, and the reply reads “Wow! It reached me with zero bars.”',
  },
  play: {
    source: 'docs/app-store-screenshots/4-games-to-play-together.png',
    alt: 'The Play tab: a Surprise us button, length filters, and game tiles such as Tic-Tac-Toe, Reaction, Darts and Rock Paper Scissors grouped into Quick and Strategy.',
  },
  fourInARow: {
    source: 'docs/app-store-screenshots/5-play-face-to-face.png',
    alt: 'A game of Four in a Row against Maria, with blue and black discs on the board and the prompt “Tap a column to drop a disc.”',
  },
} as const satisfies Record<string, ScreenImage>;

export type ScreenId = keyof typeof SCREENS;

export const CLIPS = {
  hero: {
    mp4: 'docs/media/demo.mp4',
    webm: 'site/assets/media/clips/hero.webm',
    poster: 'docs/media/demo-poster.jpg',
    width: 590,
    height: 1282,
    device: 'iphone',
    description:
      'Screen recording of AirLink on an iPhone in airplane mode, in dark mode. It finds a nearby phone, confirms a six-digit code, chats, sends a photo taken with the camera and plays a game of tic-tac-toe.',
  },
  airplane: {
    mp4: 'site/assets/media/clips/airplane.mp4',
    webm: 'site/assets/media/clips/airplane.webm',
    poster: 'site/assets/media/clips/airplane-poster.png',
    width: 400,
    height: 872,
    device: 'iphone',
    description:
      'Screen recording: Control Center opens and airplane mode is switched on. Back in AirLink, the airplane icon shows in the status bar and Max is still listed as Connected.',
  },
  pair: {
    mp4: 'site/assets/media/clips/pair.mp4',
    webm: 'site/assets/media/clips/pair.webm',
    poster: 'site/assets/media/clips/pair-poster.png',
    width: 400,
    height: 872,
    device: 'iphone',
    description:
      'Screen recording: the Home tab lists nearby devices; tapping Connect next to Max shows the code 080 705 and “Do these numbers match?”. After They match is tapped, the screen waits for the friend to confirm too.',
  },
  game: {
    mp4: 'site/assets/media/clips/game.mp4',
    webm: 'site/assets/media/clips/game.webm',
    poster: 'site/assets/media/clips/game-poster.png',
    width: 400,
    height: 872,
    device: 'iphone',
    description:
      'Screen recording: from the Play tab an invitation goes to Max, the game opens and both players take turns at tic-tac-toe until the screen says You won, with Rematch and Leave game.',
  },
  ipad: {
    mp4: 'site/assets/media/clips/ipad.mp4',
    webm: 'site/assets/media/clips/ipad.webm',
    poster: 'site/assets/media/clips/ipad-poster.png',
    width: 960,
    height: 672,
    device: 'ipad',
    description:
      'Screen recording on an iPad held landscape: the iPhone app runs in a phone-sized window in the middle of the screen. An invitation from Lola to play Tic-Tac-Toe arrives, the game is played, and it ends with You lost.',
  },
} as const satisfies Record<string, Clip>;

export type ClipId = keyof typeof CLIPS;

/** Which media fills which place on the site. Change a slot, not a page. */
export const SLOTS = {
  heroPhone: { clip: 'hero' },
  heroCompanion: { screen: 'chat' },
  offline: { clip: 'airplane' },
  pairing: { clip: 'pair' },
  chat: { screen: 'chat' },
  games: { clip: 'game' },
  ipad: { clip: 'ipad' },
  supportPairing: { screen: 'pairing' },
} as const satisfies Record<string, { clip: ClipId } | { screen: ScreenId }>;

/** Widths generated for each screenshot, in CSS-pixel-doubled steps. */
export const SCREEN_WIDTHS = [360, 720] as const;
