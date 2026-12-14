/**
 * The Sliding Puzzle board when one player has used every slide: their tiles
 * go dead and the board says why, while the other player races on.
 */
import React from 'react';
import { render } from '@testing-library/react-native';
import { ThemeProvider } from '../src/ui/index.js';
import { SlidingPuzzleBoard } from '../src/screens/play/games/SlidingPuzzleBoard.js';
import { playText } from '../src/screens/play/strings.js';
import {
  MOVE_LIMIT,
  slidingPuzzle,
  type SlidingPuzzleState,
} from '../../../packages/games/src/games/slidingPuzzle.js';

const players = ['me', 'them'] as const;

async function renderBoard(state: SlidingPuzzleState) {
  return render(
    <ThemeProvider>
      <SlidingPuzzleBoard
        state={state}
        dispatch={jest.fn(() => true)}
        local="me"
        players={players}
        isHost
        nameFor={(p) => (p === 'me' ? 'You' : 'Maria')}
        turn={null}
        lastAction={null}
        live
        disabledReason={null}
        frames={null}
        elapsedMs={0}
        sessionKey="sliding-test"
        width={343}
        height={560}
      />
    </ThemeProvider>,
  );
}

test('a player out of moves is frozen and told the other can still finish', async () => {
  const state = slidingPuzzle.createInitialState({ players: [...players], seed: 3, options: {} });
  const frozen: SlidingPuzzleState = { ...state, moves: [MOVE_LIMIT, 20] };
  const view = await renderBoard(frozen);

  expect(view.getByText('You are out of moves. Maria can still finish.')).toBeTruthy();
  expect(view.queryByText(playText.slidingPuzzle.tapHint)).toBeNull();
  const tile = view.getAllByRole('button')[0];
  expect(tile?.props.accessibilityState).toMatchObject({ disabled: true });
});

test('a player with moves left can still play', async () => {
  const state = slidingPuzzle.createInitialState({ players: [...players], seed: 3, options: {} });
  const view = await renderBoard({ ...state, moves: [20, MOVE_LIMIT] });
  expect(view.getByText(playText.slidingPuzzle.tapHint)).toBeTruthy();
  const tile = view.getAllByRole('button')[0];
  expect(tile?.props.accessibilityState).toMatchObject({ disabled: false });
});
