import assert from 'node:assert/strict';
import { canonicalJson, signedBytes } from '../../functions/_shared/canonical.ts';
import { fromBase64, fromHex, peerIdFromPublicKey, signerFromSeed, toBase32, toBase64, verifyEd25519 } from '../../functions/_shared/crypto.ts';
import vector from '../../functions/_shared/canonical.test-vector.json' with { type: 'json' };

Deno.test('canonicalJson sorts keys at every level, keeps array order, no whitespace', () => {
  assert.equal(canonicalJson({ b: 1, a: [3, { d: null, c: true }], A: 'x' }), '{"A":"x","a":[3,{"c":true,"d":null}],"b":1}');
  assert.equal(canonicalJson({ s: 'line\n"q"\\ é 😀 \u0001' }), '{"s":"line\\n\\"q\\"\\\\ é 😀 \\u0001"}');
  assert.equal(canonicalJson({ skip: undefined, keep: 0 }), '{"keep":0}');
  assert.throws(() => canonicalJson({ n: NaN }));
  assert.throws(() => canonicalJson({ n: Infinity }));
});

Deno.test('signedBytes drops only the signature field', () => {
  const text = new TextDecoder().decode(signedBytes({ signature: 'x', z: 1, a: { signature: 'kept' } }));
  assert.equal(text, '{"a":{"signature":"kept"},"z":1}');
});

Deno.test('test vector: report canonical string and signature', async () => {
  const body = vector.report.body as Record<string, unknown>;
  assert.equal(new TextDecoder().decode(signedBytes(body)), vector.report.canonical);
  const signer = await signerFromSeed(fromHex(vector.report.testSeedHex));
  assert.equal(toBase64(signer.publicKey), vector.report.publicKeyBase64);
  const sig = await signer.sign(new TextEncoder().encode(vector.report.canonical));
  assert.equal(toBase64(sig), vector.report.signature, 'Ed25519 is deterministic');
  assert.ok(await verifyEd25519(signer.publicKey, fromBase64(vector.report.signature)!, signedBytes(body)));
});

Deno.test('test vector: any change to the body breaks the signature', async () => {
  const pub = fromBase64(vector.report.publicKeyBase64)!;
  const sig = fromBase64(vector.report.signature)!;
  const tampered = structuredClone(vector.report.body) as Record<string, unknown>;
  (tampered.subject as Record<string, unknown>).peerId = 'PZC9B7VR4AJKDKFE';
  assert.equal(await verifyEd25519(pub, sig, signedBytes(tampered)), false);
  const bad = sig.slice();
  bad[0] ^= 1;
  assert.equal(await verifyEd25519(pub, bad, signedBytes(vector.report.body)), false);
});

Deno.test('test vector: list canonical string and signature', async () => {
  const body = vector.list.body as Record<string, unknown>;
  assert.equal(new TextDecoder().decode(signedBytes(body)), vector.list.canonical);
  const pub = fromBase64(vector.list.publicKeyBase64)!;
  assert.ok(await verifyEd25519(pub, fromBase64(vector.list.signature)!, signedBytes(body)));
});

Deno.test('test vector: peerId derivation', async () => {
  const pub = fromBase64(vector.peerId.publicKeyBase64)!;
  assert.equal(await peerIdFromPublicKey(pub), vector.peerId.peerId);
  assert.equal(toBase32(fromHex(vector.peerId.first10BytesHex)), vector.peerId.peerId);
  assert.match(vector.peerId.peerId, /^[0-9A-HJKMNP-TV-Z]{16}$/);
});

Deno.test('base32 matches Crockford, MSB first, partial group left-shifted', () => {
  assert.equal(toBase32(new Uint8Array([0])), '00');
  assert.equal(toBase32(new Uint8Array([0xff])), 'ZW');
  assert.equal(toBase32(new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff])), 'ZZZZZZZZ');
  assert.equal(toBase32(new Uint8Array([0x08, 0x86, 0x42, 0x98, 0xe8])), '12345678');
});

Deno.test('fromBase64 rejects malformed input', () => {
  assert.equal(fromBase64('not base64!'), null);
  assert.equal(fromBase64('abc'), null);
  assert.deepEqual(fromBase64('AAE='), new Uint8Array([0, 1]));
});
