/**
 * The strategy boards: the layout sums they share, and the bugs an audit found
 * in Chess, Four in a Row, Tic-Tac-Toe and Dots & Boxes.
 *
 * Jest has no layout engine, so a grid wrapping its last column cannot be seen
 * here directly. What can be pinned is the arithmetic every grid now goes
 * through - `fitGrid` - which is where that bug lived.
 */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { ThemeProvider } from '../src/ui/index.js';
import { fitGrid } from '../src/screens/play/boardKit.js';
import { ChessBoard, capturedPieces, squareAt } from '../src/screens/play/games/ChessBoard.js';
import { ConnectFourBoard } from '../src/screens/play/games/ConnectFourBoard.js';
import { DotsAndBoxesBoard } from '../src/screens/play/games/DotsAndBoxesBoard.js';
import { TicTacToeBoard } from '../src/screens/play/games/TicTacToeBoard.js';
import { playText } from '../src/screens/play/strings.js';
import type { GameRendererProps } from '../src/screens/play/contract.js';
import { chess, squareIndex, type ChessState } from '../../../packages/games/src/games/chess.js';
import { connectFour, type ConnectFourState } from '../../../packages/games/src/games/connectFour.js';
import { dotsAndBoxes, Orientation } from '../../../packages/games/src/games/dotsAndBoxes.js';
import { ticTacToe } from '../../../packages/games/src/games/ticTacToe.js';

const players = ['me', 'them'] as const;
const setup = { players: [...players], seed: 7, options: {} };

function props<T>(
  state: T,
  overrides: Partial<GameRendererProps<T>> = {},
): GameRendererProps<T> {
  return {
    state,
    dispatch: jest.fn(() => true),
    local: 'me',
    players,
    isHost: true,
    nameFor: (p) => (p === 'me' ? 'Alex' : 'Maria'),
    turn: 'me',
    lastAction: null,
    live: true,
    disabledReason: null,
    frames: null,
    elapsedMs: 0,
    sessionKey: 'strategy-boards-test',
    width: 343,
    height: 560,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// fitGrid
// ---------------------------------------------------------------------------

describe('fitGrid', () => {
  it('builds the board back up from a whole-point cell, so a row is never wider than its surface', () => {
    // The widths the room hands a board: iPhone SE, iPhone 15, an iPad, and
    // the fractional ones a measured box produces.
    for (const width of [343, 361, 398, 544, 576, 343.5, 360.66]) {
      for (const [columns, gap, padding] of [
        [8, 4, 8], // Reversi
        [4, 8, 8], // Memory Duel
        [3, 8, 8], // Tic-Tac-Toe
        [7, 4, 8], // Four in a Row
        [8, 0, 0], // Chess
      ] as const) {
        const fit = fitGrid({ width, height: 2000, columns, gap, padding });
        expect(Number.isInteger(fit.cell)).toBe(true);
        expect(fit.width).toBeLessThanOrEqual(width);
        // The row of cells is exactly the inside of the surface: nothing left
        // over to be eaten by a border, nothing short to leave a gutter.
        expect(fit.cell * columns + gap * (columns - 1)).toBe(fit.width - padding * 2);
      }
    }
  });

  it('fits the height as well as the width', () => {
    // A small phone with the result card up: wide, but short.
    const fit = fitGrid({ width: 343, height: 200, columns: 3, gap: 8, padding: 8 });
    expect(fit.height).toBeLessThanOrEqual(200);
    expect(fit.width).toBe(fit.height);
    // Four in a Row is shorter than it is wide, so it keeps more width.
    const c4 = fitGrid({ width: 343, height: 200, columns: 7, rows: 6, gap: 4, padding: 8 });
    expect(c4.height).toBeLessThanOrEqual(200);
    expect(c4.width).toBeGreaterThan(c4.height);
  });

  it('keeps cells at their floor even when that overflows the box', () => {
    const fit = fitGrid({ width: 120, height: 120, columns: 4, gap: 8, padding: 8, minCell: 44 });
    expect(fit.cell).toBe(44);
  });
});

// ---------------------------------------------------------------------------
// Chess
// ---------------------------------------------------------------------------

describe('chess orientation', () => {
  it('draws white with a8 top left and a1 bottom left', () => {
    expect(squareAt(0, false)).toBe(squareIndex('a8'));
    expect(squareAt(7, false)).toBe(squareIndex('h8'));
    expect(squareAt(56, false)).toBe(squareIndex('a1'));
    expect(squareAt(63, false)).toBe(squareIndex('h1'));
  });

  it('draws black with h1 top left and h8 bottom left', () => {
    expect(squareAt(0, true)).toBe(squareIndex('h1'));
    expect(squareAt(7, true)).toBe(squareIndex('a1'));
    expect(squareAt(56, true)).toBe(squareIndex('h8'));
    expect(squareAt(63, true)).toBe(squareIndex('a8'));
  });

  it('visits every square exactly once either way up', () => {
    for (const flipped of [false, true]) {
      const seen = new Set(Array.from({ length: 64 }, (_, drawn) => squareAt(drawn, flipped)));
      expect(seen.size).toBe(64);
    }
  });

  it('puts each player’s own pieces at the bottom of the drawn board', async () => {
    const state = chess.createInitialState(setup);
    const white = await render(
      <ThemeProvider>
        <ChessBoard {...props(state)} />
      </ThemeProvider>,
    );
    const whiteSquares = white.getAllByLabelText(/^Square /);
    expect(whiteSquares[0]?.props.accessibilityLabel).toMatch(/^Square a8, Maria, rook/);
    expect(whiteSquares[63]?.props.accessibilityLabel).toMatch(/^Square h1, You, rook/);

    const black = await render(
      <ThemeProvider>
        <ChessBoard {...props(state, { local: 'them', turn: 'me' })} />
      </ThemeProvider>,
    );
    const blackSquares = black.getAllByLabelText(/^Square /);
    expect(blackSquares[0]?.props.accessibilityLabel).toMatch(/^Square h1, Alex, rook/);
    expect(blackSquares[60]?.props.accessibilityLabel).toMatch(/^Square d8, You, queen/);
  });
});

/** A position from a FEN placement, through decodeState as a peer's would arrive. */
function chessFrom(placement: string, turn: 0 | 1 = 0): ChessState {
  const codes: Record<string, number> = { P: 1, N: 2, B: 3, R: 4, Q: 5, K: 6, p: 7, n: 8, b: 9, r: 10, q: 11, k: 12 };
  const board = new Array<number>(64).fill(0);
  placement.split('/').forEach((row, i) => {
    let file = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') file += Number(ch);
      else board[(7 - i) * 8 + file++] = codes[ch] as number;
    }
  });
  return chess.decodeState({ b: board, t: turn, c: 0, e: -1, h: 0, f: 1, p: [...players] });
}

describe('chess captures', () => {
  it('reports nothing at the start', () => {
    expect(capturedPieces(chess.createInitialState(setup).board)).toEqual({ white: [], black: [] });
  });

  it('does not count a promoted pawn as captured', () => {
    // White has queened a pawn: seven pawns and two queens, nothing taken.
    const state = chessFrom('rnbqkbnr/pppppppp/8/Q7/8/8/1PPPPPPP/RNBQKBNR');
    expect(capturedPieces(state.board).white).toEqual([]);
    expect(capturedPieces(state.board).black).toEqual([]);
  });

  it('still counts the pieces that really went, alongside a promotion', () => {
    // White promoted one pawn and lost another and a knight; black lost a rook.
    const state = chessFrom('1nbqkbnr/pppppppp/8/8/Q7/8/2PPPPPP/R1BQKBNR');
    expect(capturedPieces(state.board).white).toEqual([1, 2]);
    expect(capturedPieces(state.board).black).toEqual([10]);
  });
});

describe('chess promotion picker', () => {
  it('closes the moment the board stops being yours to play', async () => {
    const state = chessFrom('4k3/P7/8/8/8/8/8/4K3');
    const dispatch = jest.fn(() => true);
    const view = await render(
      <ThemeProvider>
        <ChessBoard {...props(state, { dispatch })} />
      </ThemeProvider>,
    );
    await fireEvent.press(view.getByLabelText(/^Square a7,/));
    await fireEvent.press(view.getByLabelText(/^Square a8,/));
    expect(view.getByText(playText.chess.promotion.n)).toBeTruthy();

    // The link drops before a piece is chosen.
    await view.rerender(
      <ThemeProvider>
        <ChessBoard {...props(state, { dispatch, live: false, disabledReason: playText.room.waitingForLink })} />
      </ThemeProvider>,
    );
    expect(view.queryByText(playText.chess.promotion.n)).toBeNull();
    expect(view.getByText(playText.room.waitingForLink)).toBeTruthy();
    expect(dispatch).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Four in a Row, Tic-Tac-Toe
// ---------------------------------------------------------------------------

describe('a finished board says it is finished', () => {
  it('Four in a Row does not say "Not your turn" after a full-board draw', async () => {
    const start = connectFour.createInitialState(setup);
    // Any full board will do: the renderer only has to notice it is full.
    const full: ConnectFourState = {
      ...start,
      board: start.board.map((_, i) => ((Math.floor(i / 2) + Math.floor(i / 7)) % 2 === 0 ? 1 : 2)),
      moveCount: 42,
    };
    const view = await render(
      <ThemeProvider>
        <ConnectFourBoard
          {...props(full, { turn: null, live: false, disabledReason: playText.room.gameFinished })}
        />
      </ThemeProvider>,
    );
    expect(view.queryByText(playText.room.notYourTurn)).toBeNull();
    expect(view.getByText(playText.room.gameFinished)).toBeTruthy();

    // And even before the room has caught up and marked the game over, a full
    // board offers nothing to press and no turn to wait for.
    const early = await render(
      <ThemeProvider>
        <ConnectFourBoard {...props(full, { turn: null })} />
      </ThemeProvider>,
    );
    expect(early.queryByText(playText.room.notYourTurn)).toBeNull();
  });

  it('Tic-Tac-Toe names a dropped link rather than whose turn it is', async () => {
    const view = await render(
      <ThemeProvider>
        <TicTacToeBoard
          {...props(ticTacToe.createInitialState(setup), {
            turn: 'them',
            live: false,
            disabledReason: playText.room.waitingForLink,
          })}
        />
      </ThemeProvider>,
    );
    expect(view.getByText(playText.room.waitingForLink)).toBeTruthy();
    expect(view.queryByText(playText.room.notYourTurn)).toBeNull();
  });

  it('Tic-Tac-Toe calls your own marks "You", not your profile name', async () => {
    const start = ticTacToe.createInitialState(setup);
    const state = { ...start, board: start.board.map((_, i) => (i === 0 ? 1 : 0)) as typeof start.board, moveCount: 1 };
    const view = await render(
      <ThemeProvider>
        <TicTacToeBoard {...props(state, { turn: 'them' })} />
      </ThemeProvider>,
    );
    expect(view.getByLabelText(`${playText.ticTacToe.square(1, 1)}, ${playText.room.you}`)).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Dots & Boxes
// ---------------------------------------------------------------------------

describe('dots and boxes', () => {
  it('a press on a drawn line’s target still reaches the open line nearest the finger', async () => {
    const start = dotsAndBoxes.createInitialState(setup);
    // The top of the top-left box is down; its left side is not.
    const state = { ...start, h: start.h.map((_, i) => i === 0), drawn: 1 };
    const dispatch = jest.fn(() => true);
    const view = await render(
      <ThemeProvider>
        <DotsAndBoxesBoard {...props(state, { dispatch, width: 380, height: 700 })} />
      </ThemeProvider>,
    );
    const drawn = view.getByLabelText(new RegExp(`^${playText.dotsAndBoxes.topOf(1, 1)}, ${playText.dotsAndBoxes.drawnLine}`));

    // Two points in from the target's left edge and thirty down: eight points
    // below the top-left dot, nearer the vertical line under it than the
    // horizontal one already drawn beside it. A drawn line's target used to be
    // disabled, which threw this touch away.
    const touch = { nativeEvent: { locationX: 2, locationY: 30, identifier: 1 } };
    await fireEvent(drawn, 'pressIn', touch);
    await fireEvent.press(drawn, touch);
    expect(dispatch).toHaveBeenCalledWith('draw', { orientation: Orientation.VERTICAL, index: 0 });
  });

  it('ignores every line while it is not your turn', async () => {
    const dispatch = jest.fn(() => true);
    const view = await render(
      <ThemeProvider>
        <DotsAndBoxesBoard {...props(dotsAndBoxes.createInitialState(setup), { dispatch, turn: 'them' })} />
      </ThemeProvider>,
    );
    await fireEvent.press(view.getByLabelText(new RegExp(`^${playText.dotsAndBoxes.topOf(1, 1)}`)));
    expect(dispatch).not.toHaveBeenCalled();
  });
});
