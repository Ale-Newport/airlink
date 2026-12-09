import type { LegalDocId, LegalDocument, LegalLanguage, LegalSet } from '../content.ts';
import { dateLabel, esc, inline, slug, u } from '../html.ts';
import { pageHeader, type Page } from '../layout.ts';

export const LEGAL_PATHS: Readonly<Record<LegalDocId, string>> = {
  privacy: 'privacy/',
  terms: 'terms/',
  community: 'community-guidelines/',
};
const FALLBACK_TITLES: Record<LegalLanguage, Record<LegalDocId, string>> = {
  en: { privacy: 'Privacy policy', terms: 'Terms of use', community: 'Community guidelines' },
  es: { privacy: 'Política de privacidad', terms: 'Condiciones de uso', community: 'Normas de la comunidad' },
};

export const legalPath = (lang: LegalLanguage, id: LegalDocId): string => `${lang === 'es' ? 'es/' : ''}${LEGAL_PATHS[id]}`;

/** Paragraphs and "- " bullets, with [text](url) links. */
function body(lines: readonly string[]): string {
  const out: string[] = [];
  let list: string[] = [];
  const flush = (): void => {
    if (list.length) out.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join('')}</ul>`);
    list = [];
  };
  for (const line of lines) {
    if (line.startsWith('- ')) list.push(line.slice(2));
    else {
      flush();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  flush();
  return out.join('\n');
}

function switcher(lang: LegalLanguage, id: LegalDocId, set: LegalSet): string {
  const other: LegalLanguage = lang === 'en' ? 'es' : 'en';
  if (!set[other]?.[id]) return '';
  const label = other === 'es' ? 'Leer en español' : 'Read in English';
  return `<p class="lang-switch"><a href="${u(legalPath(other, id))}" hreflang="${other}" lang="${other}">${label}</a></p>`;
}

export function legalPage(set: LegalSet, lang: LegalLanguage, id: LegalDocId): Page | null {
  const doc: LegalDocument | undefined = set[lang]?.[id];
  const t = lang === 'es'
    ? { contents: 'Contenido', updated: 'Última actualización' }
    : { contents: 'Contents', updated: 'Last updated' };
  if (!doc) return null;
  const sections = doc.sections.map((s, i) => ({ ...s, id: slug(s.heading) || `section-${i + 1}` }));
  const alternates: Partial<Record<LegalLanguage, string>> = {};
  for (const l of ['en', 'es'] as const) if (set[l]?.[id]) alternates[l] = legalPath(l, id);
  return {
    path: legalPath(lang, id),
    lang,
    title: `${doc.title} | AirLink`,
    description: doc.summary,
    alternates,
    ogType: 'article',
    inSitemap: true,
    section: id === 'community' ? 'safety' : undefined,
    body: `${pageHeader({
      title: esc(doc.title),
      lede: esc(doc.summary),
      meta: `<p>${t.updated}: <time datetime="${esc(doc.updated)}">${dateLabel(doc.updated, lang)}</time></p>`,
      aside: switcher(lang, id, set),
    })}
<div class="wrap doc-layout">
<nav class="toc" aria-labelledby="toc-title"><h2 id="toc-title">${t.contents}</h2><ol>
${sections.map((s) => `<li><a href="#${s.id}">${esc(s.heading)}</a></li>`).join('\n')}
</ol></nav>
<div class="prose legal">
${sections.map((s) => `<section aria-labelledby="${s.id}"><h2 id="${s.id}">${esc(s.heading)}</h2>\n${body(s.body)}</section>`).join('\n')}
</div>
</div>`,
  };
}

export function legalPages(set: LegalSet): { pages: Page[]; missing: string[] } {
  const pages: Page[] = [];
  const missing: string[] = [];
  for (const lang of ['en', 'es'] as const) {
    for (const id of ['privacy', 'terms', 'community'] as const) {
      const page = legalPage(set, lang, id);
      if (page) pages.push(page);
      else missing.push(`${lang}/${id} (${FALLBACK_TITLES[lang][id]})`);
    }
  }
  return { pages, missing };
}
