import fs from 'fs';
import path from 'path';
import type { ArchiveImportResult, TrashArchivesResult } from '../shared/ipc-types';
import { tm } from './i18n';

/**
 * Décisions de mise à la corbeille (dossier d'un jeu, archives importées),
 * hors d'ipc-handlers.ts pour être testées : la corbeille elle-même
 * (`shell.trashItem`) est fournie par l'appelant. Jamais de suppression
 * définitive ici.
 */

/** Met un fichier ou un dossier à la corbeille (`shell.trashItem`). */
export type TrashItem = (target: string) => Promise<void>;

const GAME_ID_REGEX = /^[A-Z]{2}\d{6,9}$/;

export interface TrashGameFolderDeps {
  isRunning: (gameId: string) => boolean;
  /** Dossier du jeu d'après son ID (parmi les dossiers de bibliothèque), ou null. */
  locate: (gameId: string) => string | null | Promise<string | null>;
  trash: TrashItem;
}

/**
 * Bouton « Supprimer » de la page du jeu : le dossier part à la corbeille.
 * Refusé pendant que le jeu tourne ; le chemin vient de l'ID validé (`locate`),
 * jamais du renderer. `false` : aucun dossier pour cet ID.
 */
export async function trashGameFolder(gameId: unknown, deps: TrashGameFolderDeps): Promise<boolean> {
  if (typeof gameId !== 'string' || !GAME_ID_REGEX.test(gameId)) {
    throw new Error(tm('ID de jeu invalide : {id}', { id: String(gameId) }));
  }
  if (deps.isRunning(gameId)) throw new Error(tm("Le jeu est en cours d'exécution : ferme-le d'abord."));
  const gamePath = await deps.locate(gameId);
  if (!gamePath) return false;
  await deps.trash(gamePath);
  return true;
}

/** Met des fichiers à la corbeille ; un fichier absent est ignoré, un échec est noté dans `result` sans arrêter les autres. */
export async function trashFiles(files: string[], result: TrashArchivesResult, trash: TrashItem): Promise<void> {
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    try {
      await trash(file);
      result.trashed++;
    } catch (error) {
      result.errors.push(`${path.basename(file)} : ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

export interface FinishImportDeps {
  /** Option `autoTrashImportedArchives`. */
  autoTrash: boolean;
  trash: TrashItem;
  /** Garde les volumes d'un import pour une mise à la corbeille demandée plus tard ; rend son `importId`. */
  remember: (volumes: string[]) => string;
}

/**
 * Suite d'un import **réussi** (appelé seulement là) : avec l'option, les
 * volumes de l'archive partent à la corbeille et le résultat porte
 * `archiveTrashed` ; sinon — ou si la corbeille échoue pour l'un d'eux — un
 * `importId`, par lequel le renderer pourra la proposer sans jamais fournir
 * de chemin.
 */
export async function finishImportedArchive(result: ArchiveImportResult, volumes: string[], deps: FinishImportDeps): Promise<ArchiveImportResult> {
  if (deps.autoTrash) {
    const trashed: TrashArchivesResult = { trashed: 0, errors: [] };
    await trashFiles(volumes, trashed, deps.trash);
    if (trashed.errors.length === 0) return { ...result, archiveTrashed: true };
    console.error(`Archive de ${result.gameId} non mise à la corbeille :`, trashed.errors.join(' ; '));
  }
  return { ...result, importId: deps.remember(volumes) };
}
