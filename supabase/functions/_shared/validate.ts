/**
 * Schema checks for the two report forms the moderation-report function accepts.
 * Pure functions: no I/O, no clock (the caller passes `now`).
 */

export const REFERENCE_RE = /^AL-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;
export const PEER_ID_RE = /^[0-9A-HJKMNP-TV-Z]{16}$/;
const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const REPORT_CATEGORIES = ['harassment', 'hate', 'inappropriate', 'threat', 'spam', 'other'] as const;
export const CATEGORIES = [...REPORT_CATEGORIES, 'blocked'] as const;
export const CONTENT_KINDS = ['message', 'name', 'game', 'profile', 'none'] as const;

export const MAX_BODY_BYTES = 16 * 1024;
export const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_FUTURE_MS = 10 * 60 * 1000;

/** The row shape handed to the database (snake_case, times in ms). */
export interface ReportRow {
  reference: string;
  kind: 'report' | 'block' | 'web';
  category: string;
  description: string | null;
  reporter_peer_id: string | null;
  subject_peer_id: string | null;
  subject_display_name: string | null;
  subject_description: string | null;
  content_kind: string | null;
  content_text: string | null;
  content_sent_at: number | null;
  contact_email: string | null;
  app_version: string | null;
  app_build: string | null;
  platform: string | null;
  created_at: number | null;
}

export interface SignedReport {
  row: ReportRow;
  publicKey: string;
  signature: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; code: string };

class Invalid extends Error {}
function fail(code: string): never {
  throw new Invalid(code);
}

type Obj = Record<string, unknown>;

function object(value: unknown, code: string, allowed: readonly string[]): Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(code);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) fail('unknown_field');
  return value as Obj;
}

function text(value: unknown, code: string, max: number, required = false): string | null {
  if (value === undefined || value === null || value === '') {
    if (required) fail(code);
    return null;
  }
  if (typeof value !== 'string' || value.length > max) fail(code);
  if (required && value.trim() === '') fail(code);
  return value;
}

function oneOf<T extends string>(value: unknown, options: readonly T[], code: string): T {
  if (typeof value !== 'string' || !options.includes(value as T)) fail(code);
  return value as T;
}

function timestamp(value: unknown, code: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) fail(code);
  return value;
}

function run<T>(fn: () => T): Result<T> {
  try {
    return { ok: true, value: fn() };
  } catch (e) {
    if (e instanceof Invalid) return { ok: false, code: e.message };
    throw e;
  }
}

/** The app's signed report or block. Does NOT check the signature or the clock. */
export function parseSignedReport(body: unknown): Result<SignedReport> {
  return run(() => {
    const b = object(body, 'invalid_body', [
      'v', 'reference', 'kind', 'category', 'description', 'reporter', 'subject', 'content', 'app', 'createdAt',
      'signature',
    ]);
    if (b.v !== 1) fail('unsupported_version');
    if (typeof b.reference !== 'string' || !REFERENCE_RE.test(b.reference)) fail('invalid_reference');
    const kind = oneOf(b.kind, ['report', 'block'] as const, 'invalid_kind');
    const category = oneOf(b.category, kind === 'report' ? REPORT_CATEGORIES : CATEGORIES, 'invalid_category');
    const description = text(b.description, 'invalid_description', 1000);

    const reporter = object(b.reporter, 'invalid_reporter', ['peerId', 'publicKey']);
    if (typeof reporter.peerId !== 'string' || !PEER_ID_RE.test(reporter.peerId)) fail('invalid_reporter');
    if (typeof reporter.publicKey !== 'string' || reporter.publicKey.length !== 44 || !BASE64_RE.test(reporter.publicKey)) {
      fail('invalid_reporter');
    }

    const subject = object(b.subject, 'invalid_subject', ['peerId', 'displayName']);
    if (typeof subject.peerId !== 'string' || !PEER_ID_RE.test(subject.peerId)) fail('invalid_subject');
    if (subject.peerId === reporter.peerId) fail('self_report');
    const displayName = text(subject.displayName, 'invalid_subject', 64);

    let content: Obj | null = null;
    if (b.content !== undefined && b.content !== null) {
      content = object(b.content, 'invalid_content', ['kind', 'text', 'sentAt']);
      oneOf(content.kind, CONTENT_KINDS, 'invalid_content');
      text(content.text, 'invalid_content', 2000);
      if (content.sentAt !== undefined && content.sentAt !== null) timestamp(content.sentAt, 'invalid_content');
    }

    const app = object(b.app, 'invalid_app', ['version', 'build', 'platform']);
    const appVersion = text(app.version, 'invalid_app', 32, true);
    const appBuild = text(app.build, 'invalid_app', 16, true);
    const platform = text(app.platform, 'invalid_app', 16, true);

    const createdAt = timestamp(b.createdAt, 'invalid_created_at');
    // 64 bytes of base64 = 88 characters with padding.
    if (typeof b.signature !== 'string' || b.signature.length !== 88 || !BASE64_RE.test(b.signature)) {
      fail('invalid_signature_format');
    }

    return {
      publicKey: reporter.publicKey,
      signature: b.signature,
      row: {
        reference: b.reference,
        kind,
        category,
        description,
        reporter_peer_id: reporter.peerId,
        subject_peer_id: subject.peerId,
        subject_display_name: displayName,
        subject_description: null,
        content_kind: (content?.kind as string | undefined) ?? null,
        content_text: (content?.text as string | null | undefined) || null,
        content_sent_at: (content?.sentAt as number | null | undefined) ?? null,
        contact_email: null,
        app_version: appVersion,
        app_build: appBuild,
        platform,
        created_at: createdAt,
      },
    };
  });
}

/** The public website's unsigned form. */
export function parseWebReport(body: unknown): Result<ReportRow> {
  return run(() => {
    const b = object(body, 'invalid_body', [
      'v', 'kind', 'reference', 'category', 'description', 'contactEmail', 'subjectDescription', 'website',
    ]);
    if (b.v !== 1) fail('unsupported_version');
    if (b.kind !== 'web') fail('invalid_kind');
    if (b.website !== undefined && b.website !== '') fail('rejected');
    if (typeof b.reference !== 'string' || !REFERENCE_RE.test(b.reference)) fail('invalid_reference');
    const category = oneOf(b.category, REPORT_CATEGORIES, 'invalid_category');
    const description = text(b.description, 'invalid_description', 2000, true);
    const email = text(b.contactEmail, 'invalid_email', 254);
    if (email !== null && !EMAIL_RE.test(email)) fail('invalid_email');
    const subjectDescription = text(b.subjectDescription, 'invalid_subject', 500);
    return {
      reference: b.reference,
      kind: 'web',
      category,
      description,
      reporter_peer_id: null,
      subject_peer_id: null,
      subject_display_name: null,
      subject_description: subjectDescription,
      content_kind: null,
      content_text: null,
      content_sent_at: null,
      contact_email: email,
      app_version: null,
      app_build: null,
      platform: null,
      created_at: null,
    };
  });
}

/** null when createdAt is acceptable, otherwise an error code. */
export function checkCreatedAt(createdAt: number, now: number): string | null {
  if (createdAt < now - MAX_AGE_MS) return 'created_at_too_old';
  if (createdAt > now + MAX_FUTURE_MS) return 'created_at_in_future';
  return null;
}
