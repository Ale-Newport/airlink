/**
 * Two phones in one test process, for the game room tests: two real clients,
 * two real peer sessions over the mock radio, one in-memory database each.
 * Not a test itself - see testPathIgnorePatterns.
 */
import React from 'react';
import { act, renderHook } from '@testing-library/react-native';
import {
  BLE_LIKE_CONDITIONS,
  MockNetwork,
  PROTOCOL_VERSION,
  PeerSession,
  VirtualClock,
  createIdentity,
  systemRandom,
  type Link,
  type PeerCapabilities,
} from '@airlink/core';
import { AirLinkClient } from '../../src/client/AirLinkClient';
import { useGameRoom, type GameRoomParams, type GameRoomView } from '../../src/screens/play/useGameRoom';

function capabilities(name: string, deviceId: string): PeerCapabilities {
  return {
    protocolVersion: PROTOCOL_VERSION,
    appVersion: '0',
    platform: 'ios',
    deviceModel: 'test',
    displayName: name,
    deviceId,
    transports: [],
    features: ['games'],
    games: [{ id: 'tic-tac-toe', version: 1 }],
    maxPayloadBytes: 65536,
  };
}

export async function twoPhones() {
  const clock = new VirtualClock();
  const network = new MockNetwork(clock, 0xa17c);
  network.setConditions(BLE_LIKE_CONDITIONS);
  const A = new AirLinkClient({ appVersion: '0', platform: 'ios', deviceModel: 'test' });
  const B = new AirLinkClient({ appVersion: '0', platform: 'ios', deviceModel: 'test' });
  await A.load();
  await B.load();
  await A.createProfile('Alejandro', null);
  await B.createProfile('Maria', null);
  const idA = createIdentity(systemRandom, 0);
  const idB = createIdentity(systemRandom, 0);
  const tA = network.createTransport('A');
  const tB = network.createTransport('B');
  const sA = new PeerSession('B', {
    clock,
    handshake: { identity: idA, capabilities: capabilities('Alejandro', idA.deviceId), random: systemRandom, lookupTrustedKey: () => undefined },
  });
  const sB = new PeerSession('A', {
    clock,
    handshake: { identity: idB, capabilities: capabilities('Maria', idB.deviceId), random: systemRandom, lookupTrustedKey: () => undefined },
  });
  tB.events.on('incomingLink', ({ link }: { link: Link }) => sB.startAsResponder(link));
  const pending = tA.connect('B');
  await clock.advanceAsync(400);
  await sA.startAsInitiator(await pending);
  await clock.advanceAsync(4000);
  if (sA.awaitingUserConfirmation) {
    sA.confirmPairing(true);
    sB.confirmPairing(true);
    await clock.advanceAsync(600);
  }
  A.db.users.adoptIdentity(idA.peerId, idA.signing.publicKey, idA.deviceId, 0);
  B.db.users.adoptIdentity(idB.peerId, idB.signing.publicKey, idB.deviceId, 0);
  const hA = { key: idB.peerId, peerId: idB.peerId, session: sA, aliases: new Set([idB.peerId]) };
  const hB = { key: idA.peerId, peerId: idA.peerId, session: sB, aliases: new Set([idA.peerId]) };
  (A as unknown as { peers: Map<string, unknown> }).peers.set(hA.key, hA);
  (B as unknown as { peers: Map<string, unknown> }).peers.set(hB.key, hB);
  // ClientProvider builds the centres at startup.
  inviteCentreFor(A);
  inviteCentreFor(B);
  return { clock, network, A, B, sA, sB, hA, hB, idA: idA.peerId, idB: idB.peerId };
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { __Ctx: ClientCtx } = require('../../src/client/ClientProvider');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { __StateCtx: StateCtx } = require('../../src/state/index');

export async function mountRoom(client: AirLinkClient, params: GameRoomParams) {
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(
      ClientCtx.Provider,
      { value: client },
      React.createElement(StateCtx.Provider, { value: { profile: client.profile, peers: [] } }, children),
    );
  return await renderHook((p: GameRoomParams) => useGameRoom(p), { wrapper, initialProps: params });
}

/** Advance both the room's (jest fake) timers and the radio's virtual clock. */
export async function tick(clock: VirtualClock, ms: number, step = 50): Promise<void> {
  for (let left = ms; left > 0; left -= step) {
    const s = Math.min(step, left);
    await act(async () => {
      jest.advanceTimersByTime(s);
      await clock.advanceAsync(s);
    });
  }
}

export type View = { current: GameRoomView };

import { inviteCentreFor } from '../../src/screens/play/inviteCentre';

/** Host A invites, B accepts through the centre, both rooms mounted and PLAYING. */
export async function startGame(p: Awaited<ReturnType<typeof twoPhones>>, gameId = 'tic-tac-toe', sessionId = 'g1') {
  const host = await mountRoom(p.A, { peerKey: p.idB, gameId, gameSessionId: sessionId, isHost: true });
  await tick(p.clock, 2000);
  const centreB = inviteCentreFor(p.B);
  const rec = centreB.list().find((r) => r.sessionId === sessionId);
  if (!rec) throw new Error('invite not received');
  centreB.accept(rec.inviteId);
  const guest = await mountRoom(p.B, { peerKey: rec.peerKey, gameId, gameSessionId: sessionId, isHost: rec.isHost });
  await tick(p.clock, 2000);
  return { host, guest };
}

export function fakeTimers() {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
}
