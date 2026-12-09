import { sanitiseDisplayName, screenText } from '@airlink/core';
import { safetyCopy } from './copy.js';

/**
 * A name that arrived from another device, made safe to show: control and bidi
 * characters removed, and replaced entirely if the filter refuses it. Every
 * place that draws a peer's self-chosen name goes through this, because a
 * modified client can advertise anything at all.
 */
export function presentPeerName(raw: string | null | undefined, fallback: string): string {
  const clean = sanitiseDisplayName(raw ?? '').trim();
  if (clean.length === 0) return fallback;
  return screenText(clean, 'name').allowed ? clean : safetyCopy.filter.hiddenName;
}

/** Free text inside a game (a Draw & Guess guess), screened on the receiving phone. */
export function presentGameText(raw: string): string {
  return screenText(raw, 'game').allowed ? raw : safetyCopy.filter.guessHidden;
}
