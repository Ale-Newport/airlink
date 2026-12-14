import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, type GestureResponderEvent } from 'react-native';
import { Canvas, Circle, Line, Rect, select, vec } from '@shopify/react-native-skia';
import { useTheme } from '../../../ui/index.js';
import { Hint, PlayerBar, useBoardCap } from '../boardKit.js';
import { playText } from '../strings.js';
import { useFrameSignal, useInputResend, useSkiaGeometry, throttledInput } from '../realtime.js';
import type { GameRendererProps } from '../contract.js';
import { AIR_HOCKEY, airHockeyAimTarget, airHockeyView, predictMallet, type AirHockeyState } from '../gameTypes.js';

/**
 * Air Hockey.
 *
 * BOTH PLAYERS DEFEND THE BOTTOM. The rules give seat 0 the bottom goal and
 * seat 1 the top, and that never changes - but a guest sees the table FLIPPED,
 * so the goal under their thumb is always their own. The flip is a rendering
 * transform and nothing more: the coordinates that travel are always the
 * table's, so both devices are simulating the same game of air hockey seen from
 * opposite ends, exactly as two people sat at a real table would.
 *
 * INPUT IS A POSITION, NOT A FORCE. A mallet is dragged, so a touch is worth a
 * coordinate; the reducer clamps it to the player's own half and to a maximum
 * step per tick, which is what stops a mallet from teleporting through the puck.
 * The stream is throttled to the tick rate, because a finger produces touches
 * faster than the simulation can use them and every one of them would otherwise
 * become a packet.
 *
 * A GUEST'S OWN MALLET IS DRAWN UNDER ITS FINGER. Drawn from the host's
 * snapshots it would trail the finger by a round trip and an interpolation
 * delay; instead it walks toward the finger locally, the way `tick` walks it,
 * and is eased onto the host's only when the two disagree by more than lag
 * (`predictMallet`).
 */

const MAX_TABLE_WIDTH = 320;
/** The player bar, the gap under it and the hint line. */
const TABLE_CHROME = 110;
/** However short the box, the table is never narrower than this. */
const MIN_TABLE_WIDTH = 96;
/** One input per simulation tick. Anything faster is bytes nobody reads. */
const INPUT_INTERVAL_MS = 33;
/** How often the face-off number is redrawn. Four times a second reads as live. */
const COUNTDOWN_TICK_MS = 250;

interface HockeyGeometry {
  readonly puckX: number;
  readonly puckY: number;
  readonly puckR: number;
  readonly mineX: number;
  readonly mineY: number;
  readonly theirsX: number;
  readonly theirsY: number;
  readonly malletR: number;
}

const EMPTY: HockeyGeometry = {
  puckX: 0,
  puckY: 0,
  puckR: 0,
  mineX: 0,
  mineY: 0,
  theirsX: 0,
  theirsY: 0,
  malletR: 0,
};

export function AirHockeyTable({
  state,
  dispatch,
  local,
  players,
  nameFor,
  live,
  disabledReason,
  frames,
  elapsedMs,
  isHost,
  width,
  height,
}: GameRendererProps<AirHockeyState>): React.JSX.Element {
  const theme = useTheme();

  // A tall table: on a 4.7-inch phone, or with the result card under it, the
  // HEIGHT runs out first, and a table sized from the width alone ran off the
  // bottom of the screen. On a tablet it may grow past its phone size.
  const cap = useBoardCap(MAX_TABLE_WIDTH, height, TABLE_CHROME);
  const tableWidth = Math.round(
    Math.min(width, cap, Math.max(MIN_TABLE_WIDTH, (height - TABLE_CHROME) * (AIR_HOCKEY.WIDTH / AIR_HOCKEY.HEIGHT))),
  );
  const scale = tableWidth / AIR_HOCKEY.WIDTH;
  const tableHeight = AIR_HOCKEY.HEIGHT * scale;

  const seat = players.indexOf(local) === 1 ? 1 : 0;
  const flipped = seat === 1;

  /** Table y as drawn: a guest's half is mirrored to the bottom of the screen. */
  const drawY = useCallback(
    (y: number): number => (flipped ? AIR_HOCKEY.HEIGHT - y : y) * scale,
    [flipped, scale],
  );

  /**
   * The last point this player aimed at, in table units. The mallet keeps
   * walking to it after the finger lifts, exactly as `tick` walks it, so it is
   * kept until a goal sends both mallets home.
   */
  const target = useRef<{ x: number; y: number } | null>(null);
  /** A guest's own mallet as drawn, in table units; null until the first frame. */
  const drawn = useRef<{ x: number; y: number } | null>(null);
  /** Through a face-off no mallet moves; read by the frame projection below. */
  const frozen = useRef(true);

  const geometry = useSkiaGeometry<HockeyGeometry>(
    frames,
    useCallback(
      (raw: unknown, deltaMs: number): HockeyGeometry | null => {
        if (!raw) return null;
        const view = airHockeyView(raw as AirHockeyState, 0);
        const theirs = view.mallets[seat === 1 ? 0 : 1];
        let mine: { x: number; y: number } = view.mallets[seat === 1 ? 1 : 0];
        if (!isHost) {
          // The host draws its own simulation; a guest predicts its own mallet.
          mine = predictMallet(drawn.current, mine, target.current, seat, deltaMs, frozen.current);
          drawn.current = mine;
        }
        return {
          puckX: view.puck.x * scale,
          puckY: drawY(view.puck.y),
          puckR: view.puck.radius * scale,
          mineX: mine.x * scale,
          mineY: drawY(mine.y),
          theirsX: theirs.x * scale,
          theirsY: drawY(theirs.y),
          malletR: AIR_HOCKEY.MALLET_RADIUS * scale,
        };
      },
      [drawY, isHost, scale, seat],
    ),
    EMPTY,
  );

  const signal = useFrameSignal<string>(
    frames,
    useCallback((raw: unknown): string => {
      const s = raw as AirHockeyState | null;
      if (!s) return '0:0:0';
      return `${s.scores[0]}:${s.scores[1]}:${s.winnerIndex}`;
    }, []),
    `${state.scores[0]}:${state.scores[1]}:${state.winnerIndex}`,
  );
  const parts = signal.split(':');
  const scores: [number, number] = [Number(parts[0] ?? 0), Number(parts[1] ?? 0)];

  /**
   * The face-off clock.
   *
   * The authoritative deadline is `state.serveAt`, measured in the
   * simulation's own milliseconds - but that clock only reaches React when
   * something discrete happens, so reading it directly would show a number
   * that never moved. So the pause is timed locally instead, restarted
   * whenever the score changes (a goal) or the game begins, from the game's own
   * published constants. Both phones therefore count the same pause down at
   * the same rate, and nothing about the simulation depends on this number.
   */
  const [countdownMs, setCountdownMs] = useState(() => Math.max(0, state.serveAt - elapsedMs));
  const opened = useRef(false);

  // Read once, on the first run below: what is left of the pause the board
  // opened in. Not always the full face-off - a board can be put back on screen
  // mid-match, and counting three seconds down over a live puck (and holding
  // the predicted mallet still for them) is wrong.
  const openingLeft = useRef(Math.max(0, Math.min(AIR_HOCKEY.FACE_OFF_MS, state.serveAt - elapsedMs)));

  useEffect(() => {
    const total = opened.current ? AIR_HOCKEY.GOAL_PAUSE_MS : openingLeft.current;
    const first = !opened.current;
    opened.current = true;
    // A goal sends both mallets home, finger or no finger: the old aim is gone
    // from the host's board, so it is gone from the prediction too.
    if (!first) target.current = null;
    if (total <= 0) {
      setCountdownMs(0);
      frozen.current = false;
      return;
    }
    const until = Date.now() + total;
    setCountdownMs(total);
    frozen.current = true;
    const timer = setInterval(() => {
      const left = until - Date.now();
      if (left > 0) {
        setCountdownMs(left);
        return;
      }
      setCountdownMs(0);
      frozen.current = false;
      clearInterval(timer);
    }, COUNTDOWN_TICK_MS);
    return () => clearInterval(timer);
    // Restarted by a goal: `signal` carries the score, so a change in it is
    // exactly the moment a new pause begins.
  }, [signal]);

  const input = useMemo(
    () =>
      throttledInput<{ x: number; y: number }>(
        (payload) => dispatch('aim', payload),
        INPUT_INTERVAL_MS,
      ),
    [dispatch],
  );
  useEffect(() => () => input.stop(), [input]);

  const liveRef = useRef(live);
  liveRef.current = live;

  const aim = useCallback(
    (event: GestureResponderEvent) => {
      if (!liveRef.current) return;
      const { locationX, locationY } = event.nativeEvent;
      const x = locationX / scale;
      const onScreen = locationY / scale;
      const y = flipped ? AIR_HOCKEY.HEIGHT - onScreen : onScreen;
      // Rounded to a whole table unit: the wire form is an integer, and a
      // fractional target would be quantised on the way out anyway.
      const point = { x: Math.round(x), y: Math.round(y) };
      target.current = point;
      input.push(point);
    },
    [flipped, input, scale],
  );

  // An aim lost while the link was down leaves the host's mallet heading for
  // somewhere the finger left long ago; once the host's board has disagreed
  // for longer than an aim takes to land, the last point goes out again.
  // Compared as the reducer clamps and stores it.
  useInputResend<{ x: number; y: number }>(frames, live, {
    wanted: () => target.current,
    held: (raw) => {
      const mallet = (raw as AirHockeyState).mallets[seat];
      return mallet ? { x: mallet.tx, y: mallet.ty } : null;
    },
    same: (a, b) => {
      const aimed = airHockeyAimTarget(seat, a.x, a.y);
      return aimed.x === b.x && aimed.y === b.y;
    },
    send: (point) => dispatch('aim', point),
  });

  const goalWidth = (AIR_HOCKEY.GOAL_MAX_X - AIR_HOCKEY.GOAL_MIN_X) * scale;
  const goalX = AIR_HOCKEY.GOAL_MIN_X * scale;

  return (
    <View>
      <PlayerBar
        players={players}
        local={local}
        turn={null}
        nameFor={nameFor}
        scoreFor={(player) => scores[players.indexOf(player) === 1 ? 1 : 0] ?? 0}
      />

      <View style={{ height: theme.spacing.md }} />

      <View
        accessible
        accessibilityLabel={playText.airHockey.table}
        accessibilityHint={playText.airHockey.dragHint}
        accessibilityValue={{ text: `${scores[0]} ${scores[1]}` }}
        style={{
          width: tableWidth,
          height: tableHeight,
          alignSelf: 'center',
          borderRadius: theme.radius.lg,
          overflow: 'hidden',
          backgroundColor: theme.colors.surface,
        }}
        onStartShouldSetResponder={() => live}
        onMoveShouldSetResponder={() => live}
        // Once this board has the gesture it keeps it. A drag on a table is a
        // move, never a scroll and never a navigation.
        onResponderTerminationRequest={() => false}
        onResponderGrant={aim}
        onResponderMove={aim}
      >
        <Canvas style={{ flex: 1 }}>
          <Line
            p1={vec(0, tableHeight / 2)}
            p2={vec(tableWidth, tableHeight / 2)}
            color={theme.colors.separator}
            strokeWidth={1}
          />
          <Circle
            cx={tableWidth / 2}
            cy={tableHeight / 2}
            r={AIR_HOCKEY.MALLET_RADIUS * scale}
            color={theme.colors.separator}
            style="stroke"
            strokeWidth={1}
          />
          {/* The goal mouths. The near one is the accent because it is the one
              that costs this player a point. */}
          <Rect x={goalX} y={tableHeight - 4} width={goalWidth} height={4} color={theme.colors.accent} />
          <Rect x={goalX} y={0} width={goalWidth} height={4} color={theme.colors.text} />

          <Circle
            cx={select(geometry, 'theirsX')}
            cy={select(geometry, 'theirsY')}
            r={select(geometry, 'malletR')}
            color={theme.colors.text}
          />
          <Circle
            cx={select(geometry, 'mineX')}
            cy={select(geometry, 'mineY')}
            r={select(geometry, 'malletR')}
            color={theme.colors.accent}
          />
          <Circle
            cx={select(geometry, 'puckX')}
            cy={select(geometry, 'puckY')}
            r={select(geometry, 'puckR')}
            color={theme.colors.textSecondary}
          />
        </Canvas>
      </View>

      {/* A board that cannot be played says so first: the local face-off clock
          restarts on any change of score, and the WINNING goal is a change of
          score, so it would otherwise count down to a game that is over. */}
      {disabledReason ? (
        <Hint text={disabledReason} />
      ) : countdownMs > 0 ? (
        <Hint text={playText.airHockey.faceOff(Math.ceil(countdownMs / 1000))} tone="secondary" />
      ) : (
        <Hint text={playText.airHockey.dragHint} />
      )}
    </View>
  );
}
