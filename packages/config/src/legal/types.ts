/**
 * Legal documents, written once and shown in two places: inside the app
 * (bundled, so they can be read and accepted with no internet) and on the
 * website, which renders these same objects. One source, so the two can never
 * say different things.
 *
 * Body paragraphs are plain text. A paragraph starting with "- " is a bullet.
 * Inline links are written as [text](url) and rendered by each side.
 */
export type LegalLanguage = 'en' | 'es';
export type LegalDocId = 'terms' | 'privacy' | 'community';

export interface LegalSection {
  readonly heading: string;
  readonly body: readonly string[];
}

export interface LegalDocument {
  readonly id: LegalDocId;
  readonly lang: LegalLanguage;
  readonly title: string;
  /** Shown under the title. */
  readonly summary: string;
  /** ISO date the text last changed. */
  readonly updated: string;
  readonly sections: readonly LegalSection[];
}
