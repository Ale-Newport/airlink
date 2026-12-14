import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Platform,
  Pressable,
  TextInput,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type ViewInstance,
} from 'react-native';
import { screenText } from '@airlink/core';
import { safetyCopy } from '../../../safety/copy.js';
import { presentGameText } from '../../../safety/present.js';
import { Canvas, Path, Skia, type SkPath } from '@shopify/react-native-skia';
import { Button, Divider, Label, SHEET_WIDTH, haptic, useTheme } from '../../../ui/index.js';
import { ChipRow, MIN_TARGET, PlayerBar, useBoardCap } from '../boardKit.js';
import { playText } from '../strings.js';
import type { GameRendererProps } from '../contract.js';
import type { PlayerId } from '@airlink/games';
import {
  DRAW_MAX_COORD,
  GuessKind,
  MAX_GUESS_LENGTH,
  MAX_POINTS_PER_STROKE,
  currentDrawer,
  currentWord,
  drawingIsFinished,
  type DrawAndGuessState,
} from '../gameTypes.js';

/**
 * Draw and Guess.
 *
 * WHAT TRAVELS IS A STROKE, NOT A PICTURE. Each stroke is a flat list of
 * integer coordinates on a fixed 0-1000 grid, so it is a few dozen bytes and it
 * redraws at any size on any screen. An image would be tens of kilobytes and
 * would arrive after the round was over.
 *
 * THE WORD IS ON BOTH DEVICES AND THAT IS FINE. With no server there is nowhere
 * else to keep it: `currentWord` derives it from the shared seed, and the
 * guesser's screen simply does not ask for it. What the rules DO protect is the
 * feed - a correct or nearly-correct guess travels with its text stripped,
 * because that feed is rendered on every device and would otherwise hand the
 * answer to everyone the moment one person got it.
 *
 * A stroke is buffered locally while the finger is down and sent once on lift.
 * Sending per touch would be a packet every few milliseconds, and the reducer
 * only cares about finished strokes. A stroke long enough to reach the
 * protocol's point cap is sent in pieces as it goes, each starting where the
 * last one ended, so the line on screen never stops following the finger.
 *
 * THE ROUND CLOCK IS ON THE PHONES, NOT IN THE STATE. A turn-based game has no
 * clock in its reducer (see `endRound` in the rules), so each phone counts the
 * round down from the moment it saw the round start, and the drawer's phone
 * sends `endRound` when it reaches zero. The two clocks differ by a radio trip,
 * which nobody can see; a guess that crosses the drawer's `endRound` is put
 * right by the room, which keeps the host's order.
 *
 * NOTHING HERE SCROLLS, SO EVERYTHING IS BUDGETED. The canvas, the controls
 * and the guess feed are sized from the height the room hands over, the
 * canvas first. The guesser's field sits ABOVE the canvas, and while the
 * keyboard is up the budget is the space above the keyboard rather than the
 * room's box - so the field is never typed into blind and the drawing shrinks
 * to stay in view rather than disappearing behind the keys.
 */

const MAX_CANVAS = 360;
/** A canvas smaller than this is not worth drawing on; the budget never goes below it. */
const MIN_CANVAS = 96;
const BRUSH_WIDTHS = [2, 4, 8] as const;
type BrushWidth = (typeof BRUSH_WIDTHS)[number];
/**
 * The palette. Sixteen indices exist in the protocol; the five here are the
 * app's own tokens, because a drawing that comes back in colours the app does
 * not otherwise use looks like it came from somewhere else.
 */
const PALETTE_KEYS = ['text', 'accent', 'connected', 'warning', 'danger'] as const;
/**
 * How far the finger must travel before a point is kept, in grid units.
 *
 * A touch stream delivers a point per frame, which is both far more detail than
 * a drawing needs and a re-render per frame. Eight units is about three screen
 * pixels: invisible in the line, and it keeps most strokes inside the
 * protocol's point cap in one piece.
 */
const MIN_POINT_GAP = 8;

/** How long a round lasts. Long enough for "photosynthesis", short enough to keep moving. */
export const ROUND_SECONDS = 80;
/** How often the countdown redraws. Once a second is all a seconds display needs. */
const CLOCK_TICK_MS = 1000;

/** How far the room lets Dynamic Type grow a board's text. GameShell's BOARD_TEXT_SCALE. */
const BOARD_TEXT_SCALE = 1.35;
/** Line heights at 1x, from the theme. Everything here is budgeted, not measured. */
const LINE = { caption: 16, footnote: 18, headline: 22, title2: 28 } as const;
/** PlayerBar's own vertical padding around its two lines. */
const PLAYER_BAR_PADDING = 16;
/** Button's minimum height, which is also the guess field's. */
const BUTTON_ROW = 48;
/** Button's two vertical paddings, which a grown headline line pushes past the minimum. */
const BUTTON_PADDING = 28;
/** More of the feed than this is history nobody reads mid-round. */
const FEED_MAX_ROWS = 6;
/** A guesser always gets at least this many feed rows before the canvas grows. */
const FEED_MIN_ROWS = 2;
/** A title2 glyph is a little over half its size wide on average. */
const TITLE_CHAR_WIDTH = 0.6;


export function DrawAndGuessBoard({
  state,
  dispatch,
  local,
  players,
  nameFor,
  live,
  disabledReason,
  width,
  height,
}: GameRendererProps<DrawAndGuessState>): React.JSX.Element {
  const theme = useTheme();
  const textScale = Math.min(BOARD_TEXT_SCALE, Math.max(1, useWindowDimensions().fontScale));
  const line = (variant: keyof typeof LINE): number => LINE[variant] * textScale;

  const drawer = currentDrawer(state);
  const iAmDrawer = drawer === local;
  const seat = players.indexOf(local);
  const solved = state.solved[seat] === true;
  const finished = drawingIsFinished(state);
  // The word of the round that just ended. Every phone can derive it - see
  // the header - and once its round is over it is no secret from anybody.
  const lastWord = state.round > 0 ? wordOfRound(state, state.round - 1) : null;

  const [colorIndex, setColorIndex] = useState(0);
  const [brush, setBrush] = useState<BrushWidth>(BRUSH_WIDTHS[1]);
  const [guess, setGuess] = useState('');
  /** The stroke in progress, in grid units. Committed on lift. */
  const wetPoints = useRef<number[]>([]);
  const [wet, setWet] = useState<readonly number[]>([]);

  const palette = PALETTE_KEYS.map((key) => theme.colors[key]);

  // -- the round clock ------------------------------------------------------

  const secondsLeft = useRoundClock(state.round, finished);
  const timeUp = secondsLeft === 0;
  /** The round this phone already ended, so expiry sends exactly one endRound. */
  const endedRound = useRef<number | null>(null);
  useEffect(() => {
    if (!timeUp || !iAmDrawer || !live || finished || endedRound.current === state.round) return;
    endedRound.current = state.round;
    dispatch('endRound', null);
  }, [dispatch, finished, iAmDrawer, live, state.round, timeUp]);

  // -- the vertical budget --------------------------------------------------

  const rootRef = useRef<ViewInstance>(null);
  const keyboardTop = useKeyboardTop();
  const [rootTop, setRootTop] = useState<number | null>(null);
  useEffect(() => {
    if (keyboardTop === null) return;
    rootRef.current?.measureInWindow((_x, y) => setRootTop(y));
  }, [keyboardTop]);
  const typing = keyboardTop !== null && rootTop !== null && !iAmDrawer && !finished;
  // While the keyboard is up the board lays itself out in the space above it,
  // from the top of the room's box down; the root is pinned to that top so the
  // measurement it was taken from stays true.
  const room = typing ? Math.min(height, keyboardTop - rootTop - theme.spacing.sm) : height;

  const title = finished
    ? finalResult(state, players, local, nameFor)
    : iAmDrawer
    ? playText.drawAndGuess.youDraw(currentWord(state) ?? '')
    : playText.drawAndGuess.theyDraw(drawer === null ? '' : nameFor(drawer));
  const titleLines = title.length * LINE.title2 * TITLE_CHAR_WIDTH * textScale > width ? 2 : 1;

  const playerBar = PLAYER_BAR_PADDING + line('footnote') + line('caption');
  const buttonRow = Math.max(BUTTON_ROW, BUTTON_PADDING + line('headline'));
  const showBar = !typing;
  const showLastWord = lastWord !== null && !typing;
  const above =
    (showBar ? playerBar + theme.spacing.md : 0) +
    line('footnote') +
    theme.spacing.xs +
    line('title2') * titleLines +
    (showLastWord ? theme.spacing.xs + line('footnote') : 0) +
    theme.spacing.md;
  const controls = finished
    ? 0
    : iAmDrawer
    ? // swatches, brushes, buttons, and the one line that says why they are dead
      theme.spacing.md + MIN_TARGET + theme.spacing.md + MIN_TARGET + theme.spacing.md + buttonRow +
      theme.spacing.xs + line('footnote')
    : buttonRow + theme.spacing.md;
  const feedRow = line('footnote') + theme.spacing.xs;
  const feedHead = theme.spacing.lg + 1 + theme.spacing.md + line('caption') + theme.spacing.sm;
  // A guesser needs to see the last couple of guesses to avoid repeating them;
  // the drawer needs the canvas more, and gets the feed only if it fits.
  const minFeed = typing || finished || iAmDrawer ? 0 : feedHead + FEED_MIN_ROWS * feedRow;

  const cap = useBoardCap(MAX_CANVAS, height, 0);
  const canvas = finished
    ? 0
    : Math.floor(Math.max(MIN_CANVAS, Math.min(width, cap, room - above - controls - minFeed)));
  const scale = canvas / DRAW_MAX_COORD;
  const feedRows =
    typing || finished
      ? 0
      : Math.max(0, Math.min(FEED_MAX_ROWS, Math.floor((room - above - controls - canvas - feedHead) / feedRow)));
  // Buttons and the field follow the canvas on a phone, and stop at a
  // dialog's width on a tablet rather than stretching across the glass.
  const column = Math.min(width, Math.max(canvas, SHEET_WIDTH));

  // -- drawing --------------------------------------------------------------

  const toGrid = useCallback(
    (event: GestureResponderEvent): [number, number] => {
      const x = Math.round(event.nativeEvent.locationX / scale);
      const y = Math.round(event.nativeEvent.locationY / scale);
      const clamp = (v: number): number => (v < 0 ? 0 : v > DRAW_MAX_COORD ? DRAW_MAX_COORD : v);
      return [clamp(x), clamp(y)];
    },
    [scale],
  );

  const extend = useCallback(
    (event: GestureResponderEvent) => {
      const [x, y] = toGrid(event);
      const points = wetPoints.current;
      const lastX = points[points.length - 2];
      const lastY = points[points.length - 1];
      if (lastX !== undefined && lastY !== undefined) {
        if (Math.abs(lastX - x) < MIN_POINT_GAP && Math.abs(lastY - y) < MIN_POINT_GAP) return;
      }
      // The protocol caps a stroke, and the reducer would refuse the whole of
      // an over-long one. So a full stroke is sent as it stands and a new one
      // starts from its last point: the two meet exactly, and the finger never
      // finds the pen has stopped. It used to simply stop drawing here.
      if (points.length >= MAX_POINTS_PER_STROKE * 2 && lastX !== undefined && lastY !== undefined) {
        dispatch('stroke', { points: [...points], color: colorIndex, width: brush });
        wetPoints.current = [lastX, lastY];
      }
      wetPoints.current.push(x, y);
      setWet([...wetPoints.current]);
    },
    [brush, colorIndex, dispatch, toGrid],
  );

  const commit = useCallback(() => {
    const points = wetPoints.current;
    wetPoints.current = [];
    setWet([]);
    if (points.length < 4) return;
    dispatch('stroke', { points, color: colorIndex, width: brush });
  }, [brush, colorIndex, dispatch]);

  /**
   * Throw the stroke in progress away unsent. See `onResponderTerminate`. A
   * long stroke may already have sent its earlier pieces; those stay, as any
   * finished stroke does.
   */
  const abandon = useCallback(() => {
    wetPoints.current = [];
    setWet([]);
  }, []);

  const paths = useMemo(
    () => state.strokes.map((stroke) => ({ path: toPath(stroke.points, scale), stroke })),
    [scale, state.strokes],
  );
  const wetPath = useMemo(() => (wet.length >= 4 ? toPath(wet, scale) : null), [scale, wet]);

  // -- guessing -------------------------------------------------------------

  const canGuess = live && !solved && !finished;

  const send = (): void => {
    const text = guess.trim();
    if (text.length === 0 || !canGuess) return;
    // A wrong guess is shown to the other player, so it is a message.
    const screened = screenText(text, 'game');
    if (!screened.allowed) {
      haptic('warning');
      Alert.alert(safetyCopy.filter.sendTitle, safetyCopy.filter.sendBody(screened.category));
      return;
    }
    setGuess('');
    haptic('impactLight');
    dispatch('guess', { text });
  };

  /** Never a dead control without a reason: the room's, or the rules'. */
  const drawNote = disabledReason ?? (state.strokes.length === 0 ? playText.drawAndGuess.nothingToUndo : null);
  const guessPlaceholder = disabledReason ?? (solved ? playText.drawAndGuess.solved : playText.drawAndGuess.guessPlaceholder);

  const roundLine = finished
    ? playText.room.gameOver
    : `${playText.drawAndGuess.round(state.round + 1, state.totalRounds)} · ${
        timeUp ? playText.drawAndGuess.timeUp : playText.drawAndGuess.clock(secondsLeft)
      }`;

  return (
    <View
      ref={rootRef}
      style={{ height, justifyContent: typing ? 'flex-start' : 'center' }}
    >
      <View style={{ width: column, alignSelf: 'center' }}>
        {showBar ? (
          <>
            <PlayerBar
              players={players}
              local={local}
              turn={drawer}
              nameFor={nameFor}
              scoreFor={(player) => state.scores[players.indexOf(player)] ?? 0}
              captionFor={(player) =>
                state.solved[players.indexOf(player)] === true ? playText.drawAndGuess.solved : null
              }
            />
            <View style={{ height: theme.spacing.md }} />
          </>
        ) : null}

        <Label
          variant="footnote"
          tone={timeUp && !finished ? 'danger' : 'tertiary'}
          align="center"
          numberOfLines={1}
          accessibilityLabel={
            finished
              ? undefined
              : `${playText.drawAndGuess.round(state.round + 1, state.totalRounds)}, ${
                  timeUp ? playText.drawAndGuess.timeUp : playText.drawAndGuess.clockLabel(secondsLeft)
                }`
          }
        >
          {roundLine}
        </Label>
        <Label variant="title2" align="center" numberOfLines={2} style={{ marginTop: theme.spacing.xs }}>
          {title}
        </Label>
        {showLastWord && lastWord !== null ? (
          <Label
            variant="footnote"
            tone="connected"
            align="center"
            numberOfLines={1}
            style={{ marginTop: theme.spacing.xs }}
          >
            {playText.drawAndGuess.itWas(lastWord)}
          </Label>
        ) : null}

        <View style={{ height: theme.spacing.md }} />

        {!finished && !iAmDrawer ? (
          <View style={{ flexDirection: 'row', gap: theme.spacing.sm, marginBottom: theme.spacing.md }}>
            <TextInput
              accessibilityLabel={playText.drawAndGuess.guessPlaceholder}
              accessibilityState={{ disabled: !canGuess }}
              placeholder={guessPlaceholder}
              placeholderTextColor={theme.colors.textTertiary}
              value={guess}
              onChangeText={setGuess}
              onSubmitEditing={send}
              // Keep the keyboard between guesses: the next one usually follows.
              submitBehavior="submit"
              editable={canGuess}
              maxLength={MAX_GUESS_LENGTH}
              returnKeyType="send"
              autoCorrect={false}
              maxFontSizeMultiplier={BOARD_TEXT_SCALE}
              style={{
                flex: 1,
                height: BUTTON_ROW,
                paddingHorizontal: theme.spacing.md,
                borderRadius: theme.radius.md,
                backgroundColor: theme.colors.surfaceElevated,
                color: theme.colors.text,
                fontSize: theme.typography.body.fontSize,
                opacity: canGuess ? 1 : 0.6,
              }}
            />
            {/* No `disabledReason` here: it would draw under a narrow button
                and grow the row. The field's placeholder says why instead. */}
            <Button
              title={playText.drawAndGuess.guessSend}
              onPress={send}
              disabled={!canGuess || guess.trim().length === 0}
            />
          </View>
        ) : null}
      </View>

      {finished ? null : (
        <View
          accessible
          accessibilityLabel={playText.drawAndGuess.canvas}
          style={{
            width: canvas,
            height: canvas,
            alignSelf: 'center',
            borderRadius: theme.radius.lg,
            overflow: 'hidden',
            backgroundColor: theme.colors.surface,
          }}
          onStartShouldSetResponder={() => iAmDrawer && live && !finished}
          onMoveShouldSetResponder={() => iAmDrawer && live && !finished}
          onResponderGrant={extend}
          onResponderMove={extend}
          onResponderRelease={commit}
          // As in Word Duel: an interrupted stroke is discarded rather than sent
          // as a half-drawn line. Nothing above can interrupt it any more either.
          onResponderTerminate={abandon}
          onResponderTerminationRequest={() => false}
        >
          <Canvas style={{ flex: 1 }}>
            {paths.map((entry, index) => (
              <Path
                key={index}
                path={entry.path}
                style="stroke"
                strokeWidth={entry.stroke.width}
                strokeCap="round"
                strokeJoin="round"
                color={palette[entry.stroke.color % palette.length] ?? theme.colors.text}
              />
            ))}
            {wetPath ? (
              <Path
                path={wetPath}
                style="stroke"
                strokeWidth={brush}
                strokeCap="round"
                strokeJoin="round"
                color={palette[colorIndex] ?? theme.colors.text}
              />
            ) : null}
          </Canvas>
        </View>
      )}

      <View style={{ width: column, alignSelf: 'center' }}>
        {!finished && iAmDrawer ? (
          <View style={{ marginTop: theme.spacing.md, gap: theme.spacing.md }}>
            <View style={{ flexDirection: 'row', gap: theme.spacing.sm, justifyContent: 'center' }}>
              {palette.map((color, index) => (
                <Swatch
                  key={index}
                  color={color}
                  selected={index === colorIndex}
                  label={playText.drawAndGuess.colour(index + 1)}
                  onPress={() => setColorIndex(index)}
                />
              ))}
            </View>
            <View style={{ alignItems: 'center' }}>
              <ChipRow
                options={BRUSH_WIDTHS}
                value={brush}
                onChange={setBrush}
                labelFor={(w) => playText.drawAndGuess.brush(w)}
              />
            </View>
            <View>
              <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
                <Button
                  title={playText.drawAndGuess.undo}
                  variant="secondary"
                  style={{ flexGrow: 1 }}
                  onPress={() => dispatch('undo', null)}
                  disabled={!live || state.strokes.length === 0}
                />
                <Button
                  title={playText.drawAndGuess.clear}
                  variant="secondary"
                  style={{ flexGrow: 1 }}
                  onPress={() => dispatch('clear', null)}
                  disabled={!live || state.strokes.length === 0}
                />
                <Button
                  title={playText.drawAndGuess.endRound}
                  variant="ghost"
                  // Each button starts from its own label's width and the
                  // spare room is shared out: three equal thirds of a phone
                  // are too narrow for "End round", which wrapped.
                  style={{ flexGrow: 1 }}
                  onPress={() => dispatch('endRound', null)}
                  disabled={!live}
                />
              </View>
              {/* One line for the whole row, reserved whether or not there is
                  anything to say, so the row never pushes the feed about. The
                  buttons' own reasons would have drawn two copies of the same
                  sentence, each under a third of the width. */}
              <Label
                variant="footnote"
                tone="tertiary"
                align="center"
                numberOfLines={1}
                style={{ marginTop: theme.spacing.xs, minHeight: line('footnote') }}
              >
                {drawNote ?? ''}
              </Label>
            </View>
          </View>
        ) : null}

        {feedRows > 0 ? (
          <>
            <View style={{ height: theme.spacing.lg }} />
            <Divider />
            <View style={{ height: theme.spacing.md }} />
            <Label variant="caption" tone="tertiary">
              {playText.drawAndGuess.guessesTitle.toUpperCase()}
            </Label>
            <View style={{ gap: theme.spacing.xs, marginTop: theme.spacing.sm }}>
              {state.guesses.length === 0 ? (
                <Label variant="footnote" tone="tertiary" numberOfLines={1}>
                  {playText.drawAndGuess.noGuesses}
                </Label>
              ) : (
                // Newest first, and only as many as fit: the feed is history,
                // and the scene does not scroll to show more of it.
                state.guesses
                  .slice(-feedRows)
                  .reverse()
                  .map((entry, index) => {
                    const who = players[entry.player] ?? '';
                    const name = who === local ? playText.room.you : nameFor(who);
                    const body =
                      entry.kind === GuessKind.CORRECT
                        ? playText.drawAndGuess.gotIt
                        : entry.kind === GuessKind.CLOSE
                        ? playText.drawAndGuess.close
                        : presentGameText(entry.text);
                    return (
                      <Label
                        key={`${state.guesses.length - index}-${entry.text}`}
                        variant="footnote"
                        numberOfLines={1}
                        tone={entry.kind === GuessKind.WRONG ? 'secondary' : 'connected'}
                      >
                        {`${name}: ${body}`}
                      </Label>
                    );
                  })
              )}
            </View>
          </>
        ) : null}

      </View>
    </View>
  );
}

/**
 * The word of round `round`, for a round that is over.
 *
 * `currentWord` is the one word lookup this screen is given, so it is asked
 * about a copy of the state wound back to that round. It is a projection of
 * the shared state, the same on both phones, and decides nothing.
 */
function wordOfRound(state: DrawAndGuessState, round: number): string | null {
  return currentWord({ ...state, round });
}

/** The title once every round has been played: who won, in words. */
function finalResult(
  state: DrawAndGuessState,
  players: readonly PlayerId[],
  local: PlayerId,
  nameFor: (player: PlayerId) => string,
): string {
  const scoreOf = (player: PlayerId): number => state.scores[state.players.indexOf(player)] ?? 0;
  let best = -1;
  for (const player of players) best = Math.max(best, scoreOf(player));
  const top = players.filter((player) => scoreOf(player) === best);
  if (top.length === players.length) return playText.drawAndGuess.tie;
  if (top.length === 1) {
    const [only] = top;
    return only === local ? playText.drawAndGuess.youWon : playText.drawAndGuess.theyWon(nameFor(only as PlayerId));
  }
  return playText.drawAndGuess.shared(top.map((player) => (player === local ? playText.room.you : nameFor(player))).join(' & '));
}

/**
 * Whole seconds left in `round`, counted on this phone from the moment it saw
 * the round begin. Restarts with every new round; stops once the game is over.
 */
function useRoundClock(round: number, finished: boolean): number {
  const [startedAt, setStartedAt] = useState(() => ({ round, at: Date.now() }));
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const at = Date.now();
    setStartedAt((held) => (held.round === round ? held : { round, at }));
    setNow(at);
  }, [round]);

  useEffect(() => {
    if (finished) return;
    const timer = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, [finished]);

  // A render between the round changing and the effect above catching up
  // shows a full clock rather than the last round's nearly empty one.
  if (startedAt.round !== round) return ROUND_SECONDS;
  const left = ROUND_SECONDS * 1000 - (now - startedAt.at);
  return left <= 0 ? 0 : Math.ceil(left / 1000);
}

/**
 * Where the top of the keyboard is, in window coordinates, or null when it is
 * down. iOS gets the "will" events so the board moves with the keyboard rather
 * than after it; Android only fires the "did" pair - and with adjustResize the
 * room's box has already shrunk there, so the budget above simply agrees.
 */
function useKeyboardTop(): number | null {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, (event) => setTop(event.endCoordinates.screenY));
    const hide = Keyboard.addListener(hideEvent, () => setTop(null));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return top;
}

/** A flat [x, y, x, y, ...] list, scaled into a Skia path. */
function toPath(points: readonly number[], scale: number): SkPath {
  const path = Skia.Path.Make();
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = (points[i] as number) * scale;
    const y = (points[i + 1] as number) * scale;
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  return path;
}

function Swatch({
  color,
  selected,
  label,
  onPress,
}: {
  color: string;
  selected: boolean;
  label: string;
  onPress: () => void;
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        width: MIN_TARGET,
        height: MIN_TARGET,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View
        style={{
          width: selected ? 30 : 24,
          height: selected ? 30 : 24,
          borderRadius: theme.radius.pill,
          backgroundColor: color,
          borderWidth: selected ? 2 : 0,
          borderColor: theme.colors.background,
        }}
      />
    </Pressable>
  );
}
