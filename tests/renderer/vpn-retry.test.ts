import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchGameMetadata, refetchGameMetadata, retryFailedThroughVpn, retryFetchGameMetadata, updateAllMetadata } from '../../src/renderer/src/lib/dataFetcher';
import { EMPTY_DIRECT_TAG } from '../../src/shared/vpn';

let cache: Record<string, Record<string, unknown>>;
let available: boolean;
let api: ReturnType<typeof install>;

function install() {
  const fake = {
    getCache: vi.fn(async () => structuredClone(cache)),
    updateCacheEntry: vi.fn(async (id: string, patch: Record<string, unknown>) => {
      cache[id] = { ...cache[id], ...patch };
      return true;
    }),
    prepareVpnRetry: vi.fn(async () => available),
    replaceCacheEntry: vi.fn(async (id: string, entry: Record<string, unknown>) => {
      cache[id] = entry;
      return true;
    }),
    fetchGameMetadata: vi.fn(async (id: string, options?: { viaVpn?: boolean }) => {
      if (id === 'RJ2') throw new Error('retirée');
      if (id === 'RJ5' && !options?.viaVpn) throw new Error(`Error invoking remote method 'fetch-game-metadata': Error: ${EMPTY_DIRECT_TAG}Aucune donnée product-info pour RJ5`);
      if (id === 'RJ7' && !options?.viaVpn) throw new Error(`${EMPTY_DIRECT_TAG}Aucune donnée product-info pour RJ7`);
      if (id === 'RJ8') throw new Error('Connexion à DLsite impossible');
      return { work_name: 'Trouvée' };
    }),
    downloadGameImages: vi.fn(async () => true)
  };
  (globalThis as unknown as { window: unknown }).window = { electronAPI: fake };
  return fake;
}

beforeEach(() => {
  available = true;
  cache = {
    RJ1: { work_name: 'RJ1', fetchFailed: true, totalPlayTime: 5 },
    RJ2: { work_name: 'RJ2', fetchFailed: true, failedThroughVpn: true },
    RJ3: { work_name: 'Sans images', imagesComplete: false },
    RJ4: { work_name: 'Complète', imagesComplete: true }
  };
  api = install();
});

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

const all = ['RJ1', 'RJ2', 'RJ3', 'RJ4'];

describe('reprise groupée par le VPN', () => {
  it('reprend d’un coup tous les jeux en échec ou incomplets, sans perdre les données perso', async () => {
    await retryFailedThroughVpn(all);
    expect(api.fetchGameMetadata.mock.calls.map(c => c[0]).sort()).toEqual(['RJ1', 'RJ2']);
    expect(cache.RJ1).toMatchObject({ work_name: 'Trouvée', fetchFailed: false, imagesComplete: true, totalPlayTime: 5 });
    expect(cache.RJ2).toMatchObject({ fetchFailed: true, failedThroughVpn: true, error: 'retirée' });
    expect(cache.RJ3.imagesComplete).toBe(true);
    expect(api.downloadGameImages).toHaveBeenCalledTimes(2);
  });

  it('ne fait rien sans nouvel échec', async () => {
    await retryFailedThroughVpn(['RJ2', 'RJ4']);
    expect(api.prepareVpnRetry).not.toHaveBeenCalled();
  });

  it('VPN indisponible : rien n’est marqué', async () => {
    available = false;
    await retryFailedThroughVpn(all);
    expect(api.fetchGameMetadata).not.toHaveBeenCalled();
    expect(cache.RJ1.failedThroughVpn).toBeUndefined();
  });
});

describe('« Réessayer » sur une fiche en échec', () => {
  it('échoue en direct puis passe par le VPN (œuvre réservée au Japon)', async () => {
    delete cache.RJ5;
    await retryFetchGameMetadata('RJ5');
    expect(api.fetchGameMetadata.mock.calls.map(c => c[1])).toEqual([undefined, { viaVpn: true }]);
    expect(cache.RJ5).toMatchObject({ work_name: 'Trouvée', fetchFailed: false });
  });

  it('garde le drapeau « VPN seulement » une fois la fiche récupérée par le VPN', async () => {
    delete cache.RJ5;
    await retryFetchGameMetadata('RJ5');
    expect(cache.RJ5).toMatchObject({ vpnOnly: true, fetchFailed: false });
  });

  it('réussi en direct : le VPN n’est pas sollicité', async () => {
    delete cache.RJ6;
    await retryFetchGameMetadata('RJ6');
    expect(api.prepareVpnRetry).not.toHaveBeenCalled();
    expect(cache.RJ6).toMatchObject({ work_name: 'Trouvée' });
  });
});

describe('drapeau « VPN seulement » (réponse vide en direct)', () => {
  it('nouveau jeu : posé sur la fiche en échec, message sans l’étiquette', async () => {
    delete cache.RJ7;
    expect(await fetchGameMetadata('RJ7')).toBe(false);
    expect(cache.RJ7).toMatchObject({ fetchFailed: true, vpnOnly: true, error: 'Aucune donnée product-info pour RJ7' });
  });

  it('une autre erreur (réseau) ne le pose pas', async () => {
    delete cache.RJ8;
    await fetchGameMetadata('RJ8');
    expect(cache.RJ8).toMatchObject({ fetchFailed: true, error: 'Connexion à DLsite impossible' });
    expect(cache.RJ8.vpnOnly).toBeUndefined();
  });

  it('fiche déjà bonne : conservée, et marquée', async () => {
    cache.RJ7 = { work_name: 'Bonne fiche', imagesComplete: true };
    expect(await fetchGameMetadata('RJ7')).toBe(false);
    expect(cache.RJ7).toEqual({ work_name: 'Bonne fiche', imagesComplete: true, vpnOnly: true });
  });

  it('« Actualiser » : marquée puis reprise par le VPN', async () => {
    cache.RJ7 = { work_name: 'Ancienne', imagesComplete: true };
    await refetchGameMetadata('RJ7');
    expect(api.fetchGameMetadata.mock.calls.map(c => c[1])).toEqual([undefined, { viaVpn: true }]);
    expect(cache.RJ7).toMatchObject({ vpnOnly: true, work_name: 'Trouvée' });
  });

  it('mise à jour groupée : marquée, puis reprise par le VPN', async () => {
    cache = { RJ7: { work_name: 'Ancienne', imagesComplete: true } };
    const result = await updateAllMetadata();
    expect(result.updated).toEqual(['RJ7']);
    expect(cache.RJ7).toMatchObject({ vpnOnly: true, work_name: 'Trouvée' });
  });
});
