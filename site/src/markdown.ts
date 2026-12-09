/**
 * Just enough Markdown for CHANGELOG.md (Keep a Changelog): headings,
 * paragraphs, nested bullet lists, **bold**, `code`, [links](url) and
 * reference-style links. Everything is escaped first.
 */
import { esc, slug } from './html.ts';

function inlineMd(text: string, refs: Map<string, string>): string {
  let s = esc(text);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, t: string, href: string) => `<a href="${href}" rel="noopener">${t}</a>`);
  s = s.replace(/\[([^\]]+)\](?!\()/g, (m, t: string) => {
    const href = refs.get(t.toLowerCase());
    return href ? `<a href="${esc(href)}" rel="noopener">${t}</a>` : m;
  });
  // Bare issue numbers like (#6) link to the repository.
  s = s.replace(/\(#(\d+)\)/g, '(<a href="https://github.com/Ale-Newport/airlink/issues/$1" rel="noopener">#$1</a>)');
  return s;
}

export interface MdOptions {
  /** Shift heading levels so the document's ## becomes the page's h2. */
  readonly skipH1?: boolean;
}

export function renderMarkdown(source: string, opts: MdOptions = {}): { html: string; headings: { id: string; text: string; level: number }[] } {
  const refs = new Map<string, string>();
  const lines = source.replace(/\r\n/g, '\n').split('\n').filter((line) => {
    const m = /^\[([^\]]+)\]:\s*(\S+)\s*$/.exec(line);
    if (m) refs.set((m[1] as string).toLowerCase(), m[2] as string);
    return !m;
  });

  const out: string[] = [];
  const headings: { id: string; text: string; level: number }[] = [];
  let para: string[] = [];
  // A stack of open lists by indent, each with its current item text.
  let items: { indent: number; text: string[] }[] = [];
  const listDepth: number[] = [];

  const flushPara = (): void => {
    if (para.length) out.push(`<p>${inlineMd(para.join(' '), refs)}</p>`);
    para = [];
  };
  const flushItemText = (): void => {
    const top = items[items.length - 1];
    if (top && top.text.length) {
      out.push(inlineMd(top.text.join(' '), refs));
      top.text = [];
    }
  };
  const closeLists = (toIndent = -1): void => {
    while (listDepth.length && (listDepth[listDepth.length - 1] as number) > toIndent) {
      flushItemText();
      out.push('</li></ul>');
      listDepth.pop();
      items.pop();
    }
  };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const bullet = /^(\s*)[-*]\s+(.*)$/.exec(line);
    if (heading) {
      flushPara();
      closeLists();
      const level = (heading[1] as string).length;
      if (level === 1 && opts.skipH1) continue;
      const text = heading[2] as string;
      const plain = text.replace(/\[([^\]]+)\]/g, '$1');
      const id = slug(plain);
      headings.push({ id, text: plain, level });
      out.push(`<h${level} id="${id}">${inlineMd(text, refs)}</h${level}>`);
    } else if (bullet) {
      flushPara();
      const indent = (bullet[1] as string).length;
      const current = listDepth[listDepth.length - 1];
      if (current === undefined || indent > current) {
        flushItemText();
        out.push('<ul><li>');
        listDepth.push(indent);
        items.push({ indent, text: [bullet[2] as string] });
      } else {
        closeLists(indent);
        flushItemText();
        out.push('</li><li>');
        const top = items[items.length - 1];
        if (top) top.text = [bullet[2] as string];
      }
    } else if (line.trim() === '') {
      if (!listDepth.length) flushPara();
    } else if (listDepth.length && /^\s+/.test(line)) {
      items[items.length - 1]?.text.push(line.trim());
    } else {
      closeLists();
      para.push(line.trim());
    }
  }
  flushPara();
  closeLists();
  items = [];
  return { html: out.join('\n'), headings };
}
