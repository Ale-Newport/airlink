/**
 * The Code Breaker board renders, and composing a guess sends one.
 *
 * Written when its static styles moved into a StyleSheet (issue #2), so that
 * kind of refactor is exercised by a real render, not just by the linter.
 */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { ThemeProvider } from '../src/ui/index.js';
import { CodeBreakerBoard } from '../src/screens/play/games/CodeBreakerBoard.js';
import { playText } from '../src/screens/play/strings.js';
import { codeBreaker } from '../../../packages/games/src/games/codeBreaker.js';

const players = ['me', 'them'] as const;

async function renderBoard(
  dispatch: jest.Mock,
  live = true,
  state = codeBreaker.createInitialState({ players: [...players], seed: 7, options: {} }),
  turn: string | null = 'me',
) {
  return render(
    <ThemeProvider>
      <CodeBreakerBoard
        state={state}
        dispatch={dispatch}
        local="me"
        players={players}
        isHost
        nameFor={(p) => (p === 'me' ? 'You' : 'Maria')}
        turn={turn}
        lastAction={null}
        live={live}
        disabledReason={live ? null : 'Waiting for the link'}
        frames={null}
        elapsedMs={0}
        sessionKey="code-breaker-test"
        width={380}
        height={700}
      />
    </ThemeProvider>,
  );
}

test('four taps fill the draft and Guess sends exactly those pegs', async () => {
  const dispatch = jest.fn(() => true);
  const view = await renderBoard(dispatch);

  for (const letter of ['A', 'C', 'C', 'F']) {
    await fireEvent.press(view.getByLabelText(playText.codeBreaker.colour(letter)));
  }
  expect(view.getByLabelText(playText.codeBreaker.slot(1, 'A'))).toBeTruthy();
  expect(view.getByLabelText(playText.codeBreaker.slot(4, 'F'))).toBeTruthy();

  await fireEvent.press(view.getByText(playText.codeBreaker.submit));
  expect(dispatch).toHaveBeenCalledWith('guess', { guess: [0, 2, 2, 5] });
});

test('a full draft disables the palette rather than overwriting a peg', async () => {
  const dispatch = jest.fn(() => true);
  const view = await renderBoard(dispatch);
  for (const letter of ['B', 'B', 'B', 'B']) await fireEvent.press(view.getByLabelText(playText.codeBreaker.colour(letter)));
  await fireEvent.press(view.getByLabelText(playText.codeBreaker.colour('E')));
  expect(view.getByLabelText(playText.codeBreaker.slot(4, 'B'))).toBeTruthy();
});

/** A game one round in: each player has made one guess, neither has broken it. */
function oneRoundIn() {
  const start = codeBreaker.createInitialState({ players: [...players], seed: 7, options: {} });
  const wrong = start.secret.map((peg) => (peg + 1) % 6);
  const ctx = { tickMs: 0, elapsedMs: 0, random: { next: () => 0, nextInt: () => 0, shuffle: <T,>(x: readonly T[]) => [...x] } } as never;
  const afterMe = codeBreaker.applyAction(start, { type: 'guess', player: 'me', seq: 0, payload: { guess: wrong } }, ctx);
  const theirs = [...start.secret.slice(0, 2), ...wrong.slice(2)];
  const state = codeBreaker.applyAction(afterMe, { type: 'guess', player: 'them', seq: 0, payload: { guess: theirs } }, ctx);
  return { state, theirs };
}

test("the opponent's pegs are hidden while the game is on, and shown once it is over", async () => {
  // Their pegs used to be drawn in full, so player one's breaking guess sat in
  // player two's column ready to be copied for a guaranteed draw.
  const { state, theirs } = oneRoundIn();
  const attempt = state.boards[1]?.[0];
  const letters = theirs.map((peg) => playText.codeBreaker.peg[peg] ?? '');
  const spelled = playText.codeBreaker.attempt('Maria', 1, playText.codeBreaker.pegList(letters), attempt?.exact ?? 0, attempt?.colour ?? 0);

  const playing = await renderBoard(jest.fn(() => true), true, state, 'me');
  expect(playing.queryByLabelText(spelled)).toBeNull();
  // How close they came is still there: that is the race.
  expect(playing.getByLabelText(new RegExp(`^Maria, guess 1: .*${attempt?.exact ?? 0} in the right place`))).toBeTruthy();
  await playing.unmount();

  const over = await renderBoard(jest.fn(() => true), false, state, null);
  expect(over.getByLabelText(spelled)).toBeTruthy();
});
