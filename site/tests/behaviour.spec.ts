import { expect, test, type Page } from '@playwright/test';
import { BASE, REFERENCE } from './helpers.ts';

const RELEASED = 'http://127.0.0.1:4322';
const MODERATED = 'http://127.0.0.1:4323';
const UNMODERATED = 'http://127.0.0.1:4324';

// --------------------------------------------------------- App Store state

test('unreleased: every App Store spot says Coming soon, with no badge @cross', async ({ page }) => {
  test.slow();
  for (const path of ['', 'games/', 'games/chess/', 'support/']) {
    await page.goto(BASE + path);
    const soon = page.locator('[data-app-store="coming-soon"]');
    expect(await soon.count(), path).toBeGreaterThan(0);
    await expect(soon.first()).toContainText('Coming soon to the App Store');
    await expect(page.locator('[data-app-store="released"]')).toHaveCount(0);
    await expect(page.locator('img[src*="badges/app-store"]')).toHaveCount(0);
    await expect(page.locator('meta[name="apple-itunes-app"]')).toHaveCount(0);
  }
});

test('released (one config flip): the official badge links to the listing everywhere', async ({ page }) => {
  test.slow();
  for (const path of ['', 'games/chess/', 'faq/']) {
    await page.goto(RELEASED + BASE + path);
    await expect(page.locator('[data-app-store="coming-soon"]')).toHaveCount(0);
    const badge = page.locator('[data-app-store="released"]').first();
    await expect(badge).toHaveAttribute('href', 'https://apps.apple.com/app/id6700000000');
    await expect(badge.locator('img')).toHaveAttribute('alt', 'Download on the App Store');
    await expect(page.locator('meta[name="apple-itunes-app"]')).toHaveAttribute('content', 'app-id=6700000000');
    const box = await badge.locator('img').boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(40); // Apple's minimum on-screen height
  }
});

// ---------------------------------------------------------------- report

test('with no moderation URL the report page offers email with a reference @cross', async ({ page }) => {
  await page.goto(`${UNMODERATED}${BASE}report/`);
  await expect(page.locator('[data-report-form]')).toHaveCount(0);
  const mail = page.locator('[data-report-mail]');
  const href = (await mail.getAttribute('href')) ?? '';
  expect(href.startsWith('mailto:airlinkapp.support@gmail.com?subject=')).toBe(true);
  const subject = decodeURIComponent(href.split('subject=')[1] ?? '');
  const reference = subject.replace('AirLink report ', '');
  expect(reference).toMatch(REFERENCE);
  await expect(page.locator('[data-reference]')).toHaveText(reference);
  await expect(page.getByText('Reports sent by email are read within 24 hours.')).toBeVisible();
});

test('without JavaScript the report page still gives the email route', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: UNMODERATED });
  const page = await context.newPage();
  await page.goto(`${BASE}report/`);
  await expect(page.locator('[data-report-mail]')).toHaveAttribute('href', 'mailto:airlinkapp.support@gmail.com?subject=AirLink%20report');
  await expect(page.locator('[data-reference-line]')).toBeHidden();
  await context.close();

  const moderated = await browser.newContext({ javaScriptEnabled: false });
  const p2 = await moderated.newPage();
  await p2.goto(`${MODERATED}${BASE}report/`);
  await expect(p2.getByText('This form needs JavaScript.')).toBeVisible();
  await expect(p2.locator('[data-report-form] button[type="submit"]')).toBeHidden();
  await expect(p2.locator('[data-report-mail]')).toBeVisible();
  await moderated.close();
});

async function fillReport(page: Page): Promise<void> {
  await page.getByLabel('What happened?').selectOption('harassment');
  await page.getByLabel('Describe what happened').fill('They kept sending insults in chat after I asked them to stop.');
  await page.getByLabel('Who or what are you reporting?').fill('The person called Max');
  await page.getByLabel('Your email address').fill('reporter@example.com');
}

test('the web form validates before sending anything', async ({ page }) => {
  let posted = 0;
  await page.route('https://moderation.example.test/**', (route) => {
    posted++;
    return route.fulfill({ status: 201, body: '{}' });
  });
  await page.goto(`${MODERATED}${BASE}report/`);
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByText('Choose what happened.')).toBeVisible();
  await expect(page.getByText('Describe what happened.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('What happened?')).toBeFocused();
  await page.getByLabel('Your email address').fill('not-an-email');
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByText('Enter an email address like name@example.com, or leave it empty.')).toBeVisible();
  expect(posted).toBe(0);
});

test('the web form posts the right JSON and shows the reference only after 201', async ({ page }) => {
  const bodies: Record<string, unknown>[] = [];
  const headers: Record<string, string>[] = [];
  let status = 500;
  await page.route('https://moderation.example.test/**', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: corsHeaders });
    expect(request.url()).toBe('https://moderation.example.test/functions/v1/moderation-report');
    bodies.push(request.postDataJSON());
    headers.push(request.headers());
    return route.fulfill({ status, headers: corsHeaders, body: '{}' });
  });
  await page.goto(`${MODERATED}${BASE}report/`);

  // A failure first: a clear error, and no reference claimed.
  await fillReport(page);
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.locator('[data-form-status]')).toContainText('Your report was not sent');
  await expect(page.locator('[data-received-reference]')).toHaveCount(0);

  // Then the service accepts it.
  status = 201;
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.locator('[data-form-status]')).toContainText('Report received.');
  const shown = await page.locator('[data-received-reference]').getAttribute('data-received-reference');

  expect(bodies).toHaveLength(2);
  const body = bodies[1] as Record<string, unknown>;
  expect(Object.keys(body).sort()).toEqual(['category', 'contactEmail', 'description', 'kind', 'reference', 'subjectDescription', 'v', 'website'].sort());
  expect(body).toMatchObject({
    v: 1,
    kind: 'web',
    category: 'harassment',
    description: 'They kept sending insults in chat after I asked them to stop.',
    subjectDescription: 'The person called Max',
    contactEmail: 'reporter@example.com',
    website: '',
  });
  expect(body.reference).toMatch(REFERENCE);
  expect(shown).toBe(body.reference);
  expect(bodies[0]?.reference).toBe(body.reference); // a retry keeps the same reference
  expect(headers[1]?.apikey).toBeUndefined(); // the Neon backend takes no apikey
  expect(headers[1]?.['content-type']).toBe('application/json');
});

const corsHeaders = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

test('the moderation URL is the only extra origin the CSP allows', async ({ page }) => {
  await page.goto(`${MODERATED}${BASE}report/`);
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
    'content',
    /connect-src 'self' https:\/\/moderation\.example\.test;/,
  );
  await page.goto(`${UNMODERATED}${BASE}report/`);
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute('content', /connect-src 'self';/);
});

// -------------------------------------------------------------- keyboard

async function tabStops(page: Page, max = 160): Promise<string[]> {
  const seen: string[] = [];
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    const href = await page.evaluate(() => {
      const el = document.activeElement as HTMLAnchorElement | null;
      return el && el.tagName === 'A' ? el.getAttribute('href') : el?.tagName ?? null;
    });
    if (href === 'BODY' && seen.length) break;
    if (href) seen.push(href);
  }
  return seen;
}

for (const path of ['', 'privacy/', 'games/']) {
  test(`keyboard reaches the skip link first and every header and footer link on /${path} @cross`, async ({ page, browserName }) => {
    test.slow();
    test.skip(browserName === 'webkit', 'WebKit only tabs to links with the macOS "Press Tab to highlight each item" setting');
    await page.goto(BASE + path);
    const stops = await tabStops(page);
    expect(stops[0]).toBe('#main');
    const expected = await page.locator('header.masthead a:visible, footer.site-footer a:visible').evaluateAll((els) =>
      els.map((e) => e.getAttribute('href')),
    );
    for (const href of expected) expect(stops, `missing ${href}`).toContain(href);
  });
}

test('the skip link moves focus to the main content', async ({ page }) => {
  await page.goto(`${BASE}support/`);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
});

// ---------------------------------------------------------------- motion

test('with reduced motion nothing animates and recordings stay still', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce', baseURL: 'http://127.0.0.1:4321' });
  const page = await context.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.locator('[data-radios]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const running = await page.evaluate(() => document.getAnimations().length);
  expect(running).toBe(0);
  const videos = page.locator('video[data-loop]');
  for (let i = 0; i < (await videos.count()); i++) {
    const v = videos.nth(i);
    expect(await v.evaluate((el: HTMLVideoElement) => el.paused)).toBe(true);
    await expect(v).toHaveAttribute('controls', '');
  }
  await expect(page.locator('[data-clip-toggle]').first()).toBeHidden();
  await context.close();
});

test('with motion allowed the hero animates once and loops get a pause button', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'no-preference', baseURL: 'http://127.0.0.1:4321' });
  const page = await context.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  const hero = await page.locator('.hero-arcs .arc').first().evaluate((el) => el.getAnimations().length);
  expect(hero).toBeGreaterThan(0);
  const video = page.locator('.hero video');
  await expect(video).not.toHaveAttribute('controls', '');
  const toggle = page.locator('.hero [data-clip-toggle]');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAccessibleName(/Pause the recording/);
  await toggle.click();
  await expect(toggle).toHaveAccessibleName(/Play the recording/);
  expect(await video.evaluate((el: HTMLVideoElement) => el.paused)).toBe(true);
  await context.close();
});
