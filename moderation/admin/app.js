// AirLink moderation admin. Plain browser JS: no framework, no build, no CDN.
// Signs in with Neon Auth (an email code), then talks to the Neon Data API
// (PostgREST) with the moderator's short-lived JWT; row-level security and the
// SECURITY DEFINER RPCs in Postgres decide what is allowed.
// All report data is rendered with textContent, never as HTML.
'use strict';

(() => {
  const cfg = window.AIRLINK_MODERATION || {};
  const AUTH_BASE = String(cfg.authUrl || '').replace(/\/+$/, '');
  const DATA_BASE = String(cfg.dataUrl || '').replace(/\/+$/, '');
  const CONFIGURED = Boolean(AUTH_BASE && DATA_BASE);
  const SESSION_KEY = 'airlink-moderation-session';
  const HOUR = 3600 * 1000;
  const REPORT_COLUMNS = 'id,reference,kind,category,status,subject_peer_id,subject_display_name,reporter_peer_id,' +
    'content_kind,content_sent_at,app_version,app_build,platform,created_at,received_at,due_at,resolved_at,resolution';

  const $ = (id) => document.getElementById(id);
  let view = 'queue';
  let pendingEmail = '';

  // ------------------------------------------------------------ DOM helpers

  /** el('p', {className: 'x'}, 'text', child) - strings become text nodes. */
  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else if (k in node && k !== 'list') node[k] = v;
      else node.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  function notice(text, kind = 'info') {
    const n = $('notice');
    n.textContent = text || '';
    n.dataset.kind = kind;
  }

  const fmt = (iso) => (iso ? new Date(iso).toLocaleString() : '-');

  function dueBadge(row) {
    if (row.kind === 'block') return el('span', { className: 'badge muted' }, 'Block');
    if (row.status === 'actioned' || row.status === 'dismissed') return el('span', { className: 'badge muted' }, row.status);
    const left = Date.parse(row.due_at) - Date.now();
    if (left <= 0) return el('span', { className: 'badge overdue' }, `Overdue ${Math.ceil(-left / HOUR)}h`);
    const hours = Math.ceil(left / HOUR);
    const cls = left <= 4 * HOUR ? 'urgent' : left <= 12 * HOUR ? 'soon' : 'ok';
    return el('span', { className: `badge ${cls}` }, `Due in ${hours}h`);
  }

  // ----------------------------------------------------------------- auth
  //
  // Neon Auth keeps the session in its own cookie (HttpOnly, Secure,
  // SameSite=None, Partitioned), sent only to the Auth URL. The page never
  // sees it: it asks /token for a JWT (valid 15 minutes) and keeps just that
  // JWT, in sessionStorage, for the Data API.

  const session = {
    get() {
      try {
        return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
      } catch {
        return null;
      }
    },
    set(jwt, email) {
      let exp = Date.now() + 10 * 60 * 1000;
      try {
        const claims = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
        if (claims.exp) exp = claims.exp * 1000;
        email = email || claims.email;
      } catch {
        // keep the conservative default
      }
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({ jwt, expires_at: exp, email }));
    },
    clear() {
      sessionStorage.removeItem(SESSION_KEY);
    },
  };

  class ApiError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }

  async function parse(res) {
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = (data && (data.message || data.msg || data.error_description || data.error || data.code)) || `HTTP ${res.status}`;
      throw new ApiError(res.status, msg);
    }
    return data;
  }

  /** Neon Auth: the session cookie travels with these requests only. */
  async function auth(path, { method = 'GET', body } = {}) {
    return parse(await fetch(AUTH_BASE + path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      credentials: 'include',
    }));
  }

  /** The Neon Data API: the JWT and nothing else, never cookies. */
  async function request(path, { method = 'GET', body, token, headers = {} } = {}) {
    return parse(await fetch(DATA_BASE + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      credentials: 'omit',
    }));
  }

  async function accessToken() {
    const s = session.get();
    if (!s) throw new ApiError(401, 'Not signed in');
    if (s.expires_at - Date.now() > 60_000) return s.jwt;
    const fresh = await auth('/token'); // a new JWT while the session lasts (7 days)
    session.set(fresh.token, s.email);
    return fresh.token;
  }

  async function api(path, opts = {}) {
    try {
      return await request(path, { ...opts, token: await accessToken() });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        session.clear();
        render();
        notice('Your session expired. Sign in again.', 'error');
      }
      throw e;
    }
  }

  const rpc = (name, args = {}) => api(`/rest/v1/rpc/${name}`, { method: 'POST', body: args });
  const enc = encodeURIComponent;

  // ------------------------------------------------------------ sign-in UI

  async function sendCode(event) {
    event.preventDefault();
    const email = $('email').value.trim();
    if (!$('email').checkValidity() || !email) return notice('Enter a valid email address.', 'error');
    try {
      await auth('/email-otp/send-verification-otp', { method: 'POST', body: { email, type: 'sign-in' } });
      pendingEmail = email;
      $('email-form').hidden = true;
      $('code-form').hidden = false;
      $('code').value = '';
      $('code').focus();
      notice(`If ${email} is a moderator account, an email from Neon Auth (auth@mail.myneon.app) with a 6-digit code is on its way (check spam too). Use the newest one: each new code replaces the last, and it expires after 5 minutes.`);
    } catch (e) {
      notice(`Could not send a code: ${e.message}`, 'error');
    }
  }

  async function verifyCode(event) {
    event.preventDefault();
    const otp = $('code').value.trim();
    if (!/^\d{6}$/.test(otp)) return notice('The code is 6 digits.', 'error');
    try {
      await auth('/sign-in/email-otp', { method: 'POST', body: { email: pendingEmail, otp } });
      const { token } = await auth('/token');
      await finishSignIn(token, pendingEmail);
    } catch (e) {
      notice(`Sign-in failed: ${e.message}`, 'error');
    }
  }

  async function finishSignIn(jwt, email) {
    session.set(jwt, email);
    if (!(await rpc('is_moderator'))) {
      await signOut();
      return notice('This account is not a moderator. Ask the owner to add it.', 'error');
    }
    notice('');
    render();
  }

  /** A page reload keeps the Neon Auth session: pick it up without a new code. */
  async function resumeSession() {
    if (session.get()) return;
    try {
      const { token } = await auth('/token');
      if (token) session.set(token);
    } catch {
      // not signed in
    }
  }

  async function signOut() {
    session.clear();
    await auth('/sign-out', { method: 'POST', body: {} }).catch(() => {});
    $('email-form').hidden = false;
    $('code-form').hidden = true;
    render();
  }

  // ---------------------------------------------------------------- lists

  function table(caption, headers, rows) {
    return el('table', {},
      el('caption', {}, caption),
      el('thead', {}, el('tr', {}, headers.map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, rows.length ? rows : el('tr', {}, el('td', { colSpan: headers.length }, 'Nothing here.'))),
    );
  }

  function openButton(row) {
    return el('button', { type: 'button', className: 'link mono', onclick: () => openReport(row.id) }, row.reference);
  }

  function subjectCell(row) {
    if (!row.subject_peer_id) return el('span', { className: 'muted' }, 'website report');
    return el('span', {}, el('span', { className: 'mono' }, row.subject_peer_id),
      row.subject_display_name ? el('span', { className: 'muted' }, ` (${row.subject_display_name})`) : null);
  }

  async function showList() {
    const list = $('list');
    list.replaceChildren(el('p', { className: 'muted' }, 'Loading...'));
    try {
      let node;
      if (view === 'queue' || view === 'blocks') {
        const rows = (await rpc('report_queue')).filter((r) => (view === 'blocks') === (r.kind === 'block'));
        node = table(view === 'queue' ? 'Open reports, most urgent first' : 'Open blocks (informational, no deadline)',
          ['Due', 'Reference', 'Kind', 'Category', 'Subject', 'Reports / blocks on subject', 'Status'],
          rows.map((r) => el('tr', {},
            el('td', {}, dueBadge(r)), el('td', {}, openButton(r)), el('td', {}, r.kind), el('td', {}, r.category),
            el('td', {}, subjectCell(r)),
            el('td', {}, `${r.subject_report_count} / ${r.subject_block_count}`,
              r.subject_suspension ? el('span', { className: 'badge urgent' }, r.subject_suspension) : null),
            el('td', {}, r.status.replace('_', ' ')))));
      } else if (view === 'resolved') {
        const rows = await api(`/rest/v1/reports?select=${REPORT_COLUMNS}&status=in.(actioned,dismissed)&order=resolved_at.desc&limit=200`);
        node = table('Recently resolved (latest 200)', ['Resolved', 'Reference', 'Kind', 'Category', 'Subject', 'Outcome'],
          rows.map((r) => el('tr', {},
            el('td', {}, fmt(r.resolved_at)), el('td', {}, openButton(r)), el('td', {}, r.kind), el('td', {}, r.category),
            el('td', {}, subjectCell(r)), el('td', {}, `${r.status}: ${r.resolution || ''}`))));
      } else {
        const rows = await api('/rest/v1/suspensions?select=*&order=created_at.desc&limit=500');
        node = table('Suspensions and bans', ['Peer ID', 'Status', 'Until', 'Reason', 'Since', 'State', ''],
          rows.map((s) => {
            const active = !s.lifted_at && (!s.until || Date.parse(s.until) > Date.now());
            return el('tr', {},
              el('td', { className: 'mono' }, s.peer_id), el('td', {}, s.status), el('td', {}, s.until ? fmt(s.until) : 'indefinite'),
              el('td', {}, s.reason), el('td', {}, fmt(s.created_at)),
              el('td', {}, s.lifted_at ? `lifted ${fmt(s.lifted_at)}` : active ? 'active' : 'expired'),
              el('td', {}, active ? liftForm(s.peer_id, showList) : null));
          }));
      }
      list.replaceChildren(node);
    } catch (e) {
      list.replaceChildren(el('p', { className: 'error' }, `Could not load: ${e.message}`));
    }
  }

  // --------------------------------------------------------------- detail

  /** A small inline form: one required text field and a submit button. */
  function reasonForm(label, buttonText, onSubmit, extra) {
    const id = `f-${Math.random().toString(36).slice(2)}`;
    const input = el('input', { id, required: true, maxLength: 1000, autocomplete: 'off' });
    const form = el('form', { className: 'inline', noValidate: true },
      el('label', { htmlFor: id }, label), input, extra || null, el('button', { type: 'submit' }, buttonText));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!input.value.trim()) {
        input.focus();
        return notice(`${label} is required.`, 'error');
      }
      const button = form.querySelector('button[type=submit]');
      button.disabled = true;
      try {
        await onSubmit(input.value.trim());
      } catch (e) {
        notice(`Failed: ${e.message}`, 'error');
      } finally {
        button.disabled = false;
      }
    });
    return form;
  }

  function liftForm(peerId, after) {
    return reasonForm('Reason to lift', 'Lift', async (reason) => {
      await rpc('lift_suspension', { p_peer_id: peerId, p_reason: reason });
      notice(`Lifted the suspension of ${peerId}.`);
      await after();
    });
  }

  function auditList(caption, actions) {
    return table(caption, ['When', 'Action', 'By', 'Details'], actions.map((a) => el('tr', {},
      el('td', {}, fmt(a.created_at)), el('td', {}, a.action),
      el('td', { className: 'mono' }, a.actor ? a.actor.slice(0, 8) : 'system'),
      el('td', {}, Object.entries(a.detail || {}).filter(([, v]) => v !== null && v !== '')
        .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('; ')))));
  }

  function field(label, value, mono) {
    return [el('dt', {}, label), el('dd', { className: mono ? 'mono' : '' }, value === null || value === undefined || value === '' ? '-' : value)];
  }

  async function openReport(id) {
    const panel = $('detail');
    panel.hidden = false;
    panel.replaceChildren(el('p', { className: 'muted' }, 'Loading...'));
    try {
      const [report] = await api(`/rest/v1/reports?select=${REPORT_COLUMNS}&id=eq.${enc(id)}`);
      if (!report) throw new Error('report not found');
      // Opening a report shows its evidence; the RPC writes a view_evidence audit row.
      const [evidence] = await rpc('get_report_evidence', { p_report_id: id });
      const peer = report.subject_peer_id;
      const [reportAudit, subjectAudit, subjectReports, suspension] = await Promise.all([
        api(`/rest/v1/moderation_actions?select=*&report_id=eq.${enc(id)}&order=id`),
        peer ? api(`/rest/v1/moderation_actions?select=*&subject_peer_id=eq.${enc(peer)}&order=id.desc&limit=100`) : [],
        peer ? api(`/rest/v1/reports?select=id,reference,kind,category,status,received_at&subject_peer_id=eq.${enc(peer)}&order=received_at.desc&limit=100`) : [],
        peer ? api(`/rest/v1/suspensions?select=*&peer_id=eq.${enc(peer)}`) : [],
      ]);
      const active = suspension[0] && !suspension[0].lifted_at &&
        (!suspension[0].until || Date.parse(suspension[0].until) > Date.now()) ? suspension[0] : null;

      const reload = async () => {
        await openReport(id);
        await showList();
      };
      const setStatus = (status, resolution) => async () => {
        await rpc('set_report_status', { p_report_id: id, p_status: status, p_resolution: resolution ?? null });
        notice(`${report.reference}: ${status.replace('_', ' ')}.`);
        await reload();
      };
      const resolveForm = (label, button, status) =>
        reasonForm(label, button, (text) => setStatus(status, text)());

      const defaultUntil = new Date(Date.now() + 7 * 24 * HOUR).toISOString().slice(0, 10);
      const untilId = `until-${id}`;
      const untilInput = el('input', { id: untilId, type: 'date', value: defaultUntil });

      const parts = [
        el('div', { className: 'detail-head' },
          el('h2', { id: 'detail-title' }, `${report.kind === 'block' ? 'Block' : 'Report'} ${report.reference}`), dueBadge(report),
          el('button', { type: 'button', className: 'link', onclick: () => { panel.hidden = true; $('list').querySelector('button')?.focus(); } }, 'Close')),
        el('dl', {},
          field('Status', report.status.replace('_', ' ')), field('Kind', report.kind), field('Category', report.category),
          field('Received', fmt(report.received_at)), field('Due', report.kind === 'block' ? 'no deadline' : fmt(report.due_at)),
          field('Subject peer ID', peer, true), field('Subject display name', report.subject_display_name),
          field('Subject (website description)', evidence && evidence.subject_description),
          field('Reporter peer ID', report.reporter_peer_id, true),
          field('Sent from', report.platform ? `${report.platform} ${report.app_version} (${report.app_build})` : 'website'),
          field('Resolution', report.resolution && `${report.resolution} (${fmt(report.resolved_at)})`),
          field('Subject suspension', active ? `${active.status}${active.until ? ` until ${fmt(active.until)}` : ''}: ${active.reason}` : 'none')),
        el('h3', {}, 'Evidence'),
        el('p', { className: 'muted small' }, 'Viewing evidence is recorded in the audit trail. Do not copy it anywhere else.'),
        el('dl', {},
          field('What the reporter wrote', evidence && evidence.description),
          field('Reported content', evidence && evidence.content_kind ? `[${evidence.content_kind}] ${evidence.content_text || ''}` : null),
          field('Content sent at', evidence && fmt(evidence.content_sent_at)),
          field('Contact email (website)', evidence && evidence.contact_email)),
        el('h3', {}, 'Actions'),
        el('div', { className: 'actions' },
          report.status === 'open' ? el('button', { type: 'button', onclick: () => setStatus('in_review')().catch((e) => notice(e.message, 'error')) }, 'Mark in review') : null,
          report.status === 'actioned' || report.status === 'dismissed'
            ? el('button', { type: 'button', onclick: () => setStatus('open')().catch((e) => notice(e.message, 'error')) }, 'Reopen') : null),
        report.status === 'actioned' || report.status === 'dismissed' ? null : [
          resolveForm('Dismiss: reason', 'Dismiss', 'dismissed'),
          resolveForm('Action taken: what was done', 'Mark actioned', 'actioned'),
        ],
        peer ? [
          reasonForm('Suspend subject: reason', 'Suspend', async (reason) => {
            const until = untilInput.value ? new Date(`${untilInput.value}T23:59:59`).toISOString() : null;
            await rpc('suspend_peer', { p_peer_id: peer, p_status: 'suspended', p_reason: reason, p_until: until, p_report_id: id });
            notice(`Suspended ${peer}${until ? ` until ${fmt(until)}` : ' indefinitely'}.`);
            await reload();
          }, [el('label', { htmlFor: untilId }, 'until (empty = indefinite)'), untilInput]),
          reasonForm('Ban subject: reason', 'Ban', async (reason) => {
            await rpc('suspend_peer', { p_peer_id: peer, p_status: 'banned', p_reason: reason, p_until: null, p_report_id: id });
            notice(`Banned ${peer}.`);
            await reload();
          }),
          active ? liftForm(peer, reload) : null,
        ] : null,
        reasonForm('Note', 'Add note', async (note) => {
          await rpc('add_note', { p_report_id: id, p_note: note });
          notice('Note added.');
          await reload();
        }),
        el('h3', {}, 'Audit trail'),
        auditList('This report', reportAudit),
        peer ? [
          el('h3', {}, 'Subject history'),
          table('Reports and blocks about this subject', ['Received', 'Reference', 'Kind', 'Category', 'Status'],
            subjectReports.map((r) => el('tr', {}, el('td', {}, fmt(r.received_at)), el('td', {}, openButton(r)),
              el('td', {}, r.kind), el('td', {}, r.category), el('td', {}, r.status)))),
          auditList('Actions about this subject (latest 100)', subjectAudit),
        ] : null,
      ];
      panel.replaceChildren(...parts.flat(2).filter(Boolean));
      panel.focus({ preventScroll: true });
      panel.scrollIntoView({ block: 'start' });
    } catch (e) {
      panel.replaceChildren(el('p', { className: 'error' }, `Could not open the report: ${e.message}`));
    }
  }

  async function openFromHash() {
    const m = /^#ref=(AL-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4})$/.exec(location.hash);
    if (!m) return;
    try {
      const [row] = await api(`/rest/v1/reports?select=id&reference=eq.${enc(m[1])}`);
      if (row) await openReport(row.id);
      else notice(`No report ${m[1]}.`, 'error');
    } catch (e) {
      notice(e.message, 'error');
    }
  }

  // ---------------------------------------------------------------- shell

  function render() {
    const configured = CONFIGURED;
    const s = configured && session.get();
    $('not-configured').hidden = configured;
    $('sign-in').hidden = !configured || Boolean(s);
    $('app').hidden = !s;
    $('account').hidden = !s;
    $('account-email').textContent = s ? s.email || '' : '';
    if (s) {
      showList();
      openFromHash();
    } else {
      $('detail').hidden = true;
    }
  }

  function start() {
    if (CONFIGURED) {
      // Narrow connect-src to this exact project (policies combine; the stricter wins).
      const csp = document.createElement('meta');
      csp.httpEquiv = 'Content-Security-Policy';
      csp.content = `connect-src ${new URL(AUTH_BASE).origin} ${new URL(DATA_BASE).origin}`;
      document.head.append(csp);
    }
    $('email-form').addEventListener('submit', sendCode);
    $('code-form').addEventListener('submit', verifyCode);
    $('code-back').addEventListener('click', () => {
      $('code-form').hidden = true;
      $('email-form').hidden = false;
      $('email').focus();
    });
    $('sign-out').addEventListener('click', signOut);
    $('refresh').addEventListener('click', showList);
    for (const tab of document.querySelectorAll('.tab')) {
      tab.addEventListener('click', () => {
        view = tab.dataset.view;
        for (const t of document.querySelectorAll('.tab')) t.setAttribute('aria-pressed', String(t === tab));
        $('detail').hidden = true;
        showList();
      });
    }
    window.addEventListener('hashchange', openFromHash);
    if (!CONFIGURED) return render();
    resumeSession().then(render, render);
  }

  start();
})();
