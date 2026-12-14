import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import { Button, Label, haptic, useTheme } from '../../../ui/index.js';
import { BoardSurface, Hint, MIN_TARGET, PlayerBar, useBoardCap } from '../boardKit.js';
import { playText } from '../strings.js';
import type { GameRendererProps } from '../contract.js';
import {
  MIN_WORD_LENGTH,
  WORD_GRID_SIZE,
  neighbours,
  scoreForLength,
  wordDuelScores,
  type WordDuelState,
} from '../gameTypes.js';

/**
 * Word Duel.
 *
 * Sixteen letters, both players hunting the same grid at the same time, and a
 * word both of them find cancels out - so the game is not about finding words,
 * it is about finding the ones they missed.
 *
 * THE TRACE. A finger dragged across the grid is turned into a path of cell
 * indices by hit-testing against a fixed pitch rather than by measuring
 * anything, so it works on the very first touch. A cell joins the path only if
 * `neighbours` says it touches the previous one - the same adjacency the
 * reducer checks, imported from the game rather than re-derived here, so the
 * trace can never draw a word the rules would refuse.
 *
 * The hit test reads `locationX`, which React Native measures from the view
 * the touch actually landed on - and that used to be whichever letter tile was
 * under the finger, not the grid. So every position came out relative to a
 * tile, always inside the first cell, and a drag across the board traced one
 * letter or none. The tiles are therefore `pointerEvents="none"`: the grid is
 * the only thing a touch can land on, and its coordinates are the ones the
 * pitch is measured in.
 *
 * THE COLUMN FITS THE BOX. The grid is sized from the height left once every
 * other row has been counted, and the list of words found is a fixed-height
 * window that scrolls, so a long list cannot push "I'm done" off the bottom of
 * a small phone. The list scrolls on its own, below the grid, so it never
 * competes with a trace for the touch.
 *
 * A word already found is left visibly on the board's list rather than hidden,
 * because the interesting information at the end of a round is which words were
 * shared and therefore cancelled.
 */

/** How near a tile's middle a moving finger must be to add it, in tiles. */
const TRACE_RADIUS = 0.4;
const MAX_BOARD = 340;
/** How far the room lets Dynamic Type grow a board's text. GameShell's BOARD_TEXT_SCALE. */
const BOARD_TEXT_SCALE = 1.35;
/** Rows of found words shown at once. More scroll. */
const WORD_ROWS = 2;

interface Feedback {
  readonly text: string;
  readonly at: number;
}

/** How long a word - or a refusal - stays under the grid. */
const FEEDBACK_MS = 1600;

export function WordDuelBoard({
  state,
  dispatch,
  local,
  players,
  nameFor,
  live,
  disabledReason,
  width,
  height,
}: GameRendererProps<WordDuelState>): React.JSX.Element {
  const theme = useTheme();
  const textScale = Math.min(BOARD_TEXT_SCALE, Math.max(1, useWindowDimensions().fontScale));
  const type = theme.typography;

  /*
   * Every row that is not the grid, added up from the type that draws it, at
   * the size the system text setting will actually draw it. The grid gets the
   * rest. It used to get the width and nothing else, which on a 375 x 667 phone
   * left "I'm done" below the bottom of the screen with no way to reach it.
   */
  const iAmDone = state.finishedBy.includes(local);
  const roundOver = state.finishedBy.length >= state.players.length;
  const canPlay = live && !iAmDone;

  const chipH = theme.spacing.xs * 2 + type.footnote.lineHeight * textScale;
  const wordsH = chipH * WORD_ROWS + theme.spacing.sm * (WORD_ROWS - 1);
  const buttonH = theme.spacing.md * 2 + 4 + type.headline.lineHeight * textScale;
  const chrome =
    theme.spacing.sm * 2 +
    (type.footnote.lineHeight + type.caption.lineHeight) * textScale + // player bar
    theme.spacing.md * 2 +
    type.title2.lineHeight * textScale + // the word being traced
    theme.spacing.md +
    type.footnote.lineHeight * textScale + // hint
    theme.spacing.md +
    type.caption.lineHeight * textScale + // "Your words"
    theme.spacing.sm +
    wordsH +
    theme.spacing.md +
    // "I'm done" and the reason under it, gone once I have finished.
    (iAmDone ? 0 : buttonH + theme.spacing.xs + type.footnote.lineHeight * textScale);
  const cap = useBoardCap(MAX_BOARD, height, chrome);
  // Never below four touch targets across while it can be traced: a grid too
  // small to trace is worse than one that leaves the scene a few points short.
  // Once nobody can trace it that floor only pushes the column past its box -
  // on a 375 x 667 phone with the result card up, the score ran into the header.
  const floor = canPlay ? MIN_TARGET * WORD_GRID_SIZE + theme.spacing.sm * 2 : 0;
  const board = Math.max(floor, Math.min(width, cap, height - chrome));
  const inner = board - theme.spacing.sm * 2;
  const pitch = inner / WORD_GRID_SIZE;

  const [path, setPath] = useState<readonly number[]>([]);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  // Mirrors `path` for the responder callbacks, which fire far faster than
  // React re-renders and must not read a stale closure.
  const pathRef = useRef<readonly number[]>([]);


  // A refusal that never leaves reads as a permanent state rather than an
  // answer to what was just traced.
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [feedback]);

  const totals = useMemo(() => wordDuelScores(state), [state]);
  const mine = useMemo(
    () => state.submissions.filter((s) => s.player === local),
    [state.submissions, local],
  );
  /*
   * Which of MY words cancel, by the reducer's rule rather than a simpler one.
   * Only words found while both players were still hunting can cancel (see
   * `openUntil` in the rules), so a word the late finisher found afterwards
   * still scores for them - and still scores for the early finisher who had it
   * first. Counting every submission, as this used to, faded such a word as
   * "Both found it" while the score beside it said otherwise.
   */
  const cancelled = useMemo(() => {
    const boundary = state.openUntil < 0 ? state.submissions.length : state.openUntil;
    const holders = new Map<string, Set<string>>();
    state.submissions.slice(0, boundary).forEach((s) => {
      const set = holders.get(s.word) ?? new Set<string>();
      set.add(s.player);
      holders.set(s.word, set);
    });
    const out = new Set<string>();
    state.submissions.slice(0, boundary).forEach((s) => {
      if (s.player === local && (holders.get(s.word)?.size ?? 0) >= state.players.length) out.add(s.word);
    });
    return out;
  }, [local, state.openUntil, state.players.length, state.submissions]);

  // `strict` is for a finger already moving. A diagonal drag crosses the
  // point where four letters meet, and a finger is never exactly on the
  // diagonal, so the plain grid square under it there is as likely to be one of
  // the two letters beside the path as the one it is heading for - which then
  // joins the word, because it touches the last letter. So while moving, a
  // letter only joins once the finger is well inside it, near its middle.
  const cellAt = useCallback(
    (event: GestureResponderEvent, strict: boolean): number | null => {
      const { locationX, locationY } = event.nativeEvent;
      const col = Math.floor(locationX / pitch);
      const row = Math.floor(locationY / pitch);
      if (col < 0 || row < 0 || col >= WORD_GRID_SIZE || row >= WORD_GRID_SIZE) return null;
      if (strict) {
        const dx = locationX / pitch - col - 0.5;
        const dy = locationY / pitch - row - 0.5;
        if (Math.hypot(dx, dy) > TRACE_RADIUS) return null;
      }
      return row * WORD_GRID_SIZE + col;
    },
    [pitch],
  );

  const extend = useCallback((cell: number | null) => {
    if (cell === null) return;
    const current = pathRef.current;
    const last = current[current.length - 1];
    if (last === cell) return;
    // Backing up over the previous letter undoes it, which is how every word
    // game of this shape behaves and what people try first when they misdraw.
    if (current.length >= 2 && current[current.length - 2] === cell) {
      const shorter = current.slice(0, current.length - 1);
      pathRef.current = shorter;
      setPath(shorter);
      return;
    }
    if (current.includes(cell)) return;
    if (last !== undefined && !neighbours(last).includes(cell)) return;
    const next = [...current, cell];
    pathRef.current = next;
    setPath(next);
    haptic('selection');
  }, []);

  const finishTrace = useCallback(() => {
    const traced = pathRef.current;
    pathRef.current = [];
    setPath([]);
    if (traced.length === 0) return;
    const word = traced.map((cell) => state.grid[cell] ?? '').join('');
    if (word.length < MIN_WORD_LENGTH) {
      setFeedback({ text: playText.wordDuel.tooShort, at: Date.now() });
      return;
    }
    if (mine.some((s) => s.word === word)) {
      setFeedback({ text: playText.wordDuel.alreadyFound, at: Date.now() });
      return;
    }
    // The reducer is the dictionary. It refuses anything that is not a word, so
    // there is no second word list here to disagree with it.
    const accepted = dispatch('submit', { word, path: [...traced] });
    if (accepted) haptic('success');
    setFeedback({ text: accepted ? word.toUpperCase() : playText.wordDuel.notAWord, at: Date.now() });
  }, [dispatch, mine, state.grid]);

  /** Drop a trace without submitting it. See `onResponderTerminate`. */
  const abandonTrace = useCallback(() => {
    pathRef.current = [];
    setPath([]);
  }, []);

  const traced = useMemo(() => new Set(path), [path]);
  const tracedWord = path.map((cell) => state.grid[cell] ?? '').join('');

  return (
    <View>
      {/* As wide as the grid can get, not as the grid is: squeezed by the result
          card, a bar the grid's width cut "Finished" to "Finis...". */}
      <PlayerBar width={Math.min(width, Math.max(board, MAX_BOARD))}
        players={players}
        local={local}
        turn={null}
        nameFor={nameFor}
        scoreFor={(player) => totals.get(player) ?? 0}
        captionFor={(player) =>
          state.finishedBy.includes(player) ? playText.wordDuel.finished : null
        }
      />

      <View style={{ height: theme.spacing.md }} />

      <Label variant="title2" align="center" tone={path.length > 0 ? 'accent' : 'tertiary'}>
        {path.length > 0 ? tracedWord.toUpperCase() : feedback?.text ?? ' '}
      </Label>

      <View style={{ height: theme.spacing.md }} />

      <BoardSurface size={board}>
        <View
          accessible={false}
          style={{ width: inner, height: inner, flexDirection: 'row', flexWrap: 'wrap' }}
          onStartShouldSetResponder={() => canPlay}
          onMoveShouldSetResponder={() => canPlay}
          onResponderGrant={(event) => extend(cellAt(event, false))}
          onResponderMove={(event) => extend(cellAt(event, true))}
          onResponderRelease={finishTrace}
          // A TERMINATED gesture is not a finished one. It used to run the same
          // handler as a lift, so a trace interrupted by the page scrolling
          // underneath it submitted whatever letters had been touched so far -
          // a half-word, sent to the other phone, counted against you. Nothing
          // can steal the gesture now, and if the system takes it anyway the
          // trace is simply abandoned.
          onResponderTerminate={abandonTrace}
          onResponderTerminationRequest={() => false}
        >
          {state.grid.map((letter, index) => {
            const inPath = traced.has(index);
            return (
              <View
                key={index}
                // The grid takes every touch itself; see "THE TRACE" above.
                pointerEvents="none"
                // The grid is one control, not sixteen: a screen reader cannot
                // trace a path, so each letter is read as text and the words
                // found are the part that is navigable.
                accessible
                accessibilityLabel={letter.toUpperCase()}
                style={{
                  width: pitch,
                  height: pitch,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <View
                  style={{
                    width: pitch - theme.spacing.xs,
                    height: pitch - theme.spacing.xs,
                    borderRadius: theme.radius.md,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: inPath ? theme.colors.accent : theme.colors.surfaceElevated,
                  }}
                >
                  <Label variant="title2" tone={inPath ? 'onAccent' : 'primary'}>
                    {letter.toUpperCase()}
                  </Label>
                </View>
              </View>
            );
          })}
        </View>
      </BoardSurface>

      {/* Once both have finished nobody is being waited for any more, and
          "waiting for your friend" under a finished round is a small lie. */}
      <Hint
        text={
          roundOver
            ? disabledReason ?? playText.room.gameFinished
            : iAmDone
            ? playText.wordDuel.waitingOther
            : playText.wordDuel.hint
        }
      />

      <View style={{ height: theme.spacing.md }} />

      <Label variant="caption" tone="tertiary" style={{ width: board, alignSelf: 'center' }}>
        {playText.wordDuel.yourWords.toUpperCase()}
      </Label>
      <ScrollView
        style={{ height: wordsH, width: board, alignSelf: 'center', marginTop: theme.spacing.sm }}
        contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
      >
        {mine.length === 0 ? (
          <Label variant="footnote" tone="tertiary">
            {playText.wordDuel.nothingYet}
          </Label>
        ) : (
          mine.map((submission) => {
            const shared = cancelled.has(submission.word);
            return (
              <View
                key={submission.word}
                accessible
                accessibilityLabel={`${submission.word}, ${
                  shared ? playText.wordDuel.shared : playText.wordDuel.points(scoreForLength(submission.word.length))
                }`}
                style={{
                  paddingHorizontal: theme.spacing.md,
                  paddingVertical: theme.spacing.xs,
                  borderRadius: theme.radius.pill,
                  backgroundColor: theme.colors.surfaceElevated,
                  opacity: shared ? 0.5 : 1,
                }}
              >
                <Label variant="footnote" tone={shared ? 'tertiary' : 'primary'}>
                  {submission.word.toUpperCase()}
                </Label>
              </View>
            );
          })
        )}
      </ScrollView>

      <View style={{ height: theme.spacing.md }} />

      {iAmDone ? null : (
        <Button
          title={playText.wordDuel.finish}
          variant="secondary"
          onPress={() => dispatch('finish', null)}
          disabled={!live}
          disabledReason={disabledReason ?? undefined}
          style={{ width: board, alignSelf: 'center' }}
        />
      )}
    </View>
  );
}
