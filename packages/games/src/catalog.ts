/**
 * The published game index: what App Store guideline 4.7.4 asks a developer to
 * keep, and what the website's /games/ pages and docs/app-store/GAME_INDEX.*
 * are generated from.
 *
 * The registry (`registry.ts`) says what the app can play; this says what the
 * public is told about each game. `test/catalog.test.ts` fails when the two
 * disagree - a game with no index entry, an entry with no game, or an entry
 * missing a licence, an origin or a link - and CI regenerates the index files
 * and fails when the committed ones are stale.
 *
 * Every game here is original TypeScript written for AirLink, compiled into the
 * app's JavaScript bundle inside the signed binary. None is downloaded, none
 * runs in a web view, none loads code or content from a server.
 */
import { allGames, type GameCatalogueEntry } from './registry.js';

/** Where the official site lives. One constant, so a custom domain is one edit. */
export const SITE_ORIGIN = 'https://ale-newport.github.io';
export const SITE_BASE_PATH = '/airlink';

export const DEVELOPER = 'Alejandro Newport Diaz';
export const SOURCE_URL = 'https://github.com/Ale-Newport/airlink';

/**
 * Where a game's rules come from. Code and art are always original; the rules
 * of a traditional game belong to nobody.
 */
export type RulesOrigin =
  /** A traditional or folk game whose rules are in the public domain. */
  | 'traditional'
  /** A game designed for AirLink. */
  | 'original'
  /** A generic genre (paddle game, puck game) implemented from scratch. */
  | 'genre';

interface IndexFacts {
  readonly rules: RulesOrigin;
  /** What a person sees and does, for the index and the game's web page. */
  readonly summary: string;
  /** Bundled content the game reads, if any. Always inside the binary. */
  readonly bundledContent?: string;
  /** Apple age-rating notes; every game here is suitable for 4+. */
  readonly ageRating: '4+';
}

const FACTS: Readonly<Record<string, IndexFacts>> = {
  'tic-tac-toe': { rules: 'traditional', ageRating: '4+', summary: 'Take turns placing X and O on a three-by-three grid; three in a row wins.' },
  'connect-four': { rules: 'traditional', ageRating: '4+', summary: 'Drop discs into a seven-column grid and line up four of your colour in any direction.' },
  reaction: { rules: 'original', ageRating: '4+', summary: 'Both screens wait for green; the faster tap wins each round, and an early tap loses it.' },
  pong: { rules: 'genre', ageRating: '4+', summary: 'A real-time paddle game: return the ball past the other paddle, first to seven points.' },
  'air-hockey': { rules: 'genre', ageRating: '4+', summary: 'A real-time puck game on a shared table; score in the other goal.' },
  'draw-and-guess': { rules: 'traditional', ageRating: '4+', summary: 'One person draws a word from a bundled list while the other guesses it.', bundledContent: '150 drawing words written for AirLink' },
  trivia: { rules: 'original', ageRating: '4+', summary: 'Ten general-knowledge questions; both answer the same question, correct and fast scores most.', bundledContent: '98 questions in eight categories written for AirLink' },
  darts: { rules: 'traditional', ageRating: '4+', summary: 'Play 501: score down to exactly zero and finish on a double.' },
  battleship: { rules: 'traditional', ageRating: '4+', summary: 'Hide a fleet on a grid and take turns calling shots to sink the other fleet first.' },
  pool: { rules: 'traditional', ageRating: '4+', summary: 'Eight-ball pool with real-time physics: pot your group, then the black.' },
  'word-duel': { rules: 'original', ageRating: '4+', summary: 'Both players get the same sixteen letters and race to find words the other missed.', bundledContent: 'An English word list of about 4,000 common words' },
  chess: { rules: 'traditional', ageRating: '4+', summary: 'Standard chess with full rules: castling, en passant, promotion, check, checkmate and draws.' },
  'rock-paper-scissors': { rules: 'traditional', ageRating: '4+', summary: 'Best of five; each choice is committed before either is revealed, so nobody can peek.' },
  'tap-race': { rules: 'original', ageRating: '4+', summary: 'Tap as many times as you can in twenty seconds; the higher count wins.' },
  'quick-math': { rules: 'original', ageRating: '4+', summary: 'Ten arithmetic problems; correct answers first, then speed, decide the winner.' },
  gomoku: { rules: 'traditional', ageRating: '4+', summary: 'Place stones on a large grid; five in a row wins.' },
  reversi: { rules: 'traditional', ageRating: '4+', summary: 'Outflank the other colour to flip discs; most discs when the board fills wins.' },
  'dots-and-boxes': { rules: 'traditional', ageRating: '4+', summary: 'Draw lines between dots; complete a box to claim it and move again.' },
  'word-chain': { rules: 'traditional', ageRating: '4+', summary: 'Each word must start with the last letter of the previous one, checked against a bundled list.', bundledContent: 'An English word list of about 4,000 common words' },
  'flag-duel': { rules: 'original', ageRating: '4+', summary: 'Name the country from its flag; eight rounds.', bundledContent: 'Facts about 99 countries; flags are system emoji' },
  'capital-duel': { rules: 'original', ageRating: '4+', summary: 'Pick the capital of the country shown; eight rounds.', bundledContent: 'Facts about 99 countries' },
  'geography-duel': { rules: 'original', ageRating: '4+', summary: 'Which country is bigger, colder or further north? Eight comparisons.', bundledContent: 'Facts about 99 countries' },
  'code-breaker': { rules: 'traditional', ageRating: '4+', summary: 'Both players race to deduce the same hidden colour code from feedback on each guess.' },
  'memory-duel': { rules: 'traditional', ageRating: '4+', summary: 'Turn over pairs of cards and remember where they are; most pairs wins.' },
  'sliding-puzzle': { rules: 'traditional', ageRating: '4+', summary: 'Both players get the same scrambled fifteen-tile puzzle; first to solve it wins.' },
  'would-you-rather': { rules: 'traditional', ageRating: '4+', summary: 'Choose between two options in secret, then reveal both answers together.', bundledContent: '46 prompt pairs written for AirLink' },
  'most-likely-to': { rules: 'traditional', ageRating: '4+', summary: 'Both decide which of you is more likely to do something, then compare.', bundledContent: '43 prompts written for AirLink' },
  'this-or-that': { rules: 'traditional', ageRating: '4+', summary: 'Quick either-or choices made in secret; see how alike you are.', bundledContent: '46 prompt pairs written for AirLink' },
};

const CATEGORY_LABEL: Readonly<Record<string, string>> = {
  quick: 'Quick',
  strategy: 'Strategy',
  words: 'Words',
  trivia: 'Trivia',
  puzzles: 'Puzzles',
  party: 'Party',
  together: 'Just the two of you',
  realtime: 'Real-time',
};

/** One row of the published index. Field order is the CSV's column order. */
export interface GameIndexEntry {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly summary: string;
  readonly developer: string;
  readonly url: string;
  readonly universalLink: string;
  readonly license: string;
  readonly attribution: string;
  readonly category: string;
  readonly ageRating: string;
  readonly players: string;
  readonly modes: string;
  readonly connection: string;
  readonly externalDependencies: string;
  readonly offline: boolean;
  readonly includedInBinary: boolean;
  readonly bundledContent: string;
  readonly typicalMinutes: number;
}

export function gameUrl(id: string): string {
  return `${SITE_ORIGIN}${SITE_BASE_PATH}/games/${id}/`;
}

function rulesNote(origin: RulesOrigin): string {
  switch (origin) {
    case 'traditional':
      return 'Traditional game whose rules are in the public domain; code and artwork are original to AirLink.';
    case 'genre':
      return 'Generic game genre implemented from scratch; code and artwork are original to AirLink.';
    case 'original':
      return 'Original game designed and written for AirLink.';
  }
}

function toIndexEntry(entry: GameCatalogueEntry): GameIndexEntry {
  const definition = entry.definition;
  const facts = FACTS[definition.id];
  if (!facts) throw new Error(`catalog: no index entry for game "${definition.id}"`);
  const realtime = definition.mode === 'realtime';
  return {
    id: definition.id,
    name: definition.name,
    description: entry.blurb,
    summary: facts.summary,
    developer: DEVELOPER,
    url: gameUrl(definition.id),
    universalLink: gameUrl(definition.id),
    license: 'MIT (AirLink source code)',
    attribution: rulesNote(facts.rules),
    category: CATEGORY_LABEL[entry.category] ?? entry.category,
    ageRating: facts.ageRating,
    // The app starts every game between exactly two phones.
    players: '2',
    modes: realtime
      ? 'Two-player, real-time, nearby devices (host and guest)'
      : 'Two-player, turn-based, nearby devices (host and guest)',
    connection:
      entry.latencySensitivity === 'high'
        ? 'Bluetooth or local Wi-Fi; best over Wi-Fi'
        : 'Bluetooth or local Wi-Fi',
    externalDependencies: 'None',
    offline: true,
    includedInBinary: true,
    bundledContent: facts.bundledContent ?? 'None',
    typicalMinutes: entry.typicalMinutes,
  };
}

/** The full index, in the order the Play tab shows the games. */
export function gameIndex(): GameIndexEntry[] {
  return allGames().map(toIndexEntry);
}

/** Ids with index facts but no game, for the consistency test. */
export function orphanIndexIds(): string[] {
  const ids = new Set(allGames().map((e) => e.definition.id));
  return Object.keys(FACTS).filter((id) => !ids.has(id));
}
