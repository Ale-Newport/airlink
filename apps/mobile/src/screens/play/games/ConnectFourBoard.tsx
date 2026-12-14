import React, { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { haptic, useTheme } from '../../../ui/index.js';
import { BoardSurface, fitGrid, Hint, inkFor, MIN_TARGET, PlayerBar, useBoardCap, useInk } from '../boardKit.js';
import { playText } from '../strings.js';
import type { GameRendererProps } from '../contract.js';
import { CONNECT_FOUR_COLS, CONNECT_FOUR_ROWS, landingRow, type ConnectFourState } from '../gameTypes.js';

/**
 * Connect Four.
 *
 * Seven columns, and a column is the only thing you can press - which is both
 * how the game works and what makes it usable one-handed on a phone, where
 * forty-two individual targets would be far too small.
 *
 * A disc arrives with `FadeInDown`, so it reads as having fallen rather than
 * appeared. The drop distance is deliberately not the real one: sliding a disc
 * through six rows takes long enough to feel like waiting, and this is a game
 * of quick exchanges.
 */

const MAX_BOARD = 360;

/**
 * Height the player bar, the gap under it and the hint take, which the board
 * is fitted inside and a tablet board leaves free when it grows (see
 * `useBoardCap`). Measured off the parts at the largest text the room allows,
 * plus some air - see TicTacToeBoard, whose chrome is the same three lines.
 */
const BOARD_CHROME = 110;

/** Every slot: a board with this many discs is a draw if nobody has won. */
const CONNECT_FOUR_CELLS = CONNECT_FOUR_COLS * CONNECT_FOUR_ROWS;

export function ConnectFourBoard({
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
}: GameRendererProps<ConnectFourState>): React.JSX.Element {
  const theme = useTheme();
  const ink = useInk();

  const cap = useBoardCap(MAX_BOARD, height, BOARD_CHROME);
  const gap = theme.spacing.xs;
  // Floored for the reason given in `fitGrid`, and fitted to six rows of
  // height as well as seven columns of width: the board is shorter than it is
  // wide, so the height only binds on a short box - the one a small phone has
  // left once the result card is up.
  const { cell, width: board } = fitGrid({
    width: Math.min(width, cap),
    height: height - BOARD_CHROME,
    columns: CONNECT_FOUR_COLS,
    rows: CONNECT_FOUR_ROWS,
    gap,
    padding: theme.spacing.sm,
  });

  const winning = useMemo(() => new Set(state.winningLine ?? []), [state.winningLine]);
  const myTurn = turn === local;
  // A full board is as finished as a won one. Checking only for a winner left
  // a drawn game playable-looking and captioned "Not your turn" - to both
  // players, since nobody is to move.
  const finished = state.winner !== null || winning.size > 0 || state.moveCount >= CONNECT_FOUR_CELLS;

  // `disabledReason` first: it is the only thing that knows a dropped link from
  // a finished game. Nothing at all was said for either before.
  const hint = !live
    ? disabledReason
    : finished
    ? null
    : myTurn
    ? playText.connectFour.tapColumn
    : playText.room.notYourTurn;

  return (
    <View>
      <PlayerBar width={board} players={players} local={local} turn={turn} nameFor={nameFor} />

      <View style={{ height: theme.spacing.lg }} />

      <BoardSurface size={board}>
        <View style={{ flexDirection: 'row', gap }}>
          {Array.from({ length: CONNECT_FOUR_COLS }, (_unusedColumn, column) => {
            const free = landingRow(state.board, column);
            const playable = free >= 0 && myTurn && live && !finished;
            return (
              <Pressable
                key={column}
                accessibilityRole="button"
                accessibilityLabel={playText.connectFour.column(column + 1)}
                accessibilityHint={free < 0 ? playText.connectFour.columnFull : undefined}
                accessibilityState={{ disabled: !playable }}
                disabled={!playable}
                onPress={() => {
                  haptic('impactLight');
                  dispatch('drop', { column });
                }}
                style={({ pressed }) => [
                  { width: cell, gap, minHeight: MIN_TARGET },
                  pressed ? { opacity: 0.7 } : null,
                ]}
              >
                {Array.from({ length: CONNECT_FOUR_ROWS }, (_unusedRow, row) => {
                  const index = row * CONNECT_FOUR_COLS + column;
                  const mark = state.board[index] ?? 0;
                  const owner = mark === 0 ? null : state.players[mark - 1] ?? null;
                  const dimmed = winning.size > 0 && !winning.has(index);
                  return (
                    <View
                      key={row}
                      style={{
                        width: cell,
                        height: cell,
                        borderRadius: cell / 2,
                        backgroundColor: theme.colors.surfaceElevated,
                        overflow: 'hidden',
                      }}
                    >
                      {mark === 0 ? null : (
                        <Animated.View
                          entering={FadeInDown.duration(theme.motion.quick)}
                          style={{
                            width: cell,
                            height: cell,
                            borderRadius: cell / 2,
                            backgroundColor: inkFor(ink, owner, local),
                            opacity: dimmed ? 0.3 : 1,
                          }}
                        />
                      )}
                    </View>
                  );
                })}
              </Pressable>
            );
          })}
        </View>
      </BoardSurface>

      {hint === null ? null : <Hint text={hint} />}
    </View>
  );
}
