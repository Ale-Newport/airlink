/**
 * Everything AirLink does to keep people safe, in one place:
 *
 *   - whether the current Terms of Use have been accepted (versioned);
 *   - blocking, which takes effect on this phone at once and persists;
 *   - reports, which are signed, stored, and delivered to the moderation
 *     backend when there is internet, with a status that never claims more
 *     than is true;
 *   - the developer's signed list of suspended identities, which this phone
 *     refuses.
 *
 * Offline is the normal case for this app, so nothing here assumes a network.
 * A report written at 35,000 feet is saved first and sent later; the person is
 * told "Waiting for internet" until the backend has actually said it received
 * it. The filter, blocking and hiding content never need a network at all.
 */
import { AppState, Platform, type AppStateStatus } from 'react-native';
import {
  isSuspendedAt,
  makeReportReference,
  signReport,
  systemRandom,
  verifySuspensionList,
  type ReportCategory,
  type ReportContentKind,
  type SignedReport,
  type SuspensionList,
} from '@airlink/core';
import { TERMS_VERSION, isConfigured, services } from '@airlink/config';
import type { AirLinkClient } from '../client/AirLinkClient.js';
import { APP_BUILD, APP_VERSION } from '../appInfo.js';
import { track } from '../telemetry/analytics.js';
import { AppPhase, useAppStore } from '../state/index.js';
import { reportError } from '../telemetry/diagnostics.js';

const TERMS_KEY = 'safety.terms';
const REPORTS_KEY = 'safety.reports';
const SUSPENSIONS_KEY = 'safety.suspensions';

/** Retry delivery this often while something is waiting and the app is open. */
const RETRY_MS = 60_000;
/** Refresh the suspension list this often while the app is open. */
const LIST_REFRESH_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;

export type ReportStatus =
  /** Saved on this phone; not yet confirmed by the moderation service. */
  | 'pending'
  /** The moderation service confirmed it has the report. */
  | 'received'
  /** The service refused it as invalid; retrying would not help. */
  | 'rejected';

export interface StoredReport {
  reference: string;
  readonly kind: 'report' | 'block';
  readonly category: ReportCategory | 'blocked';
  readonly subjectPeerId: string;
  readonly subjectName: string;
  readonly createdAt: number;
  status: ReportStatus;
  receivedAt: number | null;
  attempts: number;
  lastAttemptAt: number | null;
  /** The signed body, kept only until it is delivered. */
  body: SignedReport | null;
}

export interface ReportInput {
  readonly subjectPeerId: string;
  readonly subjectName: string;
  readonly category: ReportCategory;
  readonly description?: string;
  readonly content?: { kind: ReportContentKind; text?: string; sentAt?: number };
}

type Listener = () => void;

export class SafetyCenter {
  private readonly listeners = new Set<Listener>();
  private retryTimer: ReturnType<typeof setInterval> | null = null;
  private appStateSub: { remove(): void } | null = null;
  private flushing = false;
  private suspensions: SuspensionList | null = null;
  private lastListFetch = 0;
  /** Discovery keys seen to belong to a blocked person during this run. */
  private readonly hiddenKeys = new Set<string>();

  constructor(private readonly client: AirLinkClient) {
    this.suspensions = this.readSuspensions();
  }

  // -- terms ------------------------------------------------------------------

  hasAcceptedTerms(): boolean {
    const stored = this.client.db.settings.getJson<{ version?: string } | null>(TERMS_KEY, null);
    return stored?.version === TERMS_VERSION;
  }

  acceptTerms(now = Date.now()): void {
    this.client.db.settings.setJson(TERMS_KEY, { version: TERMS_VERSION, acceptedAt: now }, now);
    track('terms_accepted', { terms_version: TERMS_VERSION });
    this.emit();
  }

  // -- lifecycle --------------------------------------------------------------

  /** Begin delivering reports and refreshing the list. Idempotent. */
  start(): void {
    if (this.appStateSub) return;
    this.appStateSub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') void this.sync().catch(() => undefined);
    });
    this.retryTimer = setInterval(() => {
      // The store can be closed under a timer (Delete All Data, a stopped
      // client): skip this round rather than throw from a timer.
      try {
        if (this.pendingCount() > 0) void this.flush().catch(() => undefined);
      } catch {
        this.stop();
      }
    }, RETRY_MS);
    // A background retry is never a reason to keep a JS host alive (Node runs
    // the tests; React Native's timers have no unref and ignore this).
    (this.retryTimer as unknown as { unref?: () => void }).unref?.();
    void this.sync().catch(() => undefined);
  }

  stop(): void {
    this.appStateSub?.remove();
    this.appStateSub = null;
    if (this.retryTimer) clearInterval(this.retryTimer);
    this.retryTimer = null;
  }

  /** Deliver anything waiting and refresh the suspension list if it is stale. */
  async sync(): Promise<void> {
    await this.flush();
    if (Date.now() - this.lastListFetch > LIST_REFRESH_MS) await this.refreshSuspensions();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  // -- blocking ---------------------------------------------------------------

  /**
   * Block somebody. Immediate and local: their messages are hidden, any live
   * session is closed, they can no longer connect, message or invite, and the
   * block survives restarts. The developer is told, as Apple's guideline asks,
   * through the same queue as a report.
   */
  block(peerId: string, displayName: string, peerKey?: string): void {
    this.ensurePeerRow(peerId, displayName);
    this.client.trustStore.block(peerId);
    try {
      this.client.db.messages.hideFromSender(peerId, 'blocked');
    } catch (error) {
      reportError(error, 'safety.block.hide');
    }
    if (peerKey) this.hiddenKeys.add(peerKey);
    void this.client.disconnect(peerKey ?? peerId).catch(() => undefined);
    this.enqueue({ kind: 'block', category: 'blocked', subjectPeerId: peerId, subjectName: displayName });
    track('user_blocked', {});
    this.emit();
  }

  unblock(peerId: string): void {
    this.client.trustStore.unblock(peerId);
    try {
      this.client.db.messages.unhideFromSender(peerId);
    } catch (error) {
      reportError(error, 'safety.unblock.unhide');
    }
    this.emit();
  }

  /** Blocked, or suspended by the developer: either way, refused. */
  isRefused(peerId: string | null | undefined): boolean {
    if (!peerId) return false;
    return this.client.trustStore.isBlocked(peerId) || this.isSuspended(peerId);
  }

  /** A nearby row this run has learnt belongs to somebody blocked. */
  isHiddenKey(key: string): boolean {
    return this.hiddenKeys.has(key);
  }

  blockedPeople(): { peerId: string; displayName: string; blockedAt: number | null }[] {
    try {
      return this.client.db.peers
        .listAll()
        .filter((row) => row.trustState === 'blocked')
        .map((row) => ({ peerId: row.peerId, displayName: row.displayName, blockedAt: row.verifiedAt ?? row.lastSeenAt ?? null }))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
    } catch {
      return [];
    }
  }

  /**
   * A block must persist even for somebody never stored before - a stranger
   * met for ten seconds is exactly who people block. `setTrust` is an UPDATE,
   * so give it a row to update.
   */
  private ensurePeerRow(peerId: string, displayName: string): void {
    try {
      if (this.client.db.peers.get(peerId)) return;
      this.client.db.peers.upsertSeen({
        peerId,
        displayName: displayName || 'Blocked person',
        identityPublic: new Uint8Array(0),
        now: Date.now(),
      });
    } catch (error) {
      reportError(error, 'safety.block.row');
    }
  }

  // -- reports ----------------------------------------------------------------

  /** Save a report and try to deliver it. Returns its reference at once. */
  report(input: ReportInput): StoredReport {
    const stored = this.enqueue({
      kind: 'report',
      category: input.category,
      subjectPeerId: input.subjectPeerId,
      subjectName: input.subjectName,
      ...(input.description ? { description: input.description } : {}),
      ...(input.content ? { content: input.content } : {}),
    });
    track('report_submitted', { category: input.category, content_kind: input.content?.kind ?? 'none' });
    return stored;
  }

  reports(): StoredReport[] {
    return this.readReports().sort((a, b) => b.createdAt - a.createdAt);
  }

  pendingCount(): number {
    return this.readReports().filter((r) => r.status === 'pending').length;
  }

  /** True when this build can deliver reports at all. */
  get backendConfigured(): boolean {
    return isConfigured(services.moderation.url) && isConfigured(services.moderation.anonKey);
  }

  private enqueue(input: {
    kind: 'report' | 'block';
    category: ReportCategory | 'blocked';
    subjectPeerId: string;
    subjectName: string;
    description?: string;
    content?: { kind: ReportContentKind; text?: string; sentAt?: number };
  }): StoredReport {
    const now = Date.now();
    const reference = makeReportReference(systemRandom);
    const body = signReport(this.client.localIdentity, {
      reference,
      kind: input.kind,
      category: input.category,
      ...(input.description ? { description: input.description } : {}),
      subject: { peerId: input.subjectPeerId, displayName: input.subjectName },
      ...(input.content ? { content: input.content } : {}),
      app: { version: APP_VERSION, build: APP_BUILD, platform: Platform.OS },
      createdAt: now,
    });
    const stored: StoredReport = {
      reference,
      kind: input.kind,
      category: input.category,
      subjectPeerId: input.subjectPeerId,
      subjectName: input.subjectName,
      createdAt: now,
      status: 'pending',
      receivedAt: null,
      attempts: 0,
      lastAttemptAt: null,
      body,
    };
    this.writeReports([...this.readReports(), stored]);
    this.emit();
    void this.flush();
    return stored;
  }

  /** Try to deliver every pending report. Never throws. */
  async flush(): Promise<void> {
    if (this.flushing || !this.backendConfigured) return;
    this.flushing = true;
    try {
      for (const pending of this.readReports().filter((r) => r.status === 'pending' && r.body)) {
        const outcome = await this.deliver(pending.body as SignedReport);
        const all = this.readReports();
        const row = all.find((r) => r.reference === pending.reference);
        if (!row) continue;
        row.attempts += 1;
        row.lastAttemptAt = Date.now();
        if (outcome.kind === 'received') {
          row.status = 'received';
          row.receivedAt = outcome.receivedAt;
          // Delivered: the evidence now lives with the moderators, and this
          // phone keeps only the receipt.
          row.body = null;
        } else if (outcome.kind === 'conflict') {
          // Another phone already used this reference (vanishingly rare, 40
          // random bits). Re-sign the same report under a fresh one; it goes
          // out on the next pass.
          const old = pending.body as SignedReport;
          const reference = makeReportReference(systemRandom);
          row.reference = reference;
          row.body = signReport(this.client.localIdentity, {
            reference,
            kind: old.kind,
            category: old.category,
            subject: old.subject,
            app: old.app,
            createdAt: old.createdAt,
            ...(old.description !== undefined ? { description: old.description } : {}),
            ...(old.content !== undefined ? { content: old.content } : {}),
          });
        } else if (outcome.kind === 'rejected') {
          row.status = 'rejected';
          row.body = null;
          reportError(new Error(`moderation report rejected: ${outcome.status}`), 'safety.report.rejected');
        }
        this.writeReports(all);
        this.emit();
        if (outcome.kind === 'offline') break;
      }
    } finally {
      this.flushing = false;
    }
  }

  private async deliver(
    body: SignedReport,
  ): Promise<
    { kind: 'received'; receivedAt: number } | { kind: 'rejected'; status: number } | { kind: 'conflict' } | { kind: 'offline' }
  > {
    try {
      const response = await fetchWithTimeout(`${services.moderation.url}/functions/v1/moderation-report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: services.moderation.anonKey },
        body: JSON.stringify(body),
      });
      if (response.status === 200 || response.status === 201) {
        const json = (await response.json().catch(() => ({}))) as { receivedAt?: string | number };
        const receivedAt = typeof json.receivedAt === 'number' ? json.receivedAt : Date.parse(String(json.receivedAt ?? '')) || Date.now();
        return { kind: 'received', receivedAt };
      }
      // Too many requests or a server fault: keep it and try later.
      if (response.status === 429 || response.status >= 500) return { kind: 'offline' };
      if (response.status === 409) return { kind: 'conflict' };
      return { kind: 'rejected', status: response.status };
    } catch {
      return { kind: 'offline' };
    }
  }

  private readReports(): StoredReport[] {
    return this.client.db.settings.getJson<StoredReport[]>(REPORTS_KEY, []);
  }

  private writeReports(reports: StoredReport[]): void {
    // A phone's own history, capped: the newest 200 receipts are plenty.
    const kept = reports.sort((a, b) => a.createdAt - b.createdAt).slice(-200);
    this.client.db.settings.setJson(REPORTS_KEY, kept, Date.now());
  }

  // -- suspensions ------------------------------------------------------------

  isSuspended(peerId: string): boolean {
    return isSuspendedAt(this.suspensions, peerId, Date.now());
  }

  /** True when the developer has suspended THIS phone's identity. */
  isSelfSuspended(): boolean {
    const own = this.client.profile?.peerId;
    return own ? this.isSuspended(own) : false;
  }

  async refreshSuspensions(): Promise<void> {
    const publicKey = services.moderation.listPublicKey;
    if (!this.backendConfigured || !isConfigured(publicKey)) return;
    try {
      const response = await fetchWithTimeout(`${services.moderation.url}/functions/v1/moderation-list`, {
        method: 'GET',
        headers: { apikey: services.moderation.anonKey },
      });
      if (!response.ok) return;
      const raw: unknown = await response.json();
      const list = verifySuspensionList(raw, publicKey, this.suspensions?.issuedAt ?? 0);
      this.lastListFetch = Date.now();
      if (!list) return;
      this.client.db.settings.setJson(SUSPENSIONS_KEY, raw, Date.now());
      this.suspensions = list;
      if (this.isSelfSuspended()) {
        useAppStore.getState().setPhase(AppPhase.SUSPENDED);
        void this.client.stop().catch(() => undefined);
      }
      // Anybody newly suspended loses a live session now, not at their next dial.
      for (const handle of this.client.connectedPeers()) {
        if (handle.peerId && this.isSuspended(handle.peerId)) void this.client.disconnect(handle.peerId);
      }
      this.emit();
    } catch (error) {
      // Offline is the normal case. Nothing to tell anybody.
      if (!(error instanceof TypeError)) reportError(error, 'safety.suspensions.refresh');
    }
  }

  private readSuspensions(): SuspensionList | null {
    const publicKey = services.moderation.listPublicKey;
    if (!isConfigured(publicKey)) return null;
    try {
      return verifySuspensionList(this.client.db.settings.getJson<unknown>(SUSPENSIONS_KEY, null), publicKey);
    } catch {
      return null;
    }
  }
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const centers = new WeakMap<AirLinkClient, SafetyCenter>();

export function safetyCenterFor(client: AirLinkClient): SafetyCenter {
  let center = centers.get(client);
  if (!center) {
    center = new SafetyCenter(client);
    centers.set(client, center);
  }
  return center;
}
