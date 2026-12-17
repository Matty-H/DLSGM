import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStoreSearch, type StoreSearchState } from '../../src/renderer/src/lib/storeSearch';
import { scanGames } from '../../src/renderer/src/lib/gameScanner';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('recherche par magasin', () => {
  it('n’efface pas l’autre magasin et n’affiche que la dernière recherche', async () => {
    const states: Record<string, StoreSearchState<string>> = {};
    const dlsite = createStoreSearch<string>(s => (states.dlsite = s), String);
    const steam = createStoreSearch<string>(s => (states.steam = s), String);
    let late!: (found: string[]) => void;
    const first = dlsite(() => new Promise(resolve => (late = resolve)));
    await steam(async () => Promise.reject('hors ligne'));
    expect(states.dlsite.searching).toBe(true);
    await dlsite(async () => ['récent']);
    late(['périmé']);
    await first;
    expect(states.dlsite).toEqual({ searching: false, results: ['récent'], error: '' });
    expect(states.steam).toEqual({ searching: false, results: null, error: 'hors ligne' });
  });
});

describe('fiche reprise d’un ID de créateur', () => {
  const run = async (fetch: () => Promise<unknown>) => {
    const cache: Record<string, Record<string, unknown>> = {
      RJ123456: { work_name: 'RJ123456', fetchFailed: true, needsFetch: true, rating: 4 }
    };
    vi.stubGlobal('window', {
      electronAPI: {
        listGameFolders: async () => ['RJ123456'],
        getCache: async () => structuredClone(cache),
        fetchGameMetadata: fetch,
        replaceCacheEntry: async (id: string, data: Record<string, unknown>) => ((cache[id] = data), true),
        updateCacheEntry: async (id: string, patch: Record<string, unknown>) => (Object.assign(cache[id], patch), true),
        downloadGameImages: async () => true,
        getSettings: async () => ({})
      }
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await scanGames();
    return cache.RJ123456;
  };

  it('est récupérée par le scan sans perdre les données personnelles', async () => {
    const entry = await run(async () => ({ work_name: 'Titre' }));
    expect(entry).toMatchObject({ work_name: 'Titre', rating: 4, imagesComplete: true });
    expect(entry.fetchFailed).toBeUndefined();
    expect(entry.needsFetch).toBeUndefined();
  });

  it('les garde aussi quand la récupération échoue', async () => {
    const entry = await run(async () => Promise.reject(new Error('hors ligne')));
    expect(entry).toMatchObject({ fetchFailed: true, rating: 4 });
    expect(entry.needsFetch).toBeUndefined();
  });
});
