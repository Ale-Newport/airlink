import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Label, haptic, useTheme } from '../../../ui/index.js';
import { BoardSurface, ChipRow, fitGrid, Hint, PlayerBar, useBoardCap } from '../boardKit.js';
import { playText } from '../strings.js';
import type { GameRendererProps } from '../contract.js';
import {
  isInCheck,
  legalMovesFrom,
  squareName,
  type ChessMove,
  type ChessState,
  type PromotionPiece,
} from '../gameTypes.js';

/**
 * Chess.
 *
 * The rules are not here and never will be: `legalMovesFrom` comes from
 * @airlink/games and is the same generator that `validateAction` runs on both
 * phones, so what this board highlights is exactly what the reducer will
 * accept. There is no second, approximate move generator in the UI to drift out
 * of step with the real one - which is the single most common way a chess
 * client ends up offering a move it then refuses.
 *
 * Three things a chess board has to get right, and does here:
 *
 *   ORIENTATION. Each player sees their own pieces at the bottom: white with
 *   a1 in the bottom-left corner, black with the board turned round so h8 is
 *   there instead. Anything else is unplayable. See `squareAt`.
 *
 *   LEGAL MOVES, NOT PLAUSIBLE ONES. Tapping a piece shows precisely its legal
 *   destinations, castling and en passant included, with a capture drawn as a
 *   ring round the target rather than a dot on it.
 *
 *   THE LAST MOVE. Coming back to a board after a minute away, the first
 *   question is always "what did they just play?", so the two squares of the
 *   last move stay tinted until the next one replaces them.
 */

const MAX_BOARD = 380;

/**
 * Height everything round the board takes: the player bar with its colour
 * caption, the gap under it, the hint, and two rows of captured pieces. The
 * board is fitted to what is left, and a tablet board leaves it free when it
 * grows (see `useBoardCap`).
 *
 * The board used to be sized from the width alone, so on a small phone the
 * result card at the end of a game pushed its own buttons off the bottom of a
 * scene that cannot scroll. Measured off the parts at the largest text the room
 * allows: a 62pt bar, a 16pt gap, a 36pt hint and 72pt of captures. The
 * promotion picker fits in the space the hint and the captures leave, because
 * it is drawn INSTEAD of them while it is open.
 */
const BOARD_CHROME = 190;
const FILES = 8;

/**
 * Piece glyphs.
 *
 * The Unicode chess pieces are the one place in this app where a character IS
 * the artwork: they are in every system font, they scale perfectly, and they
 * are what a chess player expects to see. The outline set is used for both
 * colours and tinted with the player's own ink, because the solid glyphs read
 * as muddy blobs at phone sizes and the filled/hollow pair does not survive a
 * dark background.
 */
const GLYPH: readonly string[] = ['', '♙', '♘', '♗', '♖', '♕', '♔', '♟', '♞', '♝', '♜', '♛', '♚'].map(
  // U+FE0E, the text presentation selector. U+265F, the black pawn, is also an
  // emoji, and iOS draws it as one - a glossy picture at a different size and
  // in its own colour, which no tint can touch - wherever the character is not
  // told otherwise. Asking for text presentation on every glyph keeps all
  // twelve in one typeface and lets the player's ink colour them.
  (glyph) => (glyph === '' ? glyph : `${glyph}\uFE0E`),
);

/** The largest a captured piece is drawn, and the smallest. */
const CAPTURED_GLYPH_MAX = 22;
const CAPTURED_GLYPH_MIN = 12;

/** An absolutely-positioned overlay filling its square. */
const FILL = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;

/** How many of each piece type a side starts with, indexed 1-6. */
const START_COUNT: readonly number[] = [0, 8, 2, 2, 2, 1, 1];

/**
 * The board square drawn at position `drawn`, counting left to right and then
 * top to bottom, the way a wrapping row lays the 64 squares out.
 *
 * The rules number squares from a1 (0) to h8 (63), rank by rank UPWARDS - so
 * the first square drawn, top left, must be a8 for white and h1 for black. This
 * used to be `drawn` for white and `63 - drawn` for black, which put a1 in the
 * top-left corner: both players saw their own army at the top of the screen,
 * marching down.
 */
export function squareAt(drawn: number, flipped: boolean): number {
  const row = drawn >> 3;
  const column = drawn & 7;
  return flipped ? row * 8 + (7 - column) : (7 - row) * 8 + column;
}

/**
 * The pieces each side has lost, as board codes, worked out from the board.
 *
 * The state keeps no capture list, so this is an inference, and the inference
 * that "missing from the board" means "captured" is wrong in exactly one case:
 * a promotion. A pawn that queens leaves the board, so counting from the start
 * position reported it captured - a free pawn in the opponent's tally that
 * nobody took - and the new queen, being one more than the start, was simply
 * ignored. So every piece a side holds beyond its starting count is taken to
 * have been a pawn, and that many pawns are struck off the missing ones.
 *
 * Without a move history one case stays ambiguous: a side that promotes, keeps
 * its original queen and then loses the NEW one shows a pawn captured rather
 * than a queen. The count is right even then - it is always the number of
 * pieces the side really has lost - and only the type is a guess.
 */
export function capturedPieces(board: readonly number[]): { readonly white: number[]; readonly black: number[] } {
  const counts = new Array<number>(13).fill(0);
  for (const piece of board) counts[piece] = (counts[piece] ?? 0) + 1;

  const lost = (color: 0 | 1): number[] => {
    const code = (type: number): number => (color === 0 ? type : type + 6);
    let promoted = 0;
    for (let type = 2; type <= 5; type++) {
      promoted += Math.max(0, (counts[code(type)] ?? 0) - (START_COUNT[type] ?? 0));
    }
    const out: number[] = [];
    for (let type = 1; type <= 6; type++) {
      const missing = (START_COUNT[type] ?? 0) - (counts[code(type)] ?? 0);
      const gone = type === 1 ? missing - promoted : missing;
      for (let i = 0; i < gone; i++) out.push(code(type));
    }
    return out;
  };

  return { white: lost(0), black: lost(1) };
}

export function ChessBoard({
  state,
  dispatch,
  local,
  players,
  nameFor,
  turn,
  lastAction,
  live,
  disabledReason,
  width,
  height,
}: GameRendererProps<ChessState>): React.JSX.Element {
  const theme = useTheme();

  const seat = players.indexOf(local);
  const flipped = seat === 1;
  const myTurn = turn === local;

  /*
   * What is picked up, and the promotion being chosen - each stamped with the
   * board it was picked up on.
   *
   * A move landing, ours or theirs, invalidates both. That used to be an effect
   * clearing them, which runs a frame AFTER the new board is drawn: for that
   * frame the old promotion chips were on screen and pressable over a position
   * they no longer belonged to. And nothing cleared them when the board went
   * dead without moving - a dropped link, a game ended by the other player
   * leaving - so a promotion picker stayed open, and live, under "This game has
   * finished". Comparing the board here is exact on the very render the change
   * arrives in, and `interactive` covers the rest.
   */
  const [picked, setPicked] = useState<{ board: readonly number[]; square: number } | null>(null);
  const [pending, setPending] = useState<{
    board: readonly number[];
    from: number;
    to: number;
    choices: PromotionPiece[];
  } | null>(null);
  const interactive = live && myTurn;
  const selected = interactive && picked !== null && picked.board === state.board ? picked.square : null;
  const promotion = interactive && pending !== null && pending.board === state.board ? pending : null;
  const setSelected = useCallback(
    (square: number | null) => setPicked(square === null ? null : { board: state.board, square }),
    [state.board],
  );

  const cap = useBoardCap(MAX_BOARD, height, BOARD_CHROME);
  // Whole points per square, fitted to the height as well as the width: see
  // `fitGrid`, and BOARD_CHROME for the result card this used to push away.
  const { cell: square, width: board } = fitGrid({
    width: Math.min(width, cap),
    height: Math.min(height - BOARD_CHROME, cap),
    columns: FILES,
    gap: 0,
    padding: 0,
  });

  const moves = useMemo<ChessMove[]>(
    () => (selected === null ? [] : legalMovesFrom(state, selected)),
    [selected, state],
  );
  const targets = useMemo(() => {
    const map = new Map<number, ChessMove[]>();
    for (const move of moves) {
      const existing = map.get(move.to);
      if (existing) existing.push(move);
      else map.set(move.to, [move]);
    }
    return map;
  }, [moves]);

  const lastMove = useMemo<{ from: number; to: number } | null>(() => {
    const payload = lastAction?.payload as { from?: unknown; to?: unknown } | null | undefined;
    if (!payload || typeof payload.from !== 'number' || typeof payload.to !== 'number') return null;
    return { from: payload.from, to: payload.to };
  }, [lastAction]);

  const inCheck = state.result.kind === 'inProgress' && isInCheck(state, state.turn);

  const press = useCallback(
    (index: number) => {
      if (!interactive) return;
      const candidates = targets.get(index);
      if (candidates && candidates.length > 0) {
        const first = candidates[0] as ChessMove;
        // A promoting move arrives as four candidates for one square, so the
        // piece has to be chosen before anything is sent.
        if (first.promotion !== undefined && candidates.length > 1) {
          setPending({
            board: state.board,
            from: first.from,
            to: index,
            choices: candidates
              .map((m) => m.promotion)
              .filter((p): p is PromotionPiece => p !== undefined),
          });
          return;
        }
        haptic('impactLight');
        dispatch(
          'move',
          first.promotion === undefined
            ? { from: first.from, to: index }
            : { from: first.from, to: index, promotion: first.promotion },
        );
        setSelected(null);
        return;
      }

      const piece = state.board[index] ?? 0;
      const mine = piece !== 0 && (piece <= 6 ? 0 : 1) === state.turn;
      // Picking another piece up abandons a promotion half chosen.
      setPending(null);
      setSelected(mine ? (selected === index ? null : index) : null);
    },
    [dispatch, interactive, selected, setSelected, state, targets],
  );

  return (
    <View>
      <PlayerBar width={board}
        players={players}
        local={local}
        turn={turn}
        nameFor={nameFor}
        captionFor={(player) =>
          players.indexOf(player) === 0 ? playText.chess.white : playText.chess.black
        }
      />

      <View style={{ height: theme.spacing.lg }} />

      <BoardSurface size={board} padded={false}>
        <View style={{ width: board, height: board, flexDirection: 'row', flexWrap: 'wrap' }}>
          {Array.from({ length: 64 }, (_, drawn) => {
            const index = squareAt(drawn, flipped);
            const piece = state.board[index] ?? 0;
            const file = index & 7;
            const rank = index >> 3;
            const dark = ((file + rank) & 1) === 0;
            const isTarget = targets.has(index);
            const isCapture = isTarget && piece !== 0;
            const isSelected = selected === index;
            const isLast = lastMove !== null && (lastMove.from === index || lastMove.to === index);
            const owner = piece === 0 ? null : players[piece <= 6 ? 0 : 1] ?? null;
            const checked = inCheck && (piece === 6 || piece === 12) && (piece <= 6 ? 0 : 1) === state.turn;

            return (
              <Pressable
                key={drawn}
                accessibilityRole="button"
                accessibilityLabel={describeSquare(index, piece, owner, local, nameFor)}
                accessibilityState={{ selected: isSelected, disabled: !interactive }}
                disabled={!interactive}
                onPress={() => press(index)}
                style={{
                  width: square,
                  height: square,
                  alignItems: 'center',
                  justifyContent: 'center',
                  // The board's own two tones are the surface and the elevated
                  // surface, so it belongs to the app rather than arriving from
                  // some other chess program's palette.
                  backgroundColor: dark ? theme.colors.surfaceElevated : theme.colors.surface,
                }}
              >
                {isLast ? (
                  <View style={[FILL, { backgroundColor: theme.colors.accentMuted }]} />
                ) : null}
                {isSelected ? <View style={[FILL, { borderWidth: 2, borderColor: theme.colors.accent }]} /> : null}
                {checked ? <View style={[FILL, { borderWidth: 2, borderColor: theme.colors.danger }]} /> : null}

                {piece === 0 ? null : (
                  <Text
                    // The label on the Pressable already says the piece and its
                    // owner; the glyph itself would be read out as a symbol.
                    accessibilityElementsHidden
                    // The glyph is artwork sized to its square, not text. Left
                    // to Dynamic Type, a large text setting grew every piece
                    // past the edges of the square it stands on.
                    allowFontScaling={false}
                    importantForAccessibility="no-hide-descendants"
                    style={{
                      fontSize: square * 0.72,
                      lineHeight: square,
                      color: owner === local ? theme.colors.accent : theme.colors.text,
                    }}
                  >
                    {GLYPH[piece]}
                  </Text>
                )}

                {isTarget && !isCapture ? (
                  <View
                    style={{
                      position: 'absolute',
                      width: square * 0.24,
                      height: square * 0.24,
                      borderRadius: square * 0.12,
                      backgroundColor: theme.colors.accent,
                      opacity: 0.55,
                    }}
                  />
                ) : null}
                {isCapture ? (
                  <View
                    style={{
                      position: 'absolute',
                      width: square * 0.86,
                      height: square * 0.86,
                      borderRadius: square * 0.43,
                      borderWidth: 3,
                      borderColor: theme.colors.accent,
                      opacity: 0.7,
                    }}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </BoardSurface>

      {promotion ? (
        // Drawn in place of the hint and the captures, not under them, so the
        // board's chrome allowance covers it and the chips cannot be pushed
        // off the bottom of a small phone - a pawn stuck half promoted.
        <View style={{ marginTop: theme.spacing.lg, alignItems: 'center', gap: theme.spacing.sm }}>
          <Label variant="footnote" tone="secondary">
            {playText.chess.promotionTitle}
          </Label>
          <ChipRow
            options={promotion.choices}
            value={null}
            labelFor={(choice) => playText.chess.promotion[choice]}
            onChange={(choice) => {
              dispatch('move', { from: promotion.from, to: promotion.to, promotion: choice });
              setPending(null);
              setSelected(null);
            }}
          />
        </View>
      ) : (
        <>
          <Hint
            text={
              // `disabledReason` first: a dead board is either a dropped link
              // or a finished game, and only it knows which. "Not your turn"
              // was shown for both.
              !live
                ? disabledReason ?? playText.room.waitingForLink
                : inCheck
                ? playText.chess.check
                : myTurn
                ? playText.chess.tapPiece
                : playText.room.notYourTurn
            }
            tone={live && inCheck ? 'secondary' : 'tertiary'}
          />
          <Captured
            state={state}
            local={local}
            players={players}
            glyph={Math.min(CAPTURED_GLYPH_MAX, Math.max(CAPTURED_GLYPH_MIN, Math.floor(board / 16)))}
          />
        </>
      )}
    </View>
  );
}

/**
 * What is off the board: one line per side, the pieces it has lost.
 *
 * Derived from the position rather than stored, because the state does not keep
 * a capture list - see `capturedPieces` for what that costs and how a promotion
 * is kept out of it.
 *
 * Each side is a single line of text that shrinks to fit rather than wraps. The
 * room reserves two lines for this and no more; a third, from fifteen pieces
 * wrapping on a narrow board, would push the hint off the bottom of the screen.
 */
function Captured({
  state,
  local,
  players,
  glyph,
}: {
  state: ChessState;
  local: string;
  players: readonly string[];
  glyph: number;
}): React.JSX.Element | null {
  const theme = useTheme();
  const { white, black } = capturedPieces(state.board);
  if (white.length === 0 && black.length === 0) return null;

  const row = (codes: number[], color: 0 | 1): React.JSX.Element | null => {
    if (codes.length === 0) return null;
    const owner = players[color];
    return (
      <Text
        accessible
        accessibilityLabel={`${playText.chess.captured}: ${codes.length}`}
        numberOfLines={1}
        adjustsFontSizeToFit
        // Artwork, as on the board: sized by the board, not by Dynamic Type.
        allowFontScaling={false}
        style={{
          fontSize: glyph,
          lineHeight: Math.round(glyph * 1.2),
          opacity: 0.5,
          color: owner === local ? theme.colors.accent : theme.colors.text,
        }}
      >
        {codes.map((code) => GLYPH[code] ?? '').join('')}
      </Text>
    );
  };

  return (
    <View style={{ marginTop: theme.spacing.md, gap: theme.spacing.xs }}>
      {row(black, 1)}
      {row(white, 0)}
    </View>
  );
}

function describeSquare(
  index: number,
  piece: number,
  owner: string | null,
  local: string,
  nameFor: (player: string) => string,
): string {
  const where = playText.chess.square(squareName(index));
  if (piece === 0 || owner === null) return `${where}, ${playText.chess.emptySquare}`;
  const who = owner === local ? playText.room.you : nameFor(owner);
  const type = piece <= 6 ? piece : piece - 6;
  return `${where}, ${who}, ${playText.chess.piece[type] ?? ''}`;
}
