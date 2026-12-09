import { sanitiseDisplayName, type PairingMethod, type TrustStore, type TrustedPeer } from '@airlink/core';
import type { PeerRepository, VerifiedVia } from '@airlink/db';

/**
 * The friend list, backed by SQLite.
 *
 * `TrustStore` is deliberately SYNCHRONOUS: the handshake calls
 * `get(peerId)` from inside a state machine that cannot await. So the whole
 * table is held in memory - a handful of rows of 32-byte keys, not a database in
 * any meaningful sense - and every mutation writes through to SQLite
 * immediately. Reads are instant; nothing is ever lost.
 *
 * Two invariants carried over from the in-memory implementation:
 *  - An identity key is written ONCE. A later handshake presenting a different
 *    key for the same peer id is rejected by the handshake, and quietly
 *    overwriting here would silently undo that protection.
 *  - A BLOCKED peer's `get` returns undefined even though a record exists, so
 *    the worst case if the pre-handshake block gate is ever bypassed is
 *    "treated as a stranger", never "silently auto-trusted".
 */
export class SqliteTrustStore implements TrustStore {
  private readonly records = new Map<string, TrustedPeer>();
  /**
   * Blocks, independently of friendships.
   *
   * `records` only ever holds peers who got past 'known' - `reload` skips the
   * rest - so keying `isBlocked` on it alone meant blocking a STRANGER updated
   * nothing and then reported success. The stranger is exactly who you block,
   * and the live session was never refused because `isBlocked` went on saying
   * false for the rest of the run.
   *
   * `MemoryTrustStore` in packages/core has carried this set from the start,
   * with the comment that a row claiming to be blocked must also appear in the
   * set "or `isBlocked` and `get` would disagree about the same peer". They
   * disagreed here.
   */
  private readonly blocks = new Set<string>();
  private rev = 0;
  /** The developer's suspension list, consulted alongside the user's own blocks. */
  private refusedByModeration: ((peerId: string) => boolean) | null = null;

  constructor(private readonly peers: PeerRepository) {
    this.reload();
  }

  get revision(): number {
    return this.rev;
  }

  /**
   * Treat identities the developer has suspended exactly like blocked ones:
   * the handshake refuses them, and nothing they send is accepted.
   */
  setModerationCheck(check: ((peerId: string) => boolean) | null): void {
    this.refusedByModeration = check;
    this.rev++;
  }

  /** Blocked people whose rotating advertisement we can still recognise, so they can be hidden. */
  blockedWithAdvertisementKeys(): { peerId: string; advertisementKey: Uint8Array }[] {
    return [...this.records.values()]
      .filter((r) => (r.blocked || this.blocks.has(r.peerId)) && r.advertisementKey)
      .map((r) => ({ peerId: r.peerId, advertisementKey: r.advertisementKey as Uint8Array }));
  }

  /** Read the table into memory. Called at startup and after a bulk change. */
  reload(): void {
    this.records.clear();
    this.blocks.clear();
    for (const row of this.peers.listAll()) {
      if (row.trustState === 'blocked') this.blocks.add(row.peerId);
      if (row.trustState === 'known') continue;
      // A block recorded for somebody never paired carries no identity key: it
      // is a block and nothing more, never a friendship to restore.
      if (row.identityPublic.length === 0) continue;
      const method: PairingMethod =
        row.verifiedVia === 'qr' ? 'qr' : row.verifiedVia === 'sas' ? 'sas' : 'restored';
      this.records.set(row.peerId, {
        peerId: row.peerId,
        identityKey: row.identityPublic,
        displayName: row.displayName,
        method,
        pairedAt: row.pairedAt ?? row.verifiedAt ?? row.firstSeenAt,
        lastSeenAt: row.lastSeenAt,
        ...(row.advertisementKey ? { advertisementKey: row.advertisementKey } : {}),
        ...(row.selfAdvertisementKey ? { selfAdvertisementKey: row.selfAdvertisementKey } : {}),
        blocked: row.trustState === 'blocked',
      });
    }
    this.rev++;
  }

  get(peerId: string): Uint8Array | undefined {
    if (this.isBlocked(peerId)) return undefined;
    const record = this.records.get(peerId);
    if (!record || record.blocked) return undefined;
    return record.identityKey;
  }

  record(peerId: string): TrustedPeer | undefined {
    return this.records.get(peerId);
  }

  list(): readonly TrustedPeer[] {
    return [...this.records.values()].filter((r) => !r.blocked).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  }

  set(peer: TrustedPeer): void {
    const existing = this.records.get(peer.peerId);
    // Never overwrite a proven identity key.
    const identityKey = existing?.identityKey ?? peer.identityKey;
    const record: TrustedPeer = {
      ...peer,
      identityKey,
      displayName: sanitiseDisplayName(peer.displayName),
    };
    this.records.set(peer.peerId, record);
    this.rev++;

    this.peers.upsertSeen({
      peerId: record.peerId,
      displayName: record.displayName,
      identityPublic: record.identityKey,
      now: record.lastSeenAt,
    });
    this.peers.setTrust(
      record.peerId,
      record.blocked ? 'blocked' : 'trusted',
      toVerifiedVia(record.method),
      record.pairedAt,
    );
    this.peers.setAdvertisementKeys(
      record.peerId,
      record.advertisementKey ?? null,
      record.selfAdvertisementKey ?? null,
      record.pairedAt,
    );
  }

  remove(peerId: string): void {
    // Removing a friendship must not lift a block: someone the user blocked
    // stays blocked even after their friend record is gone.
    if (this.blocks.has(peerId)) return;
    const existing = this.records.get(peerId);
    if (existing?.blocked) return;
    this.records.delete(peerId);
    this.peers.remove(peerId);
    this.rev++;
  }

  block(peerId: string): void {
    // The set first and unconditionally: this is the part that takes effect
    // immediately, and it must not depend on the peer already being a friend.
    this.blocks.add(peerId);
    const existing = this.records.get(peerId);
    if (existing) {
      this.records.set(peerId, { ...existing, blocked: true });
    }
    // `setTrust` is an UPDATE, so it persists nothing for a peer with no row.
    // Every path that can reach a block has one - a conversation has a foreign
    // key to `peers`, and a session writes the peer when it authenticates - but
    // the in-memory block above is what protects the session either way.
    this.peers.setTrust(peerId, 'blocked', 'none', Date.now());
    this.rev++;
  }

  unblock(peerId: string): void {
    this.blocks.delete(peerId);
    const existing = this.records.get(peerId);
    if (existing) {
      // Unblocking restores the friendship it interrupted, rather than silently
      // promoting a stranger the user once blocked.
      this.records.set(peerId, { ...existing, blocked: false });
      this.peers.setTrust(peerId, 'trusted', toVerifiedVia(existing.method), existing.pairedAt);
    } else {
      this.peers.setTrust(peerId, 'known', 'none', Date.now());
    }
    this.rev++;
  }

  isBlocked(peerId: string): boolean {
    return (
      this.blocks.has(peerId) ||
      (this.records.get(peerId)?.blocked ?? false) ||
      (this.refusedByModeration?.(peerId) ?? false)
    );
  }

  /** Bump the last-seen time. Cheap, and called every time a friend appears. */
  touch(peerId: string, wallNow: number): void {
    const existing = this.records.get(peerId);
    if (!existing) return;
    this.records.set(peerId, { ...existing, lastSeenAt: wallNow });
    this.peers.upsertSeen({
      peerId,
      displayName: existing.displayName,
      identityPublic: existing.identityKey,
      now: wallNow,
    });
  }
}

function toVerifiedVia(method: PairingMethod): VerifiedVia {
  return method === 'qr' ? 'qr' : method === 'sas' ? 'sas' : 'none';
}
