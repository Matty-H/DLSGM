import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectNewGames, isBulkScan, MAX_NEW_AT_ONCE, trackNewGames } from '../../src/renderer/src/lib/newGames.js';
import { scanGames } from '../../src/renderer/src/lib/gameScanner.js';

const ids = (count: number, from = 1) => Array.from({ length: count }, (_, i) => `RJ${String(from + i).padStart(6, '0')}`);

describe('detectNewGames', () => {
  it('le premier contenu de la bibliothèque sert de référence : rien de nouveau', () => {
    const { known, added } = detectNewGames(null, ['RJ000001', 'RJ000002']);
    expect(added).toEqual([]);
    expect([...known]).toEqual(['RJ000001', 'RJ000002']);
  });

  it('une bibliothèque vide au départ : le premier jeu importé est nouveau', () => {
    const first = detectNewGames(null, []);
    expect(detectNewGames(first.known, ['RJ000001']).added).toEqual(['RJ000001']);
  });

  it('seuls les jeux absents juste avant sont nouveaux', () => {
    const first = detectNewGames(null, ['RJ000001']);
    const second = detectNewGames(first.known, ['RJ000001', 'RJ000002', 'RJ000003']);
    expect(second.added).toEqual(['RJ000002', 'RJ000003']);
    expect(detectNewGames(second.known, ['RJ000001', 'RJ000002', 'RJ000003']).added).toEqual([]);
  });

  // Régression : un jeu supprimé puis réimporté (sa fiche reste dans le cache)
  // entrait sans l'animation d'ajout, parce qu'il avait « déjà été vu ».
  it('un jeu supprimé puis réimporté est de nouveau nouveau', () => {
    const first = detectNewGames(null, ['RJ000001', 'RJ000002']);
    const without = detectNewGames(first.known, ['RJ000001']);
    expect(without.added).toEqual([]);
    expect(detectNewGames(without.known, ['RJ000001', 'RJ000002']).added).toEqual(['RJ000002']);
  });

  it('trop d’arrivées d’un coup : une autre bibliothèque s’affiche, rien n’est signalé', () => {
    const first = detectNewGames(null, ['RJ000001']);
    const many = detectNewGames(first.known, ['RJ000001', ...ids(MAX_NEW_AT_ONCE + 1, 100)]);
    expect(many.added).toEqual([]);
    expect(many.known.size).toBe(MAX_NEW_AT_ONCE + 2);
    expect(detectNewGames(first.known, ['RJ000001', ...ids(MAX_NEW_AT_ONCE, 100)]).added).toHaveLength(MAX_NEW_AT_ONCE);
  });

  it('ne modifie pas l’ensemble reçu', () => {
    const known = new Set(['RJ000001']);
    detectNewGames(known, ['RJ000002']);
    expect([...known]).toEqual(['RJ000001']);
  });
});

describe('trackNewGames / isBulkScan', () => {
  it('bibliothèque illisible ou en construction : référence oubliée, rien de signalé', () => {
    expect(trackNewGames(new Set(['RJ000001']), ['RJ000001', 'RJ000002'], false)).toEqual({ known: null, added: [] });
    expect(trackNewGames(new Set(['RJ000001']), ['RJ000001', 'RJ000002'], true).added).toEqual(['RJ000002']);
  });

  it('un scan est « en masse » au-delà du plafond des arrivées', () => {
    expect(isBulkScan(MAX_NEW_AT_ONCE)).toBe(false);
    expect(isBulkScan(MAX_NEW_AT_ONCE + 1)).toBe(true);
  });
});

/**
 * Le vrai scan (lib/gameScanner.ts) branché comme dans useGamesLibrary +
 * useNewGames : à chaque rappel, les jeux présents (dossier + fiche) sont
 * comparés aux précédents.
 */
describe('arrivées pendant un scan', () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  function library(folders: string[], cache: Record<string, Record<string, unknown>>) {
    (globalThis as unknown as { window: unknown }).window = {
      electronAPI: {
        listGameFolders: vi.fn(async () => [...folders]),
        getCache: vi.fn(async () => structuredClone(cache)),
        fetchGameMetadata: vi.fn(async () => ({ work_name: 'Nouveau' })),
        replaceCacheEntry: vi.fn(async (gameId: string, data: Record<string, unknown>) => {
          cache[gameId] = data;
        }),
        updateCacheEntry: vi.fn(async (gameId: string, patch: Record<string, unknown>) => {
          cache[gameId] = { ...cache[gameId], ...patch };
          return true;
        }),
        downloadGameImages: vi.fn(async () => true)
      }
    };
    let known: Set<string> | null = null;
    let bulk = false;
    const flagged: string[] = [];
    const render = () => {
      const result = trackNewGames(known, folders.filter(id => cache[id]), !bulk);
      known = result.known;
      flagged.push(...result.added);
    };
    const scan = async () => {
      await scanGames({
        onFolders: render,
        onFetchPlanned: gameIds => {
          bulk = isBulkScan(gameIds.length);
          render();
        },
        onEntryChanged: render
      });
      bulk = false;
      render();
    };
    return { scan, flagged };
  }

  // Régression : depuis que le scan affiche les jeux un par un, le plafond par
  // rendu ne jouait plus et toute une bibliothèque sans cache entrait en « nouveau ».
  it('premier scan d’une bibliothèque sans fiches : aucun jeu signalé, puis un import seul l’est', async () => {
    const folders = ids(30);
    const cache: Record<string, Record<string, unknown>> = {};
    const { scan, flagged } = library(folders, cache);

    await scan();
    expect(Object.keys(cache)).toHaveLength(30);
    expect(flagged).toEqual([]);

    folders.push('RJ000999');
    await scan();
    expect(flagged).toEqual(['RJ000999']);
  });

  it('quelques jeux sans fiche (imports) dans une bibliothèque déjà lue : signalés', async () => {
    const folders = ids(3);
    const cache = Object.fromEntries(folders.map(id => [id, { work_name: id, imagesComplete: true }]));
    const { scan, flagged } = library(folders, cache);
    await scan();
    folders.push('RJ000100', 'RJ000101');
    await scan();
    expect(flagged.sort()).toEqual(['RJ000100', 'RJ000101']);
  });
});
