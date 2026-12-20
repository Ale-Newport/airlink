import type { Clock, TimerHandle } from '@airlink/core';

/**
 * Connects to friends by itself.
 *
 * A friend who can be reached should simply BE connected. Nobody should have to
 * tap Connect a second time for somebody they have already met, whatever ended
 * the last connection: a tunnel, a locked phone, an app iOS closed.
 *
 * It decides only WHEN to dial. Being seen is what starts an attempt; a failed
 * one is followed by another, further apart each time, for as long as the
 * friend is still there. Everything about HOW belongs to `AirLinkClient`, which
 * is why this can be tested with a virtual clock and no radio.
 *
 * It stays away from anyone a person has chosen to leave: a deliberate
 * disconnection, on either phone, holds until somebody connects again.
 */
export interface FriendConnectorOptions {
  readonly clock: Clock;
  /** Uniform in [0, 1). Spreads retries so two phones do not collide for ever. */
  readonly random: () => number;
  /** Somebody this phone may dial unasked: paired, and not blocked. */
  readonly isFriend: (peerId: string) => boolean;
  /** A session with them already exists and is working, or working on it. */
  readonly isBusy: (peerId: string) => boolean;
  /** Some radio still has a way to reach them. */
  readonly isReachable: (peerId: string) => boolean;
  /** The other phone dials first; this one only if that comes to nothing. */
  readonly letsThemDialFirst: (peerId: string) => boolean;
  readonly dial: (peerId: string) => Promise<void>;
}

/** Long enough for the other phone's dial to land, short enough not to notice. */
export const YIELD_MS = 5_000;
const BACKOFF_MS = [2_000, 4_000, 8_000, 15_000, 30_000, 60_000] as const;

interface Pursuit {
  attempts: number;
  dialling: boolean;
  timer: TimerHandle | undefined;
}

export class FriendConnector {
  private readonly pursuits = new Map<string, Pursuit>();
  private readonly held = new Set<string>();

  constructor(private readonly options: FriendConnectorOptions) {}

  /** A radio has just seen them. Cheap, and safe to call on every sighting. */
  seen(peerId: string): void {
    const pursuit = this.pursuits.get(peerId);
    if (pursuit?.dialling || pursuit?.timer !== undefined) return;
    if (!this.wants(peerId)) return;
    this.schedule(peerId, pursuit ?? { attempts: 0, dialling: false, timer: undefined });
  }

  /** A session with them is up. The next loss starts from a clean slate. */
  connected(peerId: string): void {
    this.forget(peerId);
    this.held.delete(peerId);
  }

  /** Somebody chose to leave: do not go after them. */
  hold(peerId: string): void {
    this.held.add(peerId);
    this.forget(peerId);
  }

  isHeld(peerId: string): boolean {
    return this.held.has(peerId);
  }

  release(peerId: string): void {
    this.held.delete(peerId);
  }

  /** The app came to the front: whoever is waiting out a backoff goes now. */
  hurry(): void {
    for (const [peerId, pursuit] of [...this.pursuits]) {
      if (pursuit.dialling) continue;
      this.forget(peerId);
      this.seen(peerId);
    }
  }

  dispose(): void {
    for (const peerId of [...this.pursuits.keys()]) this.forget(peerId);
  }

  private wants(peerId: string): boolean {
    return !this.held.has(peerId) && this.options.isFriend(peerId) && !this.options.isBusy(peerId);
  }

  private schedule(peerId: string, pursuit: Pursuit): void {
    this.pursuits.set(peerId, pursuit);
    pursuit.timer = this.options.clock.setTimeout(() => {
      pursuit.timer = undefined;
      void this.attempt(peerId, pursuit);
    }, this.delayFor(peerId, pursuit));
  }

  private delayFor(peerId: string, pursuit: Pursuit): number {
    if (pursuit.attempts === 0) return this.options.letsThemDialFirst(peerId) ? YIELD_MS : 0;
    const base = BACKOFF_MS[Math.min(pursuit.attempts, BACKOFF_MS.length) - 1] as number;
    return Math.round(base / 2 + this.options.random() * (base / 2));
  }

  private async attempt(peerId: string, pursuit: Pursuit): Promise<void> {
    if (!this.wants(peerId) || !this.options.isReachable(peerId)) {
      this.pursuits.delete(peerId);
      return;
    }
    pursuit.dialling = true;
    pursuit.attempts += 1;
    try {
      await this.options.dial(peerId);
    } catch {
      // Out of range, or busy. The next attempt is already accounted for.
    } finally {
      pursuit.dialling = false;
    }
    // `connected` or `hold` may have ended this while the radio was working.
    if (this.pursuits.get(peerId) !== pursuit) return;
    // Scheduled even after a dial that opened a link: the handshake on it can
    // still fail, and `wants` settles it when the time comes.
    this.schedule(peerId, pursuit);
  }

  private forget(peerId: string): void {
    const pursuit = this.pursuits.get(peerId);
    if (!pursuit) return;
    if (pursuit.timer !== undefined) this.options.clock.clearTimeout(pursuit.timer);
    this.pursuits.delete(peerId);
  }
}
