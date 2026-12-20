/**
 * Two real clients, two mock radios, and everything that used to make people
 * tap Connect again: a link that drops, an app that leaves the screen, an app
 * iOS throws away. The rule is the same for all of them. The two phones sort it
 * out by themselves, and nobody is asked anything.
 */
import { MockNetwork, TransportKind, TypedEmitter, systemClock, ConnectionState, type Link } from '@airlink/core';
import { AirLinkClient } from '../src/client/AirLinkClient';
import { chatCenterFor } from '../src/screens/chat/chatCenter';

/** Which phone the mocked keychain, database and radios belong to right now. */
let generation = 0;
const phones: { current: string } = ((globalThis as any).__phones = { current: 'A' });

jest.mock('react-native-keychain', () => {
  const vault = new Map<string, unknown>();
  const at = (options: any = {}) => `${(globalThis as any).__phones.current}:${options.service ?? 'default'}`;
  return {
    ACCESSIBLE: { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'afterFirstUnlockThisDeviceOnly' },
    setGenericPassword: async (username: string, password: string, options: any = {}) => {
      vault.set(at(options), { username, password, service: options.service });
      return true;
    },
    getGenericPassword: async (options: any) => vault.get(at(options)) ?? false,
    resetGenericPassword: async (options: any) => vault.delete(at(options)),
  };
});

jest.mock('@op-engineering/op-sqlite', () => {
  const real = require('./support/sqliteMock').sqlite();
  const disks = new Map<string, unknown>();
  return {
    ...real,
    open: () => {
      const phone = (globalThis as any).__phones.current;
      if (!disks.has(phone)) disks.set(phone, real.open());
      return disks.get(phone);
    },
  };
});

jest.mock('../src/native/NativeTransportAdapter', () => ({
  NativeTransportHost: class {
    constructor() {
      return (globalThis as any).__hosts.get((globalThis as any).__phones.current)();
    }
  },
}));

type Air = Record<'ble' | 'wifi', MockNetwork>;

/** A mock radio that says which real one it is standing in for. */
function radio(network: MockNetwork, endpoint: string, kind: TransportKind): any {
  const inner = network.createTransport(endpoint, { highBandwidth: kind !== TransportKind.BLE });
  const events = new TypedEmitter<any>();
  const dress = (link: Link): Link => Object.assign(link, { transport: kind });
  inner.events.on('peerDiscovered', ({ peer }) => events.emit('peerDiscovered', { peer: { ...peer, transport: kind } }));
  inner.events.on('peerLost', (event) => events.emit('peerLost', event));
  inner.events.on('availabilityChanged', (event) => events.emit('availabilityChanged', event));
  inner.events.on('incomingLink', ({ link }) => events.emit('incomingLink', { link: dress(link) }));
  return {
    kind,
    events,
    profile: { ...inner.profile, kind, preference: kind === TransportKind.BLE ? 10 : 90, highBandwidth: kind !== TransportKind.BLE },
    availability: () => inner.availability(),
    startAdvertising: (record: any) => inner.startAdvertising(record),
    stopAdvertising: () => inner.stopAdvertising(),
    startDiscovery: () => inner.startDiscovery(),
    stopDiscovery: () => inner.stopDiscovery(),
    connect: async (id: string) => dress(await inner.connect(id)),
    shutdown: async () => {
      await inner.shutdown();
      network.removeTransport(endpoint);
    },
  };
}

const hosts: Map<string, () => unknown> = ((globalThis as any).__hosts = new Map());
let air: Air;
let launches = 0;

interface Phone {
  client: AirLinkClient;
  endpoint: string;
  states: ConnectionState[];
  questions: number;
}

async function launch(name: 'A' | 'B', wifi = true): Promise<Phone> {
  // A new pair of phones each test: the vault and the disks are keyed by this.
  const owner = `${name}${generation}`;
  phones.current = owner;
  // A phone's Bluetooth address outlives its app, so the endpoint does too.
  const endpoint = name;
  hosts.set(owner, () => {
    const all = [radio(air.ble, endpoint, TransportKind.BLE)];
    if (wifi) all.push(radio(air.wifi, `${endpoint}-${++launches}`, TransportKind.LOCAL_NETWORK));
    return {
      logs: new TypedEmitter(),
      deviceCapabilities: null,
      start: async () => ({}),
      all: () => all,
      get: (kind: TransportKind) => all.find((t) => t.kind === kind),
      requestPermissions: async () => ({ granted: true, grantedTransports: [], deniedTransports: [], requiresSettings: false }),
      suppressedKinds: () => [],
      setSuppressed: async () => undefined,
      shutdown: async () => {
        for (const t of all) await t.shutdown();
      },
    };
  });
  const client = new AirLinkClient({ appVersion: '0', platform: 'ios', deviceModel: 'test' });
  const { hasProfile } = await client.load();
  if (!hasProfile) await client.createProfile(name === 'A' ? 'Alejandro' : 'Maria', null);
  const phone: Phone = { client, endpoint, states: [], questions: 0 };
  client.events.on('connectionChanged', ({ state }) => phone.states.push(state));
  client.events.on('pairingRequired', () => phone.questions++);
  chatCenterFor(client);
  await client.start();
  return phone;
}

/** Small steps, because a radio answers a timer with a promise and back again. */
async function wait(ms: number, step = 50): Promise<void> {
  for (let left = ms; left > 0; left -= step) {
    jest.advanceTimersByTime(Math.min(step, left));
    for (let turn = 0; turn < 40; turn++) await Promise.resolve();
  }
}
const idOf = (phone: Phone) => phone.client.localIdentity.peerId;
const link = (from: Phone, to: Phone) => from.client.peer(idOf(to))?.session;
const connected = (a: Phone, b: Phone) =>
  link(a, b)?.state === ConnectionState.CONNECTED && link(b, a)?.state === ConnectionState.CONNECTED;

/** Wait for something that needs the radio's clock to move. */
async function during<T>(work: Promise<T>): Promise<T> {
  let done = false;
  const settled = work.finally(() => (done = true));
  settled.catch(() => undefined);
  await until(() => done, 60_000);
  return settled;
}

async function until(what: () => boolean, withinMs: number): Promise<number> {
  for (let waited = 0; waited <= withinMs; waited += 250) {
    if (what()) return waited;
    await wait(250);
  }
  throw new Error(`still not true after ${withinMs} ms`);
}

/** Two phones that have met once, through the real six-digit exchange. */
async function friends(wifi = true): Promise<[Phone, Phone]> {
  const a = await launch('A', wifi);
  const b = await launch('B', wifi);
  await until(() => a.client.nearby().length > 0, 10_000);
  await during(a.client.connect(a.client.nearby()[0]!.key));
  await until(() => a.questions > 0 && b.questions > 0, 10_000);
  for (const phone of [a, b]) for (const peer of (phone.client as any).peers.keys()) phone.client.confirmPairing(peer);
  await until(() => connected(a, b), 10_000);
  await wait(3_000);
  a.questions = b.questions = 0;
  return [a, b];
}

const inbox = (phone: Phone, from: Phone): string[] => {
  const centre = chatCenterFor(phone.client);
  return centre.readPage(centre.conversationFor(idOf(from), '')!, 50).messages.map((m: any) => m.body);
};
const say = (from: Phone, to: Phone, text: string) => chatCenterFor(from.client).send(idOf(to), '', text, null);

/** The process is gone without a goodbye, as when iOS reclaims its memory. */
async function kill(phone: Phone, other: Phone): Promise<void> {
  air.ble.partition(phone.endpoint, other.endpoint);
  const onWifi = air.wifi.allTransports().map((t) => t.endpointId);
  if (onWifi.length === 2) air.wifi.partition(onWifi[0]!, onWifi[1]!);
  await during(phone.client.stop());
  air.ble.heal(phone.endpoint, other.endpoint);
}

/** Walk apart, on every radio; returns the way back. */
function walkApart(): () => void {
  const pairs = [air.ble, air.wifi]
    .map((net) => ({ net, ends: net.allTransports().map((t) => t.endpointId) }))
    .filter(({ ends }) => ends.length === 2) as { net: MockNetwork; ends: [string, string] }[];
  for (const { net, ends } of pairs) net.partition(...ends);
  return () => {
    for (const { net, ends } of pairs) net.heal(...ends);
  };
}

/** Nobody was asked to compare six digits again, or told that it failed. */
function expectSilence(...phones: Phone[]): void {
  for (const phone of phones) {
    expect(phone.questions).toBe(0);
    expect(phone.states).not.toContain(ConnectionState.FAILED);
  }
}

const running = new Set<Phone>();
let a: Phone;
let b: Phone;

async function meet(wifi = true): Promise<void> {
  [a, b] = await friends(wifi);
  running.add(a).add(b);
}

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
  generation++;
  air = { ble: new MockNetwork(systemClock, 7), wifi: new MockNetwork(systemClock, 11) };
});

afterEach(async () => {
  for (const phone of running) await during(phone.client.stop());
  running.clear();
  jest.useRealTimers();
});

describe.each([
  ['with Wi-Fi', true],
  ['on Bluetooth alone', false],
])('two friends who have met, %s', (_, wifi) => {
  test('find each other again after ten minutes out of range, and what was written arrives', async () => {
    await meet(wifi);
    const comeBack = walkApart();
    await wait(1_000);
    say(a, b, 'written while apart');
    await wait(600_000);
    expect(connected(a, b)).toBe(false);

    comeBack();
    await until(() => connected(a, b), 65_000);
    await until(() => inbox(b, a).includes('written while apart'), 10_000);
    expectSilence(a, b);
  });

  test.each(['A', 'B'] as const)('carry on after iOS throws away the app on phone %s', async (name) => {
    await meet(wifi);
    const [gone, other] = name === 'A' ? [a, b] : [b, a];
    await kill(gone, other);
    running.delete(gone);
    await wait(5_000);

    const back = await launch(name, wifi);
    running.add(back);
    await until(() => connected(back, other), 40_000);
    say(back, other, 'back again');
    say(other, back, 'welcome');
    await until(() => inbox(other, back).includes('back again') && inbox(back, other).includes('welcome'), 10_000);
    expectSilence(back, other);
  });

  test('stay connected while one of them, and then both, have left the app', async () => {
    await meet(wifi);
    b.client.setForeground(false);
    await wait(10_000);
    // Wi-Fi goes with the app. By now it is not what they are talking over.
    const ends = air.wifi.allTransports().map((t) => t.endpointId);
    if (wifi) air.wifi.partition(ends[0]!, ends[1]!);
    expect(link(a, b)?.currentLink?.transport).toBe(TransportKind.BLE);

    a.states.length = b.states.length = 0;
    await wait(60_000);
    a.client.setForeground(false);
    await wait(60_000);
    expect(connected(a, b)).toBe(true);
    expect([...a.states, ...b.states]).not.toContain(ConnectionState.RECONNECTING);

    // Two phones in two pockets do not keep waking each other.
    const { packetsSent } = link(a, b)!.currentLink!.metrics();
    await wait(300_000);
    expect(link(a, b)!.currentLink!.metrics().packetsSent).toBe(packetsSent);

    say(a, b, 'shall we play?');
    await until(() => inbox(b, a).includes('shall we play?'), 5_000);
    expectSilence(a, b);
  });

  test('leave each other alone once one of them chose to disconnect, until they connect again', async () => {
    await meet(wifi);
    await during(a.client.disconnect(idOf(b)));
    await wait(60_000);
    expect(connected(a, b)).toBe(false);
    expect(a.client.hasLeft(idOf(b)) && b.client.hasLeft(idOf(a))).toBe(true);

    await during(a.client.connect(idOf(b)));
    await until(() => connected(a, b), 10_000);
    expectSilence(a, b);
  });
});
