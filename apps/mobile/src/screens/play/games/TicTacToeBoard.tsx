import React, { useMemo } from 'react';
import { View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { useTheme } from '../../../ui/index.js';
import { BoardSurface, Cell, fitGrid, Hint, inkFor, PlayerBar, useBoardCap, useInk } from '../boardKit.js';
import { playText } from '../strings.js';
import type { GameRendererProps } from '../contract.js';
import type { TicTacToeState } from '../gameTypes.js';

/**
 * Tic-Tac-Toe.
 *
 * The reference renderer, and deliberately the smallest one: it reads the
 * board, draws nine squares, and sends a cell index. Whether a square may be
 * played is not decided here - `dispatch` returns false when the reducer
 * refuses, and the reducer is the same code on both phones and in the tests.
 *
 * The two marks are a ring and a cross drawn from plain views rather than
 * letters, so they scale with the board and never inherit a font's opinion
 * about how round an O should be.
 */

const MAX_BOARD = 340;

/**
 * Height the player bar, the gap under it and the hint take: the board is fitted
 * to what is left, and a tablet board leaves it free when it grows (see
 * `useBoardCap`).
 *
 * Measured off the parts rather than rounded up to a comfortable figure - a
 * 40pt bar, a 16pt gap and a 36pt hint at the largest text the room allows -
 * plus some air. The old 150 was harmless while the board ignored the height,
 * but it is subtracted now, and on an iPhone SE it would take forty points off
 * a board that fits perfectly well.
 */
const BOARD_CHROME = 110;

export function TicTacToeBoard({
  state,
  dispatch,
  local,
  players,
  nameFor,
  turn,
  live,
  disabledReason,
  width,
  height,
}: GameRendererProps<TicTacToeState>): React.JSX.Element {
  const theme = useTheme();
  const ink = useInk();

  const cap = useBoardCap(MAX_BOARD, height, BOARD_CHROME);
  const gap = theme.spacing.sm;
  /*
   * Floored, because a row that fits EXACTLY does not reliably fit - `fitGrid`
   * has the whole story. It is also fitted to the height, which it was not: on
   * a small phone the result card takes nearly half the screen when the game
   * ends, and a board sized from the width alone pushed the card's buttons off
   * the bottom of a scene that cannot scroll.
   */
  const { cell, width: board } = fitGrid({
    width: Math.min(width, cap),
    height: Math.min(height - BOARD_CHROME, cap),
    columns: 3,
    gap,
    padding: theme.spacing.sm,
  });

  const winning = useMemo(() => new Set(state.winningLine ?? []), [state.winningLine]);
  const myTurn = turn === local;

  // A dead board says why before anything else: `disabledReason` is the only
  // thing that can tell a dropped link from a finished game, and "Not your
  // turn" under a board nobody can play any more is wrong for both.
  const hint = !live ? disabledReason : myTurn ? null : playText.room.notYourTurn;

  return (
    <View>
      <PlayerBar width={board} players={players} local={local} turn={turn} nameFor={nameFor} />

      <View style={{ height: theme.spacing.lg }} />

      <BoardSurface size={board}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
          {state.board.map((mark, index) => {
            const owner = mark === 0 ? null : state.players[mark - 1] ?? null;
            const row = Math.floor(index / 3) + 1;
            const column = (index % 3) + 1;
            const playable = mark === 0 && myTurn && live;
            // Once there is a line, everything outside it steps back so the
            // three squares that won are the only thing left to read.
            const dimmed = winning.size > 0 && !winning.has(index);

            return (
              <Cell
                key={index}
                size={cell}
                disabled={!playable}
                onPress={playable ? () => dispatch('place', { cell: index }) : undefined}
                // "You" for your own marks, the way the player bar says it:
                // `nameFor(local)` is a profile name nobody calls themselves,
                // and is empty until a profile exists.
                accessibilityLabel={`${playText.ticTacToe.square(row, column)}, ${
                  owner === null
                    ? playText.ticTacToe.empty
                    : owner === local
                    ? playText.room.you
                    : nameFor(owner)
                }`}
                style={{
                  backgroundColor: theme.colors.surfaceElevated,
                  borderRadius: theme.radius.md,
                  opacity: dimmed ? 0.35 : 1,
                }}
              >
                {mark === 0 ? null : (
                  <Animated.View entering={ZoomIn.duration(theme.motion.quick)}>
                    <Mark seat={mark} size={cell * 0.5} color={inkFor(ink, owner, local)} />
                  </Animated.View>
                )}
              </Cell>
            );
          })}
        </View>
      </BoardSurface>

      {hint === null ? null : <Hint text={hint} />}
    </View>
  );
}

/** Seat 0 plays the ring, seat 1 the cross. Both drawn, never typed. */
function Mark({ seat, size, color }: { seat: number; size: number; color: string }): React.JSX.Element {
  const stroke = Math.max(3, size * 0.14);
  if (seat === 1) {
    return (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ width: size, height: size, borderRadius: size / 2, borderWidth: stroke, borderColor: color }}
      />
    );
  }
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      <View
        style={{
          position: 'absolute',
          width: size,
          height: stroke,
          borderRadius: stroke / 2,
          backgroundColor: color,
          transform: [{ rotate: '45deg' }],
        }}
      />
      <View
        style={{
          position: 'absolute',
          width: size,
          height: stroke,
          borderRadius: stroke / 2,
          backgroundColor: color,
          transform: [{ rotate: '-45deg' }],
        }}
      />
    </View>
  );
}
