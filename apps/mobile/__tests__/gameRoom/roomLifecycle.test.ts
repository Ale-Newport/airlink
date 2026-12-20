jest.mock('@op-engineering/op-sqlite', () => require('../support/sqliteMock').sqlite());
jest.mock('../../src/client/ClientProvider', () => {
  const React = require('react');
  const actual = jest.requireActual('../../src/client/ClientProvider');
  const g: any = globalThis;
  const Ctx = (g.__auditClientCtx ??= React.createContext(null));
  return { ...actual, useClient: () => React.useContext(Ctx), __Ctx: Ctx };
});
jest.mock('../../src/state/index', () => {
  const React = require('react');
  const actual = jest.requireActual('../../src/state/index');
  const g: any = globalThis;
  const Ctx = (g.__auditStateCtx ??= React.createContext({ profile: null, peers: [] }));
  const useAppStore = Object.assign((sel: (s: unknown) => unknown) => sel(React.useContext(Ctx)), actual.useAppStore);
  return { ...actual, useAppStore, __StateCtx: Ctx };
});

/**
 * The game room's life around the board: inviting, cancelling, rematches,
 * leaving, resuming and reconnecting - two real clients, two real sessions over
 * the mock radio, one in-memory database each, and the room hook unmodified.
 *
 * Each test is a defect found on real phones and reproduced here first: an
 * invitation that outlived its host, two guests in two different games after a
 * simultaneous rematch, a finished game re-inviting after a reconnect, a leave
 * recorded as "over" on one phone and "resumable" on the other.
 */
import { act } from '@testing-library/react-native';
import { BLE_LIKE_CONDITIONS, ConnectionState } from '@airlink/core';
import { twoPhones, mountRoom, tick, startGame, fakeTimers } from '../support/gameRoomHarness';
import { inviteCentreFor } from '../../src/screens/play/inviteCentre';
import { MessageType } from '../../src/screens/play/gameProtocol';
import { RoomPhase } from '../../src/screens/play/useGameRoom';

jest.setTimeout(60000);
afterEach(() => jest.useRealTimers());

async function move(p: any, room: any, cell: number) {
  await act(async () => {
    expect(room.result.current.dispatch('place', { cell })).toBe(true);
  });
  await tick(p.clock, 1000);
}

async function playToWin(p: any, host: any, guest: any) {
  for (const [room, cell] of [[host, 0], [guest, 3], [host, 1], [guest, 4], [host, 2]] as const) await move(p, room, cell);
}

async function replaceHandle(client: any, key: string) {
  const peers = client.peers as Map<string, any>;
  const old = peers.get(key);
  const fresh = { ...old, aliases: new Set(old.aliases) };
  await act(async () => {
    client.events.emit('connectionChanged', { peerKey: key, state: ConnectionState.RECONNECTING, quality: null });
  });
  await act(async () => {
    peers.set(key, fresh);
    client.events.emit('connectionChanged', { peerKey: key, state: ConnectionState.CONNECTED, quality: null });
  });
}

describe('an invitation', () => {
  test('is withdrawn on the other phone when the host cancels', async () => {
    const p = await twoPhones();
    fakeTimers();
    const centreB = inviteCentreFor(p.B);
    const host = await mountRoom(p.A, { peerKey: p.idB, gameId: 'tic-tac-toe', gameSessionId: 'g1', isHost: true });
    await tick(p.clock, 2000);
    expect(centreB.list()).toHaveLength(1);
    await act(async () => host.result.current.leave());
    await host.unmount();
    await tick(p.clock, 2000);
    expect(centreB.list()).toHaveLength(0);
    expect(p.B.db.games.get('g1')?.state).toBe('abandoned');
  });

  test('accepted just as the host cancels lands in a room that says the host left', async () => {
    const p = await twoPhones();
    fakeTimers();
    const centreB = inviteCentreFor(p.B);
    const host = await mountRoom(p.A, { peerKey: p.idB, gameId: 'tic-tac-toe', gameSessionId: 'g1', isHost: true });
    await tick(p.clock, 2000);
    const record = centreB.accept(centreB.list()[0]!.inviteId)!;
    // Crossed: the host's Cancel and the guest's Accept are both in the air.
    await act(async () => host.result.current.leave());
    await host.unmount();
    const guest = await mountRoom(p.B, { peerKey: record.peerKey, gameId: 'tic-tac-toe', gameSessionId: 'g1', isHost: false });
    await tick(p.clock, 5000);
    expect(guest.result.current.phase).toBe(RoomPhase.LEFT);
    await guest.unmount();
  });

  test('leaves the screen when it expires, at the moment the host gives up', async () => {
    const p = await twoPhones();
    fakeTimers();
    const centreB = inviteCentreFor(p.B);
    const h = await mountRoom(p.A, { peerKey: p.idB, gameId: 'tic-tac-toe', gameSessionId: 'gx', isHost: true });
    await tick(p.clock, 2000);
    expect(centreB.list()).toHaveLength(1);
    await tick(p.clock, 122000, 500);
    expect(h.result.current.phase).toBe(RoomPhase.UNANSWERED);
    expect(centreB.list()).toHaveLength(0);
    await h.unmount();
  });

  test('both phones opening the same game for each other at once end up in ONE game', async () => {
    const p = await twoPhones();
    fakeTimers();
    const a = await mountRoom(p.A, { peerKey: p.idB, gameId: 'tic-tac-toe', gameSessionId: 'ga', isHost: true });
    const b = await mountRoom(p.B, { peerKey: p.idA, gameId: 'tic-tac-toe', gameSessionId: 'gb', isHost: true });
    await tick(p.clock, 3000);
    // 'ga' < 'gb': B joins A's game; A keeps hosting it and asks nothing.
    expect(b.result.current.autoJoin).toEqual({ gameSessionId: 'ga', isHost: false });
    expect(a.result.current.autoJoin).toBeNull();
    expect(a.result.current.incomingRematch).toBeNull();
    // What GameRoomScreen does with autoJoin: replace the room.
    await b.unmount();
    const b2 = await mountRoom(p.B, { peerKey: p.idA, gameId: 'tic-tac-toe', gameSessionId: 'ga', isHost: false });
    await tick(p.clock, 3000);
    expect(a.result.current.phase).toBe(RoomPhase.PLAYING);
    expect(b2.result.current.phase).toBe(RoomPhase.PLAYING);
    await move(p, a, 4);
    expect((b2.result.current.state as any).board[4]).not.toBe(0);
    expect(inviteCentreFor(p.A).list()).toHaveLength(0);
    expect(inviteCentreFor(p.B).list()).toHaveLength(0);
    await a.unmount(); await b2.unmount();
  });

  test('opened for us after ours went unanswered is asked, not dropped', async () => {
    const p = await twoPhones();
    fakeTimers();
    const a = await mountRoom(p.A, { peerKey: p.idB, gameId: 'tic-tac-toe', gameSessionId: 'ga', isHost: true });
    await tick(p.clock, 123000, 500);
    expect(a.result.current.phase).toBe(RoomPhase.UNANSWERED);
    // Now B opens the same game for A. 'gb' > 'ga', but B no longer holds A's
    // expired invitation, so B will never join 'ga': A must be asked.
    const b = await mountRoom(p.B, { peerKey: p.idA, gameId: 'tic-tac-toe', gameSessionId: 'gb', isHost: true });
    await tick(p.clock, 3000);
    expect(a.result.current.incomingRematch?.sessionId).toBe('gb');
    await a.unmount(); await b.unmount();
  });
});

describe('a rematch', () => {
  test('tapped on both phones at once ends up in one game, with a move reaching the other board', async () => {
    const p = await twoPhones();
    fakeTimers();
    const { host, guest } = await startGame(p);
    await playToWin(p, host, guest);
    let ra: any, rb: any;
    await act(async () => {
      ra = host.result.current.requestRematch();
      rb = guest.result.current.requestRematch();
    });
    await host.unmount();
    await guest.unmount();
    const a2 = await mountRoom(p.A, { peerKey: p.idB, gameId: 'tic-tac-toe', gameSessionId: ra.gameSessionId, isHost: true });
    const b2 = await mountRoom(p.B, { peerKey: p.idA, gameId: 'tic-tac-toe', gameSessionId: rb.gameSessionId, isHost: true });
    await tick(p.clock, 3000);
    const [winner, loserRoom, loserClient, loserPeer] =
      ra.gameSessionId < rb.gameSessionId ? [ra, b2, p.B, p.idA] : [rb, a2, p.A, p.idB];
    const winnerRoom = loserRoom === b2 ? a2 : b2;
    expect(loserRoom.result.current.autoJoin).toEqual({ gameSessionId: winner.gameSessionId, isHost: false });
    expect(winnerRoom.result.current.autoJoin).toBeNull();
    await loserRoom.unmount();
    const joined = await mountRoom(loserClient, { peerKey: loserPeer, gameId: 'tic-tac-toe', gameSessionId: winner.gameSessionId, isHost: false });
    await tick(p.clock, 3000);
    expect(winnerRoom.result.current.phase).toBe(RoomPhase.PLAYING);
    expect(joined.result.current.phase).toBe(RoomPhase.PLAYING);
    const mover = winnerRoom.result.current.turn === winnerRoom.result.current.local ? winnerRoom : joined;
    const other = mover === winnerRoom ? joined : winnerRoom;
    await move(p, mover, 4);
    expect((other.result.current.state as any).board[4]).not.toBe(0);
    await winnerRoom.unmount(); await joined.unmount();
  });

  test('double-tapped asks once', async () => {
    const p = await twoPhones();
    fakeTimers();
    const { host, guest } = await startGame(p);
    await playToWin(p, host, guest);
    let r1: any, r2: any;
    await act(async () => {
      const view = host.result.current;
      r1 = view.requestRematch();
      r2 = view.requestRematch();
    });
    await tick(p.clock, 2000);
    expect(r2).toEqual(r1);
    expect(inviteCentreFor(p.B).list().map((r) => r.sessionId)).toEqual([r1.gameSessionId]);
    expect(guest.result.current.incomingRematch?.sessionId).toBe(r1.gameSessionId);
    await host.unmount(); await guest.unmount();
  });

  test('declined on the sheet is gone from the room banner too', async () => {
    const p = await twoPhones();
    fakeTimers();
    const { host, guest } = await startGame(p);
    await playToWin(p, host, guest);
    let rb: any;
    await act(async () => { rb = guest.result.current.requestRematch(); });
    await guest.unmount();
    const b2 = await mountRoom(p.B, { peerKey: p.idA, gameId: 'tic-tac-toe', gameSessionId: rb.gameSessionId, isHost: true });
    await tick(p.clock, 2000);
    expect(host.result.current.incomingRematch?.sessionId).toBe(rb.gameSessionId);
    const centreA = inviteCentreFor(p.A);
    await act(async () => centreA.decline(centreA.list()[0]!.inviteId));
    await tick(p.clock, 2000);
    expect(b2.result.current.phase).toBe(RoomPhase.DECLINED);
    expect(host.result.current.incomingRematch).toBeNull();
    expect(host.result.current.acceptRematch()).toBeNull();
    await host.unmount(); await b2.unmount();
  });

  test('accepted from the banner is no longer asked by the sheet, nor by the new room', async () => {
    const p = await twoPhones();
    fakeTimers();
    const { host, guest } = await startGame(p);
    await playToWin(p, host, guest);
    let rb: any;
    await act(async () => { rb = guest.result.current.requestRematch(); });
    await guest.unmount();
    const b2 = await mountRoom(p.B, { peerKey: p.idA, gameId: 'tic-tac-toe', gameSessionId: rb.gameSessionId, isHost: true });
    await tick(p.clock, 2000);
    let next: any;
    await act(async () => { next = host.result.current.acceptRematch(); });
    expect(next).toEqual({ gameSessionId: rb.gameSessionId, isHost: false });
    expect(inviteCentreFor(p.A).list()).toHaveLength(0);
    // navigate() reusing the screen: the same hook, new parameters.
    await host.rerender({ peerKey: p.idB, gameId: 'tic-tac-toe', gameSessionId: rb.gameSessionId, isHost: false });
    await tick(p.clock, 2000);
    expect(host.result.current.phase).toBe(RoomPhase.PLAYING);
    expect(host.result.current.incomingRematch).toBeNull();
    expect(b2.result.current.phase).toBe(RoomPhase.PLAYING);
    await host.unmount(); await b2.unmount();
  });
});

describe('leaving and resuming', () => {
  test('leaving mid-game is recorded as over on BOTH phones, and the leaver has nothing to resume', async () => {
    const p = await twoPhones();
    fakeTimers();
    const { host, guest } = await startGame(p);
    await move(p, host, 0);
    await act(async () => guest.result.current.leave());
    await guest.unmount();
    await tick(p.clock, 2000);
    expect(host.result.current.phase).toBe(RoomPhase.LEFT);
    expect(p.A.db.games.get('g1')?.state).toBe('abandoned');
    expect(p.B.db.games.get('g1')?.state).toBe('abandoned');
    expect(p.B.db.games.resumable().map((r) => r.id)).not.toContain('g1');
    await host.unmount();
  });

  test('a host picking a saved game back up asks the guest, and the guest catches up', async () => {
    const p = await twoPhones();
    fakeTimers();
    const { host, guest } = await startGame(p);
    await move(p, host, 0);
    await move(p, guest, 4);
    // Both rooms go away without a leave: both apps were closed.
    await host.unmount();
    await guest.unmount();
    const centreB = inviteCentreFor(p.B);
    const h2 = await mountRoom(p.A, { peerKey: p.idB, gameId: 'tic-tac-toe', gameSessionId: 'g1', isHost: true });
    await tick(p.clock, 3000);
    expect(h2.result.current.phase).toBe(RoomPhase.PLAYING);
    expect(centreB.list().map((r) => r.sessionId)).toEqual(['g1']);
    await move(p, h2, 8);
    const record = centreB.accept(centreB.list()[0]!.inviteId)!;
    const g2 = await mountRoom(p.B, { peerKey: record.peerKey, gameId: 'tic-tac-toe', gameSessionId: 'g1', isHost: record.isHost });
    await tick(p.clock, 5000);
    expect(g2.result.current.phase).toBe(RoomPhase.PLAYING);
    expect((g2.result.current.state as any).board[8]).not.toBe(0);
    expect(g2.result.current.turn).toBe(p.idB);
    expect(h2.result.current.turn).toBe(p.idB);
    await h2.unmount(); await g2.unmount();
  });

  test('a guest resuming catches up even when every best-effort frame is lost', async () => {
    const p = await twoPhones();
    fakeTimers();
    const { host, guest } = await startGame(p);
    await move(p, host, 0);
    await move(p, guest, 4);
    await guest.unmount();
    await move(p, host, 8);
    p.network.setConditions({ ...BLE_LIKE_CONDITIONS, realtimeLossRate: 1 });
    const g2 = await mountRoom(p.B, { peerKey: p.idA, gameId: 'tic-tac-toe', gameSessionId: 'g1', isHost: false });
    await tick(p.clock, 15000);
    expect((g2.result.current.state as any).board[8]).not.toBe(0);
    expect(g2.result.current.turn).toBe(p.idB);
    expect(host.result.current.turn).toBe(p.idB);
    await host.unmount(); await g2.unmount();
  });
});

describe('a reconnect', () => {
  test('does not restart a realtime match', async () => {
    const p = await twoPhones();
    fakeTimers();
    const { host, guest } = await startGame(p, 'pong', 'rt1');
    await tick(p.clock, 5000);
    await host.rerender({ peerKey: p.idB, gameId: 'pong', gameSessionId: 'rt1', isHost: true });
    const before = host.result.current.elapsedMs;
    expect(before).toBeGreaterThan(3000);
    await replaceHandle(p.A, p.idB);
    await tick(p.clock, 50);
    expect(host.result.current.elapsedMs).toBeGreaterThanOrEqual(before);
    await host.unmount(); await guest.unmount();
  });

  test('a late "I\'m here" after the game finished does not put it back on the Resume shelf', async () => {
    const p = await twoPhones();
    fakeTimers();
    const { host, guest } = await startGame(p);
    await playToWin(p, host, guest);
    expect(p.A.db.games.get('g1')?.state).toBe('finished');
    p.sB.sendReliable(MessageType.GAME_ACCEPT, { s: 'g1', i: 'x' });
    await tick(p.clock, 2000);
    expect(host.result.current.phase).toBe(RoomPhase.ENDED);
    expect(p.A.db.games.get('g1')?.state).toBe('finished');
    await host.unmount(); await guest.unmount();
  });

  test('leaves a finished game finished, on both sides', async () => {
    const p = await twoPhones();
    fakeTimers();
    const { host, guest } = await startGame(p);
    await playToWin(p, host, guest);
    await replaceHandle(p.A, p.idB);
    await replaceHandle(p.B, p.idA);
    await tick(p.clock, 2000);
    expect(host.result.current.phase).toBe(RoomPhase.ENDED);
    expect(guest.result.current.phase).toBe(RoomPhase.ENDED);
    expect(p.A.db.games.get('g1')?.state).toBe('finished');
    expect(p.B.db.games.get('g1')?.state).toBe('finished');
    await host.unmount(); await guest.unmount();
  });

  test('that gives up keeps the board; a leave then reaches the other phone once it is back', async () => {
    const p = await twoPhones();
    fakeTimers();
    const { host, guest } = await startGame(p);
    await move(p, host, 0);
    const handle = (p.A as any).peers.get(p.idB);
    await act(async () => {
      (p.A as any).peers.delete(p.idB);
      p.A.events.emit('connectionChanged', { peerKey: p.idB, state: ConnectionState.DISCONNECTED, quality: null });
    });
    await tick(p.clock, 100);
    expect(host.result.current.phase).toBe(RoomPhase.PLAYING);
    expect(host.result.current.live).toBe(false);
    expect((host.result.current.state as any).board[0]).not.toBe(0);
    await act(async () => host.result.current.leave());
    await host.unmount();
    expect(p.A.db.games.get('g1')?.state).toBe('abandoned');
    // The link comes back; the guest, which never heard the leave, asks for the board.
    await act(async () => {
      (p.A as any).peers.set(p.idB, handle);
      p.A.events.emit('connectionChanged', { peerKey: p.idB, state: ConnectionState.CONNECTED, quality: null });
    });
    await replaceHandle(p.B, p.idA);
    await tick(p.clock, 3000);
    expect(guest.result.current.phase).toBe(RoomPhase.LEFT);
    await guest.unmount();
  });
});
