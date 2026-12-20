import { ConnectionState, VirtualClock } from '@airlink/core';
import { FriendConnector, YIELD_MS } from '../src/client/friendConnector';
import { QUIET_MS, QuietPresence } from '../src/client/quietPresence';

function setup(over: Partial<ConstructorParameters<typeof FriendConnector>[0]> = {}) {
  const clock = new VirtualClock();
  const dials: number[] = [];
  const world = { busy: false, reachable: true };
  const connector = new FriendConnector({
    clock,
    random: () => 1,
    isFriend: (peerId) => peerId === 'MARIA',
    isBusy: () => world.busy,
    isReachable: () => world.reachable,
    letsThemDialFirst: () => false,
    dial: async () => {
      dials.push(clock.now());
      throw new Error('out of range');
    },
    ...over,
  });
  return { clock, connector, dials, world };
}

describe('FriendConnector', () => {
  test('goes after a friend the moment they are seen, and after nobody else', async () => {
    const { clock, connector, dials } = setup();
    connector.seen('STRANGER');
    await clock.advanceAsync(60_000);
    expect(dials).toHaveLength(0);
    connector.seen('MARIA');
    await clock.advanceAsync(1);
    expect(dials).toHaveLength(1);
  });

  test('tries again for as long as they are there, further apart each time', async () => {
    const { clock, connector, dials } = setup();
    connector.seen('MARIA');
    await clock.advanceAsync(600_000);
    const seconds = dials.slice(1).map((at, index) => Math.round((at - (dials[index] as number)) / 1000));
    expect(seconds.slice(0, 6)).toEqual([2, 4, 8, 15, 30, 60]);
    expect(Math.max(...seconds)).toBe(60);
  });

  test('gives the other phone its turn first when the turn is theirs', async () => {
    const { clock, connector, dials } = setup({ letsThemDialFirst: () => true });
    connector.seen('MARIA');
    await clock.advanceAsync(YIELD_MS - 1);
    expect(dials).toHaveLength(0);
    await clock.advanceAsync(2);
    expect(dials).toHaveLength(1);
  });

  test('leaves alone somebody who was disconnected on purpose, until released', async () => {
    const { clock, connector, dials } = setup();
    connector.hold('MARIA');
    connector.seen('MARIA');
    await clock.advanceAsync(60_000);
    expect(dials).toHaveLength(0);
    connector.release('MARIA');
    connector.seen('MARIA');
    await clock.advanceAsync(1);
    expect(dials).toHaveLength(1);
  });

  test('stops when they go out of reach and starts afresh when they come back', async () => {
    const { clock, connector, dials, world } = setup();
    connector.seen('MARIA');
    await clock.advanceAsync(1);
    world.reachable = false;
    await clock.advanceAsync(600_000);
    expect(dials).toHaveLength(1);
    world.reachable = true;
    connector.seen('MARIA');
    await clock.advanceAsync(1);
    expect(dials).toHaveLength(2);
  });
});

describe('QuietPresence', () => {
  const at = { now: 0 };
  beforeEach(() => (at.now = 0));
  const make = () => new QuietPresence(() => at.now);

  test('a friend whose link blinks never stops looking connected', () => {
    const quiet = make();
    quiet.present('MARIA', ConnectionState.CONNECTED);
    for (const state of [ConnectionState.RECONNECTING, ConnectionState.FAILED, ConnectionState.CONNECTING, ConnectionState.AUTHENTICATING]) {
      at.now += 2_000;
      expect(quiet.present('MARIA', state)).toBe(ConnectionState.CONNECTED);
    }
    expect(quiet.present('MARIA', ConnectionState.CONNECTED)).toBe(ConnectionState.CONNECTED);
  });

  test('one who stays away becomes nearby, never reconnecting or failed', () => {
    const quiet = make();
    quiet.present('MARIA', ConnectionState.CONNECTED);
    quiet.present('MARIA', ConnectionState.RECONNECTING);
    at.now = QUIET_MS;
    expect(quiet.present('MARIA', ConnectionState.RECONNECTING)).toBe(ConnectionState.DISCOVERED);
    expect(quiet.present('MARIA', ConnectionState.FAILED)).toBe(ConnectionState.DISCOVERED);
  });

  test('a disconnection somebody asked for shows at once', () => {
    const quiet = make();
    quiet.present('MARIA', ConnectionState.CONNECTED);
    expect(quiet.present('MARIA', ConnectionState.DISCONNECTED, true)).toBe(ConnectionState.DISCOVERED);
  });
});
