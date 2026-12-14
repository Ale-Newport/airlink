/**
 * The Fleet Hunt board: placement, firing on a small phone, and the end.
 *
 * The fleet secret normally lives in the settings table; here it is handed in
 * directly, because what is under test is the screen, not the storage.
 */
import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { ThemeProvider } from '../src/ui/index.js';
import { BattleshipBoard } from '../src/screens/play/games/BattleshipBoard.js';
import { playText } from '../src/screens/play/strings.js';
import {
  BattleshipPhase,
  battleship,
  resolveReport,
  type BattleshipState,
  type Ship,
  type Shot,
} from '../../../packages/games/src/games/battleship.js';

/** Five ships in five columns, carrier first, all vertical from the top row. */
const SHIPS: Ship[] = [
  { row: 0, col: 0, vertical: true, length: 5 },
  { row: 0, col: 2, vertical: true, length: 4 },
  { row: 0, col: 4, vertical: true, length: 3 },
  { row: 0, col: 6, vertical: true, length: 3 },
  { row: 0, col: 8, vertical: true, length: 2 },
];
const SALT = [1, 2, 3, 4, 5, 6, 7, 8];

jest.mock('../src/screens/play/games/battleshipFleet.js', () => {
  const actual = jest.requireActual('../src/screens/play/games/battleshipFleet.js');
  return {
    ...actual,
    useFleetSecret: () => ({ secret: { ships: SHIPS, salt: SALT }, loading: false, save: () => {} }),
  };
});

const players = ['me', 'them'] as const;

async function renderBoard(state: BattleshipState, options: { width?: number; height?: number; turn?: string | null } = {}) {
  const dispatch = jest.fn(() => true);
  const view = await render(
    <ThemeProvider>
      <BattleshipBoard
        state={state}
        dispatch={dispatch}
        local="me"
        players={players}
        isHost
        nameFor={(p) => (p === 'me' ? 'You' : 'Maria')}
        turn={options.turn ?? null}
        lastAction={null}
        live={state.phase !== BattleshipPhase.FINISHED}
        disabledReason={state.phase === BattleshipPhase.FINISHED ? 'Game over' : null}
        frames={null}
        elapsedMs={0}
        sessionKey="battleship-test"
        width={options.width ?? 343}
        height={options.height ?? 560}
      />
    </ThemeProvider>,
  );
  return { view, dispatch };
}

function fresh(): BattleshipState {
  return battleship.createInitialState({ players: [...players], seed: 1, options: {} });
}

/** Every square of a fleet fired at in order, answered honestly. */
function sinkAll(ships: readonly Ship[]): Shot[] {
  const shots: Shot[] = [];
  for (const ship of ships) {
    for (let i = 0; i < ship.length; i++) {
      const cell = (ship.row + (ship.vertical ? i : 0)) * 10 + ship.col + (ship.vertical ? 0 : i);
      shots.push(resolveReport(ships, shots, cell));
    }
  }
  return shots;
}

test('the finished view shows the result and scores the ships each player sank', async () => {
  // "me" (seat 0) sank all five of "them"; "them" sank nothing.
  const state: BattleshipState = {
    ...fresh(),
    phase: BattleshipPhase.FINISHED,
    shots: [[], sinkAll(SHIPS)],
    reveals: [
      { ships: SHIPS, salt: SALT },
      { ships: SHIPS, salt: SALT },
    ],
    ending: 1,
    winner: 0,
  };
  const { view } = await renderBoard(state);

  expect(view.queryByText(playText.battleship.auditing)).toBeNull();
  expect(view.getByText('You sank their whole fleet')).toBeTruthy();
  // The score is ships SUNK: five for me, none for them. It used to be the
  // other way round, counting the ships each player had lost.
  expect(view.getByLabelText(`${playText.room.you}, ${playText.room.score} 5`)).toBeTruthy();
  expect(view.getByLabelText(`Maria, ${playText.room.score} 0`)).toBeTruthy();
  // Their revealed fleet is drawn, with the shots on it.
  expect(view.getByLabelText('A1, Carrier, Hit')).toBeTruthy();
});

test('the finished view needs no fleet from this phone', async () => {
  const state: BattleshipState = { ...fresh(), phase: BattleshipPhase.FINISHED, ending: 4, winner: -1 };
  const { view } = await renderBoard(state);
  expect(view.queryByText(playText.battleship.lostFleetTitle)).toBeNull();
  expect(view.getByText('No fleet was sunk.')).toBeTruthy();
});

test('tapping another ship during placement selects it instead of buzzing', async () => {
  const { view } = await renderBoard(fresh());
  // The carrier starts selected; the cruiser (column 5, "A5") does not.
  expect(view.getByLabelText('A5, Cruiser').props.accessibilityState).toMatchObject({ selected: false });
  await fireEvent.press(view.getByLabelText('A5, Cruiser'));
  expect(view.getByLabelText('A5, Cruiser').props.accessibilityState).toMatchObject({ selected: true });
  expect(view.getByLabelText('A1, Carrier').props.accessibilityState).toMatchObject({ selected: false });

  // Then tapping open water moves the cruiser there, not the carrier.
  await fireEvent.press(view.getByLabelText('H10'));
  expect(view.queryByLabelText('A5, Cruiser')).toBeNull();
  expect(view.getByLabelText('H10, Cruiser')).toBeTruthy();
  expect(view.getByLabelText('A1, Carrier')).toBeTruthy();
});

test('both firing grids fit the height of a small phone, and no square reaches into another', async () => {
  const state: BattleshipState = { ...fresh(), phase: BattleshipPhase.FIRING, commitments: [[0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0]] };
  const height = 560; // what the room leaves for the board on a 375x667 phone
  const { view } = await renderBoard(state, { height, turn: 'me' });

  const theirs = StyleSheet.flatten(view.getByLabelText(playText.battleship.theirWaters).props.style);
  const mine = StyleSheet.flatten(view.getByLabelText(playText.battleship.yourWaters).props.style);
  // Two grids plus their labels, the bar and the hint: about 160 points.
  expect(theirs.height + mine.height + 160).toBeLessThanOrEqual(height);
  expect(theirs.width).toBe(mine.width);

  const square = view.getByLabelText('Fire at A1');
  expect(square.props.hitSlop).toBeUndefined();
});

test('a tap on their waters fires at exactly that square', async () => {
  const state: BattleshipState = { ...fresh(), phase: BattleshipPhase.FIRING, commitments: [[0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0]] };
  const { view, dispatch } = await renderBoard(state, { turn: 'me' });
  await fireEvent.press(view.getByLabelText('Fire at B4'));
  expect(dispatch).toHaveBeenCalledWith('fire', { cell: 13 });
});

test('a sunk ship is drawn whole on their waters, not as one dark square among red ones', async () => {
  const firing: BattleshipState = { ...fresh(), phase: BattleshipPhase.FIRING, commitments: [[0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0]] };
  // Their destroyer on A1-A2, sunk from A2; a lone hit on F1 is still afloat.
  const theirShots: Shot[] = [
    { cell: 50, hit: true, sunk: null },
    { cell: 0, hit: true, sunk: null },
    { cell: 1, hit: true, sunk: 4 },
  ];
  const state: BattleshipState = { ...firing, shots: [[], theirShots] };
  const { view } = await renderBoard(state, { turn: 'me' });
  const fill = (label: string) => {
    const square = view.getByLabelText(label).children[0];
    return typeof square === 'string' ? undefined : StyleSheet.flatten(square?.props.style).backgroundColor;
  };
  const { hit, sunk, ships } = playText.battleship;
  expect(fill(`A1, ${hit}`)).toBe(fill(`A2, ${sunk(ships[4] ?? '')}`));
  expect(fill(`A1, ${hit}`)).toBeDefined();
  expect(fill(`A1, ${hit}`)).not.toBe(fill(`F1, ${hit}`));
});
