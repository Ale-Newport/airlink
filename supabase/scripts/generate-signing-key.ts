/**
 * Prints a fresh Ed25519 key pair for signing the moderation list.
 *
 *   deno run supabase/scripts/generate-signing-key.ts
 *
 * - MODERATION_LIST_SIGNING_KEY (secret): `supabase secrets set MODERATION_LIST_SIGNING_KEY=<seed>`
 * - listPublicKey (public): packages/config/src/services.ts -> services.moderation.listPublicKey
 *
 * The seed is printed once and never written to disk. Keep it out of the repo,
 * chat logs and screenshots.
 */
import { signerFromSeed, toBase64 } from '../functions/_shared/crypto.ts';

const seed = crypto.getRandomValues(new Uint8Array(32));
const signer = await signerFromSeed(seed);
console.log(`MODERATION_LIST_SIGNING_KEY=${toBase64(seed)}`);
console.log(`listPublicKey: '${toBase64(signer.publicKey)}'`);
