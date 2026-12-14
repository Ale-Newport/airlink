/**
 * The Draw & Guess board: long strokes, the round clock, the word after a
 * round, and the end of the game.
 */
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { ThemeProvider } from '../src/ui/index.js';
import { DrawAndGuessBoard, ROUND_SECONDS } from '../src/screens/play/games/DrawAndGuessBoard.js';
import { playText } from '../src/screens/play/strings.js';
import {
  MAX_POINTS_PER_STROKE,
  WORDS,
  drawAndGuess,
  type DrawAndGuessState,
} from '../../../packages/games/src/games/drawAndGuess.js';

const players = ['me', 'them'] as const;

function fresh(): DrawAndGuessState {
  return drawAndGuess.createInitialState({ players: [...players], seed: 7, options: {} });
}

async function renderBoard(state: DrawAndGuessState, local: 'me' | 'them' = 'me', live = true) {
  const dispatch = jest.fn((_type: string, _payload: unknown) => true);
  const view = await render(
    <ThemeProvider>
      <DrawAndGuessBoard
        state={state}
        dispatch={dispatch}
        local={local}
        players={players}
        isHost
        nameFor={(p) => (p === 'me' ? 'You' : 'Maria')}
        turn={null}
        lastAction={null}
        live={live}
        disabledReason={live ? null : 'Game over'}
        frames={null}
        elapsedMs={0}
        sessionKey="draw-test"
        width={343}
        height={560}
      />
    </ThemeProvider>,
  );
  return { view, dispatch };
}

function touch(x: number, y: number) {
  return { nativeEvent: { locationX: x, locationY: y } };
}

afterEach(() => {
  jest.useRealTimers();
});

test('a stroke longer than the protocol allows is sent in pieces that join up', async () => {
  // Round 0: "me" draws.
  const { view, dispatch } = await renderBoard(fresh());
  const canvas = view.getByLabelText(playText.drawAndGuess.canvas);

  await fireEvent(canvas, 'responderGrant', touch(0, 0));
  // Each move is far enough from the last to be kept as a point.
  const total = MAX_POINTS_PER_STROKE + 50;
  for (let i = 1; i < total; i++) {
    await fireEvent(canvas, 'responderMove', touch((i % 2) * 100 + 5, (i % 40) * 5 + 5));
  }
  // The first piece went out while the finger was still down...
  const midStroke = dispatch.mock.calls.filter(([type]) => type === 'stroke');
  expect(midStroke).toHaveLength(1);
  const first = (midStroke[0]?.[1] as { points: number[] }).points;
  expect(first).toHaveLength(MAX_POINTS_PER_STROKE * 2);

  await fireEvent(canvas, 'responderRelease', touch(0, 0));
  const strokes = dispatch.mock.calls.filter(([type]) => type === 'stroke');
  expect(strokes).toHaveLength(2);
  const second = (strokes[1]?.[1] as { points: number[] }).points;
  // ...and the second starts exactly where the first ended, so the line is whole.
  expect(second.slice(0, 2)).toEqual(first.slice(-2));
  // Every point drawn was sent: the 200 in the first piece and the rest after
  // its shared starting point.
  expect(first.length / 2 + second.length / 2 - 1).toBe(total);
});

test('the drawer sees the clock and their phone ends the round when it runs out', async () => {
  jest.useFakeTimers();
  const { view, dispatch } = await renderBoard(fresh(), 'me');
  expect(view.getByText(`${playText.drawAndGuess.round(1, 2)} · ${playText.drawAndGuess.clock(ROUND_SECONDS)}`)).toBeTruthy();

  await act(async () => {
    jest.advanceTimersByTime((ROUND_SECONDS - 1) * 1000);
  });
  expect(dispatch).not.toHaveBeenCalledWith('endRound', null);
  await act(async () => {
    jest.advanceTimersByTime(2000);
  });
  expect(dispatch).toHaveBeenCalledWith('endRound', null);
  expect(dispatch.mock.calls.filter(([type]) => type === 'endRound')).toHaveLength(1);
});

test('a guesser sees the same clock but never ends the round', async () => {
  jest.useFakeTimers();
  const { view, dispatch } = await renderBoard(fresh(), 'them');
  expect(view.getByText(`${playText.drawAndGuess.round(1, 2)} · ${playText.drawAndGuess.clock(ROUND_SECONDS)}`)).toBeTruthy();
  await act(async () => {
    jest.advanceTimersByTime((ROUND_SECONDS + 5) * 1000);
  });
  expect(dispatch).not.toHaveBeenCalledWith('endRound', null);
  expect(view.getByText(`${playText.drawAndGuess.round(1, 2)} · ${playText.drawAndGuess.timeUp}`)).toBeTruthy();
});

test('after a round both players are told what the word was', async () => {
  const state = fresh();
  const word = WORDS[state.words[0] as number]?.word as string;
  const next = drawAndGuess.applyAction(
    state,
    { type: 'endRound', player: 'me', seq: 0, payload: null },
    { players: [...players] } as never,
  );
  for (const local of ['me', 'them'] as const) {
    const { view } = await renderBoard(next, local);
    expect(view.getByText(playText.drawAndGuess.itWas(word))).toBeTruthy();
  }
});

test('the finished game shows who won, not an empty "is drawing"', async () => {
  const state: DrawAndGuessState = { ...fresh(), round: 2, scores: [4, 1] };
  const { view } = await renderBoard(state, 'them', false);
  expect(view.queryByText(playText.drawAndGuess.theyDraw(''))).toBeNull();
  expect(view.getByText(playText.drawAndGuess.theyWon('You'))).toBeTruthy();
  const lastWord = WORDS[state.words[1] as number]?.word as string;
  expect(view.getByText(playText.drawAndGuess.itWas(lastWord))).toBeTruthy();
  // Nothing left to draw on or type into.
  expect(view.queryByLabelText(playText.drawAndGuess.canvas)).toBeNull();
  expect(view.queryByLabelText(playText.drawAndGuess.guessPlaceholder)).toBeNull();
});

test('the guess feed shows only as many guesses as fit', async () => {
  let state = fresh();
  for (let i = 0; i < 30; i++) {
    state = drawAndGuess.applyAction(
      state,
      { type: 'guess', player: 'them', seq: i, payload: { text: `nope${i}` } },
      { players: [...players] } as never,
    );
  }
  const { view } = await renderBoard(state, 'them');
  // The newest is shown; the oldest has scrolled off rather than off-screen.
  expect(view.getByText('You: nope29')).toBeTruthy();
  expect(view.queryByText('You: nope0')).toBeNull();
  expect(view.queryAllByText(/^You: nope/).length).toBeLessThanOrEqual(6);
});
