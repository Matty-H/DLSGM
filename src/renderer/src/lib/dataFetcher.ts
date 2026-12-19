import { isCustomId, isGameId, steamAppId } from '../../../shared/game-source';
import { EMPTY_DIRECT_TAG, EMPTY_VPN_TAG } from '../../../shared/vpn';
import { loadCache, replaceCacheEntry, updateCacheEntry } from './cacheManager.js';
import type { GameCacheEntry } from './cacheManager.js';

/**
 * Gère la récupération des données des jeux et le téléchargement des images.
 *
 * Toutes les écritures passent par des mises à jour par entrée (fusionnées
 * côté main) : plusieurs fetchs tournent en parallèle pendant un scan, et
 * une réécriture du cache complet par l'un effacerait le travail des autres.
 *
 * Il n'y a volontairement pas de purge : un jeu dont le dossier a disparu
 * (disque débranché, dossier renommé, jeu désinstallé) garde sa fiche, ses
 * images, sa note et son temps de jeu. Il n'est simplement plus affiché, et
 * retrouve tout s'il revient. DLsite pouvant retirer une œuvre, la fiche en
 * cache peut être la seule copie restante de ses métadonnées.
 */

const ipcMessage = (error: unknown) =>
  (error as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '').replace(EMPTY_DIRECT_TAG, '').replace(EMPTY_VPN_TAG, '');

/** DLsite a laissé ce fetch direct sans réponse (œuvre réservée au Japon) : main l'a étiqueté. */
const isEmptyDirect = (error: unknown): boolean => (error as Error)?.message?.includes(EMPTY_DIRECT_TAG) === true;

/** DLsite a laissé sans réponse un fetch passé par le VPN : main l'a étiqueté. */
export const isEmptyVpn = (error: unknown): boolean => (error as Error)?.message?.includes(EMPTY_VPN_TAG) === true;

/**
 * Note sur la fiche que DLsite n'a rien à en dire, même par le VPN : plus aucun fetch
 * automatique ne la concerne (« Actualiser » et « Réessayer » restent possibles).
 * Sans effet si la fiche n'existe pas.
 */
async function flagAbsent(gameId: string, error: unknown): Promise<void> {
  if (isEmptyVpn(error)) await updateCacheEntry(gameId, { absentFromDlsite: true });
}

/**
 * Note sur la fiche qu'elle ne se récupère que par le VPN : main ne la tentera
 * plus jamais en direct (fiche comme images). Sans effet si la fiche n'existe pas.
 */
async function flagVpnOnly(gameId: string, error: unknown): Promise<void> {
  if (isEmptyDirect(error)) await updateCacheEntry(gameId, { vpnOnly: true });
}

/** La fiche sans ce qui décrit une tentative de récupération précédente. */
function withoutFetchState(entry: GameCacheEntry): GameCacheEntry {
  const { fetchFailed: _f, needsFetch: _n, error: _e, lastFetchAttempt: _l, failedThroughVpn: _v, absentFromDlsite: _a, ...rest } = entry;
  return rest as GameCacheEntry;
}

/**
 * Récupère les métadonnées d'un jeu via un fetch Node direct vers DLsite.
 * Renvoie true si la fiche a été récupérée. `onSaved` est appelé une fois la
 * fiche écrite, avant le téléchargement des images (le plus long).
 */
export async function fetchGameMetadata(gameId: string, onSaved?: () => void | Promise<void>): Promise<boolean> {
  try {
    console.log(`Récupération des métadonnées pour ${gameId}...`);
    const data = await window.electronAPI.fetchGameMetadata(gameId) as GameCacheEntry;
    const existingEntry = (await loadCache())[gameId];

    // Ajouter la date d'ajout si elle n'existe pas déjà
    if (!data.addedDate) {
      data.addedDate = existingEntry?.addedDate || new Date().toISOString();
    }

    // Une fiche en échec peut porter des données personnelles (reprise d'un ID de créateur) : gardées.
    await replaceCacheEntry(gameId, existingEntry?.fetchFailed ? { ...withoutFetchState(existingEntry), ...data } : data);
    // Un rappel qui échoue (affichage) ne doit pas faire passer la fiche pour un échec de fetch.
    await Promise.resolve(onSaved?.()).catch(error => console.error(error));

    // Le téléchargement d'images est isolé dans son propre try/catch : s'il
    // échoue (réseau, timeout...), imagesComplete doit rester explicitement
    // `false` plutôt que de ne jamais être écrit — sinon l'entrée échappe au
    // filtre de rattrapage de gameScanner.ts et reste bloquée sans image.
    let imagesComplete = false;
    try {
      imagesComplete = await window.electronAPI.downloadGameImages(gameId, data);
    } catch (imgError) {
      console.error(`Erreur lors du téléchargement des images pour ${gameId}:`, imgError);
    }

    // Fusion côté main : préserve ce qui a pu être modifié pendant le
    // téléchargement (note, tags...).
    await updateCacheEntry(gameId, { imagesComplete });
    return true;
  } catch (error) {
    console.error(`Erreur lors de la récupération des données pour ${gameId}:`, error);
    // En cas d'échec du fetch (réseau, œuvre introuvable...), on marque aussi comme échoué temporairement
    const existingEntry = (await loadCache())[gameId];
    if (existingEntry && !existingEntry.fetchFailed) {
      console.warn(`Fiche existante conservée pour ${gameId} malgré l'erreur.`);
      await flagVpnOnly(gameId, error);
      await flagAbsent(gameId, error);
      return false;
    }
    await replaceCacheEntry(gameId, {
      ...(existingEntry && withoutFetchState(existingEntry)),
      work_name: gameId,
      ...(isEmptyDirect(error) && { vpnOnly: true }),
      // Un échec banal (réseau) d'un « Réessayer » ne fait pas oublier une absence déjà constatée.
      ...((isEmptyVpn(error) || existingEntry?.absentFromDlsite) && { absentFromDlsite: true }),
      error: ipcMessage(error),
      fetchFailed: true,
      lastFetchAttempt: new Date().toISOString()
    } as GameCacheEntry);
    return false;
  }
}

// Reprises simultanées par le VPN.
const VPN_CONCURRENCY = 3;

/** Fiche en échec, ou images incomplètes (sauf une fiche absente de DLsite : plus rien d'automatique). */
const isStuck = (entry: GameCacheEntry | undefined): boolean =>
  Boolean(entry && !entry.absentFromDlsite && (entry.fetchFailed || entry.imagesComplete !== true));

async function retryOneThroughVpn(gameId: string): Promise<void> {
  const entry = (await loadCache())[gameId];
  if (!entry || !isStuck(entry)) return;
  let metadata = entry;
  if (entry.fetchFailed) {
    try {
      const data = await window.electronAPI.fetchGameMetadata(gameId, { viaVpn: true });
      // Fusion : ce que la fiche en échec portait (temps de jeu, note...) reste.
      await updateCacheEntry(gameId, { ...data, fetchFailed: false, error: undefined, imagesComplete: false, addedDate: entry.addedDate || new Date().toISOString() });
      metadata = data as GameCacheEntry;
    } catch (error) {
      await updateCacheEntry(gameId, { failedThroughVpn: true, error: ipcMessage(error), lastFetchAttempt: new Date().toISOString() });
      await flagAbsent(gameId, error);
      return;
    }
  }
  let imagesComplete = false;
  try {
    imagesComplete = await window.electronAPI.downloadGameImages(gameId, metadata, { viaVpn: true });
  } catch (error) {
    console.error(`Images de ${gameId} non téléchargées par le VPN :`, error);
  }
  await updateCacheEntry(gameId, { imagesComplete, failedThroughVpn: !imagesComplete });
}

/**
 * Mode VPN « en cas d'échec » : dès qu'un jeu a échoué en direct sans avoir
 * encore été essayé par le VPN, **tous** les jeux en échec ou aux images
 * incomplètes repartent en une seule fois par le VPN. Ceux qui échouent même
 * ainsi sont notés (`failedThroughVpn`) et ne relancent plus rien à eux seuls.
 */
export async function retryFailedThroughVpn(
  gameIds: string[],
  onChanged?: (gameId: string) => void | Promise<void>,
  /** `onQueued` : nombre de jeux à reprendre, une fois le VPN joint ; `isCancelled` arrête la file. */
  { isCancelled, onQueued }: { isCancelled?: () => boolean; onQueued?: (count: number) => void } = {}
): Promise<void> {
  const cache = await loadCache();
  const stuck = gameIds.filter(gameId => isStuck(cache[gameId]));
  if (!stuck.some(gameId => !cache[gameId].failedThroughVpn)) return;
  if (!(await window.electronAPI.prepareVpnRetry())) return;

  const queue = [...stuck];
  onQueued?.(queue.length);
  const worker = async () => {
    for (let gameId = queue.shift(); gameId !== undefined && !isCancelled?.(); gameId = queue.shift()) {
      await retryOneThroughVpn(gameId);
      await onChanged?.(gameId);
    }
  };
  await Promise.all(Array.from({ length: Math.min(VPN_CONCURRENCY, queue.length) }, worker));
}

/**
 * Fiche DLsite enregistrée sans créateur : toute œuvre en a un, donc la page n'a pas été lue
 * (DLsite l'a refaite le 16/12/2026, ou l'a refusée à notre IP). Une fiche modifiée à la main,
 * en échec, ou qui n'est pas de DLsite (Steam, Custom, ID de cercle) n'est pas concernée.
 */
export function lacksCreator(gameId: string, entry: Partial<GameCacheEntry> | undefined): boolean {
  if (!entry || !isGameId(gameId) || steamAppId(gameId) !== null || isCustomId(gameId)) return false;
  if (entry.fetchFailed || entry.needsFetch || entry.absentFromDlsite || isManuallyEdited(entry as GameCacheEntry)) return false;
  return !entry.circle && !entry.brand && !entry.publisher && !entry.label;
}

// Compléments simultanés pendant un scan (4 requêtes chacun : JP + EN).
const COMPLETE_CONCURRENCY = 2;

/**
 * Complète, par fusion (rien d'existant n'est écrasé : `updateEntryMetadata`), les fiches sans
 * créateur parmi `gameIds`. Un fetch direct resté sans réponse (œuvre réservée au Japon) marque la
 * fiche `vpnOnly` puis repart aussitôt : main l'envoie dès lors par le VPN. Un échec ne casse rien :
 * la fiche reste telle quelle et sera reprise au scan suivant.
 */
export async function completeMissingCreators(gameIds: string[], onChanged?: (gameId: string) => void | Promise<void>): Promise<void> {
  const cache = await loadCache();
  const queue = gameIds.filter(gameId => lacksCreator(gameId, cache[gameId]));
  const worker = async () => {
    for (let gameId = queue.shift(); gameId !== undefined; gameId = queue.shift()) {
      try {
        await updateEntryMetadata(gameId).catch(async error => {
          // Réponse vide par le VPN dès le premier appel (mode `killswitch`) : absente.
          await flagAbsent(gameId!, error);
          if (!isEmptyDirect(error)) throw error;
          await flagVpnOnly(gameId!, error);
          return updateEntryMetadata(gameId!).catch(async second => {
            await flagAbsent(gameId!, second);
            throw second;
          });
        });
      } catch (error) {
        console.warn(`Fiche de ${gameId} non complétée :`, ipcMessage(error));
      }
      await onChanged?.(gameId);
    }
  };
  await Promise.all(Array.from({ length: Math.min(COMPLETE_CONCURRENCY, queue.length) }, worker));
}

/**
 * « Réessayer » sur une fiche en échec : récupération directe, puis, si elle
 * échoue encore, reprise par le VPN (mode « échec »), comme « Actualiser ».
 * Sans elle, une œuvre réservée au Japon restait en échec jusqu'au prochain scan.
 */
export async function retryFetchGameMetadata(gameId: string, onSaved?: () => void | Promise<void>): Promise<boolean> {
  const ok = await fetchGameMetadata(gameId, onSaved);
  // La fiche vient d'être recréée : pas encore notée « échec même par le VPN ».
  await retryFailedThroughVpn([gameId]).catch(error => console.error('Reprise par le VPN impossible :', error));
  return ok;
}

/**
 * Met à jour une fiche existante depuis DLsite (fusion des champs DLsite,
 * images et données personnelles intactes). Lève une erreur si le fetch
 * échoue ; rien n'est alors modifié.
 */
export async function updateEntryMetadata(gameId: string, options?: { viaVpn?: boolean }): Promise<boolean> {
  const { work_image: _cover, sample_images: samples, ...metadata } = await window.electronAPI.fetchGameMetadata(gameId, ...(options ? [options] : []));
  // Images d'exemple jamais obtenues (page DLsite mal lue) : les ajouter ne
  // remplace rien. Une liste vide, elle, peut avoir été vidée à la main.
  const missing = samples?.length && (await loadCache())[gameId]?.sample_images == null ? samples : null;
  const saved = await updateCacheEntry(gameId, {
    ...keepKnownFields(gameId, metadata),
    ...(missing ? { sample_images: missing, imagesComplete: false } : {})
  });
  if (saved && missing) {
    // En échec, `imagesComplete` reste à false : le scan suivant reprendra.
    const imagesComplete = await window.electronAPI
      .downloadGameImages(gameId, (await loadCache())[gameId], options)
      .catch(() => false);
    await updateCacheEntry(gameId, { imagesComplete });
  }
  return saved;
}

// Une œuvre ne perd pas son créateur ni ses genres : à `null`, ils n'ont pas
// été obtenus (page retirée ou réservée aux comptes DLsite).
const LASTING_FIELDS = ['circle', 'brand', 'publisher', 'label', 'maker_id', 'genre', 'file_format', 'file_size', 'description'];

/**
 * Retire de la mise à jour les champs non obtenus (ceux-ci, et les traductions
 * d'une requête anglaise en échec), pour ne pas effacer ce qu'on connaissait.
 * Chez Steam les langues du jeu viennent aussi de cette requête (chez DLsite,
 * de la japonaise).
 */
function keepKnownFields<T extends object>(gameId: string, metadata: T): T {
  const fields = [...LASTING_FIELDS, 'work_name_en', 'circle_en', ...(steamAppId(gameId) !== null ? ['language'] : [])];
  return Object.fromEntries(Object.entries(metadata).filter(([key, value]) => value !== null || !fields.includes(key))) as T;
}

/**
 * Fetch DLsite forcé d'un jeu déjà en cache (bouton de l'édition manuelle) :
 * remplace les métadonnées et les images par celles de DLsite.
 *
 * Contrairement au premier fetch, l'entrée n'est pas remplacée mais
 * fusionnée : note, tags, temps de jeu, exécutable choisi et exclusion de
 * sandbox (absents de la réponse DLsite) sont conservés. Si le fetch échoue
 * (œuvre retirée, réseau), l'erreur remonte et rien n'est modifié — la fiche
 * en cache peut être la seule copie restante.
 *
 * Renvoie false si certaines images n'ont pas pu être téléchargées (elles
 * seront retentées au prochain scan).
 */
export async function refetchGameMetadata(gameId: string): Promise<boolean> {
  let viaVpn = false;
  const data = await window.electronAPI.fetchGameMetadata(gameId).catch(async error => {
    await flagVpnOnly(gameId, error);
    await flagAbsent(gameId, error);
    if (isEmptyVpn(error) || !(await window.electronAPI.prepareVpnRetry())) throw new Error(ipcMessage(error));
    viaVpn = true;
    return window.electronAPI.fetchGameMetadata(gameId, { viaVpn }).catch(async second => {
      await flagAbsent(gameId, second);
      throw second;
    });
  });

  // imagesComplete à false d'abord : si l'app s'arrête pendant le
  // téléchargement, le scan suivant reprendra les images.
  const saved = await updateCacheEntry(gameId, { ...keepKnownFields(gameId, data), fetchFailed: false, error: undefined, imagesComplete: false, manuallyEdited: false, absentFromDlsite: false });
  if (!saved) throw new Error(`Aucune fiche en cache pour ${gameId}.`);

  let imagesComplete = false;
  try {
    imagesComplete = await window.electronAPI.downloadGameImages(gameId, data, { overwrite: true, viaVpn });
  } catch (imgError) {
    console.error(`Erreur lors du téléchargement des images pour ${gameId}:`, imgError);
  }
  // imagesVersion : l'URL atom:// ne change pas, sans elle Chromium
  // réafficherait les anciennes images depuis son cache.
  await updateCacheEntry(gameId, { imagesComplete, imagesVersion: Date.now() });
  return imagesComplete;
}

/**
 * Fiche modifiée à la main : marquée `manuallyEdited` depuis que ce drapeau
 * existe ; avant, le formulaire d'édition enregistrait `author` en simple
 * texte, là où DLsite donne toujours une liste (ou null).
 */
export function isManuallyEdited(entry: GameCacheEntry): boolean {
  return entry.manuallyEdited === true || typeof (entry as Record<string, unknown>).author === 'string';
}

export interface BulkUpdateResult {
  updated: string[];
  failed: { gameId: string; error: string }[];
  /** Fiches modifiées à la main ou en échec de fetch : non touchées. */
  skipped: string[];
  cancelled: boolean;
}


// Fetchs DLsite simultanés pendant une mise à jour groupée (4 requêtes chacun : JP + EN).
const BULK_CONCURRENCY = 2;

/**
 * Met à jour les métadonnées de toutes les fiches depuis DLsite, en
 * japonais (langue de référence) avec les traductions anglaises : rend la
 * base homogène (titres, noms de cercle, genres en japonais), complète le
 * dictionnaire des tags et ajoute les champs apparus depuis leur
 * récupération (`maker_id`, `options`, `work_name_en`...).
 *
 * Par fiche, uniquement si le fetch réussit : fusion des champs DLsite dans
 * l'entrée (note, tags, temps de jeu, collections... conservés), sans
 * toucher aux images (`work_image` / `sample_images` gardent leurs fichiers
 * et leurs éditions manuelles). Un échec laisse la fiche telle quelle (elle
 * peut être la seule copie d'une œuvre retirée). Les fiches modifiées à la
 * main et celles en échec de fetch sont ignorées.
 */
export async function updateAllMetadata(
  options: { onProgress?: (done: number, total: number) => void; isCancelled?: () => boolean } = {}
): Promise<BulkUpdateResult> {
  const cache = await loadCache();
  const result: BulkUpdateResult = { updated: [], failed: [], skipped: [], cancelled: false };

  const ids = Object.keys(cache).filter(gameId => {
    const entry = cache[gameId];
    if (entry.fetchFailed || entry.absentFromDlsite || isManuallyEdited(entry)) {
      result.skipped.push(gameId);
      return false;
    }
    return true;
  });

  let done = 0;
  options.onProgress?.(0, ids.length);
  const queue = [...ids];
  const worker = async () => {
    for (let gameId = queue.shift(); gameId !== undefined; gameId = queue.shift()) {
      if (options.isCancelled?.()) {
        result.cancelled = true;
        return;
      }
      try {
        if (await updateEntryMetadata(gameId)) result.updated.push(gameId);
      } catch (error) {
        await flagVpnOnly(gameId, error);
        await flagAbsent(gameId, error);
        result.failed.push({ gameId, error: ipcMessage(error) });
      }
      options.onProgress?.(++done, ids.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(BULK_CONCURRENCY, ids.length) }, worker));

  // Mode VPN « en cas d'échec » : les échecs repartent ensemble par le VPN.
  // Les reprises s'ajoutent au total : la progression continue d'avancer.
  const cancelled = () => (result.cancelled ||= Boolean(options.isCancelled?.()));
  if (result.failed.length > 0 && !cancelled() && (await window.electronAPI.prepareVpnRetry())) {
    const failures = result.failed;
    result.failed = [];
    let total = ids.length + failures.length;
    options.onProgress?.(done, total);
    for (const failure of failures) {
      // Interrompu : les échecs restants le restent.
      if (cancelled()) {
        result.failed.push(failure);
        continue;
      }
      try {
        if (await updateEntryMetadata(failure.gameId, { viaVpn: true })) result.updated.push(failure.gameId);
      } catch (error) {
        await flagAbsent(failure.gameId, error);
        result.failed.push({ gameId: failure.gameId, error: ipcMessage(error) });
      }
      options.onProgress?.(++done, total);
    }
    if (!cancelled()) {
      await retryFailedThroughVpn(result.skipped, () => options.onProgress?.(++done, total), {
        isCancelled: cancelled,
        onQueued: count => options.onProgress?.(done, (total += count))
      });
    }
  }

  return result;
}

/**
 * Retente le téléchargement des images manquantes
 d'un jeu déjà en cache,
 * sans jamais refaire de fetch réseau des métadonnées ni les modifier.
 */
export async function retryMissingImages(gameId: string): Promise<void> {
  const metadata = (await loadCache())[gameId];
  if (!metadata || metadata.fetchFailed || metadata.imagesComplete) return;

  let imagesComplete = false;
  try {
    imagesComplete = await window.electronAPI.downloadGameImages(gameId, metadata);
  } catch (imgError) {
    console.error(`Erreur lors du nouveau téléchargement des images pour ${gameId}:`, imgError);
  }

  // Sans effet si l'entrée a été supprimée entre-temps (jamais d'entrée
  // partielle recréée à partir du seul statut des images).
  await updateCacheEntry(gameId, { imagesComplete });
}

/**
 * Réinitialise et re-télécharge toutes les images.
 */
export async function resetAndRedownloadImages(): Promise<void> {
  console.log('--- DÉBUT DU RESET DES IMAGES ---');

  await window.electronAPI.resetImageCache();

  const cache = await loadCache();
  for (const [gameId, metadata] of Object.entries(cache)) {
    if (!metadata || metadata.fetchFailed || metadata.absentFromDlsite) continue;
    let imagesComplete = false;
    try {
      imagesComplete = await window.electronAPI.downloadGameImages(gameId, metadata);
      console.log(`Images re-téléchargées pour ${gameId}`);
    } catch (imgError) {
      console.error(`Erreur lors du re-téléchargement des images pour ${gameId}:`, imgError);
    }
    await updateCacheEntry(gameId, { imagesComplete });
  }

  console.log('--- FIN DU RESET DES IMAGES ---');
}
