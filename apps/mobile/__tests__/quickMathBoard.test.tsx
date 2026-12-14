/**
 * Quick Math says how your last answer went once the round turns over: without
 * it a wrong answer simply vanished into the next problem.
 */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { ThemeProvider } from '../src/ui/index.js';
import { playText } from '../src/screens/play/strings.js';
import type { GameRendererProps } from '../src/screens/play/contract.js';
import { QuickMathBoard } from '../src/screens/play/games/QuickMathBoard.js';
import {
  problemAt,
  problemText,
  quickMath,
  type QuickMathState,
} from '../../../packages/games/src/games/quickMath.js';

const players = ['me', 'them'] as const;

function props(state: QuickMathState): GameRendererProps<QuickMathState> {
  return {
    state,
    dispatch: jest.fn(() => true),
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
    height: 620,
    sessionKey: 'quick-math',
  };
}

async function typeAndSubmit(ui: Awaited<ReturnType<typeof render>>, value: number) {
  for (const d of String(value)) await fireEvent.press(ui.getByLabelText(playText.quickMath.digit(d)));
  await fireEvent.press(ui.getByText(playText.quickMath.submit));
}

async function playRound(value: number) {
  const start = quickMath.createInitialState({ players: [...players], seed: 5, options: {} });
  const ui = await render(
    <ThemeProvider>
      <QuickMathBoard {...props(start)} />
    </ThemeProvider>,
  );
  await typeAndSubmit(ui, value);
  // Both answers in: the round turns over.
  const next: QuickMathState = { ...start, round: 1, answers: [null, null] };
  await ui.rerender(
    <ThemeProvider>
      <QuickMathBoard {...props(next)} />
    </ThemeProvider>,
  );
  return { ui, first: problemAt(start.seed, 0) };
}

test('a right answer is confirmed under the next problem', async () => {
  const start = quickMath.createInitialState({ players: [...players], seed: 5, options: {} });
  const { ui } = await playRound(problemAt(start.seed, 0).answer);
  expect(ui.queryByText(playText.quickMath.lastRight)).not.toBeNull();
});

test('a wrong answer shows the sum it should have been', async () => {
  const start = quickMath.createInitialState({ players: [...players], seed: 5, options: {} });
  const right = problemAt(start.seed, 0).answer;
  const { ui, first } = await playRound(right + 1);
  expect(ui.queryByText(playText.quickMath.lastWrong(problemText(first), first.answer))).not.toBeNull();
  expect(ui.queryByText(playText.quickMath.lastRight)).toBeNull();
});
