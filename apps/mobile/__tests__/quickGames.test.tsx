/**
 * The touch-and-clock parts of the quick and realtime boards: what is timed,
 * what is counted, and what is sent when the link blinks.
 */
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { createContext } from '@airlink/games';
import { ThemeProvider } from '../src/ui/index.js';
import { ReactionBoard } from '../src/screens/play/games/ReactionBoard.js';
import { TapRaceBoard } from '../src/screens/play/games/TapRaceBoard.js';
import { PongTable } from '../src/screens/play/games/PongTable.js';
import { playText } from '../src/screens/play/strings.js';
import type { FrameFeed, GameRendererProps } from '../src/screens/play/contract.js';
import { reaction, type ReactionState } from '../../../packages/games/src/games/reaction.js';
import { tapRace, type TapRaceState } from '../../../packages/games/src/games/tapRace.js';
import { pong, type PongState } from '../../../packages/games/src/games/pong.js';

jest.mock('@shopify/react-native-skia', () => {
  const React = require('react');
  const passthrough = (name: string) => {
    const Component = ({ children }: { children?: unknown }) => React.createElement(name, null, children);
    Component.displayName = name;
    return Component;
  };
  return {
    Canvas: passthrough('Canvas'),
    Circle: passthrough('Circle'),
    Rect: passthrough('Rect'),
    RoundedRect: passthrough('RoundedRect'),
    Line: passthrough('Line'),
    select: () => 0,
    vec: (x: number, y: number) => ({ x, y }),
  };
});

const players = ['me', 'them'] as const;

function props<T>(state: T, dispatch: jest.Mock, extra: Partial<GameRendererProps<T>> = {}): GameRendererProps<T> {
  return {
    state,
    dispatch,
    local: 'me',
    players,
    isHost: true,
    nameFor: (p) => (p === 'me' ? 'You' : 'Maria'),
    turn: null,
    lastAction: null,
    live: true,
    disabledReason: null,
    frames: null,
    elapsedMs: 0,
    width: 343,
    height: 480,
    sessionKey: 'quick-games-test',
    ...extra,
  };
}

/** The clock ReactionBoard reads; the test moves it by hand. */
let now = 0;

beforeEach(() => {
  jest.useFakeTimers();
  now = 10_000;
  Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true, writable: true });
});

afterEach(() => {
  jest.useRealTimers();
});

function armedReaction(): ReactionState {
  const setup = { players: [...players], seed: 5, options: {} };
  const ctx = createContext(setup.players, setup.seed);
  let s = reaction.createInitialState(setup);
  s = reaction.applyAction(s, { type: 'ready', player: 'me', seq: 0, payload: null }, ctx);
  s = reaction.applyAction(s, { type: 'ready', player: 'them', seq: 0, payload: null }, ctx);
  expect(s.greenAtMs).toBeGreaterThan(0);
  return s;
}

describe('Reaction', () => {
  test('a touch after the green was due but before it was SHOWN is a false start', async () => {
    const state = armedReaction();
    const dispatch = jest.fn(() => true);
    const view = await render(
      <ThemeProvider>
        <ReactionBoard {...props(state, dispatch)} />
      </ThemeProvider>,
    );
    // The timer has not fired - a busy thread - but the stopwatch says the
    // green is 200 ms overdue. The screen is still red.
    now += state.greenAtMs + 200;
    await fireEvent(view.getByLabelText(playText.reaction.tapTarget), 'pressIn', { nativeEvent: { timestamp: now } });
    const [type, payload] = dispatch.mock.calls[0] as unknown as [string, { atMs: number }];
    expect(type).toBe('tap');
    expect(payload.atMs).toBeLessThan(state.greenAtMs);
  });

  test('is timed on contact, from the moment the green was on screen, less the touch delay', async () => {
    const state = armedReaction();
    const dispatch = jest.fn(() => true);
    const view = await render(
      <ThemeProvider>
        <ReactionBoard {...props(state, dispatch)} />
      </ThemeProvider>,
    );
    // The timer fires 300 ms late; the green goes up then.
    now += state.greenAtMs + 300;
    await act(async () => {
      jest.advanceTimersByTime(state.greenAtMs);
    });
    // The finger lands 250 ms after the green appeared; the handler runs 30 ms
    // after that, and the touch's own timestamp says so.
    now += 250;
    const touchedAt = now;
    now += 30;
    await fireEvent(view.getByLabelText(playText.reaction.tapTarget), 'pressIn', { nativeEvent: { timestamp: touchedAt } });
    expect(dispatch).toHaveBeenCalledWith('tap', { atMs: state.greenAtMs + 250 });
  });

  test('the winner of a walkover is not shown as a false start', async () => {
    const armed = armedReaction();
    const ctx = createContext([...players], 5);
    // Maria jumps the gun; the round ends there and I take it without tapping.
    const state = reaction.applyAction(armed, { type: 'tap', player: 'them', seq: 1, payload: { atMs: 10 } }, ctx);
    const view = await render(
      <ThemeProvider>
        <ReactionBoard {...props(state, jest.fn(() => true))} />
      </ThemeProvider>,
    );
    expect(view.getByText(`Maria ${playText.reaction.falseStart}`)).toBeTruthy();
    expect(view.queryByText(`You ${playText.reaction.falseStart}`)).toBeNull();
    expect(view.getByText(`You ${playText.reaction.noTime}`)).toBeTruthy();
  });

  test('the target does not move or resize when the Ready button goes', async () => {
    const setup = { players: [...players], seed: 5, options: {} };
    const arming = reaction.createInitialState(setup);
    const live = armedReaction();
    const panelHeight = async (state: ReactionState) => {
      const view = await render(
        <ThemeProvider>
          <ReactionBoard {...props(state, jest.fn(() => true), { height: 400 })} />
        </ThemeProvider>,
      );
      const height = (StyleSheet.flatten(view.getByTestId('reaction-panel').props.style) as { height?: number }).height;
      // The Ready button's slot is kept, invisibly, once the round is live.
      const slots = view.getAllByText('Ready', { includeHiddenElements: true }).length;
      return { height, slots };
    };
    const before = await panelHeight(arming);
    const after = await panelHeight(live);
    expect(after.height).toBe(before.height);
    expect(before.slots).toBe(1);
    expect(after.slots).toBe(1);
  });
});

describe('Tap Race', () => {
  test('a tap after the twenty seconds is not counted, even before the interval notices', async () => {
    const state: TapRaceState = tapRace.createInitialState({ players: [...players], seed: 1, options: {} });
    const dispatch = jest.fn(() => true);
    const view = await render(
      <ThemeProvider>
        <TapRaceBoard {...props(state, dispatch)} />
      </ThemeProvider>,
    );
    const pad = () => view.getByLabelText(new RegExp(`^${playText.tapRace.tapArea}`));
    await fireEvent(pad(), 'responderStart');
    jest.setSystemTime(Date.now() + 19_000);
    for (let i = 0; i < 3; i++) await fireEvent(pad(), 'responderStart');
    // Past the end, with the 100 ms interval yet to run: closes the window.
    jest.setSystemTime(Date.now() + 1_050);
    await fireEvent(pad(), 'responderStart');
    await fireEvent(pad(), 'responderStart');
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith('report', { round: 0, count: 4 });
  });
});

describe('Pong', () => {
  function feed(initial: PongState): FrameFeed<PongState> & { emit(state: PongState): void } {
    let current = initial;
    const listeners = new Set<(state: PongState, deltaMs: number) => void>();
    return {
      current: () => current,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      emit(state) {
        current = state;
        for (const listener of listeners) listener(state, 16);
      },
    };
  }

  test('a thumb lifted while the link is down still stops the paddle, and the host hears it once the link is back', async () => {
    const base = pong.createInitialState({ players: [...players], seed: 2, options: {} });
    const frames = feed(base);
    const dispatch = jest.fn(() => true);
    const ui = (live: boolean) => (
      <ThemeProvider>
        <PongTable
          {...props(base, dispatch, {
            isHost: false,
            live,
            disabledReason: live ? null : 'Waiting for the link',
            frames: frames as FrameFeed<unknown> as FrameFeed<PongState>,
          })}
        />
      </ThemeProvider>
    );
    const view = await render(ui(true));
    await fireEvent(view.getByLabelText(playText.pong.up), 'pressIn');
    expect(dispatch).toHaveBeenLastCalledWith('input', { dir: -1 });

    // The link drops under the thumb. The stop goes out - applied here at once,
    // and on its way to the host the moment there is a way.
    await view.rerender(ui(false));
    expect(dispatch).toHaveBeenLastCalledWith('input', { dir: 0 });
    dispatch.mockClear();

    // Back again, and the host's board still has the paddle running up: the
    // stop it never received goes out again on the first frame.
    await view.rerender(ui(true));
    const stale: PongState = { ...base, paddles: [{ ...base.paddles[0], dir: -1 }, base.paddles[1]] };
    await act(async () => frames.emit(stale));
    expect(dispatch).toHaveBeenCalledWith('input', { dir: 0 });

    // Once the host's board agrees, nothing more is sent.
    dispatch.mockClear();
    await act(async () => frames.emit(base));
    jest.setSystemTime(Date.now() + 2_000);
    await act(async () => frames.emit(base));
    expect(dispatch).not.toHaveBeenCalled();
  });

  test('an input the host has not shown for half a second is sent again, and not sooner', async () => {
    const base = pong.createInitialState({ players: [...players], seed: 2, options: {} });
    const frames = feed(base);
    const dispatch = jest.fn(() => true);
    const view = await render(
      <ThemeProvider>
        <PongTable {...props(base, dispatch, { isHost: false, frames: frames as FrameFeed<unknown> as FrameFeed<PongState> })} />
      </ThemeProvider>,
    );
    await act(async () => frames.emit(base)); // the board's first frame: in step
    await fireEvent(view.getByLabelText(playText.pong.up), 'pressIn');
    dispatch.mockClear();
    await act(async () => frames.emit(base)); // on its way: the host still shows 0
    jest.setSystemTime(Date.now() + 300);
    await act(async () => frames.emit(base));
    expect(dispatch).not.toHaveBeenCalled();
    jest.setSystemTime(Date.now() + 300);
    await act(async () => frames.emit(base));
    expect(dispatch).toHaveBeenCalledWith('input', { dir: -1 });
  });

  test('rolling from Up onto Down and letting go of Up keeps the paddle going down', async () => {
    const base = pong.createInitialState({ players: [...players], seed: 2, options: {} });
    const dispatch = jest.fn(() => true);
    const view = await render(
      <ThemeProvider>
        <PongTable {...props(base, dispatch)} />
      </ThemeProvider>,
    );
    await fireEvent(view.getByLabelText(playText.pong.up), 'pressIn');
    await fireEvent(view.getByLabelText(playText.pong.down), 'pressIn');
    await fireEvent(view.getByLabelText(playText.pong.up), 'pressOut');
    expect(dispatch.mock.calls.map((call) => (call as unknown[])[1])).toEqual([{ dir: -1 }, { dir: 1 }]);
    await fireEvent(view.getByLabelText(playText.pong.down), 'pressOut');
    expect(dispatch).toHaveBeenLastCalledWith('input', { dir: 0 });
  });
});

describe('the tables fit the box they are given', () => {
  // 375 x 667 (iPhone SE): about 540 points for a board while playing, and
  // about 270 once the result card has taken its share.
  const sizeOf = (element: { props: { style?: unknown } }): { width: number; height: number } => {
    const style = Object.assign({}, ...[element.props.style].flat(3).filter(Boolean)) as { width: number; height: number };
    return { width: style.width, height: style.height };
  };

  test('Air Hockey is sized from the height as well as the width', async () => {
    const { AirHockeyTable } = require('../src/screens/play/games/AirHockeyTable.js');
    const { airHockey } = require('../../../packages/games/src/games/airHockey.js');
    const state = airHockey.createInitialState({ players: [...players], seed: 1, options: {} });
    for (const [height, room] of [
      [540, 110],
      [270, 110],
    ] as const) {
      const view = await render(
        <ThemeProvider>
          <AirHockeyTable {...props(state, jest.fn(), { height })} />
        </ThemeProvider>,
      );
      const table = sizeOf(view.getByLabelText(playText.airHockey.table));
      expect(table.height).toBeLessThanOrEqual(height - room);
      expect(table.width).toBeLessThanOrEqual(343);
      await view.unmount();
    }
  });

  test('Darts leaves room for its chrome under the board', async () => {
    const { DartsBoard } = require('../src/screens/play/games/DartsBoard.js');
    const { darts } = require('../../../packages/games/src/games/darts.js');
    const state = darts.createInitialState({ players: [...players], seed: 1, options: {} });
    for (const height of [540, 270]) {
      const view = await render(
        <ThemeProvider>
          <DartsBoard {...props(state, jest.fn(), { height, turn: 'me' })} />
        </ThemeProvider>,
      );
      const board = sizeOf(view.getByLabelText(playText.darts.throwLabel));
      expect(board.height).toBeLessThanOrEqual(height - 160);
      await view.unmount();
    }
  });

  test('Pong fits under a result card once the match is decided, and drops its buttons', async () => {
    const base = pong.createInitialState({ players: [...players], seed: 2, options: {} });
    const decided: PongState = { ...base, score: [7, 3] };
    const view = await render(
      <ThemeProvider>
        <PongTable {...props(decided, jest.fn(), { height: 270, live: false, disabledReason: 'Game over' })} />
      </ThemeProvider>,
    );
    expect(sizeOf(view.getByLabelText(playText.pong.table)).height).toBeLessThanOrEqual(160);
    expect(view.queryByLabelText(playText.pong.up)).toBeNull();
    await view.unmount();

    const playing = await render(
      <ThemeProvider>
        <PongTable {...props(base, jest.fn(), { height: 540 })} />
      </ThemeProvider>,
    );
    expect(sizeOf(playing.getByLabelText(playText.pong.table)).height).toBeLessThanOrEqual(540 - 250);
  });
});
