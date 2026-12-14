import { describe, expect, it } from 'vitest';
import { DICTIONARY, MAX_WORD_LENGTH, everyWordForm, inflections, isWord } from '../src/games/wordList.js';
import { findAllWords, scores, wordDuel, type WordDuelAction } from '../src/games/wordDuel.js';
import { createContext } from '../src/engine.js';

const setup = { players: ['a', 'b'], seed: 1, options: {} };

describe('inflected words', () => {
  it('accepts the plurals and tenses of listed words', () => {
    // Each of these was refused while the dictionary held only base forms.
    for (const word of ['cats', 'boxes', 'cities', 'walked', 'baked', 'cried', 'stopped', 'walking', 'baking', 'dying', 'running']) {
      expect(isWord(word), word).toBe(true);
    }
  });

  it('accepts common irregular forms', () => {
    for (const word of ['ran', 'sat', 'sang', 'eaten', 'written', 'mice', 'children', 'women', 'wolves', 'goes']) {
      expect(isWord(word), word).toBe(true);
    }
  });

  it('refuses misspelt inflections and non-words', () => {
    for (const word of ['catss', 'boxs', 'citys', 'bakeed', 'stoped', 'bakeing', 'dieing', 'walkeded', 'blorps']) {
      expect(isWord(word), word).toBe(false);
    }
  });

  it('spells the regular forms by the ordinary rules', () => {
    expect(inflections('cat')).toEqual(['cats', 'catted', 'catting']);
    expect(inflections('bake')).toEqual(['bakes', 'baked', 'baking']);
    expect(inflections('cry')).toEqual(['cries', 'cried', 'crying']);
    expect(inflections('play')).toEqual(['plays', 'played', 'playing']);
    expect(inflections('box')).toEqual(['boxes', 'boxed', 'boxing']);
    expect(inflections('die')).toEqual(['dies', 'died', 'dying']);
  });

  it('never accepts anything longer than a game can play', () => {
    for (const form of everyWordForm()) expect(form.length).toBeLessThanOrEqual(MAX_WORD_LENGTH);
    expect(isWord('umbrellas')).toBe(false);
  });

  it('accepts exactly the forms it lists, and nothing it does not', () => {
    // `isWord` searches backwards for a base and `everyWordForm` builds
    // forwards from every base. If the two ever disagreed, Word Duel would
    // list a word as missed that the reducer then refused, or the other way.
    const forms = new Set(everyWordForm());
    for (const form of forms) expect(isWord(form), form).toBe(true);
    for (const base of DICTIONARY) {
      for (const suffix of ['s', 'es', 'ed', 'd', 'ing', 'ings', 'er']) {
        const word = base + suffix;
        if (word.length > MAX_WORD_LENGTH) continue;
        expect(isWord(word), word).toBe(forms.has(word));
      }
    }
  });

  it('is the same answer on every call, with nothing carried between them', () => {
    const sample = everyWordForm().filter((_, i) => i % 97 === 0);
    const first = sample.map(isWord);
    const again = sample.map(isWord);
    expect(again).toEqual(first);
  });
});

describe('inflections in Word Duel', () => {
  it('scores an inflected word traced on the grid', () => {
    // A grid whose first row reads C A T S.
    const base = wordDuel.createInitialState(setup);
    const state = { ...base, grid: ['c', 'a', 't', 's', ...base.grid.slice(4)] };
    const action: WordDuelAction = { type: 'submit', player: 'a', seq: 0, payload: { word: 'cats', path: [0, 1, 2, 3] } };
    expect(wordDuel.validateAction(state, action, createContext(setup.players, setup.seed)).ok).toBe(true);
    const after = wordDuel.applyAction(state, action, createContext(setup.players, setup.seed));
    expect(scores(after).get('a')).toBe(1);
  });

  it('lists inflected words among what a grid contained', () => {
    const grid = ['w', 'a', 'l', 'k', 'x', 'x', 'x', 'e', 'x', 'x', 'x', 'd', 'x', 'x', 'x', 'x'];
    const words = findAllWords(grid).map((found) => found.word);
    expect(words).toContain('walk');
    expect(words).toContain('walked');
  });
});
