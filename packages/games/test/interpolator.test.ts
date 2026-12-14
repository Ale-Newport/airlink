/**
 * SnapshotInterpolator, under the conditions it actually meets: a host sending
 * every 66 ms, a radio that delivers each snapshot a little late by a varying
 * amount, and a guest drawing sixty frames a second 120 ms in the past.
 *
 * The version this replaced kept two snapshots. With a 120 ms delay and a 66 ms
 * period, the moment being drawn was nearly always older than the older of the
 * two, so it drew that one, unmoving, for most of every interval: four frames
 * in five frozen, then a jump.
 */
import { describe, expect, it } from 'vitest';
import { SeededGameRandom } from '../src/engine.js';
import { SnapshotInterpolator } from '../src/runtime.js';

interface Dot {
  readonly x: number;
}
const lerp = (from: Dot, to: Dot, t: number): Dot => ({ x: from.x + (to.x - from.x) * t });

const PERIOD_MS = 66;
const DELAY_MS = 120;
const FRAME_MS = 1000 / 60;
/** The dot moves 0.3 units per host millisecond. */
const SPEED = 0.3;

interface Run {
  /** What was drawn each frame, once the picture had started. */
  readonly drawn: number[];
  /** Where the dot truly was, DELAY_MS before each frame, in host time. */
  readonly truth: number[];
}

/**
 * Drive one interpolator for `seconds`: snapshots taken every PERIOD_MS of host
 * time, arriving after `latency + jitter`, sampled every frame.
 */
function run(options: { jitterMs: number; seed: number; useHostTime: boolean; seconds?: number }): Run {
  const random = new SeededGameRandom(options.seed);
  const interp = new SnapshotInterpolator<Dot>(lerp, DELAY_MS, { capacity: 6 });
  const latency = 40;
  const start = 1_000_000; // the guest's clock, nowhere near the host's
  const arrivals: { at: number; host: number }[] = [];
  const end = (options.seconds ?? 5) * 1000;
  for (let host = 0; host <= end; host += PERIOD_MS) {
    arrivals.push({ at: start + host + latency + random.next() * options.jitterMs, host });
  }
  arrivals.sort((a, b) => a.at - b.at);

  const drawn: number[] = [];
  const truth: number[] = [];
  let next = 0;
  for (let now = start; now <= start + end; now += FRAME_MS) {
    while (next < arrivals.length && (arrivals[next] as { at: number }).at <= now) {
      const { at, host } = arrivals[next] as { at: number; host: number };
      interp.push({ x: host * SPEED }, at, options.useHostTime ? host : undefined);
      next += 1;
    }
    const value = interp.sample(now);
    if (value && now > start + 500) {
      drawn.push(value.x);
      truth.push((now - start - latency - DELAY_MS) * SPEED);
    }
  }
  return { drawn, truth };
}

function frozenShare(drawn: readonly number[]): number {
  let frozen = 0;
  for (let i = 1; i < drawn.length; i++) if (drawn[i] === drawn[i - 1]) frozen += 1;
  return frozen / (drawn.length - 1);
}

describe('SnapshotInterpolator', () => {
  it('moves on every frame with a 66 ms period, a 120 ms delay and jittered arrivals', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { drawn } = run({ jitterMs: 60, seed, useHostTime: true });
      expect(frozenShare(drawn)).toBeLessThan(0.02);
      // And never backwards.
      for (let i = 1; i < drawn.length; i++) expect(drawn[i] as number).toBeGreaterThanOrEqual(drawn[i - 1] as number);
    }
  });

  it('timed by the host clock, draws at a steady speed whatever the radio does', () => {
    const { drawn } = run({ jitterMs: 60, seed: 9, useHostTime: true });
    const expected = SPEED * FRAME_MS;
    let worst = 0;
    for (let i = 1; i < drawn.length; i++) worst = Math.max(worst, Math.abs((drawn[i] as number) - (drawn[i - 1] as number) - expected));
    // Jitter of up to 60 ms in arrival moves no frame by more than a fraction
    // of one frame's travel. Timed by arrival it would lurch by several.
    expect(worst).toBeLessThan(expected * 0.5);
  });

  it('draws about one delay behind the host, and no further', () => {
    const { drawn, truth } = run({ jitterMs: 60, seed: 4, useHostTime: true });
    let worst = 0;
    for (let i = 0; i < drawn.length; i++) worst = Math.max(worst, Math.abs((drawn[i] as number) - (truth[i] as number)));
    // Within 30 ms of motion of "exactly DELAY_MS behind the earliest arrival".
    expect(worst).toBeLessThan(30 * SPEED);
  });

  it('still moves on nearly every frame with no host clock, timed by arrival', () => {
    const { drawn } = run({ jitterMs: 30, seed: 3, useHostTime: false });
    expect(frozenShare(drawn)).toBeLessThan(0.05);
  });

  it('carries the motion on briefly when starved, then holds', () => {
    const interp = new SnapshotInterpolator<Dot>(lerp, 100, { maxExtrapolateMs: 50 });
    interp.push({ x: 0 }, 1000, 0);
    interp.push({ x: 66 }, 1066, 66);
    // The newest snapshot is 30 ms in the drawn past: carried on 30 ms.
    expect(interp.sample(1066 + 100 + 30)?.x).toBeCloseTo(96, 6);
    // Never more than 50 ms past it, however long the gap.
    expect(interp.sample(1066 + 100 + 50)?.x).toBeCloseTo(116, 6);
    expect(interp.sample(1066 + 100 + 5000)?.x).toBeCloseTo(116, 6);
  });

  it('never carries on past a snapshot the game will not blend across', () => {
    const snapping = (from: Dot, to: Dot, t: number): Dot => (to.x < from.x ? to : lerp(from, to, t));
    const interp = new SnapshotInterpolator<Dot>(snapping, 100);
    interp.push({ x: 500 }, 1000, 0);
    interp.push({ x: 0 }, 1066, 66); // a goal: back to the spot
    expect(interp.sample(1066 + 100 + 40)?.x).toBe(0);
  });

  it('drops a stale snapshot and lets one with the same host time replace the newest', () => {
    const interp = new SnapshotInterpolator<Dot>(lerp, 0);
    interp.push({ x: 0 }, 1000, 0);
    interp.push({ x: 100 }, 1100, 100);
    interp.push({ x: 50 }, 1050, 50); // overtaken: handed over after the newer one
    expect(interp.sample(1100)?.x).toBe(100);
    interp.push({ x: 120 }, 1100, 100); // the host's board changed, its clock did not
    expect(interp.sample(1100)?.x).toBe(120);
  });

  it('picks up again after the host clock stood still through an outage', () => {
    const interp = new SnapshotInterpolator<Dot>(lerp, 100);
    for (let host = 0; host <= 660; host += 66) interp.push({ x: host }, 10_000 + host + 40, host);
    // Five seconds of silence: the host does not simulate while the link is
    // down, so its clock resumes where it stopped while this one has run on.
    const back = 10_000 + 660 + 40 + 5000;
    for (let i = 1; i <= 6; i++) interp.push({ x: 660 + 66 * i }, back + 66 * i, 660 + 66 * i);
    const later = back + 66 * 6 + 100;
    const a = interp.sample(later)?.x as number;
    const b = interp.sample(later + FRAME_MS)?.x as number;
    expect(a).toBeGreaterThan(660);
    expect(b).toBeGreaterThan(a);
  });

  it('is empty until the first snapshot and after a reset', () => {
    const interp = new SnapshotInterpolator<Dot>(lerp, 100);
    expect(interp.sample(0)).toBeNull();
    expect(interp.hasData).toBe(false);
    interp.push({ x: 1 }, 10, 0);
    expect(interp.sample(0)?.x).toBe(1);
    interp.reset();
    expect(interp.hasData).toBe(false);
    expect(interp.sample(0)).toBeNull();
  });
});
