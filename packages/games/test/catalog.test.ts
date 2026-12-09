import { describe, expect, it } from 'vitest';
import { allGames, gameIndex, gameUrl, orphanIndexIds } from '../src/index.js';

describe('published game index (App Store 4.7.4)', () => {
  it('has one entry for every game the app can play, and no others', () => {
    const index = gameIndex();
    expect(index.map((g) => g.id)).toEqual(allGames().map((e) => e.definition.id));
    expect(orphanIndexIds()).toEqual([]);
  });

  it('gives every game a name, developer, licence, attribution and working link', () => {
    for (const game of gameIndex()) {
      for (const field of ['name', 'description', 'summary', 'developer', 'license', 'attribution', 'category'] as const) {
        expect(game[field].trim().length, `${game.id}.${field}`).toBeGreaterThan(0);
      }
      expect(game.url).toBe(gameUrl(game.id));
      expect(game.url).toMatch(/^https:\/\/[a-z0-9.-]+\/airlink\/games\/[a-z0-9-]+\/$/);
      expect(game.universalLink).toBe(game.url);
      expect(game.includedInBinary).toBe(true);
      expect(game.offline).toBe(true);
      expect(game.externalDependencies).toBe('None');
    }
  });

  it('uses no trademarked titles', () => {
    const names = gameIndex().map((g) => g.name.toLowerCase());
    for (const mark of ['pong', 'battleship', 'connect four', 'connect 4', 'mastermind', 'boggle', 'scrabble', 'othello', 'pictionary', 'wordle', 'uno']) {
      expect(names.some((n) => n === mark || n.split(/\s+/).includes(mark)), mark).toBe(false);
    }
  });

  it('keeps ids URL-safe and unique', () => {
    const ids = gameIndex().map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});
