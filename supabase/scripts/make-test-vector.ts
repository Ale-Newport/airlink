/**
 * Regenerates supabase/functions/_shared/canonical.test-vector.json, the
 * reference the app's implementation is checked against. Ed25519 is
 * deterministic, so the output never changes unless the inputs below do.
 *
 *   deno run --allow-write=supabase/functions/_shared supabase/scripts/make-test-vector.ts
 *
 * The seeds are well-known TEST values (bytes 0..31, 32..63, 64..95). Never use them for anything real.
 */
import { canonicalJson } from '../functions/_shared/canonical.ts';
import { peerIdFromPublicKey, sha256, signerFromSeed, toBase64, toHex } from '../functions/_shared/crypto.ts';

const seedOf = (start: number) => new Uint8Array(32).map((_, i) => start + i);
const reporterSeed = seedOf(0);
const reporter = await signerFromSeed(reporterSeed);
const subject = await signerFromSeed(seedOf(32));
const listSeed = seedOf(64);
const lister = await signerFromSeed(listSeed);

const reporterPeerId = await peerIdFromPublicKey(reporter.publicKey);
const subjectPeerId = await peerIdFromPublicKey(subject.publicKey);
const peerHash = await sha256(new TextEncoder().encode('AirLink-v1-peer-id'), reporter.publicKey);

const unsigned = {
  v: 1,
  reference: 'AL-7K3M-Q9TZ',
  kind: 'report',
  category: 'harassment',
  description: 'Línea 1\n"quoted" \\ tab\there, emoji 😀, <b>not html</b>',
  reporter: { publicKey: toBase64(reporter.publicKey), peerId: reporterPeerId },
  subject: { peerId: subjectPeerId, displayName: 'Zoë' },
  content: { kind: 'message', text: 'You will regret this', sentAt: 1733699990000 },
  app: { version: '1.0.0', build: '11', platform: 'ios' },
  createdAt: 1733700000000,
};
const canonical = canonicalJson(unsigned);
const signature = toBase64(await reporter.sign(new TextEncoder().encode(canonical)));

const list = {
  v: 1,
  issuedAt: 1733700000000,
  entries: [
    { peerId: subjectPeerId, status: 'suspended', until: 1734304800000 },
    { peerId: reporterPeerId, status: 'banned', until: null },
  ],
};
const listCanonical = canonicalJson(list);
const listSignature = toBase64(await lister.sign(new TextEncoder().encode(listCanonical)));

const vector = {
  comment:
    'Reference vector for AirLink moderation signatures. TEST KEYS ONLY. Spec: docs/moderation/BACKEND.md. Regenerate with supabase/scripts/make-test-vector.ts.',
  peerId: {
    comment: 'peerId = Crockford base32 (upper case, no padding) of the first 10 bytes of SHA-256(utf8("AirLink-v1-peer-id") || publicKey)',
    testSeedHex: toHex(reporterSeed),
    publicKeyBase64: toBase64(reporter.publicKey),
    sha256Hex: toHex(peerHash),
    first10BytesHex: toHex(peerHash.subarray(0, 10)),
    peerId: reporterPeerId,
  },
  report: {
    testSeedHex: toHex(reporterSeed),
    publicKeyBase64: toBase64(reporter.publicKey),
    body: { ...unsigned, signature },
    canonical,
    signature,
  },
  list: {
    testSeedHex: toHex(listSeed),
    publicKeyBase64: toBase64(lister.publicKey),
    body: { ...list, signature: listSignature },
    canonical: listCanonical,
    signature: listSignature,
  },
};

const out = new URL('../functions/_shared/canonical.test-vector.json', import.meta.url);
await Deno.writeTextFile(out, JSON.stringify(vector, null, 2) + '\n');
console.log(`wrote ${out.pathname}`);
