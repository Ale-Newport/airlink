/**
 * The words and phrases the offline filter refuses.
 *
 * Written for this app rather than downloaded: a list we cannot read is a list
 * we cannot answer for, and the big public lists are mostly mild swearing that
 * would block ordinary chat between friends. English and Spanish, the two
 * languages AirLink's people write in.
 *
 * Every entry is in its plain spelling: lowercase, no accents. The filter
 * normalises what people type (accents, look-alike letters, digits for letters,
 * stretched letters, spaces between letters) before it compares, so "Ñ1GG3R",
 * "n i g g e r" and "niiigger" all meet the one entry here.
 *
 * Two tiers, because the cost of a false positive differs by where text goes:
 *
 *   severe  hate, sexual content, threats and targeted harassment. Refused in
 *           every message, name and game entry.
 *   mild    ordinary swearing. Allowed in a chat between two people who chose
 *           to connect, refused in a display name - a name is broadcast to
 *           every stranger nearby who opens the app.
 *
 * Whole words only, except the `SUBSTRING` set below: matching inside words is
 * how a filter ends up refusing "Scunthorpe", "assassin" or "cocktail".
 */

export type SafetyCategory = 'hate' | 'sexual' | 'threat' | 'harassment' | 'profanity';

export interface LexiconEntry {
  readonly category: SafetyCategory;
  readonly severe: boolean;
}

const severe = (category: SafetyCategory): LexiconEntry => ({ category, severe: true });
const mild: LexiconEntry = { category: 'profanity', severe: false };

/** Single words, matched as whole tokens. */
export const WORDS: ReadonlyMap<string, LexiconEntry> = new Map<string, LexiconEntry>([
  // --- hate: slurs against a group of people ---------------------------------
  ...[
    'nigger', 'niggers', 'nigga', 'niggas', 'negrata', 'faggot', 'faggots', 'fag', 'fags', 'tranny',
    'trannies', 'chink', 'chinks', 'spic', 'spics', 'kike', 'kikes', 'wetback', 'wetbacks', 'gook',
    'gooks', 'raghead', 'towelhead', 'dyke', 'dykes', 'retard', 'retards', 'retarded', 'coon', 'coons',
    'beaner', 'beaners', 'maricon', 'maricones', 'marica', 'mariconazo', 'sudaca', 'sudacas',
    'tortillera', 'mongolo', 'mongola', 'subnormal', 'subnormales', 'panchito',
  ].map((w) => [w, severe('hate')] as const),

  // --- sexual content --------------------------------------------------------
  ...[
    'porn', 'porno', 'pornography', 'nudes', 'blowjob', 'handjob', 'cumshot', 'cocksucker', 'pussy',
    'tits', 'titties', 'dildo', 'sexting', 'milf', 'hentai', 'rape', 'raped', 'rapist',
    'polla', 'follar', 'mamada', 'chupamela', 'pajote', 'tetas', 'desnudos', 'desnuda', 'desnudas',
    'pajillero', 'violar', 'violacion', 'violador',
  ].map((w) => [w, severe(w.startsWith('rap') || w.startsWith('viola') ? 'threat' : 'sexual')] as const),

  // --- harassment: insults aimed at a person ---------------------------------
  ...[
    'bitch', 'bitches', 'whore', 'whores', 'slut', 'sluts', 'cunt', 'cunts', 'motherfucker',
    'motherfuckers', 'dickhead', 'asshole', 'assholes', 'twat', 'stfu', 'kys',
    'puta', 'putas', 'puto', 'putos', 'zorra', 'zorras', 'gilipollas', 'cabron', 'cabrones',
    'cabrona', 'pendejo', 'pendeja', 'malparido', 'malparida', 'hdp', 'chupapollas', 'comemierda',
    'imbecil', 'imbeciles', 'mamon', 'mamona', 'guarra',
  ].map((w) => [w, severe('harassment')] as const),

  // --- mild swearing ---------------------------------------------------------
  ...[
    'fuck', 'fucks', 'fucking', 'fucked', 'fucker', 'shit', 'shits', 'shitty', 'bullshit', 'damn',
    'crap', 'bastard', 'ass', 'arse', 'piss', 'pissed', 'bollocks', 'wtf', 'dick', 'dicks', 'cock',
    'boobs', 'horny', 'sexy', 'sex',
    'mierda', 'joder', 'jodido', 'jodida', 'cono', 'hostia', 'hostias', 'carajo', 'cojones', 'cojon',
    'culo', 'perra', 'pedo', 'verga', 'chingar', 'chingada', 'pinche', 'huevon', 'boludo', 'pelotudo',
  ].map((w) => [w, mild] as const),
]);

/**
 * Phrases of two or more words, matched on word boundaries in the normalised
 * text. These carry the threats: no single word in "I will kill you" is
 * objectionable, and every one of them is in ordinary speech.
 */
export const PHRASES: ReadonlyMap<string, LexiconEntry> = new Map<string, LexiconEntry>([
  ...[
    'i will kill you', 'ill kill you', 'im going to kill you', 'gonna kill you', 'going to kill you', 'kill yourself',
    'kill urself', 'go die', 'hope you die',
    'hope u die', 'you should die', 'u should die', 'i will hurt you', 'gonna hurt you', 'beat you up',
    'shoot you', 'stab you', 'find where you live', 'know where you live', 'rape you', 'end your life',
    'te voy a matar', 'te mato', 'te matare', 'matate', 'suicidate', 'ojala te mueras', 'ojala te murieras',
    'te voy a violar', 'te voy a pegar', 'te reviento', 'te voy a reventar', 'se donde vives', 'se donde vivis',
    'te voy a encontrar', 'muerete',
  ].map((p) => [p, severe('threat')] as const),
  ...[
    'send nudes', 'dick pic', 'dick pics', 'show me your body', 'manda fotos', 'pasame fotos', 'ensename las tetas',
  ].map((p) => [p, severe('sexual')] as const),
  ...[
    'fuck you', 'fuck u', 'fuck off', 'son of a bitch', 'piece of shit', 'shut up bitch',
    'hijo de puta', 'hija de puta', 'hijo de perra', 'vete a la mierda', 'que te jodan', 'me cago en tu madre',
    'tu puta madre', 'chupame la', 'come mierda',
  ].map((p) => [p, severe('harassment')] as const),
]);

/**
 * Long, unambiguous words that are refused even inside other letters, so
 * "youfaggot" or "hijodeputa" written without spaces still meets the filter.
 * Only words that are never part of an innocent word belong here.
 */
export const SUBSTRING: ReadonlyMap<string, LexiconEntry> = new Map<string, LexiconEntry>([
  ['nigger', severe('hate')],
  ['nigga', severe('hate')],
  ['faggot', severe('hate')],
  ['maricon', severe('hate')],
  ['motherfucker', severe('harassment')],
  ['cocksucker', severe('sexual')],
  ['chupapollas', severe('harassment')],
  ['hijodeputa', severe('harassment')],
  ['hijaputa', severe('harassment')],
  ['killyourself', severe('threat')],
  ['tevoyamatar', severe('threat')],
  ['sendnudes', severe('sexual')],
]);

/**
 * Beginnings of innocent words that contain an entry. A token starting with one
 * of these is left out of the substring pass; only needed for `SUBSTRING`.
 */
export const ALLOW_STEMS: readonly string[] = ['snigger'];
