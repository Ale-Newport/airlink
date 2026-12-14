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
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const navigate = jest.fn();
  return { ...actual, useNavigation: () => ({ navigate }), __navigate: navigate };
});

import React from 'react';
import { render } from '@testing-library/react-native';
import { strings } from '@airlink/config';
import { twoPhones, tick, fakeTimers } from '../support/gameRoomHarness';
import { MessageType, encodeInvite } from '../../src/screens/play/gameProtocol';
import { GameInviteHost } from '../../src/screens/play/GameInviteHost';
import { ThemeProvider } from '../../src/ui/index';

jest.setTimeout(60000);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { __Ctx: ClientCtx } = require('../../src/client/ClientProvider');

async function sheetOnB() {
  const p = await twoPhones();
  fakeTimers();
  const ui = await render(
    <ThemeProvider>
      <ClientCtx.Provider value={p.B}>
        <GameInviteHost />
      </ClientCtx.Provider>
    </ThemeProvider>,
  );
  // Exactly what a host room sends.
  p.sA.sendReliable(MessageType.GAME_INVITE, encodeInvite({ inviteId: 'i1', sessionId: 'gs', gameId: 'tic-tac-toe', version: 1, seed: 7, players: [p.idA, p.idB], expiresAt: Date.now() + 45000 }));
  await tick(p.clock, 2000);
  expect(ui.queryByText(strings.play.accept)).not.toBeNull();
  return { p, ui };
}

test('the invite sheet is withdrawn when the host cancels', async () => {
  const { p, ui } = await sheetOnB();
  p.sA.sendReliable(MessageType.GAME_LEAVE, { s: 'gs' });
  await tick(p.clock, 2000);
  expect(ui.queryByText(strings.play.accept)).toBeNull();
});

test('the invite sheet goes when the invitation expires', async () => {
  const { p, ui } = await sheetOnB();
  await tick(p.clock, 44000, 1000);
  expect(ui.queryByText(strings.play.accept)).toBeNull();
});

test('the invite sheet stays out of the way of a room already open with that friend for that game', async () => {
  const p = await twoPhones();
  fakeTimers();
  const { openRoomsFor } = require('../../src/screens/play/openRooms');
  const close = openRoomsFor(p.B).open({ sessionId: 'open-game', gameId: 'tic-tac-toe', peerKey: p.idA, peerId: p.idA });
  const ui = await render(
    <ThemeProvider>
      <ClientCtx.Provider value={p.B}>
        <GameInviteHost />
      </ClientCtx.Provider>
    </ThemeProvider>,
  );
  p.sA.sendReliable(MessageType.GAME_INVITE, encodeInvite({ inviteId: 'i2', sessionId: 'rematch', gameId: 'tic-tac-toe', version: 1, seed: 7, players: [p.idA, p.idB], expiresAt: Date.now() + 45000 }));
  await tick(p.clock, 2000);
  // The room asks this one itself, in its own banner.
  expect(ui.queryByText(strings.play.accept)).toBeNull();
  close();
  await tick(p.clock, 100);
  // Leave the room without answering and the question is still there to answer.
  expect(ui.queryByText(strings.play.accept)).not.toBeNull();
});

test('a friend resuming a saved game is asked to pick it back up, not silently ignored', async () => {
  const p = await twoPhones();
  fakeTimers();
  const ui = await render(
    <ThemeProvider>
      <ClientCtx.Provider value={p.B}>
        <GameInviteHost />
      </ClientCtx.Provider>
    </ThemeProvider>,
  );
  const invite = (inviteId: string) =>
    encodeInvite({ inviteId, sessionId: 'saved', gameId: 'tic-tac-toe', version: 1, seed: 7, players: [p.idA, p.idB], expiresAt: Date.now() + 45000 });
  // Played, then both apps closed mid-game: the row here is 'active', no room is open.
  p.sA.sendReliable(MessageType.GAME_INVITE, invite('first'));
  await tick(p.clock, 2000);
  const { inviteCentreFor } = require('../../src/screens/play/inviteCentre');
  inviteCentreFor(p.B).accept('first');
  p.B.db.games.setState('saved', 'active', Date.now());
  await tick(p.clock, 100);
  expect(ui.queryByText(strings.play.accept)).toBeNull();

  // The other phone taps Resume.
  p.sA.sendReliable(MessageType.GAME_INVITE, invite('resume'));
  await tick(p.clock, 2000);
  expect(ui.queryByText(strings.play.accept)).not.toBeNull();
  expect(ui.queryByText(/wants to finish your game/)).not.toBeNull();
});
