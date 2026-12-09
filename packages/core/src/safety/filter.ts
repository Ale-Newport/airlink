/**
 * The offline content filter.
 *
 * Runs entirely on the device, in both directions: the sender's phone refuses
 * to send what it would refuse, and the receiver's phone screens what arrives,
 * because a modified client or an older build can send anything at all. No
 * network, no model download, no third party.
 *
 * What it catches: the words and phrases in `lexicon.ts`, however they are
 * disguised in ways a person can still read - accents, full-width and
 * look-alike letters, digits standing in for letters ("n1gg3r"), stretched
 * letters ("fuuuck"), invisible characters and letters spaced or dotted apart
 * ("k.y.s"). What it does not pretend to catch: meaning. "You played well, for
 * once" is not something a word list can judge, and the report and block
 * buttons are there for everything a filter cannot see.
 */
import { ALLOW_STEMS, PHRASES, SUBSTRING, WORDS, type LexiconEntry, type SafetyCategory } from './lexicon.js';

/** Where the text is going, which decides how strict to be. */
export type TextContext =
  /** A chat message to somebody you chose to connect to. */
  | 'message'
  /** A display name, broadcast to everyone nearby. */
  | 'name'
  /** Free text inside a game: a word, a guess, an answer. */
  | 'game';

export type ScreenResult =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly category: SafetyCategory };

const ALLOWED: ScreenResult = { allowed: true };

/** Letters from other scripts that read as Latin ones. */
const CONFUSABLES: Readonly<Record<string, string>> = {
  а: 'a', в: 'b', е: 'e', ё: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x',
  і: 'i', ї: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ɡ: 'g', ı: 'i', α: 'a', β: 'b', ε: 'e', ι: 'i', κ: 'k', ν: 'v',
  ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x', ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ł: 'l', ŀ: 'l',
};

/** Digits and symbols standing in for letters. */
const LEET: Readonly<Record<string, string>> = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g', '@': 'a', '$': 's',
  '!': 'i', '|': 'l', '€': 'e', '¡': 'i',
};

/** Characters with no width that can be slipped between letters. */
const INVISIBLE = /[­͏؜ᅟᅠ឴឵᠎​-‏‪-‮⁠-⁤⁪-⁯ㅤ︀-️﻿ﾠ]/g;

/** Combining accents left behind once a letter is decomposed. */
const COMBINING = /[̀-ͯ᪰-᫿᷀-᷿⃐-⃿︠-︯]/g;

function unicodeFold(text: string, form: 'NFKC' | 'NFD'): string {
  try {
    return text.normalize(form);
  } catch {
    // An engine without normalisation data: better to screen the raw text than
    // to throw out of a send button.
    return text;
  }
}

/**
 * The text reduced to plain lowercase letters, digits and single spaces.
 * `leet` additionally reads digits and symbols as the letters they imitate.
 */
export function normaliseForScreening(text: string, leet: boolean): string {
  let out = unicodeFold(text, 'NFKC').replace(INVISIBLE, '').toLowerCase();
  out = unicodeFold(out, 'NFD').replace(COMBINING, '');
  let mapped = '';
  for (const ch of out) {
    const confusable = CONFUSABLES[ch];
    if (confusable !== undefined) {
      mapped += confusable;
      continue;
    }
    const sub = leet ? LEET[ch] : undefined;
    mapped += sub ?? ch;
  }
  // Apostrophes join rather than split, so "i'll" reads as "ill" and "don't"
  // stays one word.
  return mapped
    .replace(/['’‘`´]/g, '')
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .replace(/ñ/g, 'n')
    .trim();
}

/**
 * The spellings a stretched word might stand for. "fuuuck" becomes "fuck",
 * "asss" becomes "ass" - and "as" stays "as", so a doubled letter in the list
 * never collapses into an ordinary word.
 */
function spellings(token: string): string[] {
  const variants = new Set<string>([token]);
  variants.add(token.replace(/(.)\1{2,}/g, '$1$1'));
  variants.add(token.replace(/(.)\1+/g, '$1'));
  return [...variants];
}

/**
 * Runs of single letters joined into one word, so "f u c k" and "k.y.s" are
 * read the way a person reads them. Ordinary words are left as they were.
 */
function joinSpacedLetters(tokens: readonly string[]): string[] {
  const out: string[] = [];
  let run = '';
  for (const token of tokens) {
    if (token.length === 1) {
      run += token;
      continue;
    }
    if (run.length > 0) out.push(run);
    run = '';
    out.push(token);
  }
  if (run.length > 0) out.push(run);
  return out;
}

function worst(a: LexiconEntry | null, b: LexiconEntry | null): LexiconEntry | null {
  if (a === null) return b;
  if (b === null) return a;
  if (a.severe !== b.severe) return a.severe ? a : b;
  return a;
}

function scan(normalised: string): LexiconEntry | null {
  if (normalised.length === 0) return null;
  let found: LexiconEntry | null = null;

  const tokens = normalised.split(' ');
  for (const words of [tokens, joinSpacedLetters(tokens)]) {
    for (const token of words) {
      for (const spelling of spellings(token)) {
        found = worst(found, WORDS.get(spelling) ?? null);
        if (found?.severe) return found;
      }
    }
  }

  const padded = ` ${normalised} `;
  const collapsed = ` ${tokens.map((t) => spellings(t)[spellings(t).length - 1]).join(' ')} `;
  for (const [phrase, entry] of PHRASES) {
    if (padded.includes(` ${phrase} `) || collapsed.includes(` ${phrase} `)) {
      found = worst(found, entry);
      if (found?.severe) return found;
    }
  }

  const squashed = tokens.filter((t) => !ALLOW_STEMS.some((stem) => t.startsWith(stem))).join('');
  const squashedSingle = squashed.replace(/(.)\1+/g, '$1');
  for (const [fragment, entry] of SUBSTRING) {
    if (squashed.includes(fragment) || squashedSingle.includes(fragment.replace(/(.)\1+/g, '$1'))) {
      found = worst(found, entry);
      if (found?.severe) return found;
    }
  }
  return found;
}

/**
 * Whether `text` may be sent (or shown) in `context`.
 *
 * Severe content is refused everywhere. Mild swearing is refused only in a
 * display name.
 */
export function screenText(text: string, context: TextContext): ScreenResult {
  if (text.trim().length === 0) return ALLOWED;
  const entry = worst(scan(normaliseForScreening(text, false)), scan(normaliseForScreening(text, true)));
  if (entry === null) return ALLOWED;
  if (entry.severe || context === 'name') return { allowed: false, category: entry.category };
  return ALLOWED;
}
