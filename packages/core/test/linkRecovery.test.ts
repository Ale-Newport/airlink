/**
 * Two ways a session used to be left holding a link it would never use again.
 *
 * 1. Silence, then traffic. The liveness timer moves to RECONNECTING after ~20 s
 *    of silence but leaves the link open, and nothing moved back when the peer
 *    spoke again - so a link that recovered carried nothing until a new dial
 *    replaced it, which a backgrounded iPhone may never allow.
 *
 * 2. A first meeting whose link dies mid-ceremony. PAIRING has no
 *    RECONNECTING, so nothing announced the loss and nothing redialled; and
 *    when a new link did arrive, migrateToLink jumped straight to CONNECTED
 *    as if the six digits had been compared.
 */
import { describe, expect, it } from 'vitest';
import { TransportKind, type PeerCapabilities } from '../src/protocol/capabilities.js';
import { SeededRandom } from '../src/crypto/random.js';
import { createIdentity } from '../src/crypto/identity.js';
import type { HandshakeConfig } from '../src/crypto/handshake.js';
import { PeerSession } from '../src/session/peerSession.js';
import { ConnectionState } from '../src/session/stateMachine.js';
import { MockNetwork, mockToken } from '../src/transport/mock.js';
import { VirtualClock } from '../src/util/time.js';
import { PROTOCOL_VERSION, MessageType } from '../src/protocol/constants.js';
import { LinkState } from '../src/transport/types.js';

function caps(name: string): PeerCapabilities {
  return {
    protocolVersion: PROTOCOL_VERSION, appVersion: '0', platform: 'node', deviceModel: 'sim', displayName: name,
    deviceId: `device-${name}`, transports: [TransportKind.MOCK], features: [], games: [], maxPayloadBytes: 65536,
  };
}

async function pair(trusted: boolean) {
  const clock = new VirtualClock();
  const network = new MockNetwork(clock, 0xa11);
  const rA = new SeededRandom(1);
  const rB = new SeededRandom(2);
  const idA = createIdentity(rA, 1000);
  const idB = createIdentity(rB, 1000);
  const cfgA: HandshakeConfig = {
    identity: idA, capabilities: caps('A'), random: rA,
    lookupTrustedKey: (p) => (trusted && p === idB.peerId ? idB.signing.publicKey : undefined),
  };
  const cfgB: HandshakeConfig = {
    identity: idB, capabilities: caps('B'), random: rB,
    lookupTrustedKey: (p) => (trusted && p === idA.peerId ? idA.signing.publicKey : undefined),
  };
  const tA = network.createTransport('endpoint-a');
  const tB = network.createTransport('endpoint-b');
  await tB.startAdvertising({ protocolVersion: PROTOCOL_VERSION, token: mockToken(2), displayName: 'B' });
  await tA.startDiscovery();
  const a = new PeerSession('b', { clock, handshake: cfgA });
  const b = new PeerSession('a', { clock, handshake: cfgB });
  tB.events.on('incomingLink', ({ link }) => {
    if (b.isSecure) b.migrateToLink(link);
    else b.startAsResponder(link);
  });
  const pending = tA.connect('endpoint-b');
  await clock.advanceAsync(200);
  const linkA = await pending;
  await a.startAsInitiator(linkA);
  await clock.advanceAsync(2000);
  return { clock, network, a, b, tA, linkA };
}

describe('a link that goes quiet and then recovers', () => {
  it('is picked up again as soon as the peer speaks on it', async () => {
    const { clock, network, a, b, linkA } = await pair(true);
    expect(a.state).toBe(ConnectionState.CONNECTED);

    network.setConditions({ reliableLossRate: 1, realtimeLossRate: 1 });
    await clock.advanceAsync(25_000);
    expect(a.state).toBe(ConnectionState.RECONNECTING);
    network.setConditions({ reliableLossRate: 0, realtimeLossRate: 0 });

    const got: string[] = [];
    a.events.on('message', (m) => {
      if (m.type === MessageType.MESSAGE) got.push((m.value as { t: string }).t);
    });
    for (let i = 0; i < 3; i++) {
      b.sendReliable(MessageType.MESSAGE, { t: `hi${i}` });
      await clock.advanceAsync(1000);
    }
    await clock.advanceAsync(20_000);

    expect(linkA.state).toBe(LinkState.CONNECTED);
    expect(a.state).toBe(ConnectionState.CONNECTED);
    expect(got).toEqual(['hi0', 'hi1', 'hi2']);
  });
});

describe('a first meeting whose link dies mid-ceremony', () => {
  it('says so, and stays a first meeting on the new link until both confirm', async () => {
    const { clock, network, a, b, tA, linkA } = await pair(false);
    expect(a.state).toBe(ConnectionState.PAIRING);

    const lost: string[] = [];
    a.events.on('linkLost', () => lost.push(a.state));
    network.partition('endpoint-a', 'endpoint-b');
    await clock.advanceAsync(100);
    expect(linkA.state).toBe(LinkState.CLOSED);
    expect(lost).toEqual([ConnectionState.PAIRING]);

    network.heal('endpoint-a', 'endpoint-b');
    const pending = tA.connect('endpoint-b');
    await clock.advanceAsync(300);
    a.migrateToLink(await pending);
    await clock.advanceAsync(500);
    // Not CONNECTED: nobody has compared the six digits yet.
    expect(a.state).toBe(ConnectionState.PAIRING);

    a.confirmPairing(true);
    b.confirmPairing(true);
    await clock.advanceAsync(1000);
    expect(a.state).toBe(ConnectionState.CONNECTED);
  });
});

describe('a message that runs out of attempts', () => {
  /**
   * The reliable channel used to delete a record after its eighth attempt and
   * tell nobody on the far side, whose in-order watermark then waited for that
   * sequence number for the rest of the session: everything sent afterwards -
   * chat, game moves, invitations - sat undelivered in its reorder buffer.
   */
  it('does not wedge the channel: everything sent before and after arrives, in order', async () => {
    const { clock, network, a, b, tA } = await pair(true);
    expect(a.state).toBe(ConnectionState.CONNECTED);

    const got: string[] = [];
    b.events.on('message', (m) => {
      if (m.type === MessageType.MESSAGE) got.push((m.value as { t: string }).t);
    });
    const failed: number[] = [];
    a.events.on('deliveryFailed', ({ seq }) => failed.push(seq));

    a.sendReliable(MessageType.MESSAGE, { t: 'before' });
    await clock.advanceAsync(1000);

    // An outage the link layer does not report: the link stays "connected".
    network.setConditions({ reliableLossRate: 1, realtimeLossRate: 1 });
    a.sendReliable(MessageType.MESSAGE, { t: 'during' });
    for (let t = 0; t < 40_000 && failed.length === 0; t += 50) await clock.advanceAsync(50);
    expect(failed).toHaveLength(1); // still reported, once, so the app can react
    network.setConditions({ reliableLossRate: 0, realtimeLossRate: 0 });

    // Recovery on whatever link the session ends up on.
    if (a.state === ConnectionState.RECONNECTING) {
      const pending = tA.connect('endpoint-b');
      await clock.advanceAsync(200);
      a.migrateToLink(await pending);
      await clock.advanceAsync(500);
    }
    a.sendReliable(MessageType.MESSAGE, { t: 'after-1' });
    a.sendReliable(MessageType.MESSAGE, { t: 'after-2' });
    await clock.advanceAsync(30_000);

    expect(got).toEqual(['before', 'during', 'after-1', 'after-2']);
    expect(a.state).toBe(ConnectionState.CONNECTED);
  });
});

describe('a phone that was asleep, not gone', () => {
  it('does not declare the link dead for a silence nobody could have heard', async () => {
    const { clock, a, b, linkA } = await pair(true);
    const states: string[] = [];
    a.events.on('stateChanged', ({ state }) => states.push(state));

    // iOS suspends the app: time passes and not one timer runs.
    const asleep = clock as unknown as { current: number; tasks: { fireAt: number }[] };
    const wakeUp = asleep.current + 10 * 60_000;
    for (const task of asleep.tasks) task.fireAt = Math.max(task.fireAt, wakeUp);
    asleep.current = wakeUp;

    await clock.advanceAsync(30_000);
    expect(states).toEqual([]);
    expect(a.state).toBe(ConnectionState.CONNECTED);
    expect(b.state).toBe(ConnectionState.CONNECTED);
    expect(linkA.state).toBe(LinkState.CONNECTED);
  });

  it('survives being handed back the link it already has', async () => {
    const { clock, a, b, linkA } = await pair(true);
    // Dialling a phone we are still connected to over Bluetooth returns the
    // same link. Migrating onto it used to close it first.
    a.migrateToLink(linkA);
    await clock.advanceAsync(1000);
    expect(linkA.state).toBe(LinkState.CONNECTED);
    expect(a.currentLink).toBe(linkA);

    const got: string[] = [];
    b.events.on('message', (m) => {
      if (m.type === MessageType.MESSAGE) got.push((m.value as { t: string }).t);
    });
    a.sendReliable(MessageType.MESSAGE, { t: 'still here' });
    await clock.advanceAsync(1000);
    expect(got).toEqual(['still here']);
  });
});

describe('two phones in two pockets', () => {
  it('stop waking each other up, and still deliver', async () => {
    const { clock, a, b, linkA } = await pair(true);
    a.setResting(true);
    b.setResting(true);
    await clock.advanceAsync(1_000);
    const before = linkA.metrics().packetsSent + linkA.metrics().packetsReceived;
    await clock.advanceAsync(600_000);
    expect(linkA.metrics().packetsSent + linkA.metrics().packetsReceived).toBe(before);
    expect([a.state, b.state]).toEqual([ConnectionState.CONNECTED, ConnectionState.CONNECTED]);

    let got = 0;
    b.events.on('message', (m) => (got += Number(m.type === MessageType.MESSAGE)));
    a.sendReliable(MessageType.MESSAGE, { t: 'wake up' });
    await clock.advanceAsync(1_000);
    expect(got).toBe(1);

    // Somebody looks again: the two go back to keeping an eye on each other.
    a.setResting(false);
    b.setResting(false);
    await clock.advanceAsync(60_000);
    expect(a.state).toBe(ConnectionState.CONNECTED);
  });
});

describe('a peer whose app restarted on a link that survived', () => {
  it('hands the link over, open, to whoever answers the new hello', async () => {
    const { clock, a, b, linkA } = await pair(true);
    const handed: { link: unknown; frame: Uint8Array }[] = [];
    b.events.on('peerRestarted', (event) => handed.push(event));
    const held = b.currentLink;

    // A's app died and came back: same radio connection, no keys.
    const random = new SeededRandom(77);
    const fresh = new PeerSession('b-again', {
      clock,
      handshake: {
        identity: createIdentity(random, 1000), capabilities: caps('A'), random, lookupTrustedKey: () => undefined,
      },
    });
    await fresh.startAsInitiator(linkA);
    await clock.advanceAsync(300);

    expect(handed).toHaveLength(1);
    expect(handed[0]!.link).toBe(held);
    expect(held!.state).toBe(LinkState.CONNECTED);
    expect(b.state).toBe(ConnectionState.RECONNECTING);
    // The hello proved nothing yet, so the old keys are kept.
    expect(b.isSecure).toBe(true);
    await fresh.close();
    await a.close();
  });
});

describe('a goodbye', () => {
  it('arrives with its reason', async () => {
    const { clock, a, b } = await pair(true);
    const closed: { peerReason?: string }[] = [];
    b.events.on('closed', (event) => closed.push(event));
    await Promise.all([a.close('disconnected by user'), clock.advanceAsync(1000)]);
    expect(closed).toEqual([{ reason: 'peer said goodbye', peerReason: 'disconnected by user' }]);
  });
});
