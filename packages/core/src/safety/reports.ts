/**
 * Safety reports and the suspension list: the wire formats shared with the
 * moderation backend (supabase/functions), and the signing that makes both
 * trustworthy without accounts.
 *
 * A report is signed by the reporter's identity key, so the backend can tell
 * that it really came from the AirLink identity it names (and rate-limit that
 * identity) without anyone signing up for anything. The suspension list is
 * signed by the developer's moderation key, whose public half ships in the app,
 * so a list can be trusted whatever path it arrived by.
 *
 * Canonical JSON (the bytes that are signed): object keys sorted by UTF-16 code
 * unit at every level, no whitespace, values encoded exactly as JSON.stringify
 * encodes them, `undefined` members omitted. The backend implements the same
 * function; supabase/functions/_shared/canonical.test-vector.json pins both.
 */
import { sign, verifySignature } from '../crypto/primitives.js';
import { peerIdFromIdentityKey, type LocalIdentity } from '../crypto/identity.js';
import type { RandomSource } from '../crypto/random.js';
import { fromBase64, toBase64, utf8Encode } from '../util/bytes.js';

export type ReportCategory = 'harassment' | 'hate' | 'inappropriate' | 'threat' | 'spam' | 'other';
export type ReportKind = 'report' | 'block';
export type ReportContentKind = 'message' | 'name' | 'game' | 'profile' | 'none';

export const REPORT_CATEGORIES: readonly ReportCategory[] = ['harassment', 'hate', 'inappropriate', 'threat', 'spam', 'other'];

export const REPORT_LIMITS = {
  description: 1000,
  contentText: 2000,
  displayName: 64,
} as const;

export interface ReportBody {
  readonly v: 1;
  readonly reference: string;
  readonly kind: ReportKind;
  readonly category: ReportCategory | 'blocked';
  readonly description?: string;
  readonly reporter: { readonly peerId: string; readonly publicKey: string };
  readonly subject: { readonly peerId: string; readonly displayName?: string };
  readonly content?: { readonly kind: ReportContentKind; readonly text?: string; readonly sentAt?: number };
  readonly app: { readonly version: string; readonly build: string; readonly platform: string };
  readonly createdAt: number;
}

export interface SignedReport extends ReportBody {
  readonly signature: string;
}

/** Deterministic JSON: sorted keys, no whitespace. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new Error('canonicalJson: unsupported value');
    return encoded;
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

const REFERENCE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A reference a person can read out over the phone: AL-7F3K-92QD. */
export function makeReportReference(random: RandomSource): string {
  const bytes = random.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) out += REFERENCE_ALPHABET[(bytes[i] as number) & 31];
  return `AL-${out.slice(0, 4)}-${out.slice(4)}`;
}

export const REPORT_REFERENCE_PATTERN = /^AL-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

function clip(text: string | undefined, max: number): string | undefined {
  if (text === undefined) return undefined;
  const trimmed = text.trim();
  if (trimmed.length === 0) return undefined;
  return [...trimmed].slice(0, max).join('');
}

/** Builds and signs a report with the reporter's identity. */
export function signReport(
  identity: LocalIdentity,
  input: Omit<ReportBody, 'v' | 'reporter'>,
): SignedReport {
  const body: ReportBody = {
    v: 1,
    reference: input.reference,
    kind: input.kind,
    category: input.category,
    ...(clip(input.description, REPORT_LIMITS.description) ? { description: clip(input.description, REPORT_LIMITS.description) } : {}),
    reporter: { peerId: identity.peerId, publicKey: toBase64(identity.signing.publicKey) },
    subject: {
      peerId: input.subject.peerId,
      ...(clip(input.subject.displayName, REPORT_LIMITS.displayName)
        ? { displayName: clip(input.subject.displayName, REPORT_LIMITS.displayName) }
        : {}),
    },
    ...(input.content
      ? {
          content: {
            kind: input.content.kind,
            ...(clip(input.content.text, REPORT_LIMITS.contentText) ? { text: clip(input.content.text, REPORT_LIMITS.contentText) } : {}),
            ...(input.content.sentAt !== undefined ? { sentAt: input.content.sentAt } : {}),
          },
        }
      : {}),
    app: input.app,
    createdAt: input.createdAt,
  };
  const signature = sign(utf8Encode(canonicalJson(body)), identity.signing.secretKey);
  return { ...body, signature: toBase64(signature) };
}

/** Checks a report the way the backend does. Used by tests. */
export function verifyReport(report: SignedReport): boolean {
  try {
    const { signature, ...body } = report;
    const publicKey = fromBase64(body.reporter.publicKey);
    if (peerIdFromIdentityKey(publicKey) !== body.reporter.peerId) return false;
    return verifySignature(fromBase64(signature), utf8Encode(canonicalJson(body)), publicKey);
  } catch {
    return false;
  }
}

// --- the suspension list ----------------------------------------------------

export interface SuspensionEntry {
  readonly peerId: string;
  readonly status: 'suspended' | 'banned';
  /** Epoch ms when a suspension ends; null for a ban or an open-ended suspension. */
  readonly until: number | null;
}

export interface SuspensionList {
  readonly v: 1;
  readonly issuedAt: number;
  readonly entries: readonly SuspensionEntry[];
}

const PEER_ID = /^[0-9A-HJKMNP-TV-Z]{16}$/;

/**
 * Parses and verifies a signed list. Returns null for anything not signed by
 * `publicKeyBase64`, malformed, or older than `notBefore` (a replayed old list
 * must not lift a newer suspension).
 */
export function verifySuspensionList(raw: unknown, publicKeyBase64: string, notBefore = 0): SuspensionList | null {
  try {
    if (!raw || typeof raw !== 'object') return null;
    const { signature, ...body } = raw as { signature?: unknown } & Record<string, unknown>;
    if (typeof signature !== 'string' || body.v !== 1 || typeof body.issuedAt !== 'number') return null;
    if (body.issuedAt < notBefore) return null;
    if (!Array.isArray(body.entries)) return null;
    const ok = verifySignature(fromBase64(signature), utf8Encode(canonicalJson(body)), fromBase64(publicKeyBase64));
    if (!ok) return null;
    const entries: SuspensionEntry[] = [];
    for (const item of body.entries as unknown[]) {
      const e = item as Record<string, unknown>;
      if (typeof e.peerId !== 'string' || !PEER_ID.test(e.peerId)) continue;
      if (e.status !== 'suspended' && e.status !== 'banned') continue;
      const until = typeof e.until === 'number' ? e.until : null;
      entries.push({ peerId: e.peerId, status: e.status, until });
    }
    return { v: 1, issuedAt: body.issuedAt, entries };
  } catch {
    return null;
  }
}

export function isSuspendedAt(list: SuspensionList | null, peerId: string, now: number): boolean {
  if (!list) return false;
  return list.entries.some((e) => e.peerId === peerId && (e.until === null || e.until > now));
}
