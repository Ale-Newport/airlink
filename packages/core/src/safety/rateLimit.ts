/**
 * Flood and spam protection, per sender.
 *
 * A peer two metres away can send as fast as the radio carries, and a modified
 * client does not care what our send button allows. So the receiving phone
 * keeps its own count: a token bucket for volume, and a short memory of recent
 * texts for the same message pasted over and over.
 */

export interface FloodPolicy {
  /** How many messages may arrive back to back. */
  readonly burst: number;
  /** How many more are allowed per second after the burst is spent. */
  readonly perSecond: number;
  /** How many identical texts inside `repeatWindowMs` count as spam. */
  readonly maxRepeats: number;
  readonly repeatWindowMs: number;
}

/** Generous for a fast typist, far below what a script sends. */
export const CHAT_FLOOD_POLICY: FloodPolicy = {
  burst: 12,
  perSecond: 1,
  maxRepeats: 4,
  repeatWindowMs: 30_000,
};

export type FloodVerdict = 'ok' | 'flood' | 'repeat';

interface Bucket {
  tokens: number;
  at: number;
  recent: { text: string; at: number }[];
}

export class FloodGuard {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly policy: FloodPolicy = CHAT_FLOOD_POLICY) {}

  /** Records one message from `sender` and says whether to accept it. */
  check(sender: string, text: string | null, now: number): FloodVerdict {
    const policy = this.policy;
    let bucket = this.buckets.get(sender);
    if (!bucket) {
      bucket = { tokens: policy.burst, at: now, recent: [] };
      this.buckets.set(sender, bucket);
    }
    const elapsed = Math.max(0, now - bucket.at) / 1000;
    bucket.tokens = Math.min(policy.burst, bucket.tokens + elapsed * policy.perSecond);
    bucket.at = now;
    if (bucket.tokens < 1) return 'flood';
    bucket.tokens -= 1;

    if (text !== null && text.length > 0) {
      const key = text.trim().toLowerCase();
      bucket.recent = bucket.recent.filter((entry) => now - entry.at <= policy.repeatWindowMs);
      const repeats = bucket.recent.filter((entry) => entry.text === key).length;
      bucket.recent.push({ text: key, at: now });
      if (bucket.recent.length > 50) bucket.recent.shift();
      if (repeats >= policy.maxRepeats) return 'repeat';
    }
    return 'ok';
  }

  forget(sender: string): void {
    this.buckets.delete(sender);
  }
}
