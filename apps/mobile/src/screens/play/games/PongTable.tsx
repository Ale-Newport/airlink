import React, { useCallback, useEffect, useRef } from 'react';
import { Pressable, View } from 'react-native';
import { Canvas, Circle, Rect, RoundedRect, select } from '@shopify/react-native-skia';
import { Label, haptic, useTheme } from '../../../ui/index.js';
import { Hint, MIN_TARGET, PlayerBar } from '../boardKit.js';
import { playText } from '../strings.js';
import { useFrameSignal, useInputResend, useSkiaGeometry } from '../realtime.js';
import type { GameRendererProps } from '../contract.js';
import {
  PONG_FIELD_H,
  PONG_FIELD_W,
  PONG_WIN_SCORE,
  PongPhase,
  pongView,
  predictPaddleY,
  type PongDir,
  type PongState,
} from '../gameTypes.js';

/**
 * Pong.
 *
 * The first of the three continuous games, and the template for the other two.
 *
 * WHAT MOVES AND WHERE. The ball and the two paddles are written into a single
 * Reanimated shared value once per frame and read by Skia on the UI thread, so
 * the picture keeps its pace through anything React is doing. The score is a
 * discrete event and goes through React, once, when it changes.
 *
 * WHAT TRAVELS. A direction: -1, 0 or 1. Nothing else. The host runs the
 * authoritative simulation and ships snapshots; a guest draws an interpolated
 * view of the last few, which is why a paddle never stutters on a link that
 * delivers in bursts - except its OWN paddle, which it moves itself from the
 * thumb (`predictPaddleY`), because a paddle that answers a press a fifth of a
 * second late is not one anybody can play.
 *
 * WHY BUTTONS AND NOT A DRAG. A paddle in this game has a SPEED, not a
 * position - `tick` moves it by `dir` - so a drag would have to be turned back
 * into a direction and would fight the simulation. Two large targets under the
 * thumb are also the only control that works while the other hand is holding a
 * tray table down.
 */

const TABLE_ASPECT = PONG_FIELD_H / PONG_FIELD_W;
/**
 * The player bar, the serve button, the paddle buttons, the gaps between them
 * and a hint: what the table has to leave room for. Measured at the default
 * text size, with a little to spare.
 */
const TABLE_CHROME = 250;
/** The same once the match is decided: the buttons have gone. */
const FINISHED_CHROME = 110;
/** However short the box, the table is never narrower than this. */
const MIN_TABLE_WIDTH = 160;

interface PongGeometry {
  readonly ballX: number;
  readonly ballY: number;
  readonly ballR: number;
  readonly leftY: number;
  readonly rightY: number;
  readonly paddleW: number;
  readonly paddleH: number;
  readonly leftX: number;
  readonly rightX: number;
}

const EMPTY: PongGeometry = {
  ballX: 0,
  ballY: 0,
  ballR: 0,
  leftY: 0,
  rightY: 0,
  paddleW: 0,
  paddleH: 0,
  leftX: 0,
  rightX: 0,
};

export function PongTable({
  state,
  dispatch,
  local,
  players,
  nameFor,
  isHost,
  live,
  disabledReason,
  frames,
  width,
  height,
}: GameRendererProps<PongState>): React.JSX.Element {
  const theme = useTheme();

  // Sized from the height as well as the width: a 4.7-inch phone, or a
  // finished match with the result card under it, is short before it is
  // narrow, and a table drawn to the full width pushed the paddle buttons off
  // the bottom of the screen.
  const decided = state.score[0] >= PONG_WIN_SCORE || state.score[1] >= PONG_WIN_SCORE;
  const chrome = decided ? FINISHED_CHROME : TABLE_CHROME;
  const tableWidth = Math.round(Math.min(width, Math.max(MIN_TABLE_WIDTH, (height - chrome) / TABLE_ASPECT)));
  const tableHeight = Math.round(tableWidth * TABLE_ASPECT);
  const scale = tableWidth / PONG_FIELD_W;

  const seat = players.indexOf(local) === 1 ? 1 : 0;

  /**
   * The direction the thumbs are asking for, from the buttons held down. The
   * last one pressed wins, so rolling from Up onto Down does not stop the
   * paddle when Up is let go.
   */
  const held = useRef<PongDir[]>([]);
  const wantDir = useRef<PongDir>(0);
  /** A guest's own paddle as drawn, in field units; null until the first frame. */
  const drawnY = useRef<number | null>(null);
  const liveRef = useRef(live);
  liveRef.current = live;

  const geometry = useSkiaGeometry<PongGeometry>(
    frames,
    useCallback(
      (raw: unknown, deltaMs: number): PongGeometry | null => {
        if (!raw) return null;
        const state = raw as PongState;
        const view = pongView(state);
        let leftY = view.paddles[0].y;
        let rightY = view.paddles[1].y;
        if (!isHost) {
          // The host draws its own simulation, so its paddle is already where
          // its thumb put it. A guest predicts its own (see `predictPaddleY`).
          // Nothing moves on a frozen field, nor while the link is down: the
          // host stops simulating then, and so do the snapshots.
          const moving =
            liveRef.current &&
            state.phase === PongPhase.RALLY &&
            state.score[0] < PONG_WIN_SCORE &&
            state.score[1] < PONG_WIN_SCORE;
          const y = predictPaddleY(drawnY.current, state.paddles[seat], wantDir.current, deltaMs, moving);
          drawnY.current = y;
          const top = y - view.paddles[seat].h / 2;
          if (seat === 0) leftY = top;
          else rightY = top;
        }
        return {
          ballX: view.ball.x * scale,
          ballY: view.ball.y * scale,
          ballR: view.ball.r * scale,
          leftX: view.paddles[0].x * scale,
          rightX: view.paddles[1].x * scale,
          leftY: leftY * scale,
          rightY: rightY * scale,
          paddleW: view.paddles[0].w * scale,
          paddleH: view.paddles[0].h * scale,
        };
      },
      [isHost, scale, seat],
    ),
    EMPTY,
  );

  /**
   * The three discrete facts about a rally, packed into one string.
   *
   * They change a handful of times a minute, so watching them costs one
   * comparison per frame and re-renders React only when a point is scored or
   * the ball is put back in play.
   */
  const signal = useFrameSignal<string>(
    frames,
    useCallback((raw: unknown): string => {
      const s = raw as PongState | null;
      if (!s) return '0:0:0:0';
      return `${s.score[0]}:${s.score[1]}:${s.phase}:${s.serveBy}`;
    }, []),
    `${state.score[0]}:${state.score[1]}:${state.phase}:${state.serveBy}`,
  );

  const parts = signal.split(':');
  const scores: [number, number] = [Number(parts[0] ?? 0), Number(parts[1] ?? 0)];
  const serving = Number(parts[2] ?? 0) === PongPhase.SERVE;
  const serveBy = Number(parts[3] ?? 0);
  const myServe = serving && serveBy === seat;

  const matchOver = scores[0] >= PONG_WIN_SCORE || scores[1] >= PONG_WIN_SCORE;

  const send = useCallback((dir: PongDir) => dispatch('input', { dir }), [dispatch]);

  /**
   * A change of direction goes out whether or not the link is up.
   *
   * It used to be dropped while the link was down - and a release is a change
   * of direction, so a thumb lifted during a short outage left the paddle
   * running, on the host's board and on this one, until the thumb pressed
   * again. Sent anyway, it is applied here at once (the host's own paddle
   * stops; a guest's stops on its screen), and `useInputResend` below puts it
   * on the host's board once the link is back.
   */
  const steer = useCallback(
    (dir: PongDir) => {
      if (wantDir.current === dir) return;
      wantDir.current = dir;
      send(dir);
    },
    [send],
  );
  const press = useCallback(
    (dir: PongDir) => {
      held.current = [...held.current.filter((d) => d !== dir), dir];
      steer(dir);
    },
    [steer],
  );
  const release = useCallback(
    (dir: PongDir) => {
      held.current = held.current.filter((d) => d !== dir);
      steer(held.current[held.current.length - 1] ?? 0);
    },
    [steer],
  );

  // A dropped link disables the buttons, and a button disabled under a thumb is
  // not guaranteed to report the thumb lifting. Let go of everything instead:
  // the host stops simulating while the link is down anyway, and a thumb still
  // pressing when it returns presses again.
  useEffect(() => {
    if (live) return;
    held.current = [];
    steer(0);
  }, [live, steer]);

  // The host's board is what both phones play on: when it has disagreed with
  // the thumb for longer than an input takes to arrive, say it again.
  useInputResend<PongDir>(frames, live, {
    wanted: () => wantDir.current,
    held: (raw) => (raw as PongState).paddles[seat]?.dir ?? null,
    same: (a, b) => a === b,
    send,
  });

  // Letting go of the screen must stop the paddle even if the release never
  // arrives as an event - unmounting mid-press would otherwise leave it moving.
  useEffect(
    () => () => {
      dispatch('input', { dir: 0 });
    },
    [dispatch],
  );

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
        accessibilityLabel={playText.pong.table}
        accessibilityValue={{ text: `${scores[0]} ${scores[1]}` }}
        style={{
          width: tableWidth,
          height: tableHeight,
          alignSelf: 'center',
          borderRadius: theme.radius.lg,
          overflow: 'hidden',
          backgroundColor: theme.colors.surface,
        }}
      >
        <Canvas style={{ flex: 1 }}>
          {/* The halfway line, drawn as a column of ticks rather than a dash
              pattern so it costs no path and reads the same on both schemes. */}
          {Array.from({ length: 12 }, (_, i) => (
            <Rect
              key={i}
              x={tableWidth / 2 - 1}
              y={(tableHeight / 12) * i + tableHeight / 48}
              width={2}
              height={tableHeight / 24}
              color={theme.colors.separator}
            />
          ))}
          <RoundedRect
            x={select(geometry, 'leftX')}
            y={select(geometry, 'leftY')}
            width={select(geometry, 'paddleW')}
            height={select(geometry, 'paddleH')}
            r={4}
            color={seat === 0 ? theme.colors.accent : theme.colors.text}
          />
          <RoundedRect
            x={select(geometry, 'rightX')}
            y={select(geometry, 'rightY')}
            width={select(geometry, 'paddleW')}
            height={select(geometry, 'paddleH')}
            r={4}
            color={seat === 1 ? theme.colors.accent : theme.colors.text}
          />
          <Circle
            cx={select(geometry, 'ballX')}
            cy={select(geometry, 'ballY')}
            r={select(geometry, 'ballR')}
            color={theme.colors.text}
          />
        </Canvas>
      </View>

      <View style={{ height: theme.spacing.md }} />

      {/* The serve slot is held for the whole match, serving or not, so the
          table does not jump when the Serve button gives way to a line of
          text, or to nothing once the ball is in play. */}
      {matchOver ? null : (
        <View style={{ minHeight: MIN_TARGET + 4, justifyContent: 'center' }}>
          {serving ? (
            myServe ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={playText.pong.serve}
                accessibilityState={{ disabled: !live }}
                disabled={!live}
                onPress={() => {
                  haptic('impactMedium');
                  dispatch('serve', null);
                }}
                style={({ pressed }) => [
                  {
                    minHeight: MIN_TARGET + 4,
                    borderRadius: theme.radius.md,
                    backgroundColor: theme.colors.accent,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: live ? 1 : 0.45,
                  },
                  pressed ? { opacity: 0.75 } : null,
                ]}
              >
                <Label variant="headline" tone="onAccent">
                  {playText.pong.serve}
                </Label>
              </Pressable>
            ) : (
              <Hint text={playText.pong.theirServe(nameFor(players[seat === 0 ? 1 : 0] ?? local))} />
            )
          ) : null}
        </View>
      )}

      {/* A decided match has nothing left to steer, and on a small phone the
          result card needs the room the two buttons would take. */}
      {matchOver ? null : (
        <>
          <View style={{ height: theme.spacing.md }} />
          <View style={{ flexDirection: 'row', gap: theme.spacing.md }}>
            <PaddleButton title={playText.pong.up} live={live} onDown={() => press(-1)} onUp={() => release(-1)} />
            <PaddleButton title={playText.pong.down} live={live} onDown={() => press(1)} onUp={() => release(1)} />
          </View>
        </>
      )}

      {disabledReason ? <Hint text={disabledReason} /> : null}
    </View>
  );
}

/**
 * A hold-to-move target.
 *
 * `onPressIn`/`onPressOut` rather than `onPress`, because a paddle is held, not
 * tapped - and `onPressOut` fires when a finger slides off the button as well
 * as when it lifts, which is what stops a paddle running into the wall.
 */
function PaddleButton({
  title,
  live,
  onDown,
  onUp,
}: {
  title: string;
  live: boolean;
  onDown: () => void;
  onUp: () => void;
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !live }}
      disabled={!live}
      onPressIn={onDown}
      onPressOut={onUp}
      style={({ pressed }) => [
        {
          flex: 1,
          minHeight: MIN_TARGET + 20,
          borderRadius: theme.radius.md,
          backgroundColor: pressed ? theme.colors.accentMuted : theme.colors.surfaceElevated,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: live ? 1 : 0.45,
        },
      ]}
    >
      <Label variant="headline" tone={live ? 'primary' : 'tertiary'}>
        {title}
      </Label>
    </Pressable>
  );
}
