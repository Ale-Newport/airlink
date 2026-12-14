import React, { useEffect, useRef, useState } from 'react';
import { Pressable, View, type GestureResponderEvent } from 'react-native';
import { Button, Label, haptic, useTheme } from '../../../ui/index.js';
import { ButtonSlot, Hint, PlayerBar } from '../boardKit.js';
import { playText } from '../strings.js';
import type { GameRendererProps } from '../contract.js';
import {
  MAX_TAP_MS,
  NOT_TAPPED,
  NO_TIME,
  REACTION_NOBODY,
  REACTION_NO_ROUND,
  ROUNDS_TO_PLAY,
  ReactionPhase,
  isFalseStart,
  reactionPhase,
  type ReactionState,
} from '../gameTypes.js';

/**
 * Reaction.
 *
 * The one game whose whole point is a number this device measures itself.
 *
 * A turn-based reducer has no clock - `context.elapsedMs` is always zero - so
 * the countdown to green cannot live in the state, and does not: the state
 * carries `greenAtMs`, an offset drawn from the shared seed, and each device
 * starts its own stopwatch the moment it sees the round arm. Both phones
 * therefore turn green at the same offset from their own start, and each
 * reports a time measured entirely on the finger that made it. The link's
 * latency never enters the measurement, which is exactly why the rules compare
 * REPORTED times and refuse to decide the round on which packet landed first.
 *
 * The screen is the button. A target smaller than the whole panel would measure
 * how well someone can aim rather than how fast they can move.
 *
 * WHAT IS TIMED IS THE TOUCH, FROM THE GREEN THE PLAYER SAW. Three things used
 * to sit between the two and were counted as reaction time:
 *
 *  - the finger LIFTING: `onPress` fires on release, a hundred milliseconds or
 *    more after contact. The tap is taken on contact (`onPressIn`), at the
 *    touch's own timestamp, so a busy JavaScript thread does not add its lag;
 *  - the timer being LATE: `setTimeout` is a minimum, not an appointment, and
 *    a busy thread fires it late - while the stopwatch already runs. The time
 *    is measured from the moment the green was actually put on the screen, and
 *    reported on the shared scale as `greenAtMs` plus that;
 *  - a touch in that late window, after the green was due but before it was
 *    shown, read as a perfectly good reaction. Whatever the clock says, a tap
 *    on red is a false start, and is reported as one.
 *
 * The rules decide false starts from the reported time alone (`isFalseStart`),
 * so both phones reach the same verdict; this screen only has to report a time
 * that means what the rules think it means.
 */

/** A monotonic clock: the wall clock can be stepped by time sync mid-round. */
function clock(): number {
  // Typed by hand: the app's lib settings carry no DOM, and React Native
  // provides `performance.now()` as a global regardless.
  const perf = (globalThis as { performance?: { now?: () => number } })
    .performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
}

/**
 * How long ago the finger actually landed, from the touch's own timestamp.
 *
 * The timestamp is on the platform's uptime clock, which is the clock
 * `performance.now()` reads on both platforms; should it not be on some build,
 * the difference is nonsense and is ignored rather than trusted.
 */
function touchAge(event: GestureResponderEvent | undefined): number {
  const stamp = event?.nativeEvent.timestamp;
  if (typeof stamp !== 'number' || !Number.isFinite(stamp)) return 0;
  const age = clock() - stamp;
  return age > 0 && age < MAX_TOUCH_AGE_MS ? age : 0;
}

/** More than this between touch and handler is a clock mismatch, not lag. */
const MAX_TOUCH_AGE_MS = 250;

/**
 * The target's height.
 *
 * Big enough that the thumb cannot miss it while the eye is on the colour, and
 * short enough that the round's times still sit on the screen underneath it.
 */
const PANEL_HEIGHT = 240;
/** The player bar, the round line, the Ready button, last round's times. */
const CHROME_HEIGHT = 230;
/** The same with no Ready button under the panel. */
const CHROME_NO_BUTTON = 170;
/** Never shorter than two thumbs. */
const MIN_PANEL_HEIGHT = 96;

export function ReactionBoard({
  state,
  dispatch,
  local,
  players,
  nameFor,
  live,
  disabledReason,
  height,
}: GameRendererProps<ReactionState>): React.JSX.Element {
  const theme = useTheme();

  const seat = players.indexOf(local);
  const phase = reactionPhase(state);
  // Shorter on a small phone, and under the result card at the end of a match.
  // The same while red or green as while arming: the Ready button's slot is
  // kept (see below), so the target neither grows nor moves as the round starts.
  const chrome =
    phase === ReactionPhase.OVER ? CHROME_NO_BUTTON : CHROME_HEIGHT;
  const panelHeight = Math.max(
    MIN_PANEL_HEIGHT,
    Math.min(PANEL_HEIGHT, height - chrome),
  );
  const armed = state.greenAtMs > 0;

  /** When THIS device saw the round arm, on `clock()`. The origin of every time it reports. */
  const armedAt = useRef<number | null>(null);
  /** When the green was actually put on this screen, on `clock()`; null while red. */
  const greenShownAt = useRef<number | null>(null);
  const [green, setGreen] = useState(false);

  useEffect(() => {
    greenShownAt.current = null;
    if (!armed) {
      armedAt.current = null;
      setGreen(false);
      return;
    }
    armedAt.current = clock();
    setGreen(false);
    const timer = setTimeout(() => {
      setGreen(true);
      haptic('impactMedium');
    }, state.greenAtMs);
    return () => clearTimeout(timer);
    // `round` is in the list so a second round with an identical wait still
    // restarts the stopwatch rather than reusing the first round's.
  }, [armed, state.greenAtMs, state.round]);

  // The green is on the screen once React has committed it - which, on a busy
  // thread, is later than the timer asked for. Times are measured from here.
  useEffect(() => {
    if (green && greenShownAt.current === null) greenShownAt.current = clock();
  }, [green]);

  const myTap = state.taps[seat] ?? NOT_TAPPED;
  const iAmReady = state.ready[seat] === true;
  const waiting = armed && myTap !== NOT_TAPPED;

  const tap = (event?: GestureResponderEvent): void => {
    const startedAt = armedAt.current;
    if (startedAt === null || myTap !== NOT_TAPPED || !live) return;
    const touchedAt = clock() - touchAge(event);
    const shownAt = greenShownAt.current;
    const measured =
      shownAt !== null && touchedAt >= shownAt
        ? state.greenAtMs + (touchedAt - shownAt)
        : // Before the green was on the screen: a false start, whatever the
          // stopwatch says - the timer may simply have been late.
          Math.min(touchedAt - startedAt, state.greenAtMs - 1);
    const atMs = Math.min(MAX_TAP_MS, Math.max(0, Math.round(measured)));
    haptic(isFalseStart(state.greenAtMs, atMs) ? 'error' : 'success');
    dispatch('tap', { atMs });
  };

  return (
    <View>
      <PlayerBar
        players={players}
        local={local}
        turn={null}
        nameFor={nameFor}
        scoreFor={player => state.wins[players.indexOf(player)] ?? 0}
        captionFor={player => {
          const index = players.indexOf(player);
          const best = state.best[index] ?? NO_TIME;
          return best === NO_TIME
            ? null
            : `${playText.reaction.best} ${playText.reaction.yourTime(best)}`;
        }}
      />

      <View style={{ height: theme.spacing.md }} />

      <Label variant="footnote" tone="tertiary" align="center">
        {playText.reaction.round(
          Math.min(state.round + 1, ROUNDS_TO_PLAY),
          ROUNDS_TO_PLAY,
        )}
      </Label>

      <View style={{ height: theme.spacing.md }} />

      {/* A decided match is a scoreboard, not a target. Leaving the live panel
          up would put a full-height red "Wait…" - the one alarming colour in
          the app - directly above a card that says the game is over, and hand
          the user a target that cannot be tapped. */}
      {phase === ReactionPhase.OVER ? (
        <Panel
          tone="idle"
          label={playText.room.gameOver}
          height={panelHeight}
        />
      ) : phase === ReactionPhase.ARMING ? (
        <View style={{ gap: theme.spacing.md }}>
          <Panel
            tone="idle"
            label={playText.reaction.holdOn}
            height={panelHeight}
          />
          <ButtonSlot>
            {iAmReady ? (
              <Hint text={playText.reaction.waitingOthers} />
            ) : (
              <Button
                title={playText.reaction.ready}
                onPress={() => dispatch('ready', null)}
                disabled={!live}
                disabledReason={disabledReason ?? undefined}
              />
            )}
          </ButtonSlot>
        </View>
      ) : (
        <View style={{ gap: theme.spacing.md }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={playText.reaction.tapTarget}
            accessibilityHint={
              green ? playText.reaction.tapNow : playText.reaction.holdOn
            }
            accessibilityState={{ disabled: waiting || !live }}
            disabled={waiting || !live}
            // On contact, not on release: see the note at the top.
            onPressIn={tap}
            // VoiceOver and TalkBack activate rather than touch, and an activation
            // never reaches `onPressIn`: without this the target was dead to them.
            accessibilityActions={[{ name: 'activate' }]}
            onAccessibilityAction={event => {
              if (event.nativeEvent.actionName === 'activate') tap();
            }}
          >
            <Panel
              height={panelHeight}
              tone={waiting ? 'idle' : green ? 'go' : 'wait'}
              label={
                waiting
                  ? playText.reaction.reported
                  : green
                  ? playText.reaction.tapNow
                  : playText.reaction.holdOn
              }
            />
          </Pressable>
          <ButtonSlot />
        </View>
      )}

      <View style={{ height: theme.spacing.lg }} />

      <RoundResult
        state={state}
        players={players}
        local={local}
        nameFor={nameFor}
      />
    </View>
  );
}

/**
 * The panel.
 *
 * Green is the app's `connected` token and red is `danger` - the only two
 * colours in the palette that already mean "go" and "stop", so the game borrows
 * the app's vocabulary instead of introducing traffic lights of its own. This
 * is the one screen where `danger` is not an error: it is an instruction not to
 * move yet, and the words on it say so.
 */
function Panel({
  tone,
  label,
  height,
}: {
  tone: 'idle' | 'wait' | 'go';
  label: string;
  height: number;
}): React.JSX.Element {
  const theme = useTheme();
  const background =
    tone === 'go'
      ? theme.colors.connected
      : tone === 'wait'
      ? theme.colors.danger
      : theme.colors.surfaceElevated;
  return (
    <View
      testID="reaction-panel"
      style={{
        height,
        borderRadius: theme.radius.xl,
        backgroundColor: background,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Label variant="title" tone={tone === 'idle' ? 'secondary' : 'onAccent'}>
        {label}
      </Label>
    </View>
  );
}

/** Last round's times, once there is a last round. */
function RoundResult({
  state,
  players,
  local,
  nameFor,
}: {
  state: ReactionState;
  players: readonly string[];
  local: string;
  nameFor: (player: string) => string;
}): React.JSX.Element | null {
  const theme = useTheme();
  if (state.lastWinner === REACTION_NO_ROUND) return null;

  return (
    <View style={{ gap: theme.spacing.xs }}>
      <Label variant="footnote" tone="secondary" align="center">
        {state.lastWinner === REACTION_NOBODY
          ? playText.reaction.roundToNobody
          : nameOf(players[state.lastWinner] ?? '', local, nameFor)}
      </Label>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'center',
          gap: theme.spacing.lg,
        }}
      >
        {players.map((player, index) => {
          const time = state.lastReactions[index] ?? NO_TIME;
          // No time means a false start - except for the one who took the
          // round: they won it on the other's false start without tapping.
          const shown =
            time !== NO_TIME
              ? playText.reaction.yourTime(time)
              : index === state.lastWinner
              ? playText.reaction.noTime
              : playText.reaction.falseStart;
          return (
            <Label key={player} variant="caption" tone="tertiary">
              {`${nameOf(player, local, nameFor)} ${shown}`}
            </Label>
          );
        })}
      </View>
    </View>
  );
}

function nameOf(
  player: string,
  local: string,
  nameFor: (player: string) => string,
): string {
  return player === local ? playText.room.you : nameFor(player);
}
