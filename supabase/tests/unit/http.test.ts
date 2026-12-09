import assert from 'node:assert/strict';
import { allowedOrigin, clientIp, corsHeaders, ipHash, readBodyCapped } from '../../functions/_shared/http.ts';
import { timingSafeEqual } from '../../functions/_shared/crypto.ts';

Deno.test('rate-limit key: first x-forwarded-for address, salted hash, never the raw address', async () => {
  assert.equal(clientIp(new Headers({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' })), '203.0.113.7');
  assert.equal(clientIp(new Headers()), 'unknown');
  const a = await ipHash('203.0.113.7', 'salt-1');
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, await ipHash('203.0.113.7', 'salt-1'), 'stable within a salt');
  assert.notEqual(a, await ipHash('203.0.113.7', 'salt-2'), 'changes with the salt');
  assert.notEqual(a, await ipHash('203.0.113.8', 'salt-1'));
  assert.ok(!a.includes('203'));
});

Deno.test('CORS: only the official site and localhost', () => {
  assert.equal(allowedOrigin('https://ale-newport.github.io'), 'https://ale-newport.github.io');
  assert.equal(allowedOrigin('http://localhost:5173'), 'http://localhost:5173');
  assert.equal(allowedOrigin('http://127.0.0.1:8080'), 'http://127.0.0.1:8080');
  for (const bad of ['https://evil.github.io', 'https://ale-newport.github.io.evil.com', 'http://localhost.evil.com', 'null', null]) {
    assert.equal(allowedOrigin(bad), null, String(bad));
  }
  assert.equal(corsHeaders('https://evil.example')['Access-Control-Allow-Origin'], undefined);
});

Deno.test('readBodyCapped stops at the limit', async () => {
  const req = (n: number) => new Request('http://x', { method: 'POST', body: 'a'.repeat(n) });
  assert.equal((await readBodyCapped(req(16384), 16384))?.length, 16384);
  assert.equal(await readBodyCapped(req(16385), 16384), null);
  const lying = new Request('http://x', { method: 'POST', body: 'a'.repeat(20), headers: { 'content-length': '999999' } });
  assert.equal(await readBodyCapped(lying, 100), null);
});

Deno.test('timingSafeEqual', () => {
  assert.ok(timingSafeEqual('abc', 'abc'));
  assert.ok(!timingSafeEqual('abc', 'abd'));
  assert.ok(!timingSafeEqual('abc', 'abcd'));
  assert.ok(!timingSafeEqual('', 'a'));
});
