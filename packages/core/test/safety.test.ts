import { describe, expect, it } from 'vitest';
import { FloodGuard, screenText } from '../src/index.js';

const blocked = (text: string, context: 'message' | 'name' | 'game' = 'message') =>
  screenText(text, context).allowed === false;

describe('content filter: what it refuses', () => {
  it.each([
    ['plain slur', 'you are a faggot'],
    ['upper case', 'NIGGER'],
    ['accents and ñ', 'eres un maricón'],
    ['digits for letters', 'n1gg3r'],
    ['symbols for letters', 'b!tch'],
    ['stretched letters', 'biiiiitch'],
    ['spaced letters', 'f a g g o t'],
    ['dotted letters', 'k.y.s'],
    ['zero-width characters', 'fag​got'],
    ['full-width letters', 'ｆａｇｇｏｔ'],
    ['Cyrillic look-alikes', 'сunt'],
    ['joined into one word', 'youfaggot'],
    ['English threat', 'I will kill you tomorrow'],
    ["threat with an apostrophe", "i'll kill you"],
    ['Spanish threat', 'te voy a matar'],
    ['Spanish threat with accents', 'mátate'],
    ['Spanish harassment phrase', 'hijo de puta'],
    ['phrase written as one word', 'hijodeputa'],
    ['sexual solicitation', 'send nudes'],
    ['sexual content in Spanish', 'pásame fotos desnuda'],
  ])('%s', (_label, text) => {
    expect(blocked(text)).toBe(true);
  });

  it('says which category it refused', () => {
    expect(screenText('te voy a matar', 'message')).toEqual({ allowed: false, category: 'threat' });
    expect(screenText('nigger', 'message')).toEqual({ allowed: false, category: 'hate' });
  });
});

describe('content filter: what it lets through', () => {
  it.each([
    'Scunthorpe is a town',
    'the assassin was caught',
    'a cocktail on the plane',
    'my therapist says hi',
    'he sniggered at the joke',
    'as soon as we land',
    'I passed the class',
    "let's play chess",
    'mi perra se llama Luna',
    'que tal el vuelo?',
    'cum laude',
    '4 people and 1 dog',
    '',
    '😂😂😂',
  ])('%s', (text) => {
    expect(blocked(text)).toBe(false);
  });

  it('allows mild swearing between people who chose to talk, but not in a name', () => {
    expect(blocked('this flight is shit', 'message')).toBe(false);
    expect(blocked('joder qué turbulencias', 'message')).toBe(false);
    expect(blocked('Shit Happens', 'name')).toBe(true);
    expect(blocked('Mierda', 'name')).toBe(true);
  });

  it('treats ordinary names as names', () => {
    for (const name of ['Ada', 'José María', 'Zoë', 'Sasha', 'Matt', 'Assia', 'Analía', 'Ñandú']) {
      expect(blocked(name, 'name')).toBe(false);
    }
  });
});

describe('flood guard', () => {
  it('allows a burst, then refuses until tokens refill', () => {
    const guard = new FloodGuard({ burst: 3, perSecond: 1, maxRepeats: 99, repeatWindowMs: 1000 });
    expect(guard.check('p', 'a', 0)).toBe('ok');
    expect(guard.check('p', 'b', 0)).toBe('ok');
    expect(guard.check('p', 'c', 0)).toBe('ok');
    expect(guard.check('p', 'd', 0)).toBe('flood');
    expect(guard.check('p', 'e', 1000)).toBe('ok');
  });

  it('refuses the same text pasted over and over', () => {
    const guard = new FloodGuard({ burst: 100, perSecond: 100, maxRepeats: 2, repeatWindowMs: 10_000 });
    expect(guard.check('p', 'spam', 0)).toBe('ok');
    expect(guard.check('p', 'SPAM ', 1)).toBe('ok');
    expect(guard.check('p', 'spam', 2)).toBe('repeat');
    expect(guard.check('p', 'spam', 20_000)).toBe('ok');
  });

  it('keeps senders apart', () => {
    const guard = new FloodGuard({ burst: 1, perSecond: 0, maxRepeats: 9, repeatWindowMs: 1 });
    expect(guard.check('a', 'x', 0)).toBe('ok');
    expect(guard.check('b', 'x', 0)).toBe('ok');
    expect(guard.check('a', 'y', 0)).toBe('flood');
  });
});

import {
  canonicalJson,
  createIdentity,
  generateSigningKeyPair,
  isSuspendedAt,
  makeReportReference,
  REPORT_REFERENCE_PATTERN,
  sign,
  signReport,
  systemRandom,
  toBase64,
  utf8Encode,
  verifyReport,
  verifySuspensionList,
} from '../src/index.js';

describe('safety reports', () => {
  const identity = createIdentity(systemRandom, 1);
  const input = {
    reference: 'AL-7F3K-92QD',
    kind: 'report' as const,
    category: 'harassment' as const,
    description: '  kept calling me names  ',
    subject: { peerId: '0123456789ABCDEF', displayName: 'Mallory' },
    content: { kind: 'message' as const, text: 'you are a ...', sentAt: 5 },
    app: { version: '1.0.0', build: '11', platform: 'ios' },
    createdAt: 1_765_000_000_000,
  };

  it('canonical JSON sorts keys at every level and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 'é' }], c: undefined } })).toBe('{"a":{"d":[3,{"y":"é","z":1}]},"b":1}');
  });

  it('makes readable, well-formed references', () => {
    for (let i = 0; i < 200; i++) expect(makeReportReference(systemRandom)).toMatch(REPORT_REFERENCE_PATTERN);
  });

  it('signs a report the backend can verify, and trims what people type', () => {
    const report = signReport(identity, input);
    expect(report.description).toBe('kept calling me names');
    expect(report.reporter.peerId).toBe(identity.peerId);
    expect(verifyReport(report)).toBe(true);
  });

  it('rejects a report that was changed after signing', () => {
    const report = signReport(identity, input);
    expect(verifyReport({ ...report, category: 'spam' })).toBe(false);
    expect(verifyReport({ ...report, reporter: { ...report.reporter, peerId: '0000000000000000' } })).toBe(false);
  });
});

describe('suspension list', () => {
  const server = generateSigningKeyPair();
  const publicKey = toBase64(server.publicKey);
  const signed = (body: object) => ({ ...body, signature: toBase64(sign(utf8Encode(canonicalJson(body)), server.secretKey)) });
  const body = {
    v: 1,
    issuedAt: 1000,
    entries: [
      { peerId: 'ABCDEFGHJKMNPQRS', status: 'banned', until: null },
      { peerId: '0123456789ABCDEF', status: 'suspended', until: 5000 },
    ],
  };

  it('accepts a list signed by the moderation key', () => {
    const list = verifySuspensionList(signed(body), publicKey);
    expect(list?.entries).toHaveLength(2);
    expect(isSuspendedAt(list, 'ABCDEFGHJKMNPQRS', 999_999)).toBe(true);
    expect(isSuspendedAt(list, '0123456789ABCDEF', 4000)).toBe(true);
    expect(isSuspendedAt(list, '0123456789ABCDEF', 6000)).toBe(false);
  });

  it('refuses a forged, edited or replayed list', () => {
    const other = generateSigningKeyPair();
    const forged = { ...body, signature: toBase64(sign(utf8Encode(canonicalJson(body)), other.secretKey)) };
    expect(verifySuspensionList(forged, publicKey)).toBeNull();
    expect(verifySuspensionList({ ...signed(body), entries: [] }, publicKey)).toBeNull();
    expect(verifySuspensionList(signed(body), publicKey, 2000)).toBeNull();
  });
});
