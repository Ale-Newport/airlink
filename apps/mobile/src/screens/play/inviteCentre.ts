import { useSyncExternalStore } from 'react';
import { ConnectionState, type IncomingMessage, type PeerSession } from '@airlink/core';
import { findGame } from '@airlink/games';
import type { AirLinkClient } from '../../client/AirLinkClient.js';
import {
  INVITE_LIFETIME_MS,
  MessageType,
  decodeAck,
  decodeInvite,
  encodeAck,
  sessionIdOf,
  trySend,
} from './gameProtocol.js';
import { createGameRow, setRowState } from './gameRows.js';
import { openRoomsFor } from './openRooms.js';
import { hasRenderer } from './games/index.js';
import { useOptionalClient } from './useOptionalClient.js';
import { safetyCenterFor } from '../../safety/safetyCenter.js';
import { presentPeerName } from '../../safety/present.js';

/**
 * The other half of an invitation, and the reason one used to vanish.
 *
 * `useGameRoom` sends `GAME_INVITE` and waits. Something has to be LISTENING
 * for it on the other phone. This is that listener - and until now it was built
 * lazily by the Play tab, which is a LAZY bottom tab, so on a phone that had
 * not opened Play since launch it did not exist at all. The invitation was
 * decrypted, acknowledged by the reliability layer, delivered to zero
 * subscribers and dropped, while the other phone said "Waiting for your
 * friend…" for forty-five seconds and then lied about there being no answer.
 *
 * It is now built by `ClientProvider` at startup, exactly like the chat centre
 * next to it and for exactly the same reason, and the question it produces is
 * rendered by a host mounted beside the navigator rather than inside one tab.
 * An invitation is reachable from anywhere in the app.
 *
 * WHAT IT DOES ON ARRIVAL, before anybody is asked anything:
 *
 *   - ACKNOWLEDGES IT, immediately and always. That single message is what lets
 *     the asking phone say "Delivered" instead of guessing, and what lets it
 *     stop retrying. It is sent before any judgement is made about whether the
 *     game is playable, because the question being asked is "did this arrive?",
 *     not "will you play?".
 *   - An invite for a game this build cannot play is DECLINED immediately,
 *     rather than left to time out.
 *   - A REPEAT IS IDEMPOTENT. The same `inviteId` arriving ten times produces
 *     one question, one row and one acknowledgement each time.
 *   - The row is written from the invite - the seed, the seat order, the game -
 *     so that accepting opens a room that builds a byte-identical starting
 *     state without another round trip.
 */

/** An invitation waiting on an answer, as a screen needs to see it. */
export interface GameInviteRecord {
  readonly inviteId: string;
  readonly sessionId: string;
  /** The peer, for navigation. Never rendered. */
  readonly peerKey: string;
  /** Stable identity, only ever used to colour an avatar. Never rendered. */
  readonly peerId: string | null;
  readonly peerName: string;
  readonly gameId: string;
  /** The game's own name, from the catalogue. */
  readonly gameName: string;
  /** True if the seat order makes THIS device the host. Normally false. */
  readonly isHost: boolean;
  /** The other phone picked a saved game of ours back up; the row is already 'active'. */
  readonly resuming: boolean;
  readonly receivedAt: number;
  readonly expiresAt: number;
}

export { INVITE_LIFETIME_MS };

const NO_INVITES: readonly GameInviteRecord[] = [];

/**
 * How many answered invitations are remembered.
 *
 * Enough that a retry storm on a bad link cannot re-ask something already
 * answered, and bounded so a long flight cannot grow it without limit. The old
 * set had no ceiling at all.
 */
const SETTLED_MEMORY = 128;

/** What every invitation got before it could wait for a phone in a pocket. */
const SHORTEST_LIFETIME_MS = 45_000;

/**
 * How long to go on asking, from what the other phone said it would wait.
 *
 * Its clock is not ours, so its word is held between the two lifetimes any
 * build of AirLink has used.
 */
function lifetimeOf(remainingMs: number): number {
  return Math.min(INVITE_LIFETIME_MS, Math.max(SHORTEST_LIFETIME_MS, remainingMs));
}

class GameInviteCentre {
  private readonly invites = new Map<string, GameInviteRecord>();
  /** Invites already answered, newest last, so a repeat is not asked twice. */
  private readonly settled = new Set<string>();
  private readonly bindings = new Map<string, { session: PeerSession; offs: (() => void)[] }>();
  private readonly listeners = new Set<() => void>();
  private readonly clientOffs: (() => void)[] = [];
  /** inviteId -> the timer that takes it off screen when it expires. */
  private readonly expiries = new Map<string, ReturnType<typeof setTimeout>>();

  /** Stable between changes, so `useSyncExternalStore` behaves. */
  private snapshotCache: readonly GameInviteRecord[] = NO_INVITES;

  constructor(private readonly client: AirLinkClient) {
    this.clientOffs.push(
      client.events.on('connectionChanged', ({ peerKey, state }) => {
        if (state === ConnectionState.CONNECTED) this.attach(peerKey);
        // A session between links is the same session: what it delivers the
        // instant a link is back must find somebody listening.
        else if (state !== ConnectionState.RECONNECTING) this.detach(peerKey);
      }),
    );
    // A friend may already be connected by the time this is first read, so
    // nothing here waits for an event that has already happened.
    for (const handle of client.connectedPeers()) this.attach(handle.key);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  list = (): readonly GameInviteRecord[] => this.snapshotCache;

  /**
   * Take the invitation. The row is already written, so the caller only has to
   * open the room.
   */
  accept(inviteId: string): GameInviteRecord | null {
    const record = this.invites.get(inviteId);
    if (!record) return null;
    this.settle(inviteId);
    this.publish();
    return record;
  }

  /**
   * Forget an invitation without answering it.
   *
   * For the one case where it has already been answered somewhere else: a
   * rematch accepted inside the room the two players were already in. The room
   * owns that conversation, and this must not offer it a second time.
   */
  forget(inviteId: string): void {
    const had = this.invites.has(inviteId);
    this.settle(inviteId);
    if (had) this.publish();
  }

  /** Say no, out loud: the other phone stops asking instead of timing out. */
  decline(inviteId: string): void {
    const record = this.invites.get(inviteId);
    this.settle(inviteId);
    this.publish();
    if (!record) return;
    const handle = this.client.peer(record.peerKey);
    if (handle) trySend(handle.session, MessageType.GAME_DECLINE, { s: record.sessionId, i: inviteId });
  }

  /** Every invitation still open, for Developer Mode. */
  diagnostics(): { inviteId: string; gameId: string; peerId: string | null; expiresAt: number }[] {
    return [...this.invites.values()].map((r) => ({
      inviteId: r.inviteId,
      gameId: r.gameId,
      peerId: r.peerId,
      expiresAt: r.expiresAt,
    }));
  }

  dispose(): void {
    for (const off of this.clientOffs) off();
    this.clientOffs.length = 0;
    for (const { offs } of this.bindings.values()) for (const off of offs) off();
    this.bindings.clear();
    this.listeners.clear();
    this.invites.clear();
    for (const timer of this.expiries.values()) clearTimeout(timer);
    this.expiries.clear();
  }

  // -- sessions --------------------------------------------------------------

  private attach(peerKey: string): void {
    const handle = this.client.peer(peerKey);
    if (!handle || handle.session.state !== ConnectionState.CONNECTED) return;
    // Bind on the handle's own key, not on whatever name the caller used. A
    // session is re-keyed onto its peer id the moment the handshake reveals
    // one, and binding under the older name left the listener orphaned.
    const held = this.bindings.get(handle.key);
    if (held?.session === handle.session) return;
    if (held) for (const off of held.offs) off();
    const { session } = handle;
    this.bindings.set(handle.key, { session, offs: [
      handle.session.events.on('message', (message) => {
        if (message.type === MessageType.GAME_INVITE) this.onInvite(handle.key, message);
        else this.onGameMessage(handle.key, message);
      }),
      handle.session.events.on('closed', () => {
        if (this.bindings.get(handle.key)?.session === session) this.detach(handle.key);
      }),
    ] });
  }

  private detach(peerKey: string): void {
    const handle = this.client.peer(peerKey);
    for (const key of [peerKey, handle?.key]) {
      if (!key) continue;
      const held = this.bindings.get(key);
      if (!held) continue;
      for (const off of held.offs) off();
      this.bindings.delete(key);
    }
  }

  private onInvite(peerKey: string, message: IncomingMessage): void {
    const invite = decodeInvite(message.value);
    if (!invite) return;

    const handle = this.client.peer(peerKey);
    if (!handle) return;

    // ACKNOWLEDGE FIRST, ALWAYS, AND ON EVERY REPEAT.
    //
    // This is a receipt, not an answer, and the asking phone needs it whatever
    // we go on to decide. Acknowledging a repeat matters just as much: if the
    // first ack was the frame that got lost, only a repeat can rescue it.
    trySend(handle.session, MessageType.GAME_INVITE_ACK, encodeAck(invite.inviteId));

    if (this.settled.has(invite.inviteId)) {
      // Already answered. Re-send the answer rather than staying silent, so a
      // lost decline does not become a two-minute wait.
      trySend(handle.session, MessageType.GAME_RESPONSE_ACK, encodeAck(invite.inviteId));
      return;
    }
    if (this.invites.has(invite.inviteId)) return; // Already asking. One question.

    // Someone blocked or suspended gets the same plain "not now" as a game
    // this phone cannot play - never an invitation on screen.
    const fromPeer = handle.session.peerId;
    if (fromPeer && safetyCenterFor(this.client).isRefused(fromPeer)) {
      this.settle(invite.inviteId);
      trySend(handle.session, MessageType.GAME_DECLINE, { s: invite.sessionId, i: invite.inviteId });
      return;
    }

    const me = this.client.profile?.peerId;
    // An invitation that does not name this device is not ours to answer.
    if (!me || !invite.players.includes(me)) return;

    const entry = findGame(invite.gameId);
    const playable =
      entry !== undefined &&
      hasRenderer(invite.gameId) &&
      invite.players.length === 2 &&
      entry.definition.protocolVersion === invite.version;

    if (!entry || !playable) {
      // Better a plain "not now" than forty-five seconds of a spinner on the
      // other phone. The tile on THIS device already explains the mismatch.
      this.settle(invite.inviteId);
      trySend(handle.session, MessageType.GAME_DECLINE, { s: invite.sessionId, i: invite.inviteId });
      return;
    }

    let row: { state: string } | null = null;
    try {
      row = this.client.db.games.get(invite.sessionId);
    } catch {
      row = null;
    }
    // A row we already hold means this game is known: the host repeating its
    // invite, or announcing one that is already on the "in progress" shelf.
    //
    // Except one that is still only 'invited' with nothing on screen for it:
    // the first ask went unanswered and expired here, and the host has tapped
    // "Try again" - a new invite id for the same game. That used to be
    // acknowledged (so the host saw "Delivered") and then never shown, every
    // time, for the full forty-five seconds.
    const rooms = openRoomsFor(this.client);
    const alreadyAsking = [...this.invites.values()].some((r) => r.sessionId === invite.sessionId);
    const askingAgain = row?.state === 'invited' && !alreadyAsking;
    // A game we are both in, but whose room is not open here: the other phone
    // picked our saved game back up and is sitting in it, its moves going
    // nowhere. Ask - once per open room, which is all that suppresses a repeat:
    // the host repeats itself on every reconnect, and a room already open here
    // answers that itself.
    const resuming = row?.state === 'active' && !alreadyAsking && !rooms.has(invite.sessionId);
    // A game this phone has already left or turned down. The other phone has
    // not heard (it was out of range, or our "no" was lost) and is sitting in
    // a room waiting: tell it, rather than leave it waiting for ever.
    if (row && (row.state === 'abandoned' || row.state === 'declined') && !rooms.has(invite.sessionId)) {
      trySend(handle.session, MessageType.GAME_LEAVE, { s: invite.sessionId });
      return;
    }
    if (row && !askingAgain && !resuming) return;

    const host = invite.players[0] ?? me;
    if (!row && !createGameRow(this.client, invite.sessionId, entry.definition, invite.seed, invite.players, host)) {
      return;
    }

    this.prune();
    const lifetime = lifetimeOf(invite.expiresAt - Date.now());
    const expiresAt = Date.now() + lifetime;
    this.invites.set(invite.inviteId, {
      inviteId: invite.inviteId,
      sessionId: invite.sessionId,
      peerKey: handle.key,
      peerId: handle.session.peerId,
      peerName: presentPeerName(handle.session.capabilities?.displayName ?? '', ''),
      gameId: invite.gameId,
      gameName: entry.definition.name,
      isHost: host === me,
      resuming,
      receivedAt: Date.now(),
      expiresAt,
    });
    // The asking phone gives up at the same moment, so this one stops asking
    // then too - and not only when something else happens to re-render. The
    // sheet used to sit there for good, and Accept opened a room the other
    // phone had long since closed.
    this.expiries.set(
      invite.inviteId,
      setTimeout(() => {
        this.expiries.delete(invite.inviteId);
        if (this.invites.delete(invite.inviteId)) this.publish();
      }, lifetime),
    );
    this.publish();
  }

  /**
   * Everything else about a game, as far as it concerns a question still open
   * here or a game whose room is not.
   *
   *  - The host cancelled (or the game ended) while we were being asked: the
   *    question is withdrawn. It used to stay on screen, and accepting it
   *    opened a game the other phone had already closed.
   *  - A message for a game we have already left or declined, with no room
   *    open for it: the other phone is still in that game and does not know.
   *    Answering with a leave is what tells it.
   */
  private onGameMessage(peerKey: string, message: IncomingMessage): void {
    const sessionId = sessionIdOf(message);
    if (!sessionId) return;
    if (message.type === MessageType.GAME_LEAVE || message.type === MessageType.GAME_END) {
      let changed = false;
      for (const [id, record] of this.invites) {
        if (record.sessionId !== sessionId) continue;
        this.settle(id);
        changed = true;
      }
      if (!changed) return;
      if (!openRoomsFor(this.client).has(sessionId)) {
        try {
          if (this.client.db.games.get(sessionId)?.state === 'invited') setRowState(this.client, sessionId, 'abandoned');
        } catch {
          // A row that will not update leaves an 'invited' game that is never offered again.
        }
      }
      this.publish();
      return;
    }
    if (
      message.type !== MessageType.GAME_ACCEPT &&
      message.type !== MessageType.GAME_EVENT &&
      message.type !== MessageType.GAME_SYNC_REQUEST
    ) {
      return;
    }
    if (openRoomsFor(this.client).has(sessionId)) return;
    let state: string | null = null;
    try {
      state = this.client.db.games.get(sessionId)?.state ?? null;
    } catch {
      state = null;
    }
    if (state !== 'abandoned' && state !== 'declined') return;
    const handle = this.client.peer(peerKey);
    if (handle) trySend(handle.session, MessageType.GAME_LEAVE, { s: sessionId });
  }

  private settle(inviteId: string): void {
    this.settled.add(inviteId);
    this.invites.delete(inviteId);
    const timer = this.expiries.get(inviteId);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.expiries.delete(inviteId);
    }
    while (this.settled.size > SETTLED_MEMORY) {
      const oldest = this.settled.values().next().value;
      if (oldest === undefined) break;
      this.settled.delete(oldest);
    }
  }

  /** Drop invitations the other phone has already given up on. */
  private prune(): void {
    const now = Date.now();
    for (const [id, record] of this.invites) {
      if (record.expiresAt > now) continue;
      this.invites.delete(id);
      const timer = this.expiries.get(id);
      if (timer !== undefined) clearTimeout(timer);
      this.expiries.delete(id);
    }
  }

  private publish(): void {
    this.snapshotCache = this.invites.size === 0 ? NO_INVITES : [...this.invites.values()];
    for (const listener of this.listeners) listener();
  }
}

export type { GameInviteCentre };
export { decodeAck };

/**
 * One centre per client, for the client's lifetime.
 *
 * A `WeakMap` rather than a module variable so a second client - a future
 * multi-profile build, or a test - does not inherit another one's invitations.
 */
const centres = new WeakMap<AirLinkClient, GameInviteCentre>();

export function inviteCentreFor(client: AirLinkClient): GameInviteCentre {
  const existing = centres.get(client);
  if (existing) return existing;
  const created = new GameInviteCentre(client);
  centres.set(client, created);
  return created;
}

/** The centre, or null while the client is still coming up. */
export function useInviteCentre(): GameInviteCentre | null {
  const client = useOptionalClient();
  return client ? inviteCentreFor(client) : null;
}

/** Stable no-op source for the window before the client exists. */
const noSubscribe = (): (() => void) => (): void => undefined;
const noInvites = (): readonly GameInviteRecord[] => NO_INVITES;

export function useGameInvites(): readonly GameInviteRecord[] {
  const centre = useInviteCentre();
  return useSyncExternalStore(centre?.subscribe ?? noSubscribe, centre?.list ?? noInvites);
}

/**
 * The oldest invitation still worth asking about, or null.
 *
 * Freshness is judged when the screen renders rather than on a timer: the point
 * is never to ASK about an invitation the other phone has given up on, and a
 * sheet already open is still worth answering - a late acceptance is taken.
 */
export function useNextInvite(): GameInviteRecord | null {
  const invites = useGameInvites();
  return invites.find((record) => record.expiresAt > Date.now()) ?? null;
}
