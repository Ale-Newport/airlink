import React from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import type { PlayerId } from '@airlink/games';
import {
  Avatar,
  Button,
  Label,
  SHEET_WIDTH,
  StatusDot,
  haptic,
  useTheme,
} from '../../ui/index.js';
import { playText } from './strings.js';

/**
 * The vocabulary every board is drawn from.
 *
 * Twelve games could easily have looked like twelve apps. They do not, because
 * every one of them uses the same surface, the same two inks, the same player
 * bar and the same hint line - so a chess board and a dartboard read as two
 * views of one product rather than two products.
 *
 * The two inks are the whole colour story. AirLink has ONE accent, so the
 * device's own player owns it and the opponent takes the strongest neutral in
 * the palette. That is the same convention as an outgoing and an incoming chat
 * bubble, it survives both schemes without a second thought, and it means no
 * game ever has to invent a colour.
 */

/** The smallest touch target Apple will defend, and so the smallest we ship. */
export const MIN_TARGET = 44;

/** A window whose shorter side is at least this is a tablet, not a phone. */
const TABLET_SIDE = 600;
/** How much larger than its phone size a board may grow on a tablet. */
const TABLET_GROWTH = 1.6;

/**
 * The largest a board may be drawn: `phoneMax` on a phone, more on a tablet.
 *
 * Every board was sized for a phone, and on a 13-inch iPad that size is a
 * stamp in the middle of the glass. On a tablet the cap grows, but only as
 * far as the height left after `chrome` (the player bar, gaps and hint)
 * allows, so a landscape iPad mini gets a little more and never a board that
 * runs off the bottom. It never drops below `phoneMax`, and on a phone it is
 * exactly `phoneMax`, so phones draw the same boards as before.
 */
export function useBoardCap(
  phoneMax: number,
  height: number,
  chrome: number,
): number {
  const window = useWindowDimensions();
  if (Math.min(window.width, window.height) < TABLET_SIDE) return phoneMax;
  return Math.max(
    phoneMax,
    Math.min(Math.round(phoneMax * TABLET_GROWTH), height - chrome),
  );
}

/**
 * The cell size and the board size for a grid of square cells.
 *
 * Every grid board had its own copy of this sum, and every copy went wrong the
 * same way: flexbox wraps a row on `>` and not on `>=`, so a row of cells that
 * comes to EXACTLY the inner width of the surface does not reliably fit in it.
 * One sub-pixel of rounding - or, as it was for months, a hairline border the
 * sum did not know about - sends the last column onto a line of its own, and
 * an 8x8 board is drawn as seven columns and a ragged ninth row.
 *
 * So the cell is floored to whole points and the board is sized back UP from
 * it, never the other way round: the surface is then precisely `columns`
 * cells, the gaps between them and its own padding, all whole numbers, and no
 * wider than the box it was given. It is fitted to both directions at once,
 * because the room does not scroll - a board sized from the width alone runs
 * off the bottom of a short box, which is exactly what a phone with the result
 * card showing is.
 *
 * `minCell` is a floor on the CELL. It wins over the box: a board whose cells
 * are its touch targets (Memory Duel) would rather overflow a cramped box than
 * shrink its cards below 44pt. Every other board leaves it at one point, which
 * only keeps the arithmetic positive.
 */
export function fitGrid({
  width,
  height,
  columns,
  rows = columns,
  gap,
  padding,
  minCell = 1,
}: {
  /** The widest the board may be, already capped. */
  width: number;
  /** The tallest the board may be, after the chrome around it. */
  height: number;
  columns: number;
  rows?: number;
  gap: number;
  /** Inside the surface, on every side. */
  padding: number;
  minCell?: number;
}): { cell: number; width: number; height: number } {
  const across = (width - padding * 2 - gap * (columns - 1)) / columns;
  const down = (height - padding * 2 - gap * (rows - 1)) / rows;
  const cell = Math.max(minCell, Math.floor(Math.min(across, down)));
  return {
    cell,
    width: cell * columns + gap * (columns - 1) + padding * 2,
    height: cell * rows + gap * (rows - 1) + padding * 2,
  };
}

export interface Ink {
  /** The device's own player. */
  readonly mine: string;
  /** Everybody else. */
  readonly theirs: string;
  /** A square, a cell, an empty seat. */
  readonly empty: string;
  /** The line around a board and between its cells. */
  readonly rule: string;
  /** The board itself. */
  readonly felt: string;
}

export function useInk(): Ink {
  const theme = useTheme();
  return {
    mine: theme.colors.accent,
    theirs: theme.colors.text,
    empty: theme.colors.surfaceElevated,
    rule: theme.colors.separator,
    felt: theme.colors.surface,
  };
}

/** The ink for one player, from the point of view of this device. */
export function inkFor(
  ink: Ink,
  player: PlayerId | null,
  local: PlayerId,
): string {
  if (player === null) return ink.empty;
  return player === local ? ink.mine : ink.theirs;
}

// ---------------------------------------------------------------------------
// Chrome around a board
// ---------------------------------------------------------------------------

/**
 * The two players, their scores, and a dot on whoever is to move.
 *
 * Deliberately not a "VS" banner. It is a status line: it answers "whose turn"
 * and "what is the score" at a glance and then gets out of the way.
 */
export function PlayerBar({
  players,
  local,
  turn,
  nameFor,
  scoreFor,
  captionFor,
  width,
}: {
  players: readonly PlayerId[];
  local: PlayerId;
  turn: PlayerId | null;
  nameFor: (player: PlayerId) => string;
  /** A number to show next to the name, or null for games without a running score. */
  scoreFor?: (player: PlayerId) => number | null;
  /** A word under the name: "Ready", "3 darts left". */
  captionFor?: (player: PlayerId) => string | null;
  /**
   * The width of the board underneath, so the bar lines up with it. On an iPad
   * a board stops growing long before the window does, and a bar running the
   * full width above a board half that size reads as two unrelated things.
   */
  width?: number;
}): React.JSX.Element {
  const theme = useTheme();
  const ink = useInk();

  return (
    <View
      style={{
        flexDirection: 'row',
        gap: theme.spacing.md,
        alignSelf: 'center',
        width: width ?? '100%',
        maxWidth: width ?? SHEET_WIDTH,
      }}
    >
      {players.map(player => {
        const isLocal = player === local;
        const name = isLocal ? playText.room.you : nameFor(player);
        const score = scoreFor?.(player) ?? null;
        const caption = captionFor?.(player) ?? null;
        const active = turn === player;
        return (
          <View
            key={player}
            accessible
            accessibilityLabel={[
              name,
              score === null ? null : `${playText.room.score} ${score}`,
              caption,
            ]
              .filter((part): part is string => typeof part === 'string')
              .join(', ')}
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              gap: theme.spacing.sm,
              paddingVertical: theme.spacing.sm,
              paddingHorizontal: theme.spacing.md,
              borderRadius: theme.radius.md,
              backgroundColor: active
                ? theme.colors.surfaceElevated
                : 'transparent',
            }}
          >
            <View
              style={{
                width: theme.spacing.xs,
                alignSelf: 'stretch',
                borderRadius: theme.radius.sm,
                backgroundColor: isLocal ? ink.mine : ink.theirs,
              }}
            />
            <View style={{ flex: 1 }}>
              <Label variant="footnote" numberOfLines={1}>
                {name}
              </Label>
              {/* A game that captions players keeps the line even when this
                  player has none, so a caption coming and going ("Another go")
                  does not grow the bar and shove the board under a finger. */}
              {captionFor ? (
                <Label variant="caption" tone="tertiary" numberOfLines={1}>
                  {caption ?? ' '}
                </Label>
              ) : null}
            </View>
            {score === null ? null : (
              <Label variant="headline" tone={isLocal ? 'accent' : 'primary'}>
                {score}
              </Label>
            )}
          </View>
        );
      })}
    </View>
  );
}

/**
 * The board itself: a quiet raised square with a hairline round it.
 *
 * `size` is computed by the renderer from the width the room hands it, never
 * measured, so the board is laid out correctly on its very first frame instead
 * of appearing at the wrong size and snapping.
 *
 * The hairline is drawn OVER the board, as an overlay that takes no touches,
 * rather than as the surface's own border. A border is inside the width in
 * React Native, so it took a hairline off each side of the space the cells had
 * been sized for - and since `fitGrid` sizes a row of cells to the inner width
 * exactly, that third of a point was enough to wrap the last column of
 * Reversi and Memory Duel onto a new row on every iPhone, and Tic-Tac-Toe's on
 * some iPads. Drawn on top, the line costs the layout nothing: the inside of
 * the surface is `size` less its padding, which is the number every renderer
 * computes with.
 */
export function BoardSurface({
  size,
  children,
  padded = true,
  style,
  accessibilityLabel,
}: {
  size: number;
  children: React.ReactNode;
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <View
      accessible={accessibilityLabel !== undefined}
      accessibilityLabel={accessibilityLabel}
      style={[
        {
          width: size,
          alignSelf: 'center',
          borderRadius: theme.radius.lg,
          backgroundColor: theme.colors.surface,
          padding: padded ? theme.spacing.sm : 0,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {children}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: theme.radius.lg,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: theme.colors.separator,
          },
        ]}
      />
    </View>
  );
}

/**
 * A row always as tall as one button, for a board whose button comes and goes.
 *
 * A Ready or Next button that appears only some of the time, on a board the
 * room centres vertically, slides the whole board by half a button each time
 * it comes or goes - usually just as the player's eye settles on it. An
 * invisible button, hidden from screen readers and touch, holds the height
 * whatever the text size; what is really there sits on top of it, centred.
 */
export function ButtonSlot({
  children,
}: {
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <View>
      <View
        style={{ opacity: 0 }}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Button title="Ready" onPress={() => undefined} />
      </View>
      {children ? (
        <View style={[StyleSheet.absoluteFill, { justifyContent: 'center' }]}>
          {children}
        </View>
      ) : null}
    </View>
  );
}

/** One line of quiet guidance under a board. Never shouts, never blocks. */
export function Hint({
  text,
  tone = 'tertiary',
}: {
  /** Null keeps the line, empty, so a hint that comes and goes does not move the board. */
  text: string | null | undefined;
  tone?: 'tertiary' | 'secondary';
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <Label
      variant="footnote"
      tone={tone}
      align="center"
      style={{ marginTop: theme.spacing.md }}
    >
      {text || ' '}
    </Label>
  );
}

/**
 * A square on a board.
 *
 * Cells are frequently smaller than 44pt - a chess square on a phone is about
 * 40 - so `hitSlop` makes up the difference rather than the board being drawn
 * too big to fit. Every cell carries its own label, because a screen reader
 * moving across a grid of unlabelled buttons is useless.
 */
export function Cell({
  size,
  onPress,
  disabled = false,
  accessibilityLabel,
  accessibilityState,
  style,
  children,
}: {
  size: number;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel: string;
  accessibilityState?: { disabled?: boolean; selected?: boolean };
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}): React.JSX.Element {
  const slop = Math.max(0, (MIN_TARGET - size) / 2);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{
        disabled: disabled || !onPress,
        ...accessibilityState,
      }}
      disabled={disabled || !onPress}
      hitSlop={slop}
      onPress={
        onPress
          ? () => {
              haptic('selection');
              onPress();
            }
          : undefined
      }
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
        pressed ? { opacity: 0.6 } : null,
      ]}
    >
      {children}
    </Pressable>
  );
}

/**
 * A pill of choices - a promotion piece, a brush, a ship.
 *
 * Small, quiet, and always at least 44pt tall, which is why it is a component
 * rather than five inline Pressables in five different renderers.
 */
export function ChipRow<T extends string | number>({
  options,
  value,
  onChange,
  labelFor,
  accessibilityLabelFor,
  disabled = false,
}: {
  options: readonly T[];
  value: T | null;
  onChange: (next: T) => void;
  labelFor: (option: T) => string;
  accessibilityLabelFor?: (option: T) => string;
  disabled?: boolean;
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <View
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
    >
      {options.map(option => {
        const selected = option === value;
        return (
          <Pressable
            key={String(option)}
            accessibilityRole="button"
            accessibilityLabel={
              accessibilityLabelFor?.(option) ?? labelFor(option)
            }
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            onPress={() => {
              haptic('selection');
              onChange(option);
            }}
            style={({ pressed }) => [
              {
                minHeight: MIN_TARGET,
                justifyContent: 'center',
                paddingHorizontal: theme.spacing.lg,
                borderRadius: theme.radius.pill,
                backgroundColor: selected
                  ? theme.colors.accent
                  : theme.colors.surfaceElevated,
                opacity: disabled ? 0.45 : 1,
              },
              pressed ? { opacity: 0.7 } : null,
            ]}
          >
            <Label variant="footnote" tone={selected ? 'onAccent' : 'primary'}>
              {labelFor(option)}
            </Label>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A person, for a waiting or a result state. */
export function FaceOff({
  players,
  local,
  nameFor,
}: {
  players: readonly PlayerId[];
  local: PlayerId;
  nameFor: (player: PlayerId) => string;
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: theme.spacing.lg,
      }}
    >
      {players.map(player => (
        <View
          key={player}
          style={{ alignItems: 'center', gap: theme.spacing.xs }}
        >
          {/* The initial is the player's own, "Y" for "You" is nobody's; the
              label under it is where "You" belongs. */}
          <Avatar
            name={nameFor(player) || playText.room.you}
            peerId={player}
            size={48}
          />
          <Label variant="footnote" tone="secondary" numberOfLines={1}>
            {player === local ? playText.room.you : nameFor(player)}
          </Label>
        </View>
      ))}
    </View>
  );
}

/** The dot the room uses to say the link is up, down or coming back. */
export function LiveDot({ live }: { live: boolean }): React.JSX.Element {
  return <StatusDot tone={live ? 'connected' : 'connecting'} />;
}
