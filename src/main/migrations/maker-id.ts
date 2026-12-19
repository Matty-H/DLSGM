import fs from 'fs';
import path from 'path';
import { isGameId, isMakerId } from '../../shared/game-source';

/**
 * Jeu enregistré sous l'ID de son cercle, marque ou éditeur (possible jusqu'à
 * la 1.9.0) : ses données suivent vers le vrai ID. Hors de la liste des
 * migrations de démarrage, car le nouvel ID n'est connu que quand
 * l'utilisateur identifie le dossier ; mêmes règles qu'elles (idempotent,
 * jamais d'écrasement, la source reste tant que la copie n'a pas réussi). Les
 * stores sont fournis par l'appelant : jamais deux Datastore sur un fichier.
 */

type Doc = Record<string, unknown>;

export interface RecordStore {
  get(key: string): Promise<unknown>;
  insert(key: string, value: unknown): Promise<boolean>;
  update(key: string, patch: (current: Doc) => Doc): Promise<boolean>;
  delete(key: string): Promise<boolean>;
}

export interface MakerIdDeps {
  cache: RecordStore;
  macros: RecordStore;
  /** Adoptions pas encore terminées (ancien ID → nouvel ID), rejouées au démarrage. */
  pending: RecordStore & { set(key: string, value: unknown): Promise<void>; getAll(): Promise<Record<string, unknown>> };
  imgCacheDir: string;
  saveBackupsDir: string;
  workspaceDir: string;
}

// Champs de la fiche elle-même ou de sa récupération : jamais repris dans une fiche existante.
const NOT_CARRIED = new Set([
  'work_name', 'work_image', 'sample_images', 'imagesComplete', 'imagesVersion', 'manuallyEdited',
  'fetchFailed', 'error', 'lastFetchAttempt', 'failedThroughVpn', 'vpnOnly', 'absentFromDlsite', 'needsFetch', 'adoptedFrom',
  'playSessions', 'totalPlayTime', 'lastPlayed', 'collections'
]);

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const empty = (value: unknown): boolean => value === undefined || value === null || value === '';

/** Données personnelles de `old` ajoutées à la fiche `current`, sans rien y écraser. */
function mergePersonal(current: Doc, old: Doc, oldId: string): Doc {
  const adopted = list(current.adoptedFrom);
  if (adopted.includes(oldId)) return current;
  const merged: Doc = { ...current, adoptedFrom: [...adopted, oldId] };
  for (const [key, value] of Object.entries(old)) {
    if (!NOT_CARRIED.has(key) && empty(merged[key]) && !empty(value)) merged[key] = value;
  }
  const collections = [...new Set([...list(current.collections), ...list(old.collections)])];
  if (collections.length > 0) merged.collections = collections;
  const sessions = [...list(current.playSessions), ...list(old.playSessions)] as { start?: string }[];
  if (sessions.length > 0) merged.playSessions = sessions.sort((a, b) => String(a.start).localeCompare(String(b.start)));
  const total = (Number(current.totalPlayTime) || 0) + (Number(old.totalPlayTime) || 0);
  if (total > 0) merged.totalPlayTime = total;
  const lastPlayed = [current.lastPlayed, old.lastPlayed].filter((v): v is string => typeof v === 'string').sort().pop();
  if (lastPlayed) merged.lastPlayed = lastPlayed;
  return merged;
}

async function moveCacheEntry(cache: RecordStore, oldId: string, newId: string): Promise<void> {
  const old = (await cache.get(oldId)) as Doc | undefined;
  if (!old) return;
  // Fiche en échec (le cas normal d'un ID de créateur) : reprise, puis récupérée par le scan suivant.
  const copy: Doc = old.fetchFailed
    ? { ...old, work_name: newId, needsFetch: true, error: undefined, failedThroughVpn: false, vpnOnly: undefined, absentFromDlsite: undefined }
    : { ...old, vpnOnly: undefined, absentFromDlsite: undefined };
  if (!(await cache.insert(newId, { ...copy, adoptedFrom: [oldId] }))) {
    if (!(await cache.update(newId, current => mergePersonal(current, old, oldId)))) return;
  }
  await cache.delete(oldId);
}

/**
 * Déplace le contenu de `from` dans `to` sans rien écraser. `deep` : les
 * sous-dossiers déjà présents sont fusionnés ; sinon chaque entrée est un bloc
 * (une copie de sauvegarde ne se mélange pas avec une autre).
 */
async function moveInto(from: string, to: string, deep: boolean): Promise<void> {
  if (!fs.existsSync(from)) return;
  if (!fs.existsSync(to)) {
    await fs.promises.mkdir(path.dirname(to), { recursive: true });
    await fs.promises.rename(from, to);
    return;
  }
  for (const entry of await fs.promises.readdir(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (!fs.existsSync(target)) await fs.promises.rename(source, target);
    else if (deep && entry.isDirectory() && fs.statSync(target).isDirectory()) await moveInto(source, target, deep);
  }
  if ((await fs.promises.readdir(from)).length === 0) await fs.promises.rmdir(from);
}

async function transfer(oldId: string, newId: string, deps: MakerIdDeps): Promise<void> {
  const errors: unknown[] = [];
  const step = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      errors.push(error);
    }
  };
  const folders = (parent: string) => [path.join(parent, oldId), path.join(parent, newId)] as const;

  await step(async () => {
    // Images : seulement si le nouvel ID n'en a aucune (leur ordre suit sa fiche).
    const [from, to] = folders(deps.imgCacheDir);
    if (!fs.existsSync(to)) await moveInto(from, to, false);
  });
  await step(() => moveInto(...folders(deps.saveBackupsDir), false));
  await step(() => moveInto(...folders(deps.workspaceDir), true));
  await step(async () => {
    const macros = await deps.macros.get(oldId);
    // Des macros déjà là pour le nouvel ID : les anciennes restent sous l'ancien.
    if (macros !== undefined && (await deps.macros.insert(newId, macros))) await deps.macros.delete(oldId);
  });
  await step(() => moveCacheEntry(deps.cache, oldId, newId));
  if (errors.length > 0) throw errors[0];
}

/**
 * Après le renommage du dossier `oldId` en `newId`. Sans effet si l'ancien nom
 * n'est pas un ID de créateur. Un échec (fichier ouvert...) est noté et rejoué
 * au démarrage suivant ; il n'annule pas le renommage.
 */
export async function adoptMakerData(oldId: string, newId: string, deps: MakerIdDeps): Promise<void> {
  if (!isMakerId(oldId) || !isGameId(newId)) return;
  try {
    await deps.pending.set(oldId, newId);
    await transfer(oldId, newId, deps);
    await deps.pending.delete(oldId);
  } catch (error) {
    console.error(`Données de ${oldId} pas entièrement reprises sous ${newId} :`, error);
  }
}

/** Au démarrage : termine les adoptions interrompues. */
export async function replayMakerAdoptions(deps: MakerIdDeps): Promise<void> {
  for (const [oldId, newId] of Object.entries(await deps.pending.getAll())) {
    if (typeof newId === 'string') await adoptMakerData(oldId, newId, deps);
  }
}
