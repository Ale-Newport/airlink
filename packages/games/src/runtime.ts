/**
 * Turning a pure game reducer into a synchronised multiplayer session.
 *
 * Two very different synchronisation models sit behind one interface:
 *
 *  TURN-BASED (chess, Connect Four, Battleship, trivia, word games)
 *    Only ACTIONS travel. Every device replays the same ordered action log
 *    through the same reducer and therefore holds the same state. Bandwidth is
 *    a few dozen bytes per move, which is nothing even over Bluetooth, and a
 *    reconnecting player catches up by replaying the log.
 *
 *  REALTIME (Pong, Air Hockey, Pool)
 *    The host runs the authoritative simulation at a fixed tick rate and ships
 *    periodic state SNAPSHOTS. Guests send only their INPUT and render an
 *    interpolated view of the last two snapshots, so a snapshot arriving late
 *    shows as smooth motion rather than a jump. Nothing graphical is ever
 *    transmitted; each device draws its own frames.
 *
 * Host migration is deliberately possible but not automatic: every guest holds
 * a full recent state, so promoting one to host is a matter of policy rather
 * than of missing data.
 */
import type { CborValue } from '@airlink/core';
import {
  GameMode,
  GameStatusKind,
  SeededGameRandom,
  createContext,
  type GameAction,
  type GameContext,
  type GameDefinition,
  type GameSetup,
  type GameStatus,
  type PlayerId,
  type ValidationResult,
} from './engine.js';

export interface GameSessionOptions<TState, TAction extends GameAction> {
  readonly definition: GameDefinition<TState, TAction>;
  readonly setup: GameSetup;
  readonly localPlayer: PlayerId;
  /** Index 0 of `setup.players` hosts. */
  readonly isHost: boolean;
  /** Retain this many past actions so a reconnecting peer can replay. */
  readonly historyLimit?: number;
}

export interface AppliedAction<TAction> {
  readonly action: TAction;
  readonly index: number;
}

export const RejectionReason = {
  INVALID: 'invalid',
  DUPLICATE: 'duplicate',
  OUT_OF_ORDER: 'outOfOrder',
  GAME_OVER: 'gameOver',
  NOT_A_PLAYER: 'notAPlayer',
} as const;
export type RejectionReason = (typeof RejectionReason)[keyof typeof RejectionReason];

export type ActionOutcome<TAction> =
  | { readonly accepted: true; readonly applied: AppliedAction<TAction> }
  | { readonly accepted: false; readonly reason: RejectionReason; readonly detail: string };

/**
 * Everything a device needs to continue from somebody else's board.
 *
 * The board, the per-player sequence counters, how far the simulation has run,
 * and the version that names this position. All four, because a snapshot that
 * carried only the first left a guest permanently unable to play. See
 * `GameSession.snapshotEnvelope`.
 */
export interface StateEnvelope {
  readonly state: CborValue;
  readonly seq: Readonly<Record<PlayerId, number>>;
  readonly version: number;
  readonly elapsedMs: number;
  /** The shared random generator's position. Absent from an older peer. */
  readonly random?: number;
}

/**
 * One player's view of one game. Identical code runs on host and guest; only
 * the `isHost` flag changes behaviour, and only for realtime games.
 */
export class GameSession<TState, TAction extends GameAction = GameAction> {
  private state: TState;
  private readonly log: TAction[] = [];
  private readonly nextSeqByPlayer = new Map<PlayerId, number>();
  private localSeq = 0;
  private elapsedMs = 0;
  /** Sub-step time carried between tick() calls. See tick(). */
  private tickRemainder = 0;
  /** Actions applied. The number both devices compare. See `stateVersion`. */
  private version = 0;
  /** The newest host snapshot this device has taken, so a late one is refused. */
  private adoptedHostVersion = -1;
  /** The host clock of that snapshot. See `applySnapshotEnvelope`. */
  private adoptedHostElapsedMs = -1;
  /**
   * A guest's own actions, applied here and sent, that no host snapshot has
   * yet counted. See `applySnapshotEnvelope`. Bounded: a host that never
   * answers is a dead link, not a reason to grow without limit.
   */
  private unconfirmed: TAction[] = [];
  private static readonly MAX_UNCONFIRMED = 128;
  /** Who left, if anybody. See `abandon`. */
  private abandonedBy: PlayerId | null = null;
  private readonly historyLimit: number;
  private readonly random: SeededGameRandom;

  constructor(private readonly options: GameSessionOptions<TState, TAction>) {
    const { definition, setup } = options;
    if (setup.players.length < definition.minPlayers || setup.players.length > definition.maxPlayers) {
      throw new Error(
        `${definition.id} supports ${definition.minPlayers}-${definition.maxPlayers} players, got ${setup.players.length}`,
      );
    }
    if (!setup.players.includes(options.localPlayer)) {
      throw new Error('GameSession: local player is not in the player list');
    }
    this.historyLimit = options.historyLimit ?? 512;
    this.random = new SeededGameRandom(setup.seed);
    this.state = definition.createInitialState(setup);
    for (const p of setup.players) this.nextSeqByPlayer.set(p, 0);
  }

  get definition(): GameDefinition<TState, TAction> {
    return this.options.definition;
  }

  get currentState(): TState {
    return this.state;
  }

  get status(): GameStatus {
    // Somebody walking away outranks the position. See `abandon`.
    if (this.abandonedBy !== null) return { kind: GameStatusKind.ABANDONED, by: this.abandonedBy };
    return this.options.definition.status(this.state);
  }

  get isOver(): boolean {
    return this.status.kind !== GameStatusKind.IN_PROGRESS;
  }

  get turn(): PlayerId | null {
    return this.options.definition.currentTurn?.(this.state) ?? null;
  }

  /** True while every player may act at once. See GameDefinition.concurrent. */
  get isConcurrent(): boolean {
    return this.options.definition.concurrent?.(this.state) ?? false;
  }

  get isLocalTurn(): boolean {
    const t = this.turn;
    return t === null ? false : t === this.options.localPlayer;
  }

  get actionCount(): number {
    return this.log.length;
  }

  /**
   * How many actions this board has applied, counted from zero.
   *
   * The single number two devices compare to know whether they are looking at
   * the same position. Every action names the version it expects to be applied
   * ON TOP OF, so a receiver can tell "I am behind" from "this is a repeat"
   * without knowing anything about the game's rules - and ask for a snapshot
   * instead of silently diverging.
   */
  get stateVersion(): number {
    return this.version;
  }

  get simulatedMs(): number {
    return this.elapsedMs;
  }

  private context(tickMs = 0): GameContext {
    return {
      players: this.options.setup.players,
      random: this.random,
      elapsedMs: this.elapsedMs,
      tickMs,
    };
  }

  /**
   * Submit an action from the local player.
   *
   * The action is deliberately pushed through encodeAction -> decodeAction
   * before being applied, so a local move travels EXACTLY the path a remote one
   * does. That makes two whole classes of bug impossible to ship: an encoder
   * that loses a field, and a validator that is stricter for peers than for
   * ourselves. It costs one round trip through CBOR per move, which is nothing.
   *
   * `payload` is the game's own payload shape, not the wire shape.
   */
  submitLocal(type: string, payload: CborValue): ActionOutcome<TAction> {
    const draft = {
      type,
      player: this.options.localPlayer,
      seq: this.localSeq,
      payload,
    } as unknown as TAction;

    let action: TAction;
    try {
      action = this.options.definition.decodeAction(
        this.options.definition.encodeAction(draft),
        this.options.localPlayer,
      );
    } catch (err) {
      return {
        accepted: false,
        reason: RejectionReason.INVALID,
        detail: err instanceof Error ? err.message : String(err),
      };
    }

    const outcome = this.applyInternal(action);
    if (outcome.accepted) {
      this.localSeq += 1;
      if (!this.options.isHost) {
        this.unconfirmed.push(action);
        if (this.unconfirmed.length > GameSession.MAX_UNCONFIRMED) this.unconfirmed.shift();
      }
    }
    return outcome;
  }

  /**
   * Apply an action received from a peer.
   *
   * `player` comes from the authenticated session, NOT from the packet, so a
   * peer cannot play on someone else's behalf.
   */
  applyRemote(value: CborValue, player: PlayerId): ActionOutcome<TAction> {
    if (!this.options.setup.players.includes(player)) {
      return { accepted: false, reason: RejectionReason.NOT_A_PLAYER, detail: `${player} is not in this game` };
    }
    let action: TAction;
    try {
      action = this.options.definition.decodeAction(value, player);
    } catch (err) {
      return {
        accepted: false,
        reason: RejectionReason.INVALID,
        detail: err instanceof Error ? err.message : String(err),
      };
    }
    if (action.player !== player) {
      return { accepted: false, reason: RejectionReason.NOT_A_PLAYER, detail: 'action player mismatch' };
    }
    return this.applyInternal(action);
  }

  private applyInternal(action: TAction): ActionOutcome<TAction> {
    if (this.isOver) {
      return { accepted: false, reason: RejectionReason.GAME_OVER, detail: 'the game has already finished' };
    }

    // Per-player sequence numbers give exactly-once semantics even if the
    // reliability layer re-delivers after a reconnect.
    const expected = this.nextSeqByPlayer.get(action.player) ?? 0;
    if (action.seq < expected) {
      return { accepted: false, reason: RejectionReason.DUPLICATE, detail: `seq ${action.seq} already applied` };
    }
    if (action.seq > expected) {
      return {
        accepted: false,
        reason: RejectionReason.OUT_OF_ORDER,
        detail: `expected seq ${expected}, got ${action.seq}`,
      };
    }

    const context = this.context();
    const validation: ValidationResult = this.options.definition.validateAction(this.state, action, context);
    if (!validation.ok) {
      return { accepted: false, reason: RejectionReason.INVALID, detail: validation.reason };
    }

    this.state = this.options.definition.applyAction(this.state, action, context);
    this.nextSeqByPlayer.set(action.player, expected + 1);
    this.version += 1;
    this.log.push(action);
    if (this.log.length > this.historyLimit) this.log.shift();
    return { accepted: true, applied: { action, index: this.log.length - 1 } };
  }

  /**
   * Advance a realtime simulation. Only the host's result is authoritative;
   * a guest ticks too, purely to predict locally between snapshots.
   *
   * FIXED TIMESTEP WITH AN ACCUMULATOR. The simulation only ever advances in
   * whole steps of 1/tickRate, because a variable step would make the physics
   * non-deterministic and the two devices would drift apart. Time left over
   * from one call is CARRIED FORWARD rather than discarded: a frame that
   * delivers 16.6ms when a step is 16.667ms would otherwise silently drop that
   * step, so the simulation would run slow, and - far worse - two devices with
   * slightly different frame pacing would accumulate different amounts of
   * discarded time and diverge.
   */
  tick(deltaMs: number): void {
    const def = this.options.definition;
    if (def.mode !== GameMode.REALTIME || !def.tick) return;
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) return;

    const step = 1000 / (def.tickRate ?? 60);
    this.tickRemainder += deltaMs;

    // After a long pause - the app was backgrounded, the phone was locked -
    // there may be minutes of time to make up. Simulating all of it would lock
    // the UI, so we cap the catch-up and drop the rest. The host's next
    // snapshot corrects any resulting difference.
    const maxSteps = 600;
    let steps = Math.floor(this.tickRemainder / step);
    if (steps > maxSteps) {
      steps = maxSteps;
      this.tickRemainder = 0;
    } else {
      this.tickRemainder -= steps * step;
    }

    for (let i = 0; i < steps; i++) {
      this.elapsedMs += step;
      this.state = def.tick(this.state, this.context(step));
    }
  }

  /**
   * Our own actions that this device knows never left it, or that the link
   * gave up on. The next host snapshot then takes them back, which is the
   * honest answer for a move the rest of the world never saw - rather than
   * laying them on top of the host's board as if they were merely in flight.
   * Call it when a send fails or `deliveryFailed` names a game action.
   */
  forgetUnconfirmed(): void {
    this.unconfirmed = [];
  }

  /** Serialise the whole state, for a snapshot or for persistence. */
  snapshot(): CborValue {
    return this.options.definition.encodeState(this.state);
  }

  /**
   * Adopt an authoritative snapshot from the host. Guests call this; the host
   * ignores it, since it cannot be corrected by its own guests.
   */
  applySnapshot(value: CborValue): boolean {
    if (this.options.isHost) return false;
    try {
      this.state = this.options.definition.decodeState(value);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * A snapshot AND the bookkeeping needed to carry on from it.
   *
   * A board is not the whole of a session's state. Per-player sequence numbers
   * are what give an action exactly-once semantics, and they used to be left
   * behind by a snapshot entirely - so a guest that missed one move could be
   * handed a perfectly correct board and STILL reject every action that
   * followed, for ever, because it was waiting for a sequence number that had
   * already gone past. The game looked alive and accepted nothing. Repairing
   * the position without repairing the counters is not a repair.
   */
  snapshotEnvelope(): StateEnvelope {
    const seq: Record<PlayerId, number> = {};
    for (const player of this.options.setup.players) {
      seq[player] = this.nextSeqByPlayer.get(player) ?? 0;
    }
    return {
      state: this.options.definition.encodeState(this.state),
      seq,
      version: this.version,
      elapsedMs: this.elapsedMs,
      random: this.random.position,
    };
  }

  /**
   * Adopt an authoritative snapshot, counters and all.
   *
   * Returns false for a snapshot that cannot be decoded, or one the host sent
   * itself - a host is not corrected by its guests - or one OLDER than the
   * board already held, which is a late answer to a question already resolved.
   */
  applySnapshotEnvelope(envelope: StateEnvelope): boolean {
    if (this.options.isHost) return false;
    /*
     * Compared against the last snapshot we ADOPTED, not against our own
     * action count.
     *
     * The two are different numbers and comparing them is unsound: a guest
     * whose own moves never reached the host has applied MORE actions than the
     * host has, so it is simultaneously ahead by count and wrong about the
     * board - exactly the state that most needs repairing. Refusing the repair
     * because the number was smaller would have left it permanently diverged.
     * Host versions only ever compare meaningfully with other host versions.
     */
    if (envelope.version < this.adoptedHostVersion) return false;
    /*
     * In a realtime game the version barely moves - it counts actions, and the
     * puck moves on ticks - so two snapshots a second apart usually share one.
     * Their host clocks still order them. Realtime snapshots travel with no
     * sequence number, and one can arrive late: still in flight on the old
     * link while the session moved from Bluetooth to Wi-Fi, say. Adopting it
     * would rewind the table, and in Air Hockey drag the guest's clock back
     * behind `serveAt`, freezing the mallets again until the next snapshot.
     */
    if (envelope.version === this.adoptedHostVersion && envelope.elapsedMs < this.adoptedHostElapsedMs) return false;
    /*
     * Older than a move of the host's we already hold. A best-effort snapshot
     * can overtake nothing, but it can be OVERTAKEN - still in flight on the
     * old link while the host's next move arrived on the new one. Adopting it
     * would take that move back, and the reliable copy of the move, already
     * applied once, would then be refused as a duplicate: each phone believes
     * it is the other's turn, for ever.
     */
    for (const player of this.options.setup.players) {
      if (player === this.options.localPlayer) continue;
      const theirs = envelope.seq[player];
      if (typeof theirs === 'number' && theirs < (this.nextSeqByPlayer.get(player) ?? 0)) return false;
    }
    let next: TState;
    try {
      next = this.options.definition.decodeState(envelope.state);
    } catch {
      return false;
    }
    this.state = next;
    this.version = envelope.version;
    this.adoptedHostVersion = envelope.version;
    this.adoptedHostElapsedMs = envelope.elapsedMs;
    this.elapsedMs = envelope.elapsedMs;
    if (typeof envelope.random === 'number' && Number.isInteger(envelope.random)) this.random.position = envelope.random;
    this.nextSeqByPlayer.clear();
    for (const [player, seq] of Object.entries(envelope.seq)) {
      if (Number.isInteger(seq) && seq >= 0) this.nextSeqByPlayer.set(player, seq);
    }
    // Our own next action must continue from what the host believes it has
    // already seen from us, or the very first move after a resync is rejected
    // as a duplicate.
    //
    // But a snapshot is always a little old: it can have been taken before our
    // latest actions reached the host. Those are on the wire and the host will
    // apply them, so they must not be forgotten here - forgetting them rewound
    // our counter, and our NEXT action reused a number the host had already
    // accepted and was dropped as a duplicate (a Pong paddle that never
    // stopped; a move made just after a reconnect that vanished from our own
    // board). So: drop what the host has counted, and lay the rest back on top
    // of its board, in order, exactly as the host is about to.
    const local = this.options.localPlayer;
    const counted = this.nextSeqByPlayer.get(local) ?? 0;
    this.unconfirmed = this.unconfirmed.filter((action) => action.seq >= counted);
    const pending = this.unconfirmed;
    this.unconfirmed = [];
    for (const action of pending) {
      // One that no longer fits the host's board will be refused there too.
      // Drop it and what followed it; the next snapshot settles the counters.
      if (!this.applyInternal(action).accepted) break;
      this.unconfirmed.push(action);
    }
    this.localSeq = this.nextSeqByPlayer.get(local) ?? this.localSeq;
    return true;
  }

  /**
   * Somebody left, and the game is over because of it rather than on the board.
   *
   * `GameStatusKind.ABANDONED` has been in the engine's status union since the
   * beginning and nothing could ever produce it, because a status is a pure
   * function of the state and no game models "my opponent walked away" - quite
   * rightly, since it is not a fact about the position. So a game somebody left
   * simply never finished: its row sat on the "in progress" shelf for the rest
   * of the flight, offering to resume a game the other person had closed.
   *
   * It lives on the session rather than in any game's state on purpose. Putting
   * it in the state would mean an `abandon` action in all twenty-eight
   * reducers, twenty-eight encoders that had to carry it, and twenty-eight
   * chances to get it wrong - for a fact that is about the people rather than
   * the board. It is deliberately final: nothing clears it, because the room it
   * belongs to is torn down at the same moment.
   *
   * Returns false for a game already over, or a player who is not in it.
   */
  abandon(player: PlayerId): boolean {
    if (this.abandonedBy !== null || this.isOver) return false;
    if (!this.options.setup.players.includes(player)) return false;
    this.abandonedBy = player;
    return true;
  }

  /** Who left, or null. */
  get abandonedByPlayer(): PlayerId | null {
    return this.abandonedBy;
  }

  /** Encode an action for transmission. */
  encode(action: TAction): CborValue {
    return this.options.definition.encodeAction(action);
  }

  /** The retained action log, for catching a reconnecting peer up. */
  history(): readonly TAction[] {
    return this.log;
  }

  /**
   * Replay an action log onto a fresh state. Used when a peer rejoins and its
   * history has diverged - deterministic replay converges both devices without
   * shipping the whole state.
   */
  static replay<S, A extends GameAction>(
    definition: GameDefinition<S, A>,
    setup: GameSetup,
    actions: readonly A[],
  ): S {
    let state = definition.createInitialState(setup);
    const random = new SeededGameRandom(setup.seed);
    for (const action of actions) {
      const context: GameContext = { players: setup.players, random, elapsedMs: 0, tickMs: 0 };
      if (!definition.validateAction(state, action, context).ok) break;
      state = definition.applyAction(state, action, context);
    }
    return state;
  }

  /** Merge a divergent state. Defaults to trusting the host. */
  reconcile(remoteState: CborValue, remoteIsHost: boolean): void {
    const def = this.options.definition;
    if (def.resolveConflict) {
      const remote = def.decodeState(remoteState);
      this.state = def.resolveConflict(this.state, remote, this.options.isHost);
      return;
    }
    if (remoteIsHost && !this.options.isHost) this.state = def.decodeState(remoteState);
  }
}

// ---------------------------------------------------------------------------
// Snapshot interpolation for realtime guests
// ---------------------------------------------------------------------------

export interface TimedSnapshot<T> {
  readonly at: number;
  readonly value: T;
}

export interface SnapshotInterpolatorOptions {
  /** Snapshots kept. Four at fifteen a second is a quarter of a second of history. */
  readonly capacity?: number;
  /** How far past the newest snapshot the picture may be carried on its own. */
  readonly maxExtrapolateMs?: number;
}

/**
 * Holds the last few authoritative snapshots and renders a point between them.
 *
 * Rendering slightly in the past (by `delayMs`) is what makes motion look
 * smooth: there is nearly always a newer snapshot to interpolate toward, so a
 * late packet costs a few milliseconds of lag instead of a visible jump.
 *
 * TWO SNAPSHOTS WERE NOT ENOUGH. With the host sending every 66 ms and the
 * picture drawn 120 ms behind, the point being drawn is almost always OLDER
 * than the second-newest snapshot, so a buffer of two held that snapshot still
 * for most of every interval - about four frames in five frozen, then a jump. A
 * ring of several covers the delay with room to spare.
 *
 * TIMED BY THE HOST'S CLOCK. A snapshot is placed on the timeline by the
 * host's own `elapsedMs`, mapped onto this device's clock through a smoothed
 * offset, rather than by when it happened to arrive. Arrival times carry the
 * radio's jitter - two snapshots taken 66 ms apart can land 10 ms apart - and
 * interpolating on them makes the puck speed up and slow down for no reason.
 * The offset follows a packet that arrives EARLIER than expected at once (the
 * link can only add delay, so the earliest arrival is the truest) and drifts
 * up slowly, so one late packet does not drag the whole picture back. A jump
 * too big to be jitter - the host paused while the link was down - is adopted
 * outright. Without a host time the arrival time is used, as before.
 *
 * STARVED, IT EXTRAPOLATES BRIEFLY. When the newest snapshot is already in the
 * past the motion is carried on along the last two for up to
 * `maxExtrapolateMs`, then held: a short gap reads as motion, a long one as a
 * pause rather than a puck sailing through a wall. The game's lerp sees `t`
 * above 1 and decides what may be carried on - a goal or a serve never is.
 */
export class SnapshotInterpolator<T> {
  /** Oldest first. `at` is the host's clock when there is one, else arrival. */
  private buffer: TimedSnapshot<T>[] = [];
  /** Local clock minus host clock, smoothed. Null until the first timed push. */
  private offset: number | null = null;
  private readonly capacity: number;
  private readonly maxExtrapolateMs: number;

  /** An offset this far from the estimate is a new timeline, not jitter. */
  private static readonly REBASE_MS = 500;
  /** How much of a LATER-than-expected arrival is believed, per snapshot. */
  private static readonly DRIFT_UP = 0.02;
  /** How much of an EARLIER-than-expected arrival is believed, per snapshot. */
  private static readonly DRIFT_DOWN = 0.5;

  constructor(
    private readonly lerp: (from: T, to: T, t: number) => T,
    /** How far behind the newest snapshot to render. About two intervals is typical. */
    private readonly delayMs = 100,
    options: SnapshotInterpolatorOptions = {},
  ) {
    this.capacity = Math.max(2, Math.floor(options.capacity ?? 6));
    this.maxExtrapolateMs = Math.max(0, options.maxExtrapolateMs ?? 50);
  }

  /**
   * Add a snapshot.
   *
   * `receivedAt` is this device's clock when it arrived; `hostMs`, when given,
   * is the host's simulated clock when it was taken. A snapshot older than the
   * newest is dropped; one with the newest's own time replaces it (the host's
   * board can change without its clock moving - a shot, a resync).
   */
  push(value: T, receivedAt: number, hostMs?: number): void {
    let at = receivedAt;
    if (hostMs !== undefined && Number.isFinite(hostMs)) {
      const observed = receivedAt - hostMs;
      const estimate = this.offset;
      if (estimate === null || Math.abs(observed - estimate) > SnapshotInterpolator.REBASE_MS) {
        this.offset = observed;
      } else {
        const gain = observed < estimate ? SnapshotInterpolator.DRIFT_DOWN : SnapshotInterpolator.DRIFT_UP;
        this.offset = estimate + (observed - estimate) * gain;
      }
      at = hostMs;
    } else if (this.offset !== null) {
      // A caller that mixes timed and untimed pushes gets arrival times mapped
      // back onto the host's clock, so the two never interleave out of order.
      at = receivedAt - this.offset;
    }

    const newest = this.buffer[this.buffer.length - 1];
    if (newest && at < newest.at) return; // stale
    if (newest && at === newest.at) {
      this.buffer[this.buffer.length - 1] = { at, value };
      return;
    }
    this.buffer.push({ at, value });
    if (this.buffer.length > this.capacity) this.buffer.shift();
  }

  /** The state to draw right now, or null before the first snapshot. */
  sample(now: number): T | null {
    const buffer = this.buffer;
    const newest = buffer[buffer.length - 1];
    if (!newest) return null;
    if (buffer.length === 1) return newest.value;

    // The moment being drawn, on the same clock as `at`.
    const target = now - this.delayMs - (this.offset ?? 0);

    const oldest = buffer[0] as TimedSnapshot<T>;
    if (target <= oldest.at) return oldest.value;

    if (target >= newest.at) {
      const before = buffer[buffer.length - 2] as TimedSnapshot<T>;
      const span = newest.at - before.at;
      const over = Math.min(target - newest.at, this.maxExtrapolateMs);
      if (span <= 0 || over <= 0) return newest.value;
      return this.lerp(before.value, newest.value, 1 + over / span);
    }

    // The pair either side of the target. A handful of entries: a scan is fine.
    for (let i = buffer.length - 1; i > 0; i--) {
      const from = buffer[i - 1] as TimedSnapshot<T>;
      if (from.at > target) continue;
      const to = buffer[i] as TimedSnapshot<T>;
      const span = to.at - from.at;
      if (span <= 0) return to.value;
      return this.lerp(from.value, to.value, (target - from.at) / span);
    }
    return newest.value;
  }

  get hasData(): boolean {
    return this.buffer.length > 0;
  }

  reset(): void {
    this.buffer = [];
    this.offset = null;
  }
}

export { createContext };

// ---------------------------------------------------------------------------
// Keeping two devices on one order
// ---------------------------------------------------------------------------

/**
 * What a device owes the other after a remote action, so both keep one order.
 *
 * Two players can act within one trip of the radio - a guess crossing "End
 * round", the last slide of a race, an answer crossing "Next". Each device
 * applies its own action first, so each sees a different ORDER, and either both
 * orders are legal but score differently, or each device refuses the other's
 * action. Left alone, the two phones would then disagree for the rest of the
 * game - result included. The host's order is the order:
 *
 *  - `publish`: the host sends its board (with counters and random position);
 *  - `request`: a guest asks the host for it;
 *  - `none`: nothing crossed.
 *
 * `previousVersion` is the version the sender's board was at when it acted, so
 * an accepted action made on a different board than the host's is a crossing
 * too. Realtime games stream the host's board anyway, so only refusals count.
 */
export function syncReplyFor(input: {
  readonly isHost: boolean;
  readonly mode: GameMode;
  readonly outcome: ActionOutcome<GameAction>;
  /** The sender's version when it acted, or null from a peer that did not say. */
  readonly previousVersion: number | null;
  /** This device's version just before it applied (or refused) the action. */
  readonly versionBefore: number;
}): 'none' | 'publish' | 'request' {
  const { isHost, mode, outcome, previousVersion, versionBefore } = input;
  if (!outcome.accepted) {
    if (outcome.reason === RejectionReason.OUT_OF_ORDER) return isHost ? 'publish' : 'request';
    if (outcome.reason === RejectionReason.INVALID || outcome.reason === RejectionReason.GAME_OVER) {
      return isHost ? 'publish' : 'request';
    }
    return 'none';
  }
  if (isHost && mode !== GameMode.REALTIME && previousVersion !== null && previousVersion !== versionBefore) {
    return 'publish';
  }
  return 'none';
}
