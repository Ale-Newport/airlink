/**
 * Report, block and suspend: the effects, not the dialogs.
 *
 * App Store guideline 1.2 asks for a way to report objectionable content, to
 * block abusive users, and for the developer to act on reports. The dangerous
 * version of each is the one that looks right and does nothing, so every test
 * here asserts what changed - in SQLite, in the trust store, in the outbox,
 * on the wire - rather than what was shown.
 */
import {
  canonicalJson,
  generateSigningKeyPair,
  sign,
  toBase64,
  utf8Encode,
  verifyReport,
  type SignedReport,
} from '@airlink/core';
import { TERMS_VERSION, services } from '@airlink/config';
import { AirLinkClient } from '../src/client/AirLinkClient.js';
import { SqliteTrustStore } from '../src/data/sqliteTrustStore.js';
import { safetyCenterFor } from '../src/safety/safetyCenter.js';
import { chatCenterFor } from '../src/screens/chat/chatCenter.js';
import { safetyCopy } from '../src/safety/copy.js';
import { AppPhase, useAppStore } from '../src/state/index.js';

/** A peer id is 16 Crockford base32 characters. */
const THEM = '7Q2M9KXR4TVN8BCD';
const moderation = services.moderation as { url: string; anonKey: string; listPublicKey: string };
const realFetch = globalThis.fetch;

async function bootClient(): Promise<AirLinkClient> {
  const client = new AirLinkClient({ appVersion: '1.0.0', platform: 'ios', deviceModel: 'test' });
  await client.load();
  await client.createProfile('Ada', null);
  return client;
}

/** A conversation with one message from them, as if it had arrived. */
function seedConversation(client: AirLinkClient, body = 'hello', hiddenReason: 'filter' | null = null): string {
  client.db.peers.upsertSeen({ peerId: THEM, displayName: 'Mallory', identityPublic: new Uint8Array(32).fill(7), now: 1 });
  const conversation = client.db.conversations.ensureDirect(THEM, `direct:${THEM}`, 1);
  client.db.messages.insert({
    id: `m-${body}`,
    conversationId: conversation.id,
    senderPeerId: THEM,
    kind: 'text',
    body,
    sentAt: 2,
    receivedAt: 2,
    status: 'delivered',
    ...(hiddenReason ? { hiddenReason } : {}),
  });
  return conversation.id;
}

function respond(status: number, json: unknown = {}): jest.Mock {
  const mock = jest.fn(async () => ({ status, ok: status >= 200 && status < 300, json: async () => json }));
  globalThis.fetch = mock as unknown as typeof fetch;
  return mock;
}

afterEach(() => {
  moderation.url = '';
  moderation.anonKey = '';
  moderation.listPublicKey = '';
  globalThis.fetch = realFetch;
  useAppStore.getState().reset();
  globalThis.__airlinkNativeTest?.clearCalls();
  globalThis.__airlinkSqliteTest?.clear();
  globalThis.__airlinkKeychainTest?.clear();
});

describe('terms', () => {
  test('nothing is accepted until the person accepts the current version', async () => {
    const client = await bootClient();
    const safety = safetyCenterFor(client);
    expect(safety.hasAcceptedTerms()).toBe(false);
    safety.acceptTerms(5);
    expect(safety.hasAcceptedTerms()).toBe(true);
    expect(client.db.settings.getJson('safety.terms', null)).toEqual({ version: TERMS_VERSION, acceptedAt: 5 });
    // An older acceptance is not an acceptance of the current terms.
    client.db.settings.setJson('safety.terms', { version: '2000-01-01', acceptedAt: 1 }, 1);
    expect(safety.hasAcceptedTerms()).toBe(false);
  });
});

describe('blocking', () => {
  test('a stranger never stored before can be blocked, and it survives a restart', async () => {
    const client = await bootClient();
    expect(client.db.peers.get(THEM)).toBeNull();
    safetyCenterFor(client).block(THEM, 'Mallory');
    expect(client.trustStore.isBlocked(THEM)).toBe(true);
    // A fresh store over the same table is what the next launch does.
    expect(new SqliteTrustStore(client.db.peers).isBlocked(THEM)).toBe(true);
    expect(safetyCenterFor(client).blockedPeople().map((p) => p.peerId)).toEqual([THEM]);
  });

  test('their conversation and messages disappear at once, and come back on unblock', async () => {
    const client = await bootClient();
    const conversationId = seedConversation(client);
    const chat = chatCenterFor(client);
    expect(chat.listConversations()).toHaveLength(1);

    safetyCenterFor(client).block(THEM, 'Mallory');
    expect(chat.listConversations()).toHaveLength(0);
    expect(chat.readPage(conversationId, 40).messages).toHaveLength(0);
    // Kept, hidden: the evidence is not destroyed by blocking.
    expect(client.db.messages.get('m-hello')?.hiddenReason).toBe('blocked');

    safetyCenterFor(client).unblock(THEM);
    expect(client.trustStore.isBlocked(THEM)).toBe(false);
    expect(chat.readPage(conversationId, 40).messages).toHaveLength(1);
  });

  test('a block is reported to the developer through the same queue as a report', async () => {
    const client = await bootClient();
    safetyCenterFor(client).block(THEM, 'Mallory');
    const [notice] = safetyCenterFor(client).reports();
    expect(notice?.kind).toBe('block');
    expect(notice?.subjectPeerId).toBe(THEM);
    expect(notice?.status).toBe('pending');
  });

  test('a refused peer cannot be messaged', async () => {
    const client = await bootClient();
    seedConversation(client);
    safetyCenterFor(client).block(THEM, 'Mallory');
    expect(chatCenterFor(client).send(THEM, 'Mallory', 'hi', null)).toBe(false);
  });
});

describe('the content filter in chat', () => {
  test('a filtered message is never drawn, but stays available as evidence', async () => {
    const client = await bootClient();
    const conversationId = seedConversation(client, 'i will kill you', 'filter');
    const chat = chatCenterFor(client);
    const [shown] = chat.readPage(conversationId, 40).messages;
    expect(shown?.body).toBe(safetyCopy.filter.hiddenMessage);
    expect(chat.listConversations()[0]?.lastMessage?.body).toBe(safetyCopy.filter.hiddenMessage);
    expect(chat.evidenceFor('m-i will kill you')).toBe('i will kill you');
  });

  test('an abusive message is refused before it is stored or sent', async () => {
    const client = await bootClient();
    seedConversation(client);
    expect(chatCenterFor(client).send(THEM, 'Mallory', 'kill yourself', null)).toBe(false);
    expect(chatCenterFor(client).send(THEM, 'Mallory', 'see you at the gate', null)).toBe(true);
  });
});

describe('reports', () => {
  test('with no internet a report is saved, signed, and says it is waiting', async () => {
    const client = await bootClient();
    const safety = safetyCenterFor(client);
    const stored = safety.report({
      subjectPeerId: THEM,
      subjectName: 'Mallory',
      category: 'harassment',
      description: 'kept insulting me',
      content: { kind: 'message', text: 'you are worthless', sentAt: 2 },
    });
    expect(stored.reference).toMatch(/^AL-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    const [saved] = safety.reports();
    expect(saved?.status).toBe('pending');
    expect(saved?.receivedAt).toBeNull();
    expect(verifyReport(saved?.body as SignedReport)).toBe(true);
    expect(saved?.body?.reporter.peerId).toBe(client.profile?.peerId);
  });

  test('a report is "received" only once the moderation service says so', async () => {
    const client = await bootClient();
    const safety = safetyCenterFor(client);
    safety.report({ subjectPeerId: THEM, subjectName: 'Mallory', category: 'spam' });

    moderation.url = 'https://moderation.test';
    moderation.anonKey = 'anon';

    // A server fault keeps it waiting.
    respond(503);
    await safety.flush();
    expect(safety.reports()[0]?.status).toBe('pending');

    // Confirmed: received, with the server's time, and the evidence leaves the phone.
    const fetchMock = respond(201, { receivedAt: '2026-12-09T10:00:00.000Z' });
    await safety.flush();
    const [delivered] = safety.reports();
    expect(delivered?.status).toBe('received');
    expect(delivered?.receivedAt).toBe(Date.parse('2026-12-09T10:00:00.000Z'));
    expect(delivered?.body).toBeNull();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://moderation.test/functions/v1/moderation-report');
    expect(verifyReport(JSON.parse(String(init.body)) as SignedReport)).toBe(true);
  });

  test('the Neon backend needs no apikey: none is sent, and reports still go out', async () => {
    const client = await bootClient();
    const safety = safetyCenterFor(client);
    safety.report({ subjectPeerId: THEM, subjectName: 'Mallory', category: 'spam' });

    moderation.url = 'https://moderation.test';
    moderation.anonKey = '';
    expect(safety.backendConfigured).toBe(true);

    const fetchMock = respond(201, { receivedAt: 1_797_000_000_000 });
    await safety.flush();
    expect(safety.reports()[0]?.status).toBe('received');
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(Object.keys(init.headers as Record<string, string>)).toEqual(['Content-Type']);
  });

  test('a reference already taken is re-signed under a new one, not dropped', async () => {
    const client = await bootClient();
    const safety = safetyCenterFor(client);
    const first = safety.report({ subjectPeerId: THEM, subjectName: 'Mallory', category: 'threat' });
    moderation.url = 'https://moderation.test';
    moderation.anonKey = 'anon';
    respond(409);
    await safety.flush();
    const [again] = safety.reports();
    expect(again?.status).toBe('pending');
    expect(again?.reference).not.toBe(first.reference);
    expect(again?.body?.reference).toBe(again?.reference);
    expect(verifyReport(again?.body as SignedReport)).toBe(true);
    respond(201, { receivedAt: Date.now() });
    await safety.flush();
    expect(safety.reports()[0]?.status).toBe('received');
  });

  test('an invalid report is marked undeliverable rather than retried forever', async () => {
    const client = await bootClient();
    const safety = safetyCenterFor(client);
    safety.report({ subjectPeerId: THEM, subjectName: 'Mallory', category: 'other' });
    moderation.url = 'https://moderation.test';
    moderation.anonKey = 'anon';
    respond(400);
    await safety.flush();
    expect(safety.reports()[0]?.status).toBe('rejected');
  });
});

describe('suspensions', () => {
  const server = generateSigningKeyPair();
  const signed = (body: object): object => ({
    ...body,
    signature: toBase64(sign(utf8Encode(canonicalJson(body)), server.secretKey)),
  });

  test('a signed list refuses a suspended person and suspends this phone if it is listed', async () => {
    const client = await bootClient();
    moderation.url = 'https://moderation.test';
    moderation.anonKey = 'anon';
    moderation.listPublicKey = toBase64(server.publicKey);
    const own = client.profile?.peerId as string;
    respond(200, signed({ v: 1, issuedAt: Date.now(), entries: [{ peerId: THEM, status: 'banned', until: null }] }));

    const safety = safetyCenterFor(client);
    await safety.refreshSuspensions();
    expect(safety.isRefused(THEM)).toBe(true);
    expect(safety.isSelfSuspended()).toBe(false);

    respond(200, signed({ v: 1, issuedAt: Date.now() + 1, entries: [{ peerId: own, status: 'suspended', until: null }] }));
    await safety.refreshSuspensions();
    expect(safety.isSelfSuspended()).toBe(true);
    expect(useAppStore.getState().phase).toBe(AppPhase.SUSPENDED);
  });

  test('a list not signed by the moderation key changes nothing', async () => {
    const client = await bootClient();
    moderation.url = 'https://moderation.test';
    moderation.anonKey = 'anon';
    moderation.listPublicKey = toBase64(server.publicKey);
    const forger = generateSigningKeyPair();
    const body = { v: 1, issuedAt: Date.now(), entries: [{ peerId: THEM, status: 'banned', until: null }] };
    respond(200, { ...body, signature: toBase64(sign(utf8Encode(canonicalJson(body)), forger.secretKey)) });
    await safetyCenterFor(client).refreshSuspensions();
    expect(safetyCenterFor(client).isRefused(THEM)).toBe(false);
  });
});
