import { moderation, readRepoFile, REPO, SUPPORT_EMAIL, type ThirdParty } from '../content.ts';
import { FAQ_GROUPS, ALL_FAQ } from '../faq.ts';
import { esc, icon, inline, link, slotMarkup, u } from '../html.ts';
import { pageHeader, type Page } from '../layout.ts';
import { renderMarkdown } from '../markdown.ts';
import { SLOTS } from '../media.ts';

const mail = (subject?: string): string =>
  `mailto:${SUPPORT_EMAIL}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`;
const mailLink = (subject?: string, text = SUPPORT_EMAIL): string => `<a href="${esc(mail(subject))}">${esc(text)}</a>`;

/** A reading page: header plus a calm column, with an optional side nav. */
function doc(opts: { title: string; lede: string; toc?: { id: string; label: string }[]; content: string }): string {
  const toc = opts.toc?.length
    ? `<nav class="toc" aria-labelledby="toc-title"><h2 id="toc-title">On this page</h2><ol>${opts.toc
        .map((t) => `<li><a href="#${t.id}">${esc(t.label)}</a></li>`)
        .join('')}</ol></nav>`
    : '';
  return `${pageHeader({ title: opts.title, lede: opts.lede })}
<div class="wrap doc-layout${toc ? '' : ' doc-layout-single'}">
${toc}
<div class="prose">
${opts.content}
</div>
</div>`;
}

const section = (id: string, title: string, html: string): string =>
  `<section aria-labelledby="${id}"><h2 id="${id}">${title}</h2>\n${html}\n</section>`;

// ---------------------------------------------------------------------------

export function safetyPage(): Page {
  const parts: [string, string, string][] = [
    [
      'terms',
      'Terms before you talk',
      `<p>Before you can chat, play or share with anyone, AirLink asks you to accept its ${link('/terms/', 'Terms of Use')}, which include the ${link('/community-guidelines/', 'Community Guidelines')}. They set out what is not allowed in AirLink and what happens when someone breaks the rules.</p>`,
    ],
    [
      'filter',
      'A filter on your phone',
      `<p>AirLink checks text on the device and blocks abusive language in English and Spanish. It works with no internet, because it never sends your messages anywhere to be checked.</p>
<p>No filter catches everything, so you can always block and report as well.</p>`,
    ],
    [
      'blocking',
      'Blocking',
      `<p>You can block anyone you have met in AirLink. A block takes effect immediately, on your phone, with or without internet, and it stays in place until you remove it.</p>
<p>To see or undo your blocks, open Settings, then Safety, then Blocked users.</p>`,
    ],
    [
      'reporting',
      'Reporting',
      `<p>You can report a message or a person from inside the app. Choose what happened, add details if you want, and send. The report includes the reason you chose, what you wrote, and the message or name you reported, so a moderator can see what happened.</p>
<p><strong>Reports and the internet.</strong> AirLink is built for places with no signal, so a report is saved on your phone first. It shows as waiting for internet in Settings, under Safety and My reports, until your phone is online and the moderation service has confirmed it received it. Only then does it show as received. AirLink never tells you a report has been delivered before it has.</p>
<p>No phone? You can also ${link('/report/', 'report a problem on this website')}.</p>`,
    ],
    [
      'review',
      'What happens to a report',
      `<p>Every report is reviewed by a person within 24 hours of reaching the moderation service. Content and behaviour that break the ${link('/community-guidelines/', 'Community Guidelines')} are acted on. If you gave a reference when writing in, use it so we can find your report.</p>`,
    ],
    [
      'danger',
      'If someone is in danger',
      `<p>If you or someone else is in immediate danger, contact your local emergency services. AirLink cannot locate anyone or reach emergency services for you.</p>`,
    ],
  ];
  return {
    path: 'safety/',
    section: 'safety',
    title: 'Safety in AirLink: filtering, blocking and reporting',
    description:
      'How AirLink keeps people safe with no server in the middle: Terms of Use, an on-device filter for English and Spanish, instant blocking, and reports that reach moderation within 24 hours of arriving.',
    inSitemap: true,
    body: doc({
      title: 'How AirLink keeps people safe',
      lede: 'There is no server between you and the other phone, so most of AirLink’s safety happens on your phone: a filter, blocking, and reports that reach a person.',
      toc: parts.map(([id, label]) => ({ id, label })),
      content: parts.map(([id, title, html]) => section(id, title, html)).join('\n'),
    }),
  };
}

// ---------------------------------------------------------------------------

const CATEGORIES: [string, string][] = [
  ['harassment', 'Harassment or bullying'],
  ['hate', 'Hate speech'],
  ['inappropriate', 'Inappropriate content'],
  ['threat', 'Threats or violence'],
  ['spam', 'Spam'],
  ['other', 'Other'],
];

export function reportPage(): Page {
  const endpoint = moderation.url ? `${moderation.url}/functions/v1/moderation-report` : '';
  const emailRoute = `<div class="email-route" data-email-route>
<h3>${endpoint ? 'Or report by email' : 'Report by email'}</h3>
<p>Write to ${mailLink('AirLink report')} with what happened, who or what you are reporting, and when. Reports sent by email are read within 24 hours.</p>
<p class="reference-line" data-reference-line hidden>Your reference is <strong data-reference></strong>. It is already in the subject line, so keep it when you send.</p>
<p><a class="button" data-report-mail href="${esc(mail('AirLink report'))}">${icon('mail')}Write an email report</a></p>
</div>`;

  const form = endpoint
    ? `<form class="report-form" data-report-form data-endpoint="${esc(endpoint)}" data-key="${esc(moderation.anonKey)}" novalidate>
<p class="needs-js-note" data-needs-js-note>This form needs JavaScript. You can report by email instead, below.</p>
<div class="field">
<label for="r-category">What happened?</label>
<select id="r-category" name="category" required>
<option value="">Choose one</option>
${CATEGORIES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
</select>
<p class="field-error" id="r-category-error" hidden>Choose what happened.</p>
</div>
<div class="field">
<label for="r-description">Describe what happened</label>
<p class="hint" id="r-description-hint">Required. Up to 2,000 characters. Include what was said or shown, and roughly when.</p>
<textarea id="r-description" name="description" rows="6" maxlength="2000" required aria-describedby="r-description-hint"></textarea>
<p class="field-error" id="r-description-error" hidden>Describe what happened.</p>
</div>
<div class="field">
<label for="r-subject">Who or what are you reporting?</label>
<p class="hint" id="r-subject-hint">Optional. Up to 500 characters. For example the name they use in AirLink, or the game.</p>
<textarea id="r-subject" name="subjectDescription" rows="2" maxlength="500" aria-describedby="r-subject-hint"></textarea>
</div>
<div class="field">
<label for="r-email">Your email address</label>
<p class="hint" id="r-email-hint">Optional. Only if you want a reply.</p>
<input id="r-email" name="contactEmail" type="email" autocomplete="email" aria-describedby="r-email-hint">
<p class="field-error" id="r-email-error" hidden>Enter an email address like name@example.com, or leave it empty.</p>
</div>
<div class="field field-trap" aria-hidden="true">
<label for="r-website">Leave this empty</label>
<input id="r-website" name="website" type="text" tabindex="-1" autocomplete="off">
</div>
<button class="button button-primary" type="submit">Send report</button>
<div class="form-status" data-form-status role="status" aria-live="polite"></div>
</form>`
    : '';

  return {
    path: 'report/',
    section: 'safety',
    title: 'Report a problem in AirLink',
    description:
      'Report harassment, hate, threats, inappropriate content or spam in AirLink, from the app or from this page. Reports are read within 24 hours, and you get a reference to follow up.',
    inSitemap: true,
    body: doc({
      title: 'Report a problem',
      lede: 'If someone in AirLink has harassed you, threatened you or shared something that should not be there, tell us. Every report is read by a person within 24 hours of arriving.',
      toc: [
        { id: 'in-the-app', label: 'Report in the app' },
        { id: 'on-the-web', label: 'Report on the web' },
        { id: 'next', label: 'What happens next' },
      ],
      content: [
        section(
          'in-the-app',
          'Report in the app',
          `<p>This is the quickest way, because the report can include the message itself.</p>
<ol class="steps">
<li>In the conversation, choose the message or the person you want to report, and pick Report.</li>
<li>Choose what happened and, if you want, add a few words.</li>
<li>Send. You can block the person at the same time.</li>
</ol>
<p>If your phone has no internet, the report waits on the phone and is sent when it next has a connection. You can follow it in Settings, under Safety and My reports. ${link('/safety/#reporting', 'How reporting works')}</p>`,
        ),
        section(
          'on-the-web',
          'Report on the web',
          `${endpoint ? `<p>Use this form if you cannot report from the app. Do not include passwords or anything you would not want a moderator to read.</p>${form}` : '<p>The web form is not open yet. Until it is, report by email: it reaches the same person.</p>'}
${emailRoute}`,
        ),
        section(
          'next',
          'What happens next',
          `<p>A moderator reads your report within 24 hours of it arriving and acts on anything that breaks the ${link('/community-guidelines/', 'Community Guidelines')}. If you gave an email address, you may get a reply. Keep your reference: it is how to ask about the report later, or ${link('/data-deletion/', 'ask for it to be deleted')}.</p>
<p>If someone is in immediate danger, contact your local emergency services first.</p>`,
        ),
      ].join('\n'),
    }),
  };
}

// ---------------------------------------------------------------------------

export function supportPage(): Page {
  const topics: [string, string, string][] = [
    [
      'connect',
      'The other phone does not appear',
      `<ol class="steps">
<li>Open AirLink on both phones and keep it open; the app says so on the Home tab.</li>
<li>Check that Bluetooth is on in Control Center on both phones.</li>
<li>Make sure AirLink is allowed to use Bluetooth and the local network: on the iPhone, open Settings, then Apps, then AirLink.</li>
<li>Move the phones closer together.</li>
</ol>`,
    ],
    [
      'airplane',
      'Using AirLink in airplane mode',
      `<ol class="steps">
<li>Turn on airplane mode.</li>
<li>Open Control Center and switch Bluetooth back on. iOS allows this in airplane mode.</li>
<li>Optionally switch Wi-Fi back on too, without joining a network. Between iPhones this gives AirLink a faster link.</li>
</ol>`,
    ],
    [
      'code',
      'The six-digit codes do not match',
      `<p>Tap They don’t match and do not continue. The two phones you are looking at are not talking to each other directly, so something else may be in between. Go back to the Home tab and connect again, checking that you tapped the right person.</p>`,
    ],
    [
      'slow',
      'Photos or files are slow',
      `<p>Over Bluetooth alone, a photo can take minutes, and the app shows how long is left. Between iPhones, switching Wi-Fi on (no network needed) makes it much faster.</p>`,
    ],
    [
      'more',
      'Everything else',
      `<ul>
<li>${link('/settings/', 'What each part of Settings does')}</li>
<li>${link('/faq/', 'Frequently asked questions')}</li>
<li>${link('/privacy-choices/', 'Analytics and crash reports')}</li>
<li>${link('/data-deletion/', 'Deleting your data')}</li>
<li>${link('/report/', 'Reporting someone')}</li>
</ul>`,
    ],
    [
      'contact',
      'Still stuck?',
      `<p>Email ${mailLink('AirLink support')}. Say which iPhone and iOS version you have and what you tried. Found a bug? You can also open an issue on ${link(`${REPO}/issues`, 'GitHub')}.</p>`,
    ],
  ];
  return {
    path: 'support/',
    section: 'support',
    title: 'AirLink support: connecting, airplane mode and help',
    description:
      'Help with AirLink: when the other phone does not appear, how to use it in airplane mode, what to do if the six-digit codes do not match, and how to reach the developer.',
    inSitemap: true,
    body: doc({
      title: 'Support',
      lede: 'Most problems come down to a radio that is off or an app that is closed. Start here.',
      toc: topics.map(([id, label]) => ({ id, label })),
      content: topics.map(([id, title, html]) => section(id, title, html)).join('\n'),
    }),
  };
}

export function contactPage(): Page {
  return {
    path: 'contact/',
    section: 'support',
    title: 'Contact AirLink',
    description: 'How to reach the developer of AirLink: support, privacy requests, reports, bugs and security issues.',
    inSitemap: true,
    body: doc({
      title: 'Contact',
      lede: 'AirLink is made by Alejandro Newport Diaz, an independent developer. One inbox handles everything below.',
      content: `<dl class="contact-list">
<div><dt>${icon('mail')}Support and questions</dt><dd>${mailLink('AirLink support')}</dd></div>
<div><dt>${icon('flag')}Reporting someone</dt><dd>${link('/report/', 'Report a problem')}, or ${mailLink('AirLink report', 'email a report')}. Reports are read within 24 hours.</dd></div>
<div><dt>${icon('lock')}Privacy and data requests</dt><dd>${mailLink('AirLink privacy request')}. See ${link('/data-deletion/', 'Data deletion')}.</dd></div>
<div><dt>${icon('github')}Bugs and ideas</dt><dd>${link(`${REPO}/issues`, 'Open an issue on GitHub')} (public).</dd></div>
<div><dt>${icon('shield')}Security vulnerabilities</dt><dd>Please report them privately, as the ${link(`${REPO}/security/policy`, 'security policy')} explains. Do not open a public issue.</dd></div>
</dl>`,
    }),
  };
}

export function faqPage(): Page {
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: ALL_FAQ.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a.join(' ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') },
    })),
  };
  return {
    path: 'faq/',
    section: 'faq',
    title: 'AirLink FAQ: offline, airplane mode, privacy and games',
    description:
      'Answers about AirLink: how it works with no signal, airplane mode, which devices it runs on, encryption, data, safety and the 28 games.',
    inSitemap: true,
    jsonLd: [ld],
    body: doc({
      title: 'Frequently asked questions',
      lede: 'Short answers. If yours is not here, write to us.',
      toc: FAQ_GROUPS.map((g) => ({ id: g.id, label: g.title })),
      content: FAQ_GROUPS.map((g) =>
        section(
          g.id,
          g.title,
          `<div class="faq-list">${g.items.map((f) => `<details><summary>${esc(f.q)}</summary>${f.a.map((p) => `<p>${inline(p)}</p>`).join('')}</details>`).join('\n')}</div>`,
        ),
      ).join('\n') + `<p>Another question? Email ${mailLink('AirLink question')}.</p>`,
    }),
  };
}

export function privacyChoicesPage(): Page {
  return {
    path: 'privacy-choices/',
    section: 'safety',
    title: 'Privacy choices in AirLink: analytics and crash reports',
    description:
      'AirLink’s anonymous usage analytics and crash reports are off by default. What they are, how to turn them on or off in Settings, and how to delete your data.',
    inSitemap: true,
    body: doc({
      title: 'Your privacy choices',
      lede: 'AirLink works fully with nothing switched on. Two things are optional, and both start off.',
      toc: [
        { id: 'optional', label: 'What is optional' },
        { id: 'change', label: 'Change your choices' },
        { id: 'never', label: 'What is never collected' },
        { id: 'delete', label: 'Delete your data' },
      ],
      content: [
        section(
          'optional',
          'What is optional',
          `<dl class="choices">
<div><dt>${icon('chart')}Anonymous usage analytics</dt><dd><p>Off until you turn it on. If you do, AirLink sends anonymous information about how the app is used, through PostHog, to help decide what to improve.</p></dd></div>
<div><dt>${icon('bug')}Crash reports</dt><dd><p>Off until you turn it on. If you do, AirLink sends a report through Sentry when the app crashes or hits an error, so it can be fixed.</p></dd></div>
</dl>
<p>Either is sent only when your phone has internet. The ${link('/privacy/', 'privacy policy')} has the details.</p>`,
        ),
        section(
          'change',
          'Change your choices',
          `<ol class="steps">
<li>Open AirLink and go to Settings.</li>
<li>Usage analytics are under Privacy &amp; Analytics; crash reports are under Diagnostics.</li>
<li>Switch either on or off.</li>
</ol>
<p>Turning a switch off stops anything new from being sent. ${link('/settings/', 'More about Settings')}</p>`,
        ),
        section(
          'never',
          'What is never collected',
          `<p>Your messages, photos, voice notes, files and games travel only between the two phones involved, encrypted end to end. AirLink has no account, so there is no profile, phone number or email address to collect.</p>`,
        ),
        section('delete', 'Delete your data', `<p>See ${link('/data-deletion/', 'Data deletion')} for removing everything from your phone, and for asking us to delete a report or analytics data.</p>`),
      ].join('\n'),
    }),
  };
}

export function dataDeletionPage(): Page {
  return {
    path: 'data-deletion/',
    section: 'safety',
    title: 'Delete your AirLink data',
    description:
      'How to delete AirLink data from your iPhone with Delete local data or by deleting the app, and how to ask for moderation reports to be deleted by email with your report reference.',
    inSitemap: true,
    body: doc({
      title: 'Delete your data',
      lede: 'Almost everything AirLink knows lives on your phone, and you can delete it there. For the little that reaches us, write to us.',
      toc: [
        { id: 'phone', label: 'On your phone' },
        { id: 'reports', label: 'Reports and blocks' },
        { id: 'analytics', label: 'Analytics and crash reports' },
        { id: 'kept', label: 'What may be kept' },
      ],
      content: [
        section(
          'phone',
          'On your phone',
          `<p>Your profile, identity key, friends, conversations, files and settings are stored on your phone only. Two ways to remove them:</p>
<ul>
<li><strong>Delete local data.</strong> In AirLink, open Settings, then Data management, then Delete local data.</li>
<li><strong>Delete the app.</strong> Touch and hold AirLink on the Home Screen and choose Remove App, then Delete App.</li>
</ul>
<p>Messages and files you sent are also on the other person’s phone. Deleting yours does not delete their copy, because AirLink has no way to reach into someone else’s phone.</p>`,
        ),
        section(
          'reports',
          'Reports and blocks',
          `<p>Reports, from the app or from this website, and the notice AirLink sends when you block someone, are kept by the moderation service so they can be reviewed. The ${link('/privacy/', 'privacy policy')} lists exactly what they contain. To ask for a report to be deleted, email ${mailLink('AirLink data deletion request')} and include the report reference, which looks like <code>AL-7F3K-92QD</code>. You can find it in the app under Settings, Safety and My reports, or in the confirmation you saw on this website.</p>`,
        ),
        section(
          'analytics',
          'Analytics and crash reports',
          `<p>These are only collected if you switched them on, and they are anonymous. Turn them off in Settings to stop them. To ask for what was already sent to be deleted, email ${mailLink('AirLink data deletion request')}.</p>`,
        ),
        section(
          'kept',
          'What may be kept',
          `<p>A report about someone else can be needed to deal with continuing abuse. The ${link('/privacy/', 'privacy policy')} explains what is kept, for how long and why. If something cannot be deleted straight away, the reply to your request will say so.</p>`,
        ),
      ].join('\n'),
    }),
  };
}

export function settingsPage(): Page {
  const parts: [string, string, string][] = [
    ['profile', 'Profile', '<p>Your name and colour: what people nearby see when they find you. Your name is only ever sent to the phone you connect to.</p>'],
    ['appearance', 'Appearance', '<p>How AirLink looks on your phone.</p>'],
    ['connection', 'Connection', `<p>How AirLink finds and connects to phones nearby. If the other phone does not appear, see ${link('/support/#connect', 'Support')}.</p>`],
    [
      'privacy-analytics',
      'Privacy &amp; Analytics',
      `<p>The switch for anonymous usage analytics. It is off until you turn it on. ${link('/privacy-choices/', 'What it sends')}</p>`,
    ],
    ['diagnostics', 'Diagnostics', `<p>The switch for crash reports, off until you turn it on. ${link('/privacy-choices/', 'More about crash reports')}</p>`],
    [
      'safety',
      'Safety',
      `<ul>
<li><strong>Blocked users.</strong> Everyone you have blocked. Unblock someone here.</li>
<li><strong>My reports.</strong> Every report you have made, with its reference and whether it is still waiting for internet or has been received.</li>
</ul>
<p>${link('/safety/', 'How safety works')}</p>`,
    ],
    ['legal', 'Legal', `<p>The ${link('/terms/', 'Terms of Use')}, ${link('/privacy/', 'Privacy Policy')} and ${link('/community-guidelines/', 'Community Guidelines')}, bundled in the app so you can read them with no internet.</p>`],
    ['data', 'Data management', `<p>Clear conversations, or delete all of AirLink’s data from this phone with Delete local data. ${link('/data-deletion/', 'What gets deleted')}</p>`],
    ['about', 'About', `<p>The version of AirLink you have. Include it when you ${link('/contact/', 'write to support')}.</p>`],
  ];
  return {
    path: 'settings/',
    section: 'support',
    title: 'AirLink Settings explained, section by section',
    description:
      'What each section of AirLink’s Settings does: Profile, Appearance, Connection, Privacy & Analytics, Diagnostics, Safety, Legal, Data management and About.',
    inSitemap: true,
    body: doc({
      title: 'Settings, section by section',
      lede: 'What you will find in each part of AirLink’s Settings, in the order the app shows them.',
      toc: parts.map(([id, label]) => ({ id, label: label.replace('&amp;', '&') })),
      content: parts.map(([id, title, html]) => section(id, title, html)).join('\n'),
    }),
  };
}

export function licensesPage(thirdParty: readonly ThirdParty[]): Page {
  const mit = readRepoFile('LICENSE');
  const byLicence = new Map<string, number>();
  for (const p of thirdParty) byLicence.set(p.license, (byLicence.get(p.license) ?? 0) + 1);
  const summary = [...byLicence.entries()].sort((a, b) => b[1] - a[1]);
  return {
    path: 'licenses/',
    title: 'Licences: AirLink and the open-source software it uses',
    description: `AirLink’s MIT licence, the ${thirdParty.length} open-source packages in the iPhone app with their licences, and the fonts and images used by this website.`,
    inSitemap: true,
    body: doc({
      title: 'Licences',
      lede: 'AirLink is open source, and it is built on other people’s open-source work. Here is all of it.',
      toc: [
        { id: 'airlink', label: 'AirLink' },
        { id: 'third-party', label: 'Software in the app' },
        { id: 'site', label: 'This website' },
      ],
      content: [
        section('airlink', 'AirLink', `<p>AirLink’s source code is published on ${link(REPO, 'GitHub')} under the MIT licence:</p><div class="licence-text">${mit.trim().split(/\n\s*\n/).map((para) => `<p>${esc(para.replace(/\s*\n\s*/g, ' '))}</p>`).join('')}</div>`),
        section(
          'third-party',
          'Software in the app',
          `<p>The iPhone app includes these ${thirdParty.length} open-source packages, generated from the app’s production dependencies. ${summary.map(([l, n]) => `${esc(l)}: ${n}`).join('; ')}.</p>
<div class="table-scroll" role="region" aria-labelledby="tp-caption" tabindex="0">
<table class="plain-table">
<caption id="tp-caption">Open-source packages in AirLink for iPhone</caption>
<thead><tr><th scope="col">Package</th><th scope="col">Version</th><th scope="col">Licence</th></tr></thead>
<tbody>
${thirdParty
  .map(
    (p) =>
      `<tr><th scope="row">${p.url ? `<a href="${esc(p.url)}" rel="noopener">${esc(p.name)}</a>` : esc(p.name)}</th><td>${esc(p.version)}</td><td>${esc(p.license)}</td></tr>`,
  )
  .join('\n')}
</tbody>
</table>
</div>`,
        ),
        section(
          'site',
          'This website',
          `<ul>
<li><strong>Fonts.</strong> None are downloaded: the site uses your device’s own system font.</li>
<li><strong>Screenshots and recordings.</strong> All are of AirLink itself, made by its developer.</li>
<li><strong>Game artwork and icons.</strong> Drawn for AirLink and covered by its MIT licence.</li>
<li><strong>App Store badge.</strong> Apple’s official badge, shown unmodified once AirLink is on the App Store, under Apple’s marketing guidelines. Apple, the Apple logo, iPhone, iPad and Mac are trademarks of Apple Inc.; App Store is a service mark of Apple Inc.</li>
<li><strong>No third parties.</strong> The site loads nothing from any other server: no fonts, scripts, analytics or embeds.</li>
</ul>`,
        ),
      ].join('\n'),
    }),
  };
}

export function changelogPage(): Page {
  const { html, headings } = renderMarkdown(readRepoFile('CHANGELOG.md'), { skipH1: true });
  const versions = headings.filter((h) => h.level === 2);
  return {
    path: 'changelog/',
    title: 'AirLink changelog: what changed in each version',
    description: 'Every notable change to AirLink, version by version, in Keep a Changelog format.',
    inSitemap: true,
    body: doc({
      title: 'Changelog',
      lede: 'Every notable change, newest first. The version matches the iPhone app’s version.',
      toc: versions.map((v) => ({ id: v.id, label: v.text })),
      content: `<div class="changelog">${html}</div>`,
    }),
  };
}

export function notFoundPage(): Page {
  return {
    path: '404.html',
    title: 'Page not found | AirLink',
    description: 'This page does not exist on the AirLink website.',
    noindex: true,
    inSitemap: false,
    body: `<section class="not-found">
<div class="wrap">
<h1>Nothing at this address.</h1>
<p class="lede">The page may have moved, or the link may be mistyped.</p>
<ul class="not-found-links">
<li><a class="button button-primary" href="${u()}">Go to the home page</a></li>
<li><a class="button" href="${u('games/')}">See the 28 games</a></li>
<li><a class="button" href="${u('support/')}">Get support</a></li>
</ul>
</div>
</section>`,
  };
}

export { slotMarkup, SLOTS };
