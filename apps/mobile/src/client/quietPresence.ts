import { ConnectionState } from '@airlink/core';

/**
 * How a friend's connection looks on screen, as opposed to how it is.
 *
 * Links between two phones come and go: a pocket, a locked screen, a wall. The
 * client puts them back by itself, usually within a couple of seconds, and
 * messages written meanwhile wait and then go. Showing every step of that asked
 * people to worry about, and tap on, something that needed nothing from them.
 *
 * So a friend has three looks and no more: connected, nearby, and away. One
 * whose link has just dropped goes on looking connected while it is put back,
 * and if that takes too long is simply "nearby". Nobody ever sees a friend
 * "reconnecting", "securing" or "failed".
 *
 * Strangers are not covered: meeting somebody is a thing a person does on
 * purpose, watching, and there every step is worth showing.
 */
export const QUIET_MS = 20_000;

export class QuietPresence {
  private readonly up = new Set<string>();
  private readonly lostAt = new Map<string, number>();

  constructor(private readonly now: () => number = Date.now) {}

  /** `left` means somebody chose to disconnect, which is shown at once. */
  present(peerId: string, state: ConnectionState, left = false): ConnectionState {
    if (state === ConnectionState.CONNECTED) {
      this.up.add(peerId);
      this.lostAt.delete(peerId);
      return state;
    }
    // The one step that waits for a person: six digits to compare.
    if (state === ConnectionState.PAIRING) return state;
    if (left) {
      this.up.delete(peerId);
      this.lostAt.delete(peerId);
      return ConnectionState.DISCOVERED;
    }
    if (this.up.delete(peerId)) this.lostAt.set(peerId, this.now());
    const lostAt = this.lostAt.get(peerId);
    if (lostAt !== undefined && this.now() - lostAt < QUIET_MS) return ConnectionState.CONNECTED;
    this.lostAt.delete(peerId);
    return ConnectionState.DISCOVERED;
  }
}
