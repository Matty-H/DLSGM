import { describe, expect, it } from 'vitest';
import { goBack, MAX_NAV_HISTORY, pushLocation, type NavLocation } from '../../src/renderer/src/lib/navHistory.js';

const home: NavLocation = { tab: 'home', gameId: null };
const grid: NavLocation = { tab: 'library', gameId: null };
const game = (id: string): NavLocation => ({ tab: 'library', gameId: id });

describe('pushLocation', () => {
  it("n'ajoute pas deux fois de suite le même endroit", () => {
    expect(pushLocation(pushLocation([], home), home)).toEqual([home]);
  });

  it('garde les derniers endroits seulement', () => {
    let history: NavLocation[] = [];
    for (let i = 0; i < MAX_NAV_HISTORY + 10; i++) history = pushLocation(history, game(`RJ${i}`));
    expect(history).toHaveLength(MAX_NAV_HISTORY);
    expect(history.at(-1)).toEqual(game(`RJ${MAX_NAV_HISTORY + 9}`));
  });
});

describe('goBack', () => {
  it("renvoie à l'endroit précédent et finit l'historique sur lui", () => {
    const result = goBack([home, grid, game('RJ1')]);
    expect(result?.target).toEqual(grid);
    expect(result?.history).toEqual([home, grid]);
  });

  it("n'a rien à renvoyer au tout début", () => {
    expect(goBack([home])).toBeNull();
    expect(goBack([])).toBeNull();
  });

  it('saute un jeu qui a disparu', () => {
    const result = goBack([home, game('RJ1'), grid], place => place.gameId !== 'RJ1');
    expect(result?.target).toEqual(home);
    expect(goBack([game('RJ1'), grid], place => place.gameId !== 'RJ1')).toBeNull();
  });
});
