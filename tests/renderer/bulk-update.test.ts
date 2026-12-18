import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isManuallyEdited, updateAllMetadata } from '../../src/renderer/src/lib/dataFetcher';
import { creatorValues, matchesCreator } from '../../src/renderer/src/lib/filterManager';
import type { GameCacheEntry } from '../../src/renderer/src/lib/cacheManager';

type Cache = Record<string, Record<string, unknown>>;
let cache: Cache;

// Faux `window.electronAPI` : le cache vit ici, les mises à jour fusionnent
// comme Store.update côté main (jamais de création d'entrée).
function installElectronApi(fetchImpl: (gameId: string) => Promise<Record<string, unknown>>) {
  const api = {
    getSettings: vi.fn(async () => ({ language: 'en_US' })),
    getCache: vi.fn(async () => structuredClone(cache)),
    updateCacheEntry: vi.fn(async (gameId: string, patch: Record<string, unknown>) => {
      if (!cache[gameId]) return false;
      cache[gameId] = { ...cache[gameId], ...patch };
      return true;
    }),
    fetchGameMetadata: vi.fn(fetchImpl),
    prepareVpnRetry: vi.fn(async () => false)
  };
  (globalThis as unknown as { window: unknown }).window = { electronAPI: api };
  return api;
}

beforeEach(() => {
  cache = {
    RJ1: {
      work_name: '理想のひきこもり生活', circle: '猫3', author: ['猫3'], work_image: '//img/cover.jpg',
      sample_images: ['manual', '//img/2.jpg'], rating: 5, customTags: ['x'], totalPlayTime: 100, collections: ['c1']
    },
    RJ2: { work_name: 'Édité', circle: 'Moi', author: 'Moi' }, // ancien format du formulaire d'édition
    RJ3: { work_name: 'Édité aussi', author: ['A'], manuallyEdited: true },
    RJ4: { work_name: 'RJ4', fetchFailed: true },
    RJ5: { work_name: 'Retiré de DLsite', circle: 'cat 3', author: ['猫3'] }
  };
});

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('isManuallyEdited', () => {
  it('reconnaît le drapeau et l’ancien format (author en texte)', () => {
    expect(isManuallyEdited(cache.RJ2 as GameCacheEntry)).toBe(true);
    expect(isManuallyEdited(cache.RJ3 as GameCacheEntry)).toBe(true);
    expect(isManuallyEdited(cache.RJ1 as GameCacheEntry)).toBe(false);
  });
});

describe('updateAllMetadata', () => {
  it('met à jour dans la langue choisie sans toucher aux images ni aux données perso', async () => {
    const api = installElectronApi(async gameId => {
      if (gameId === 'RJ5') throw new Error("Error invoking remote method 'fetch-game-metadata': Error: Aucune donnée product-info pour RJ5");
      return { work_name: 'Ideal Shut-in Life', circle: 'cat 3', maker_id: 'RG01001209', author: ['猫3'], work_image: '//img/new.jpg', sample_images: ['//img/a.jpg'] };
    });

    const result = await updateAllMetadata();

    expect(api.fetchGameMetadata).toHaveBeenCalledWith('RJ1');
    expect(result.updated).toEqual(['RJ1']);
    expect(result.skipped.sort()).toEqual(['RJ2', 'RJ3', 'RJ4']);
    expect(result.failed).toEqual([{ gameId: 'RJ5', error: 'Aucune donnée product-info pour RJ5' }]);

    expect(cache.RJ1).toMatchObject({
      work_name: 'Ideal Shut-in Life', circle: 'cat 3', maker_id: 'RG01001209',
      // Images inchangées (éditions manuelles comprises)...
      work_image: '//img/cover.jpg', sample_images: ['manual', '//img/2.jpg'],
      // ...et données personnelles conservées.
      rating: 5, customTags: ['x'], totalPlayTime: 100, collections: ['c1']
    });
    // Fiches ignorées ou en échec : strictement inchangées.
    expect(cache.RJ2).toEqual({ work_name: 'Édité', circle: 'Moi', author: 'Moi' });
    expect(cache.RJ5).toEqual({ work_name: 'Retiré de DLsite', circle: 'cat 3', author: ['猫3'] });
  });

  it('ajoute les images d’exemple à une fiche qui n’en a jamais eu', async () => {
    cache = { RJ1: { work_name: 'Page mal lue', sample_images: null } };
    const api = installElectronApi(async () => ({ work_name: 'Titre', sample_images: ['//img/a.jpg'] }));
    const download = vi.fn(async () => true);
    Object.assign(api, { downloadGameImages: download });

    await updateAllMetadata();

    expect(download).toHaveBeenCalledOnce();
    expect(cache.RJ1).toMatchObject({ sample_images: ['//img/a.jpg'], imagesComplete: true });
  });

  it('une page retirée ne vide pas le cercle ni les genres connus', async () => {
    cache = { RJ1: { work_name: 'Connu', circle: '猫3', genre: ['3D作品'] } };
    installElectronApi(async () => ({ work_name: 'Connu', circle: null, genre: null }));

    await updateAllMetadata();

    expect(cache.RJ1).toMatchObject({ circle: '猫3', genre: ['3D作品'] });
  });

  // Régression : la requête anglaise en échec (null) effaçait les traductions déjà connues.
  it('une requête anglaise en échec ne vide pas les champs anglais connus', async () => {
    cache = {
      RJ1: { work_name: '旧', work_name_en: 'Old', circle_en: 'cat 3', language: ['Japonais'] },
      ST000440: { work_name: '旧', work_name_en: 'Old', circle_en: 'Dev', language: ['Anglais'] }
    };
    installElectronApi(async gameId => ({
      work_name: '新', work_name_en: null, circle_en: null,
      // DLsite : les langues viennent de la requête japonaise ; Steam : de l'anglaise.
      language: null, series: null, ...(gameId === 'RJ1' ? { language: ['Anglais'] } : {})
    }));

    await updateAllMetadata();

    expect(cache.RJ1).toMatchObject({ work_name: '新', work_name_en: 'Old', circle_en: 'cat 3', language: ['Anglais'], series: null });
    expect(cache.ST000440).toMatchObject({ work_name: '新', work_name_en: 'Old', circle_en: 'Dev', language: ['Anglais'], series: null });
  });

  it('« Interrompre » arrête aussi la reprise par le VPN, qui fait avancer la progression', async () => {
    cache = { RJ1: { work_name: 'a' }, RJ2: { work_name: 'b' }, RJ3: { work_name: 'c' } };
    const api = installElectronApi(async () => {
      throw new Error('bloquée');
    });
    api.prepareVpnRetry.mockResolvedValue(true);
    let cancelled = false;
    api.fetchGameMetadata.mockImplementation(async (_id: string, options?: { viaVpn?: boolean }) => {
      if (!options?.viaVpn) throw new Error('bloquée');
      cancelled = true; // « Interrompre » pendant la première reprise
      return { work_name: 'ok' };
    });
    const progress: string[] = [];

    const result = await updateAllMetadata({ isCancelled: () => cancelled, onProgress: (done, total) => progress.push(`${done}/${total}`) });

    expect(result.cancelled).toBe(true);
    expect(result.updated).toHaveLength(1);
    expect(result.failed).toHaveLength(2);
    expect(progress.slice(-2)).toEqual(['3/6', '4/6']);
  });

  it('« Interrompre » arrête la reprise des fiches en échec', async () => {
    cache = Object.fromEntries(['RJ1', 'RJ2', 'RJ3', 'RJ4', 'RJ5', 'RJ6'].map(id => [id, { work_name: id, fetchFailed: true }]));
    cache.RJ0 = { work_name: 'ok' };
    let cancelled = false;
    const api = installElectronApi(async () => ({ work_name: 'x' }));
    api.prepareVpnRetry.mockResolvedValue(true);
    api.fetchGameMetadata.mockImplementation(async (id: string, options?: { viaVpn?: boolean }) => {
      if (id === 'RJ0' && !options?.viaVpn) throw new Error('bloquée');
      if (id !== 'RJ0') cancelled = true;
      return { work_name: 'x' };
    });
    Object.assign(api, { downloadGameImages: vi.fn(async () => true) });

    const result = await updateAllMetadata({ isCancelled: () => cancelled });

    expect(result.cancelled).toBe(true);
    // Les trois reprises déjà parties finissent, aucune autre ne commence.
    expect(api.fetchGameMetadata.mock.calls.filter(call => call[0] !== 'RJ0')).toHaveLength(3);
  });

  it("s'arrête proprement quand on l'interrompt", async () => {
    installElectronApi(async () => ({ work_name: 'x' }));
    const result = await updateAllMetadata({ isCancelled: () => true });
    expect(result.cancelled).toBe(true);
    expect(result.updated).toEqual([]);
  });
});

describe('matchesCreator', () => {
  const byId = { field: 'circle' as const, value: '猫3', makerId: 'RG01001209' };
  it('rapproche un même cercle nommé différemment selon la langue', () => {
    expect(matchesCreator({ circle: 'cat 3', maker_id: 'RG01001209' } as GameCacheEntry, byId)).toBe(true);
    expect(matchesCreator({ circle: '猫3', maker_id: 'RG09999999' } as GameCacheEntry, byId)).toBe(false);
  });
  it("retombe sur le nom (japonais ou anglais) quand l'identifiant manque", () => {
    expect(matchesCreator({ circle: '猫3' } as GameCacheEntry, byId)).toBe(true);
    expect(matchesCreator({ circle: 'cat 3' } as GameCacheEntry, byId)).toBe(false);
    // Fiche restreinte en Europe, jamais mise à jour : son nom anglais est celui du cercle cliqué.
    expect(matchesCreator({ circle: 'cat 3' } as GameCacheEntry, { ...byId, otherNames: ['cat 3'] })).toBe(true);
    expect(matchesCreator({ circle: 'Autre', circle_en: '猫3' } as GameCacheEntry, { field: 'circle', value: '猫3' })).toBe(true);
  });
  // Régression : un jeu Custom saisi à la main avec une espace devant son cercle échappait au filtre du jeu DLsite.
  it('ignore les espaces autour du nom (cercle saisi à la main)', () => {
    const custom = { circle: ' ティッシュはこ', author: ' ティッシュはこ' } as unknown as GameCacheEntry;
    const fromDlsite = { field: 'circle' as const, value: 'ティッシュはこ', makerId: 'RG01012345' };
    expect(matchesCreator(custom, fromDlsite)).toBe(true);
    expect(matchesCreator({ circle: 'ティッシュはこ' } as GameCacheEntry, { field: 'circle', value: ' ティッシュはこ ' })).toBe(true);
    expect(matchesCreator({ circle: 'Autre cercle' } as GameCacheEntry, fromDlsite)).toBe(false);
    expect(creatorValues(custom, 'author')).toEqual(['ティッシュはこ']);
  });
});
