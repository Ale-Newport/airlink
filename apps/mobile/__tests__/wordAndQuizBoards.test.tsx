/**
 * The word and quiz boards: the interaction bugs an audit found, each pinned by
 * a real render so it cannot quietly come back.
 */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { ThemeProvider } from '../src/ui/index.js';
import { playText } from '../src/screens/play/strings.js';
import type { GameRendererProps } from '../src/screens/play/contract.js';
import { WordChainBoard } from '../src/screens/play/games/WordChainBoard.js';
import { WordDuelBoard } from '../src/screens/play/games/WordDuelBoard.js';
import { RockPaperScissorsBoard } from '../src/screens/play/games/RockPaperScissorsBoard.js';
import { TriviaBoard } from '../src/screens/play/games/TriviaBoard.js';
import { wordChain, type WordChainState } from '../../../packages/games/src/games/wordChain.js';
import { wordDuel, type WordDuelState } from '../../../packages/games/src/games/wordDuel.js';
import {
  rockPaperScissors,
  type RockPaperScissorsState,
} from '../../../packages/games/src/games/rockPaperScissors.js';
import { trivia, type TriviaState } from '../../../packages/games/src/games/trivia.js';

// The RPS board files its sealed pick in the settings table. One stable object,
// because the board re-reads the pick whenever the client changes.
const settings = new Map<string, unknown>();
const fakeClient = {
  db: {
    settings: {
      getJson: (key: string, fallback: unknown) => (settings.has(key) ? settings.get(key) : fallback),
      setJson: (key: string, value: unknown) => settings.set(key, value),
    },
  },
};
jest.mock('../src/client/ClientProvider.js', () => ({ useClient: () => fakeClient }));

const players = ['me', 'them'] as const;
const setup = { players: [...players], seed: 11, options: {} };

function props<T>(state: T, patch: Partial<GameRendererProps<T>> = {}): GameRendererProps<T> {
  return {
    state,
    dispatch: jest.fn(() => true),
    local: 'me',
    players,
    isHost: true,
    nameFor: (p) => (p === 'me' ? 'You' : 'Maria'),
    turn: 'me',
    lastAction: null,
    live: true,
    disabledReason: null,
    frames: null,
    elapsedMs: 0,
    width: 343,
    height: 560,
    sessionKey: `test-${Math.random()}`,
    ...patch,
  };
}

function inTheme(element: React.ReactElement) {
  return render(<ThemeProvider>{element}</ThemeProvider>);
}

describe('Word Chain', () => {
  const chain = (words: string[]): WordChainState => ({
    ...wordChain.createInitialState(setup),
    words,
    turnIndex: words.length % 2,
  });

  test('giving up takes a second tap', async () => {
    const dispatch = jest.fn(() => true);
    const view = await inTheme(<WordChainBoard {...props(chain([]), { dispatch })} />);
    await fireEvent.press(view.getByText(playText.wordChain.pass));
    expect(dispatch).not.toHaveBeenCalled();
    await fireEvent.press(view.getByText('Give up?'));
    expect(dispatch).toHaveBeenCalledWith('pass', null);
  });

  test('the field stays editable off-turn, so the keyboard is not dismissed, but cannot send', async () => {
    const dispatch = jest.fn(() => true);
    const view = await inTheme(<WordChainBoard {...props(chain(['table']), { dispatch, turn: 'them' })} />);
    const field = view.getByPlaceholderText(playText.wordChain.placeholder);
    expect(field.props.editable).toBe(true);
    await fireEvent.changeText(field, 'eager');
    await fireEvent(field, 'submitEditing');
    expect(dispatch).not.toHaveBeenCalled();
  });

  test('after a word ending in a dead-end letter it asks for the letter before it', async () => {
    const view = await inTheme(<WordChainBoard {...props(chain(['apex']), { turn: 'them' })} />);
    expect(view.getByText('E')).toBeTruthy();
    expect(view.getByLabelText('Nothing starts with X, so the next word must start with E')).toBeTruthy();
  });

  test('a finished game locks the field', async () => {
    const over = { ...chain(['table']), loser: 'them' };
    const view = await inTheme(<WordChainBoard {...props(over, { turn: null, live: false, disabledReason: 'over' })} />);
    expect(view.getByPlaceholderText(playText.wordChain.placeholder).props.editable).toBe(false);
  });
});

describe('Word Duel', () => {
  const duel = (patch: Partial<WordDuelState>): WordDuelState => ({ ...wordDuel.createInitialState(setup), ...patch });

  test('letter tiles never take the touch, so a drag is measured against the grid', async () => {
    const state = duel({});
    const view = await inTheme(<WordDuelBoard {...props(state, { turn: null })} />);
    for (const letter of new Set(state.grid)) {
      for (const tile of view.getAllByLabelText(letter.toUpperCase(), { exact: true })) {
        expect(tile.props.pointerEvents).toBe('none');
      }
    }
  });

  test("a word found after the other player finished is not shown as cancelled", async () => {
    // "them" finished first, with "cat" already found; "me" found it afterwards.
    // The rules score it for both, so neither chip may say it cancels.
    const state = duel({
      submissions: [
        { player: 'them', word: 'cat', path: [0, 1, 2] },
        { player: 'me', word: 'cat', path: [0, 1, 2] },
      ],
      finishedBy: ['them'],
      openUntil: 1,
    });
    const view = await inTheme(<WordDuelBoard {...props(state, { turn: null })} />);
    expect(view.getByLabelText(`cat, ${playText.wordDuel.points(1)}`)).toBeTruthy();
  });

  test('a finished round does not say it is waiting for anybody', async () => {
    const state = duel({ finishedBy: ['me', 'them'], openUntil: 0 });
    const view = await inTheme(
      <WordDuelBoard {...props(state, { turn: null, live: false, disabledReason: playText.room.gameFinished })} />,
    );
    expect(view.queryByText(playText.wordDuel.waitingOther)).toBeNull();
  });
});

describe('Rock Paper Scissors', () => {
  test('a commit taken back by a repair can be made again', async () => {
    const start: RockPaperScissorsState = rockPaperScissors.createInitialState(setup);
    const dispatch = jest.fn(() => true);
    const view = await inTheme(<RockPaperScissorsBoard {...props(start, { dispatch, turn: null })} />);
    await fireEvent.press(view.getByLabelText(playText.rockPaperScissors.rock));
    expect(dispatch).toHaveBeenCalledTimes(1);

    // The commit never reached the other phone; the room adopts the host's
    // board, which is the same round with this seat's slot empty again.
    const repaired: RockPaperScissorsState = { ...start, commits: [...start.commits] };
    await view.rerender(
      <ThemeProvider>
        <RockPaperScissorsBoard {...props(repaired, { dispatch, turn: null })} />
      </ThemeProvider>,
    );
    await fireEvent.press(view.getByLabelText(playText.rockPaperScissors.paper));
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  test('two taps against one board still send one commitment', async () => {
    const start: RockPaperScissorsState = rockPaperScissors.createInitialState(setup);
    // A dispatch that does not re-render, as two taps in one frame see it.
    const dispatch = jest.fn(() => true);
    const view = await inTheme(<RockPaperScissorsBoard {...props(start, { dispatch, turn: null })} />);
    const rock = view.getByLabelText(playText.rockPaperScissors.rock);
    const paper = view.getByLabelText(playText.rockPaperScissors.paper);
    await fireEvent.press(rock);
    await fireEvent.press(paper);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});

describe('Trivia', () => {
  test('the last question offers no "Next question"', async () => {
    const start: TriviaState = trivia.createInitialState(setup);
    const finished = { ...start, position: start.total - 1, revealed: true, finished: true };
    const view = await inTheme(
      <TriviaBoard {...props(finished, { turn: null, live: false, disabledReason: playText.room.gameFinished })} />,
    );
    expect(view.queryByText(playText.trivia.nextQuestion)).toBeNull();
  });
});
