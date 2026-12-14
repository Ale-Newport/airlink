import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { Button, Label, haptic, useTheme } from '../../../ui/index.js';
import { BoardSurface, ChipRow, Hint, PlayerBar, useBoardCap } from '../boardKit.js';
import { playText } from '../strings.js';
import type { GameRendererProps } from '../contract.js';
import {
  BattleshipPhase,
  FLEET,
  SEA_SIZE,
  fleetCommitment,
  resolveReport,
  shipCells,
  sunkCells,
  sunkCount,
  type BattleshipState,
  type Ship,
  type Shot,
} from '../gameTypes.js';
import { freshSalt, moveShip, randomFleet, rotateShip, useFleetSecret } from './battleshipFleet.js';

/**
 * Battleship.
 *
 * The one game here that has to keep a secret with no server to keep it in, and
 * the protocol solves it the old-fashioned way: each phone commits to
 * H(layout || salt) up front, answers shots against a layout it never sends,
 * and reveals at the end so the whole transcript can be audited. A player who
 * lied about a single square loses on the audit.
 *
 * That shape decides how this screen behaves:
 *
 *   THE REPORT IS AUTOMATIC. When a shot lands on this player's water, the
 *   honest answer is a pure function of the fleet and the shots so far -
 *   `resolveReport`, the same function the audit later re-derives - so there is
 *   nothing to ask the user and nothing they could usefully decide. Making it a
 *   button would only offer them a chance to stall.
 *
 *   THE FLEET OUTLIVES THE APP. It is written to the settings table, not held
 *   in memory, because a game resumed after a restart must still be able to
 *   answer - and must still pass its own audit at the end.
 *
 *   THE REVEAL IS A BUTTON, ONCE. It sends the layout and the salt, and from
 *   that moment the game is decided by arithmetic rather than by trust.
 */

const MAX_GRID = 320;
/** Hairline gutter between sea squares. Smaller than any spacing token, by need. */
const GUTTER = 1;
/** Corner on a sea square. The radius scale starts at 8, which would be a circle. */
const CELL_RADIUS = 2;

/** How far the room lets Dynamic Type grow a board's text. GameShell's BOARD_TEXT_SCALE. */
const BOARD_TEXT_SCALE = 1.35;
/**
 * Line heights of the type around the grids, at 1x, from the theme. The
 * grids are sized from what is left of the height once these have been paid
 * for, so they are written down rather than measured: a grid that appeared at
 * one size and snapped to another would move under a thumb mid-tap.
 */
const LINE = { caption: 16, footnote: 18, subheadline: 20, headline: 22, title2: 28 } as const;
/** PlayerBar: a footnote over a caption, inside its own vertical padding. */
const PLAYER_BAR_PADDING = 16;
/** Button's own minimum height, and its two vertical paddings, which grown text pushes past it. */
const BUTTON_ROW = 48;
const BUTTON_PADDING = 28;
/** A Button's horizontal padding, both sides, and the width of one headline character. */
const BUTTON_SIDES = 32;
const HEADLINE_CHAR = 9.5;
/** ChipRow's minimum height per row of chips. */
const CHIP_ROW = 44;
/**
 * The five ship chips need about 480 points on one line at 1x. Narrower than
 * that they wrap, and at the largest text size a phone fits two to a line.
 */
const CHIPS_ONE_LINE = 480;
/** Never draw a square smaller than this, whatever the box: below it a ship is a smudge. */
const SMALLEST_CELL = 12;


export function BattleshipBoard({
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
  sessionKey,
}: GameRendererProps<BattleshipState>): React.JSX.Element {
  const theme = useTheme();
  const textScale = Math.min(BOARD_TEXT_SCALE, Math.max(1, useWindowDimensions().fontScale));
  const line = (variant: keyof typeof LINE): number => LINE[variant] * textScale;

  const seat = players.indexOf(local) === 1 ? 1 : 0;
  const foe = seat === 1 ? 0 : 1;
  // How large a grid may get at all: a phone's size on a phone, more on a
  // tablet. Every phase then fits its grids into the height it has left.
  const cap = useBoardCap(MAX_GRID, height, 0);
  const playerBar = PLAYER_BAR_PADDING + line('footnote') + line('caption');
  const hint = theme.spacing.md + line('footnote');
  const gridLabel = line('caption') + theme.spacing.sm;

  /**
   * A grid's size from the room's box: whole points per square, so ten of
   * them add up to exactly the grid and the wrap never breaks a row early.
   */
  const gridFor = (side: number): { grid: number; cell: number } => {
    const cell = Math.max(SMALLEST_CELL, Math.floor(Math.min(side, cap) / SEA_SIZE));
    return { grid: cell * SEA_SIZE, cell };
  };

  // The fleet is filed under this game's own id, so a rematch starts with a
  // fresh one rather than reusing a layout the opponent has already seen.
  const { secret, loading, save } = useFleetSecret(sessionKey);

  const [draft, setDraft] = useState<readonly Ship[] | null>(null);
  const [selected, setSelected] = useState(0);

  // Seeded once, from a stored fleet if there is one, otherwise from a shuffle.
  // After that the draft is the only thing the placement screen edits, so
  // rotating and moving still work if a commitment did not get sent.
  useEffect(() => {
    if (state.phase !== BattleshipPhase.PLACEMENT || draft || loading) return;
    setDraft(secret?.ships ?? randomFleet());
  }, [draft, loading, secret, state.phase]);

  // Memoised because the auto-report effect below depends on them: a fresh
  // empty array on every render would re-run it and re-send the same report.
  const myShots = useMemo<readonly Shot[]>(() => state.shots[seat] ?? [], [seat, state.shots]);
  const theirShots = useMemo<readonly Shot[]>(() => state.shots[foe] ?? [], [foe, state.shots]);
  const committed = state.commitments[seat] !== null;

  /**
   * Answer a shot at our own water.
   *
   * In an effect rather than in a render so it runs exactly once per pending
   * shot, and guarded on the pending cell so a re-render mid-flight cannot send
   * the same report twice - the reducer would refuse the duplicate, but a
   * refused action is still a packet on a Bluetooth link.
   */
  useEffect(() => {
    const pending = state.pending;
    if (!pending || pending.shooter === seat || !secret || !live) return;
    if (state.phase !== BattleshipPhase.FIRING) return;
    const answer = resolveReport(secret.ships, myShots, pending.cell);
    dispatch('report', { cell: answer.cell, hit: answer.hit, sunk: answer.sunk });
  }, [dispatch, live, myShots, seat, secret, state.pending, state.phase]);

  const myCells = useMemo(() => {
    const ships = draft ?? secret?.ships ?? [];
    const map = new Map<number, number>();
    ships.forEach((ship, index) => {
      for (const c of shipCells(ship) ?? []) map.set(c, index);
    });
    return map;
  }, [draft, secret]);

  const shotAt = (shots: readonly Shot[], index: number): Shot | undefined =>
    shots.find((shot) => shot.cell === index);
  // A sunk ship is drawn whole, not as one dark square among red ones.
  const myWreck = useMemo(() => sunkCells(myShots, myCells), [myShots, myCells]);
  const theirWreck = useMemo(() => sunkCells(theirShots), [theirShots]);
  const seaState = (shot: Shot, index: number, wreck: ReadonlySet<number>): 'sunk' | 'hit' | 'miss' =>
    wreck.has(index) ? 'sunk' : shot.hit ? 'hit' : 'miss';

  // -- placement ------------------------------------------------------------

  if (state.phase === BattleshipPhase.PLACEMENT) {
    const ships = draft ?? secret?.ships ?? [];
    const chipRows = width >= CHIPS_ONE_LINE * textScale ? 1 : textScale > 1.15 ? 3 : 2;
    const buttonRow = Math.max(BUTTON_ROW, BUTTON_PADDING + line('headline'));
    // Rotate, Shuffle and Ready share one row wherever their labels fit on it,
    // which is every phone at the usual text size: a whole row of height given
    // back to the grid. Larger text puts Ready on a row of its own.
    const labels = [playText.battleship.rotate, playText.battleship.randomise, playText.battleship.ready];
    const oneRow =
      labels.reduce((sum, label) => sum + label.length * HEADLINE_CHAR * textScale + BUTTON_SIDES, 0) +
        theme.spacing.sm * (labels.length - 1) <=
      width;
    const ready = live && ships.length === FLEET.length;
    const controls = committed
      ? hint
      : chipRows * CHIP_ROW +
        (chipRows - 1) * theme.spacing.sm +
        theme.spacing.md +
        buttonRow +
        (oneRow ? 0 : theme.spacing.md + buttonRow) +
        // Ready's reason, a footnote under the row, whenever it is disabled.
        (ready ? 0 : theme.spacing.xs + line('footnote'));
    const chrome =
      line('title2') +
      theme.spacing.xs +
      2 * line('subheadline') +
      theme.spacing.lg +
      theme.spacing.lg +
      controls;
    const { grid, cell } = gridFor(Math.min(width, height - chrome));
    return (
      <View>
        <Label variant="title2">{playText.battleship.placeTitle}</Label>
        <Label variant="subheadline" tone="secondary" style={{ marginTop: theme.spacing.xs }}>
          {playText.battleship.placeBody}
        </Label>

        <View style={{ height: theme.spacing.lg }} />

        <BoardSurface size={grid} padded={false}>
          <Sea
            size={cell}
            label={playText.battleship.yourWaters}
            cellState={(index) => {
              const ship = myCells.get(index);
              return ship === undefined ? 'water' : ship === selected ? 'selectedShip' : 'ship';
            }}
            isSelected={(index) => !committed && myCells.get(index) === selected}
            describe={(index) => {
              const ship = myCells.get(index);
              return ship === undefined
                ? cellName(index)
                : `${cellName(index)}, ${playText.battleship.ships[ship] ?? ''}`;
            }}
            onPress={
              committed
                ? undefined
                : (index) => {
                    // Tapping a different ship picks it up, which is what a
                    // finger on a ship means. Moving the selected one there
                    // instead could never succeed - the squares are taken -
                    // so it used to buzz and do nothing.
                    const there = myCells.get(index);
                    if (there !== undefined && there !== selected) {
                      haptic('selection');
                      setSelected(there);
                      return;
                    }
                    // The rules' own legality check, not a second copy of it.
                    const next = moveShip(ships, selected, Math.floor(index / SEA_SIZE), index % SEA_SIZE);
                    if (next) {
                      haptic('selection');
                      setDraft(next);
                    } else haptic('warning');
                  }
            }
          />
        </BoardSurface>

        <View style={{ height: theme.spacing.lg }} />

        {committed ? (
          <Hint text={playText.battleship.waitingCommit} />
        ) : (
          <View style={{ gap: theme.spacing.md }}>
            <ChipRow
              options={FLEET.map((_, index) => index)}
              value={selected}
              onChange={setSelected}
              labelFor={(index) => playText.battleship.ships[index] ?? ''}
            />
            <View>
              <View style={{ flexDirection: oneRow ? 'row' : 'column', gap: theme.spacing.md }}>
                <View style={{ flexDirection: 'row', gap: theme.spacing.sm, flexGrow: 2 }}>
                  <Button
                    title={playText.battleship.rotate}
                    variant="secondary"
                    style={{ flexGrow: 1 }}
                    onPress={() => {
                      const next = rotateShip(ships, selected);
                      if (next) setDraft(next);
                      else haptic('warning');
                    }}
                  />
                  <Button
                    title={playText.battleship.randomise}
                    variant="secondary"
                    style={{ flexGrow: 1 }}
                    onPress={() => setDraft(randomFleet())}
                  />
                </View>
                <Button
                  title={playText.battleship.ready}
                  style={{ flexGrow: 1 }}
                  onPress={() => {
                    const salt = freshSalt();
                    const fleet = { ships: [...ships], salt };
                    save(fleet);
                    dispatch('place', { commitment: [...fleetCommitment(fleet.ships, salt)] });
                  }}
                  disabled={!ready}
                />
              </View>
              {/* A disabled control always says why: the link, the game, or a
                  fleet that has not finished loading off this phone yet. Said
                  once under the row rather than under Ready, where a third of
                  the width would wrap it. */}
              {ready ? null : (
                <Label variant="footnote" tone="tertiary" align="center" style={{ marginTop: theme.spacing.xs }}>
                  {disabledReason ?? playText.room.setUpFirst}
                </Label>
              )}
            </View>
          </View>
        )}
      </View>
    );
  }

  // -- finished -------------------------------------------------------------

  // Before the lost-fleet check: a finished game needs no fleet from this
  // phone, everything it shows is in the shared state - including, now that
  // both have been revealed, where the other player's ships actually were.
  if (state.phase === BattleshipPhase.FINISHED) {
    const theirReveal = state.reveals[foe] ?? null;
    const theirCells = new Map<number, number>();
    theirReveal?.ships.forEach((ship, index) => {
      for (const c of shipCells(ship) ?? []) theirCells.set(c, index);
    });
    const finalWreck = theirReveal ? sunkCells(theirShots, theirCells) : theirWreck;
    const opponent = players[foe];
    const outcome =
      state.winner === seat
        ? state.cheated[foe] === true
          ? playText.battleship.cheated
          : playText.battleship.youSank
        : state.winner === foe
        ? state.cheated[seat] === true
          ? playText.battleship.youCheated
          : playText.battleship.theySank(opponent === undefined ? '' : nameFor(opponent))
        : state.cheated[seat] === true && state.cheated[foe] === true
        ? playText.battleship.bothCheated
        : playText.battleship.stalemate;
    const chrome = playerBar + theme.spacing.lg + 2 * line('headline') + theme.spacing.md + gridLabel;
    const { grid, cell } = gridFor(Math.min(width, height - chrome));
    return (
      <View>
        <PlayerBar
          players={players}
          local={local}
          turn={null}
          nameFor={nameFor}
          scoreFor={(player) => sunkBy(state, players.indexOf(player) === 1 ? 1 : 0)}
        />
        <View style={{ height: theme.spacing.lg }} />
        <Label variant="headline" align="center" numberOfLines={2}>
          {outcome}
        </Label>
        <View style={{ height: theme.spacing.md }} />
        <View style={{ width: grid, alignSelf: 'center' }}>
          <Label variant="caption" tone="tertiary" numberOfLines={1}>
            {playText.battleship.theirFleet.toUpperCase()}
          </Label>
          <View style={{ height: theme.spacing.sm }} />
        </View>
        <BoardSurface size={grid} padded={false}>
          <Sea
            size={cell}
            label={playText.battleship.theirFleet}
            cellState={(index) => {
              const shot = shotAt(theirShots, index);
              if (shot) return seaState(shot, index, finalWreck);
              return theirCells.has(index) ? 'ship' : 'water';
            }}
            describe={(index) => {
              const shot = shotAt(theirShots, index);
              const ship = theirCells.get(index);
              const parts = [cellName(index)];
              if (ship !== undefined) parts.push(playText.battleship.ships[ship] ?? '');
              if (shot) parts.push(shotOutcome(shot));
              return parts.join(', ');
            }}
          />
        </BoardSurface>
      </View>
    );
  }

  // -- the fleet this device has forgotten ----------------------------------

  if (!secret && !loading) {
    // Honest rather than broken: without the layout this phone cannot answer a
    // shot, and pretending otherwise would fail the audit and look like cheating.
    return (
      <View>
        <Label variant="title2">{playText.battleship.lostFleetTitle}</Label>
        <Label variant="subheadline" tone="secondary" style={{ marginTop: theme.spacing.xs }}>
          {playText.battleship.lostFleetBody}
        </Label>
      </View>
    );
  }

  // -- reveal ---------------------------------------------------------------

  if (state.phase === BattleshipPhase.REVEAL) {
    const revealed = state.reveals[seat] !== null;
    return (
      <View>
        <PlayerBar
          players={players}
          local={local}
          turn={null}
          nameFor={nameFor}
          // Ships this player SANK, which is what a score is. `shots[i]` is
          // the shots fired AT player i, so counting their own list scored
          // each player for the ships they had lost.
          scoreFor={(player) => sunkBy(state, players.indexOf(player) === 1 ? 1 : 0)}
        />
        <View style={{ height: theme.spacing.lg }} />
        <Label variant="title2" align="center">
          {playText.battleship.auditing}
        </Label>
        <View style={{ height: theme.spacing.md }} />
        {state.cheated[foe] === true ? <Hint text={playText.battleship.cheated} tone="secondary" /> : null}
        {/* "Fleet sent" is only ever said when it really has been. While the
            fleet is still being read off the disk the board says it is
            checking, which is what it is doing. */}
        {revealed ? (
          <Hint text={playText.battleship.revealSent} />
        ) : secret ? (
          <Button
            title={playText.battleship.reveal}
            onPress={() => dispatch('reveal', { ships: secret.ships.map((s) => ({ ...s })), salt: [...secret.salt] })}
            disabled={!live}
            disabledReason={disabledReason ?? undefined}
          />
        ) : null}
      </View>
    );
  }

  // -- firing ---------------------------------------------------------------

  const myTurn = turn === local && state.pending === null;

  // Two grids, stacked on a phone and side by side where the box is wide
  // enough for that to make them bigger - an iPad, or a phone on its side.
  // Either way both fit the height the room handed over, which is what stops
  // the second one running off the bottom of a small phone.
  const firingChrome = playerBar + theme.spacing.lg + hint;
  const stacked = gridFor(Math.min(width, (height - firingChrome - 2 * gridLabel - theme.spacing.lg) / 2));
  const beside = gridFor(Math.min((width - theme.spacing.lg) / 2, height - firingChrome - gridLabel));
  const sideBySide = beside.grid > stacked.grid && beside.grid * 2 + theme.spacing.lg <= width;
  const { grid, cell } = sideBySide ? beside : stacked;

  const theirSea = (
    <View>
      <Label variant="caption" tone="tertiary" numberOfLines={1}>
        {playText.battleship.theirWaters.toUpperCase()}
      </Label>
      <View style={{ height: theme.spacing.sm }} />
      <BoardSurface size={grid} padded={false}>
        <Sea
          size={cell}
          label={playText.battleship.theirWaters}
          cellState={(index) => {
            const shot = shotAt(theirShots, index);
            if (!shot) return 'water';
            return seaState(shot, index, theirWreck);
          }}
          describe={(index) => {
            const shot = shotAt(theirShots, index);
            // A square already fired at is not an invitation to fire at it.
            return shot ? `${cellName(index)}, ${shotOutcome(shot)}` : playText.battleship.fireAt(cellName(index));
          }}
          onPress={
            myTurn && live
              ? (index) => {
                  if (shotAt(theirShots, index)) return;
                  haptic('impactLight');
                  dispatch('fire', { cell: index });
                }
              : undefined
          }
          isDisabled={(index) => shotAt(theirShots, index) !== undefined}
        />
      </BoardSurface>
    </View>
  );

  const mySea = (
    <View>
      <Label variant="caption" tone="tertiary" numberOfLines={1}>
        {playText.battleship.yourWaters.toUpperCase()}
      </Label>
      <View style={{ height: theme.spacing.sm }} />
      <BoardSurface size={grid} padded={false}>
        <Sea
          size={cell}
          label={playText.battleship.yourWaters}
          cellState={(index) => {
            const shot = shotAt(myShots, index);
            if (shot) return seaState(shot, index, myWreck);
            return myCells.has(index) ? 'ship' : 'water';
          }}
          describe={(index) => {
            const shot = shotAt(myShots, index);
            if (shot) return `${cellName(index)}, ${shotOutcome(shot)}`;
            const ship = myCells.get(index);
            return ship === undefined
              ? cellName(index)
              : `${cellName(index)}, ${playText.battleship.ships[ship] ?? ''}`;
          }}
        />
      </BoardSurface>
    </View>
  );

  return (
    <View>
      <PlayerBar
        players={players}
        local={local}
        turn={turn}
        nameFor={nameFor}
        // Side by side, the bar spans both grids; stacked it keeps its usual
        // width, which on a small phone is wider than a grid and needs to be
        // for two names.
        {...(sideBySide ? { width: grid * 2 + theme.spacing.lg } : {})}
        captionFor={(player) => {
          const index = players.indexOf(player) === 1 ? 1 : 0;
          const left = FLEET.length - sunkCount(state.shots[index] ?? []);
          // `fleetLeft` says "1 ships left" for the last ship, which is the
          // one moment in the game anybody reads this caption closely.
          return left === 1 ? playText.battleship.oneShipLeft : playText.battleship.fleetLeft(left);
        }}
      />

      <View style={{ height: theme.spacing.lg }} />

      <View
        style={{
          flexDirection: sideBySide ? 'row' : 'column',
          alignSelf: 'center',
          gap: theme.spacing.lg,
        }}
      >
        {theirSea}
        {mySea}
      </View>

      <Hint text={disabledReason ?? (myTurn ? playText.battleship.fireHint : playText.room.notYourTurn)} />
    </View>
  );
}

type SeaCell = 'water' | 'ship' | 'selectedShip' | 'hit' | 'miss' | 'sunk';

/**
 * Ten by ten. One component, every grid, no duplicated geometry.
 *
 * Squares here are deliberately NOT boardKit's `Cell`. `Cell` pads a small
 * square out to 44 points with hit slop, which is right for a chess square on
 * its own and wrong for a hundred twenty-point squares in a row: each one's
 * slop reaches over its neighbours, the later sibling wins the overlap, and a
 * tap on the right half of B4 fires at B5. A shot cannot be taken back, so the
 * square a finger lands on is the square that answers - and nothing else.
 */
function Sea({
  size,
  label,
  cellState,
  describe,
  onPress,
  isSelected,
  isDisabled,
}: {
  size: number;
  label: string;
  cellState: (index: number) => SeaCell;
  describe: (index: number) => string;
  onPress?: (index: number) => void;
  isSelected?: (index: number) => boolean;
  /** A square that cannot be pressed even while the grid can: one already fired at. */
  isDisabled?: (index: number) => boolean;
}): React.JSX.Element {
  const theme = useTheme();
  const fill: Record<SeaCell, string> = {
    water: theme.colors.surfaceElevated,
    ship: theme.colors.textSecondary,
    selectedShip: theme.colors.accent,
    hit: theme.colors.danger,
    miss: theme.colors.textTertiary,
    sunk: theme.colors.text,
  };

  return (
    <View
      accessibilityLabel={label}
      style={{ width: size * SEA_SIZE, height: size * SEA_SIZE, flexDirection: 'row', flexWrap: 'wrap' }}
    >
      {Array.from({ length: SEA_SIZE * SEA_SIZE }, (_, index) => {
        const kind = cellState(index);
        const disabled = !onPress || (isDisabled?.(index) ?? false);
        return (
          <Pressable
            key={index}
            accessibilityRole="button"
            accessibilityLabel={describe(index)}
            accessibilityState={{ disabled, selected: isSelected?.(index) ?? false }}
            disabled={disabled}
            onPress={onPress ? () => onPress(index) : undefined}
            // A single point of gutter: the grid is ten squares across a phone,
            // so anything from the spacing scale would leave no square at all.
            style={({ pressed }) => ({
              width: size,
              height: size,
              padding: GUTTER,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <View
              style={{
                flex: 1,
                borderRadius: CELL_RADIUS,
                backgroundColor: fill[kind],
                opacity: kind === 'miss' ? 0.4 : 1,
              }}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

/** Ships player `index` sank: the sinkings reported on the OTHER player's grid. */
function sunkBy(state: BattleshipState, index: number): number {
  return sunkCount(state.shots[index === 1 ? 0 : 1] ?? []);
}

/** "Hit", "Miss", "Cruiser sunk". */
function shotOutcome(shot: Shot): string {
  if (shot.sunk !== null) return playText.battleship.sunk(playText.battleship.ships[shot.sunk] ?? '');
  return shot.hit ? playText.battleship.hit : playText.battleship.miss;
}

/** "C4" - a square in the words people use out loud. */
function cellName(index: number): string {
  const row = Math.floor(index / SEA_SIZE);
  const col = index % SEA_SIZE;
  return `${String.fromCharCode(65 + row)}${col + 1}`;
}

