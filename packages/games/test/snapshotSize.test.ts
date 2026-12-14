/**
 * What a realtime snapshot costs on the radio.
 *
 * A Bluetooth packet carries roughly 180 bytes, and the host sends fifteen
 * snapshots a second, so a snapshot that spills into a second packet doubles
 * what the board costs. Protocol 1 sent every number as its own CBOR integer -
 * five bytes for any coordinate past 65.535 units - and these tests keep the
 * packed protocol-2 form honest: smaller, by a margin, and still exact.
 *
 * Player ids are realistic here (32 hex characters, a peer id), because they
 * are most of what is left.
 */
import { describe, expect, it } from 'vitest';
import { decodeCbor, encodeCbor, type CborValue } from '@airlink/core';
import { createContext } from '../src/engine.js';
import { pong, PONG_TICK_MS, type PongState } from '../src/games/pong.js';
import { airHockey, type AirHockeyState } from '../src/games/airHockey.js';

const A = '0123456789abcdef0123456789abcdef';
const B = 'fedcba9876543210fedcba9876543210';
const setup = { players: [A, B], seed: 3, options: {} };

/** Thousandths, as protocol 1 put them on the wire. */
const q = (v: number): number => Math.round(v * 1000) + 0;

/** Pong's protocol-1 snapshot, reproduced to measure against. */
function pongV1(s: PongState): CborValue {
  return {
    p: [...s.players],
    b: [q(s.ball.x), q(s.ball.y), q(s.ball.vx), q(s.ball.vy)],
    d: [q(s.paddles[0].y), q(s.paddles[1].y), s.paddles[0].dir, s.paddles[1].dir],
    s: [s.score[0], s.score[1]],
    f: s.phase,
    v: s.serveBy,
    h: s.rallyHits,
  };
}

/** Air Hockey's protocol-1 snapshot, reproduced to measure against. */
function airHockeyV1(s: AirHockeyState): CborValue {
  const [m0, m1] = s.mallets;
  return {
    n: [s.players[0], s.players[1]],
    m: [q(m0.x), q(m0.y), q(m0.tx), q(m0.ty), q(m1.x), q(m1.y), q(m1.tx), q(m1.ty)],
    k: [q(s.puck.x), q(s.puck.y), q(s.puck.vx), q(s.puck.vy)],
    s: [s.scores[0], s.scores[1]],
    w: s.winnerIndex,
    v: q(s.serveAt),
  };
}

function midRally(): PongState {
  let s = pong.createInitialState(setup);
  const ctx = createContext(setup.players, 3, 0, PONG_TICK_MS);
  s = pong.applyAction(s, { type: 'serve', player: s.players[s.serveBy] as string, seq: 0, payload: null }, ctx);
  s = pong.applyAction(s, { type: 'input', player: A, seq: 1, payload: { dir: 1 } }, ctx);
  for (let i = 0; i < 47; i++) s = pong.tick?.(s, ctx) as PongState;
  return s;
}

function midGame(): AirHockeyState {
  let s = airHockey.createInitialState(setup);
  s = airHockey.applyAction(s, { type: 'aim', player: B, seq: 0, payload: { x: 120, y: 330 } }, createContext(setup.players, 3));
  for (let i = 0; i < 240; i++) {
    s = airHockey.tick?.(s, createContext(setup.players, 3, 3000 + i * PONG_TICK_MS, PONG_TICK_MS)) as AirHockeyState;
  }
  return s;
}

describe('realtime snapshot size', () => {
  it('packs a Pong snapshot well under protocol 1, exactly', () => {
    const s = midRally();
    const before = encodeCbor(pongV1(s)).length;
    const after = encodeCbor(pong.encodeState(s)).length;
    // Measured: 118 -> 94 bytes with two 32-character ids; 50 -> 26 without them.
    expect(before).toBe(118);
    expect(after).toBe(94);
    expect(pong.decodeState(decodeCbor(encodeCbor(pong.encodeState(s))))).toEqual(s);
  });

  it('packs an Air Hockey snapshot well under protocol 1, exactly', () => {
    const s = midGame();
    expect(s.puck.vx !== 0 || s.puck.vy !== 0).toBe(true);
    const before = encodeCbor(airHockeyV1(s)).length;
    const after = encodeCbor(airHockey.encodeState(s)).length;
    expect(before).toBeGreaterThanOrEqual(140);
    expect(after).toBe(117);
    expect(after).toBeLessThanOrEqual(before - 25);
    expect(airHockey.decodeState(decodeCbor(encodeCbor(airHockey.encodeState(s))))).toEqual(s);
  });
});
