import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { retryFailedThroughVpn } from '../../src/renderer/src/lib/dataFetcher';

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
    fetchGameMetadata: vi.fn(async (id: string) => {
      if (id === 'RJ2') throw new Error('retirée');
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
