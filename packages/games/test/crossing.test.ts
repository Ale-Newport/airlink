/**
 * Two players acting within one trip of the radio.
 *
 * Each phone applies its own move first, so the two phones see two different
 * ORDERS. Before `syncReplyFor`, either both orders were legal and scored
 * differently, or each phone refused the other's move - and the two screens
 * then disagreed for the rest of the game, results included: the guest saw
 * "You won" while the host saw "You lost". The room now follows the rule in
 * `syncReplyFor`; this file drives two real sessions through that rule, with
 * the moves delivered crossed, and checks the phones end on ONE board.
 */
import { describe, expect, it } from 'vitest';
import type { CborValue } from '@airlink/core';
import { GameSession, syncReplyFor, type ActionOutcome } from '../src/runtime.js';
import { GameStatusKind, type GameAction, type GameDefinition } from '../src/engine.js';
import { drawAndGuess, currentWord } from '../src/games/drawAndGuess.js';
import { slidingPuzzle, SOLVED } from '../src/games/slidingPuzzle.js';
import { darts } from '../src/games/darts.js';

type Session = GameSession<unknown, GameAction>;
interface Wire { kind: 'event'; action: CborValue; previousVersion: number }

/** The room's message handling, reduced to what decides who agrees with whom. */
class Phone {
  readonly inbox: (Wire | { kind: 'board'; envelope: ReturnType<Session['snapshotEnvelope']> } | { kind: 'resync' })[] = [];
  peer!: Phone;
  constructor(readonly session: Session, readonly isHost: boolean, readonly remote: string) {}

  act(type: string, payload: CborValue): boolean {
    const previousVersion = this.session.stateVersion;
    const outcome = this.session.submitLocal(type, payload);
    if (!outcome.accepted) return false;
    this.peer.inbox.push({ kind: 'event', action: this.session.encode(outcome.applied.action), previousVersion });
    return true;
  }

  deliverAll(): void {
    while (this.inbox.length > 0) {
      const message = this.inbox.shift()!;
      if (message.kind === 'board') {
        this.session.applySnapshotEnvelope(message.envelope);
      } else if (message.kind === 'resync') {
        if (this.isHost) this.peer.inbox.push({ kind: 'board', envelope: this.session.snapshotEnvelope() });
      } else {
        const versionBefore = this.session.stateVersion;
        const outcome = this.session.applyRemote(message.action, this.remote);
        const reply = syncReplyFor({
          isHost: this.isHost,
          mode: this.session.definition.mode,
          outcome: outcome as ActionOutcome<GameAction>,
          previousVersion: message.previousVersion,
          versionBefore,
        });
        if (reply === 'publish') this.peer.inbox.push({ kind: 'board', envelope: this.session.snapshotEnvelope() });
        if (reply === 'request') this.peer.inbox.push({ kind: 'resync' });
      }
    }
  }
}

function phones(definition: GameDefinition<never, never>, seed = 99) {
  const setup = { players: ['host', 'guest'], seed, options: {} };
  const make = (local: string, isHost: boolean) =>
    new GameSession({ definition, setup, localPlayer: local, isHost }) as unknown as Session;
  const host = new Phone(make('host', true), true, 'guest');
  const guest = new Phone(make('guest', false), false, 'host');
  host.peer = guest;
  guest.peer = host;
  return { host, guest };
}

/** Deliver until both inboxes are empty: the radio catching up. */
function settle(host: Phone, guest: Phone): void {
  for (let i = 0; i < 20 && (host.inbox.length > 0 || guest.inbox.length > 0); i++) {
    guest.deliverAll();
    host.deliverAll();
  }
}

function sameBoard(host: Phone, guest: Phone): void {
  const def = host.session.definition;
  expect(def.encodeState(guest.session.currentState as never)).toEqual(def.encodeState(host.session.currentState as never));
  expect(guest.session.status).toEqual(host.session.status);
}

describe('moves that cross on the radio', () => {
  it('Draw & Guess: a correct guess crossing "End round" in the last round gives one result', () => {
    const { host, guest } = phones(drawAndGuess as never);
    // Round 1: the host draws and gives up, so the guest draws the last round.
    expect(host.act('endRound', null)).toBe(true);
    settle(host, guest);
    const word = currentWord(host.session.currentState as never)!;

    // Crossed: the host guesses right as the guest ends the round.
    expect(host.act('guess', { text: word })).toBe(true);
    expect(guest.act('endRound', null)).toBe(true);
    settle(host, guest);

    sameBoard(host, guest);
    expect(host.session.status.kind).not.toBe(GameStatusKind.IN_PROGRESS);
  });

  it('Sliding Puzzle: both finishing within one trip gives one winner, the host\'s order', () => {
    const { host, guest } = phones(slidingPuzzle as never);
    // Put both boards one slide from solved: the gap one left of home.
    const nearly = [...SOLVED];
    nearly[14] = 0;
    nearly[15] = 15;
    const state = { players: ['host', 'guest'], boards: [nearly, [...nearly]], moves: [0, 0] };
    const envelope = { state: slidingPuzzle.encodeState(state as never), seq: { host: 0, guest: 0 }, version: 0, elapsedMs: 0 };
    guest.session.applySnapshotEnvelope(envelope);
    (host.session as unknown as { state: unknown }).state = state;

    expect(host.act('slide', { tile: 15 })).toBe(true);
    expect(guest.act('slide', { tile: 15 })).toBe(true);
    settle(host, guest);

    sameBoard(host, guest);
    expect(host.session.status).toMatchObject({ kind: GameStatusKind.WON, winners: ['host'] });
  });

  it('Darts: the next throw lands in the same place on both phones after a repair', () => {
    const { host, guest } = phones(darts as never, 7);
    const dart = { targetX: 0, targetY: 0, accuracy: 0.5 };
    expect(host.act('throw', dart)).toBe(true);
    settle(host, guest);
    // The guest never sees this one: lost, then repaired from the host's board.
    expect(host.act('throw', dart)).toBe(true);
    guest.inbox.length = 0;
    guest.inbox.push({ kind: 'board', envelope: host.session.snapshotEnvelope() });
    settle(host, guest);
    // Drawn from the shared generator: the same scatter only if it is at the same place.
    expect(host.act('throw', dart)).toBe(true);
    settle(host, guest);
    sameBoard(host, guest);
  });
});
