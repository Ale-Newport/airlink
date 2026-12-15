/**
 * The site's only script. Everything works without it; this adds:
 *   - muted screen-recording loops that play only on screen, with a pause button
 *     (and stay still posters under reduced motion);
 *   - the one scroll moment: the radio lanes light up as they come into view;
 *   - the report form, and a reference for the email route.
 */
const root = document.documentElement;
root.classList.remove('no-js');
root.classList.add('js');

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

// ---------------------------------------------------------------------------
// Screen recordings

function setupClips(): void {
  const videos = Array.from(document.querySelectorAll<HTMLVideoElement>('video[data-loop]'));
  if (reduced.matches || !('IntersectionObserver' in window)) return; // stay as posters with native controls

  const paused = new WeakSet<HTMLVideoElement>(); // paused by the visitor, not by scrolling
  const label = (video: HTMLVideoElement, button: HTMLButtonElement): void => {
    const text = button.querySelector('span');
    const name = (text?.dataset.name ?? '').trim();
    if (text) text.textContent = `${video.paused ? 'Play' : 'Pause'} the ${name}`;
    button.dataset.state = video.paused ? 'paused' : 'playing';
  };

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const video = entry.target as HTMLVideoElement;
        if (entry.isIntersecting && !paused.has(video)) {
          if (video.preload === 'none') video.preload = 'auto';
          void video.play().catch(() => undefined);
        } else if (!entry.isIntersecting) {
          video.pause();
        }
      }
    },
    { threshold: 0.35 },
  );

  for (const video of videos) {
    const button = video.parentElement?.querySelector<HTMLButtonElement>('[data-clip-toggle]');
    if (!button) continue;
    const span = button.querySelector('span');
    if (span) span.dataset.name = (span.textContent ?? '').replace(/^Pause the /, '');
    video.removeAttribute('controls');
    button.hidden = false;
    video.addEventListener('play', () => label(video, button));
    video.addEventListener('pause', () => label(video, button));
    button.addEventListener('click', () => {
      if (video.paused) {
        paused.delete(video);
        void video.play().catch(() => undefined);
      } else {
        paused.add(video);
        video.pause();
      }
    });
    label(video, button);
    observer.observe(video);
  }
}

// ---------------------------------------------------------------------------
// The radio lanes

function setupRadios(): void {
  const radios = document.querySelector<HTMLElement>('[data-radios]');
  if (!radios || reduced.matches || !('IntersectionObserver' in window)) return;
  radios.classList.add('is-waiting');
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        radios.classList.remove('is-waiting');
        radios.classList.add('is-live');
        observer.disconnect();
      }
    },
    { threshold: 0.4 },
  );
  observer.observe(radios);
}

// ---------------------------------------------------------------------------
// Report

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32, as in @airlink/core

export function makeReference(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ALPHABET[b & 31];
  return `AL-${out.slice(0, 4)}-${out.slice(4)}`;
}

function setupEmailRoute(reference: string): void {
  const route = document.querySelector<HTMLElement>('[data-email-route]');
  if (!route) return;
  const mail = route.querySelector<HTMLAnchorElement>('[data-report-mail]');
  const line = route.querySelector<HTMLElement>('[data-reference-line]');
  const slot = route.querySelector<HTMLElement>('[data-reference]');
  if (mail) {
    const url = new URL(mail.href);
    mail.href = `mailto:${url.pathname}?subject=${encodeURIComponent(`AirLink report ${reference}`)}`;
  }
  if (slot) slot.textContent = reference;
  if (line) line.hidden = false;
}

type FieldName = 'category' | 'description' | 'contactEmail';

function setupReportForm(): void {
  let reference = makeReference();
  setupEmailRoute(reference);

  const form = document.querySelector<HTMLFormElement>('[data-report-form]');
  if (!form) return;
  form.querySelector('[data-needs-js-note]')?.remove();
  const status = form.querySelector<HTMLElement>('[data-form-status]');
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const endpoint = form.dataset.endpoint ?? '';
  const key = form.dataset.key ?? '';

  const control = (name: string): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement =>
    form.elements.namedItem(name) as HTMLInputElement;
  const showError = (name: FieldName, on: boolean): void => {
    const el = control(name);
    const err = document.getElementById(`${el.id}-error`);
    if (err) err.hidden = !on;
    el.setAttribute('aria-invalid', on ? 'true' : 'false');
    const described = (el.getAttribute('aria-describedby') ?? '').split(' ').filter((id) => id && id !== `${el.id}-error`);
    if (on) described.push(`${el.id}-error`);
    if (described.length) el.setAttribute('aria-describedby', described.join(' '));
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!status || !submit) return;
    const category = control('category').value;
    const description = control('description').value.trim();
    const subjectDescription = control('subjectDescription').value.trim();
    const contactEmail = control('contactEmail').value.trim();
    const website = control('website').value;

    const bad: FieldName[] = [];
    if (!category) bad.push('category');
    if (!description || description.length > 2000) bad.push('description');
    if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) bad.push('contactEmail');
    for (const f of ['category', 'description', 'contactEmail'] as FieldName[]) showError(f, bad.includes(f));
    if (bad.length) {
      control(bad[0] as string).focus();
      status.className = 'form-status is-error';
      status.textContent = 'Check the highlighted fields.';
      return;
    }

    submit.disabled = true;
    status.className = 'form-status';
    status.textContent = 'Sending…';
    const payload = {
      v: 1,
      kind: 'web',
      reference,
      category,
      description,
      subjectDescription,
      contactEmail,
      website,
    };
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        // Only the old Supabase backend wanted an apikey; the Neon one needs none.
        headers: key ? { 'content-type': 'application/json', apikey: key } : { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (response.status === 200 || response.status === 201) {
        form.reset();
        status.className = 'form-status is-done';
        status.innerHTML = '';
        const strong = document.createElement('strong');
        strong.textContent = 'Report received.';
        const ref = document.createElement('span');
        ref.dataset.receivedReference = reference;
        ref.textContent = ` Your reference is ${reference}. Keep it: it is how to ask about this report later. A moderator reads every report within 24 hours.`;
        status.append(strong, ref);
        reference = makeReference();
        setupEmailRoute(reference);
      } else {
        throw new Error(String(response.status));
      }
    } catch {
      status.className = 'form-status is-error';
      status.textContent =
        'Your report was not sent: the moderation service did not accept it. Nothing was saved. Try again in a moment, or use the email route below, which reaches the same person.';
    } finally {
      submit.disabled = false;
    }
  });
}

setupClips();
setupRadios();
setupReportForm();
