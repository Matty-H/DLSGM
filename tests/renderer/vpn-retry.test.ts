import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { completeMissingCreators, fetchGameMetadata, lacksCreator, refetchGameMetadata, retryFailedThroughVpn, retryFetchGameMetadata, updateAllMetadata } from '../../src/renderer/src/lib/dataFetcher';
import { EMPTY_DIRECT_TAG, EMPTY_VPN_TAG } from '../../src/shared/vpn';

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
      if (id === 'RJ9') throw new Error(`${options?.viaVpn ? EMPTY_VPN_TAG : EMPTY_DIRECT_TAG}Aucune donnée product-info pour RJ9`);
      if (id === 'RJ10') throw new Error(`${EMPTY_VPN_TAG}Aucune donnée product-info pour RJ10`);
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

describe('fiches DLsite sans créateur', () => {
  const full = { circle: 'Cercle', maker_id: 'RG1', genre: ['g'], sample_images: ['//x/RJ_img_smp1.jpg'] };

  it('reconnaît ce qui est à compléter, et seulement cela', () => {
    expect(lacksCreator('RJ000010', { work_name: 'x' })).toBe(true);
    expect(lacksCreator('RJ000010', { work_name: 'x', circle: 'C' })).toBe(false);
    expect(lacksCreator('RJ000010', { work_name: 'x', brand: 'B' })).toBe(false);
    expect(lacksCreator('RJ000010', { work_name: 'x', manuallyEdited: true })).toBe(false);
    expect(lacksCreator('RJ000010', { work_name: 'x', fetchFailed: true })).toBe(false);
    expect(lacksCreator('ST000123', { work_name: 'x' })).toBe(false);
    expect(lacksCreator('CU123456789', { work_name: 'x' })).toBe(false);
    expect(lacksCreator('RG123456', { work_name: 'x' })).toBe(false);
    expect(lacksCreator('RJ000010', undefined)).toBe(false);
  });

  it('complète par fusion, sans toucher aux fiches complètes ni à celles faites à la main', async () => {
    cache = {
      RJ000010: { work_name: 'Vide', rating: 4, imagesComplete: true },
      RJ000011: { work_name: 'Complète', circle: 'C', imagesComplete: true },
      RJ000012: { work_name: 'À la main', manuallyEdited: true, imagesComplete: true }
    };
    api.fetchGameMetadata.mockResolvedValue({ work_name: 'Vide', ...full });
    await completeMissingCreators(['RJ000010', 'RJ000011', 'RJ000012']);
    expect(api.fetchGameMetadata.mock.calls.map(c => c[0])).toEqual(['RJ000010']);
    expect(cache.RJ000010).toMatchObject({ circle: 'Cercle', maker_id: 'RG1', rating: 4, sample_images: full.sample_images });
    expect(cache.RJ000011).toEqual({ work_name: 'Complète', circle: 'C', imagesComplete: true });
  });

  it('réponse vide en direct : marquée « VPN seulement », puis reprise aussitôt', async () => {
    cache = { RJ000010: { work_name: 'Vide', imagesComplete: true } };
    api.fetchGameMetadata
      .mockRejectedValueOnce(new Error(`${EMPTY_DIRECT_TAG}Page DLsite introuvable pour RJ000010`))
      .mockResolvedValueOnce({ work_name: 'Vide', ...full });
    await completeMissingCreators(['RJ000010']);
    expect(api.fetchGameMetadata).toHaveBeenCalledTimes(2);
    expect(cache.RJ000010).toMatchObject({ vpnOnly: true, circle: 'Cercle' });
  });

  it('autre erreur (réseau) : la fiche reste telle quelle, sans marque', async () => {
    cache = { RJ000010: { work_name: 'Vide', imagesComplete: true } };
    api.fetchGameMetadata.mockRejectedValueOnce(new Error('Connexion à DLsite impossible'));
    await completeMissingCreators(['RJ000010']);
    expect(api.fetchGameMetadata).toHaveBeenCalledTimes(1);
    expect(cache.RJ000010).toEqual({ work_name: 'Vide', imagesComplete: true });
  });
});

describe('drapeau « absente de DLsite » (réponse vide en direct ET par le VPN)', () => {
  it('étiquette VPN : posé, message sans étiquette', async () => {
    delete cache.RJ10;
    await fetchGameMetadata('RJ10');
    expect(cache.RJ10).toMatchObject({ fetchFailed: true, absentFromDlsite: true, error: 'Aucune donnée product-info pour RJ10' });
  });

  it('étiquette directe seule : pas de drapeau', async () => {
    delete cache.RJ7;
    await fetchGameMetadata('RJ7');
    expect(cache.RJ7.absentFromDlsite).toBeUndefined();
  });

  it('direct vide puis VPN vide (reprise groupée) : posé', async () => {
    delete cache.RJ9;
    await retryFetchGameMetadata('RJ9');
    expect(cache.RJ9).toMatchObject({ vpnOnly: true, absentFromDlsite: true });
  });

  it('ensuite, plus aucune reprise automatique ne la touche', async () => {
    cache = { RJ9: { work_name: 'RJ9', fetchFailed: true, absentFromDlsite: true }, RJ11: { work_name: 'x', imagesComplete: false, absentFromDlsite: true } };
    await retryFailedThroughVpn(['RJ9', 'RJ11']);
    expect(api.fetchGameMetadata).not.toHaveBeenCalled();
    expect(api.downloadGameImages).not.toHaveBeenCalled();
  });

  it('lacksCreator l’ignore, et le complément aussi', async () => {
    expect(lacksCreator('RJ000010', { work_name: 'x', absentFromDlsite: true })).toBe(false);
    cache = { RJ000010: { work_name: 'x', absentFromDlsite: true, imagesComplete: true } };
    await completeMissingCreators(['RJ000010']);
    expect(api.fetchGameMetadata).not.toHaveBeenCalled();
  });

  it('complément : VPN vide dès le premier appel (killswitch) : posé', async () => {
    cache = { RJ000010: { work_name: 'x', imagesComplete: true } };
    api.fetchGameMetadata.mockRejectedValueOnce(new Error(`${EMPTY_VPN_TAG}vide`));
    await completeMissingCreators(['RJ000010']);
    expect(cache.RJ000010.absentFromDlsite).toBe(true);
  });

  it('mise à jour groupée : rangée parmi les ignorées', async () => {
    cache = { RJ7: { work_name: 'A', imagesComplete: true, absentFromDlsite: true } };
    const result = await updateAllMetadata();
    expect(result.skipped).toEqual(['RJ7']);
    expect(api.fetchGameMetadata).not.toHaveBeenCalled();
  });

  it('mise à jour groupée : un VPN vide la pose', async () => {
    cache = { RJ10: { work_name: 'A', imagesComplete: true } };
    await updateAllMetadata();
    expect(cache.RJ10.absentFromDlsite).toBe(true);
  });

  it('« Actualiser » reste permis et un succès retire le drapeau', async () => {
    cache.RJ12 = { work_name: 'Ancienne', imagesComplete: true, absentFromDlsite: true };
    await refetchGameMetadata('RJ12');
    expect(cache.RJ12).toMatchObject({ work_name: 'Trouvée', absentFromDlsite: false });
  });

  it('« Actualiser » encore vide par le VPN : posé', async () => {
    cache.RJ9 = { work_name: 'Ancienne', imagesComplete: true };
    await expect(refetchGameMetadata('RJ9')).rejects.toThrow('Aucune donnée product-info pour RJ9');
    expect(cache.RJ9.absentFromDlsite).toBe(true);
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
