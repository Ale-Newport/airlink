import { useSyncExternalStore } from 'react';
import type { AirLinkClient } from '../../client/AirLinkClient.js';

/**
 * Which game rooms are on screen right now, per client.
 *
 * The invitation centre and the room used to be two separate listeners for the
 * same message, and neither knew the other existed. So an invitation for a
 * game the two players were ALREADY in - a rematch, or both of them opening the
 * same game for each other at once - was offered twice: as the room's own
 * banner and, over it, as the app-wide sheet. Answering one left the other
 * standing, and answering the stale one joined a game nobody was in.
 *
 * With this, the room is the single owner of any question about a game with the
 * person it is playing: the sheet stays out of its way, and the centre can tell
 * "a friend wants to pick our saved game back up and I am not in it" (ask) from
 * "they are repeating themselves to a room that is already open" (don't).
 *
 * Per client rather than module-wide, so two phones in one test process do not
 * see each other's rooms.
 */
export interface OpenRoom {
  readonly sessionId: string;
  readonly gameId: string;
  /** The handle key the room was opened with. */
  readonly peerKey: string;
  /** The other player's peer id, once known. */
  readonly peerId: string | null;
}

class OpenRooms {
  private readonly rooms = new Map<string, OpenRoom>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  open(room: OpenRoom): () => void {
    this.rooms.set(room.sessionId, room);
    this.changed();
    return () => {
      if (this.rooms.get(room.sessionId) === room) {
        this.rooms.delete(room.sessionId);
        this.changed();
      }
    };
  }

  has(sessionId: string): boolean {
    return this.rooms.has(sessionId);
  }

  /** True if a room is open with this peer, for this game when one is named. */
  withPeer(peer: { peerKey: string; peerId: string | null }, gameId?: string): boolean {
    for (const room of this.rooms.values()) {
      const same = room.peerKey === peer.peerKey || (peer.peerId !== null && room.peerId === peer.peerId);
      if (same && (gameId === undefined || room.gameId === gameId)) return true;
    }
    return false;
  }

  get size(): number {
    return this.rooms.size;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** A number that changes whenever a room opens or closes. */
  snapshot = (): number => this.version;

  private changed(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}

const registries = new WeakMap<AirLinkClient, OpenRooms>();

export function openRoomsFor(client: AirLinkClient): OpenRooms {
  let registry = registries.get(client);
  if (!registry) {
    registry = new OpenRooms();
    registries.set(client, registry);
  }
  return registry;
}

export type { OpenRooms };

const noSubscribe = (): (() => void) => (): void => undefined;
const zero = (): number => 0;

/** Re-render when a room opens or closes. Returns the registry, or null before the client exists. */
export function useOpenRooms(client: AirLinkClient | null): OpenRooms | null {
  const registry = client ? openRoomsFor(client) : null;
  useSyncExternalStore(registry?.subscribe ?? noSubscribe, registry?.snapshot ?? zero);
  return registry;
}
