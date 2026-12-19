import fs from 'fs';
import path from 'path';
import { ArchivePasswordError, archiveVolumes, firstVolume, importArchive, isArchiveName, removeStaleImports } from './archive-import';
import { folderExeNames } from './exe-names';
import { findSteamGameId, hasExecutable, isGameContainer } from './folder-rename';
import { contentRoot } from './game-compare';
import { locateGame } from './library-folders';
import { isInside } from './paths';
import { gameIdFromName, parseReleaseName, readInstallInfo, searchNameFromArchive, writeInstallInfo } from './release-names';
import { isGameId } from '../shared/game-source';
import type { LooseImportResult, LooseItem } from '../shared/ipc-types';
import { tm } from './i18n';

/**
 * Dossier « en vrac » d'un dossier de bibliothèque : plusieurs jeux mal
 * rangés, en dossiers et en archives mélangés. Chaque élément est identifié
 * puis rangé un par un ; rien n'est jamais supprimé autrement que vers la
 * corbeille.
 */

/** Profondeur maximale d'un dossier de rangement sous un dossier de bibliothèque. */
const MAX_DEPTH = 4;

/**
 * Le dossier à ranger : un dossier de bibliothèque entier, un de ses
 * sous-dossiers directs, ou plus bas un dossier de rangement. Jamais un jeu ni
 * l'intérieur d'un jeu : aucun maillon nommé d'après un ID ou technique, et,
 * sous le premier niveau, aucun exécutable à la racine d'un maillon.
 */
export function resolveLooseFolder(roots: string[], folderPath: unknown): { dir: string; root: string } {
  const dir = typeof folderPath === 'string' && folderPath ? path.resolve(folderPath) : '';
  const library = roots.find(candidate => dir && path.relative(candidate, dir) === '');
  if (library) {
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) return { dir, root: library };
  } else {
    for (const root of dir ? roots : []) {
      const relative = path.relative(root, dir);
      const parts = relative.split(path.sep);
      if (!relative || path.isAbsolute(relative) || parts.length > MAX_DEPTH) continue;
      if (parts.some(part => part.startsWith('.') || isGameId(part))) continue;
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) continue;
      if (parts.length > 1 && parts.some((_, i) => hasExecutable(path.join(root, ...parts.slice(0, i + 1))))) continue;
      return { dir, root };
    }
  }
  throw new Error(tm('Dossier introuvable ou déjà renommé.'));
}

/**
 * Dossier à ranger choisi par l'utilisateur hors de ses bibliothèques
 * (téléchargements, disque externe) : un vrai dossier qui n'est ni un jeu
 * (nommé d'après un ID, ou avec un exécutable à sa racine) ni technique.
 * Ses jeux iront dans la bibliothèque de destination qu'il choisira.
 */
export function checkExternalFolder(roots: string[], folderPath: unknown): string {
  const dir = typeof folderPath === 'string' && folderPath ? path.resolve(folderPath) : '';
  const name = path.basename(dir);
  const usable = dir !== '' && fs.existsSync(dir) && fs.statSync(dir).isDirectory() && name !== '' && !name.startsWith('.') && !isGameId(name);
  if (!usable || hasExecutable(dir) || roots.some(root => path.relative(root, dir) === '')) {
    throw new Error(tm('Ce dossier ne peut pas être rangé : un jeu, un dossier technique ou une bibliothèque.'));
  }
  return dir;
}

/**
 * Ce qui reste à ranger dans un dossier de bibliothèque, pour le proposer :
 * 0 s'il n'y a ni archive jamais importée ni plusieurs jeux sans ID.
 */
export function sortableCount(root: string, excluded: string[], importedSources: Set<string>): number {
  const items = listLooseItems(root, excluded).filter(item => !(item.kind === 'archive' && importedSources.has(item.name)));
  const archives = items.some(item => item.kind === 'archive');
  return archives || items.filter(item => !item.gameId).length >= 2 ? items.length : 0;
}

/**
 * Sous-dossiers et archives du dossier (une seule entrée par archive en
 * plusieurs parties). `excluded` : jamais listés, donc jamais déplacés ni
 * supprimés par le rangement (jeux installés, dossier de travail).
 */
export function listLooseItems(dir: string, excluded: string[] = []): LooseItem[] {
  const skipped = (full: string) => excluded.some(other => path.relative(other, full) === '');
  const items: LooseItem[] = [];
  const archives = new Set<string>();
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (skipped(full)) continue;
    if (entry.isDirectory()) {
      const gameId = gameIdFromName(entry.name) ?? findSteamGameId(full);
      const container = !gameId && isGameContainer(full);
      items.push({
        name: entry.name,
        kind: 'folder',
        gameId,
        searchName: searchNameFromArchive(entry.name) || entry.name,
        // Les exécutables d'un dossier de rangement sont ceux de plusieurs jeux.
        altNames: gameId || container ? [] : folderExeNames(full),
        ...(container && { sortPath: full })
      });
    } else if (entry.isFile() && isArchiveName(entry.name)) {
      let first = entry.name;
      try {
        first = path.basename(firstVolume(full));
      } catch {
        // première partie absente : montrée telle quelle, l'import dira ce qui manque
      }
      // Archive ignorée : ses autres parties ne doivent pas la faire reparaître.
      if (archives.has(first) || skipped(path.join(dir, first))) continue;
      archives.add(first);
      items.push({ name: first, kind: 'archive', gameId: gameIdFromName(first), searchName: searchNameFromArchive(first) || first });
    }
  }
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

/** Élément demandé par le renderer : seulement un de ceux que la liste propose. */
export function looseItem(dir: string, name: unknown, excluded: string[] = []): LooseItem & { path: string } {
  const item = listLooseItems(dir, excluded).find(candidate => candidate.name === name);
  if (!item) throw new Error(tm('Élément introuvable : la liste a changé.'));
  return { ...item, path: path.join(dir, item.name) };
}

/** Fichiers et dossiers qu'un élément représente (toutes les parties d'une archive). */
export function looseItemPaths(item: LooseItem & { path: string }): string[] {
  return item.kind === 'archive' ? archiveVolumes(item.path) : [item.path];
}

/** Range un dossier identifié sous son ID dans `root` (même disque : simple renommage). */
export function importLooseFolder(source: string, root: string, gameId: string): string {
  const target = path.join(root, gameId);
  if (!isGameId(gameId) || fs.existsSync(target)) throw new Error(tm('{id} existe déjà.', { id: gameId }));
  const originalName = path.basename(source);
  fs.renameSync(source, target);
  rememberOrigin(target, originalName);
  return target;
}

function rememberOrigin(target: string, originalName: string): void {
  if (readInstallInfo(target)) return;
  const { version, dlc } = parseReleaseName(originalName);
  try {
    writeInstallInfo(target, { source: originalName, version, dlc, date: new Date().toISOString() });
  } catch (error) {
    console.error(`Origine de ${path.basename(target)} non enregistrée :`, error);
  }
}

/** Emplacement de sauvegarde détecté dans la copie en place. */
export interface OldSave {
  path: string;
  fileFilter?: RegExp;
}

export interface LooseImportDeps {
  /** Mots de passe mémorisés, essayés après celui saisi. */
  passwords: () => Promise<string[]>;
  trash: (target: string) => Promise<void>;
  onProgress?: (fraction: number) => void;
}

/**
 * Une archive rangée quitte le dossier (corbeille, toutes ses parties), quel
 * que soit le réglage d'import : le rangement doit vider le dossier.
 */
export async function trashSortedArchive(item: LooseItem & { path: string }, trash: LooseImportDeps['trash']): Promise<boolean> {
  try {
    for (const file of looseItemPaths(item)) await trash(file);
    return true;
  } catch (error) {
    console.error('Archive importée non mise à la corbeille :', error);
    return false;
  }
}

/**
 * Un dossier venu d'un autre disque ne se renomme pas : copié sous un nom
 * provisoire dans la bibliothèque, renommé, puis l'original part à la corbeille
 * (une copie ratée est effacée, l'original reste intact).
 */
async function moveFolderAcrossDisks(source: string, root: string, gameId: string, trash: LooseImportDeps['trash']): Promise<void> {
  const target = path.join(root, gameId);
  if (!isGameId(gameId) || fs.existsSync(target)) throw new Error(tm('{id} existe déjà.', { id: gameId }));
  const temporary = path.join(root, `.dlsgm-copy-${Date.now()}`);
  try {
    await fs.promises.cp(source, temporary, { recursive: true });
    await fs.promises.rename(temporary, target);
  } catch (error) {
    await fs.promises.rm(temporary, { recursive: true, force: true });
    throw error;
  }
  rememberOrigin(target, path.basename(source));
  try {
    await trash(source);
  } catch (error) {
    throw new Error(tm("{id} est copié dans la bibliothèque, mais le dossier d'origine n'a pas pu aller à la corbeille : {error}", { id: gameId, error: error instanceof Error ? error.message : String(error) }));
  }
}

/**
 * Range un élément sous son ID : un dossier est renommé dans `root` (copié si
 * c'est un autre disque), une archive extraite dans `root` puis mise à la
 * corbeille. `extract` : extraite
 * dans le dossier rangé pour être comparée à la copie installée, l'archive
 * restant jusqu'au remplacement. Si ce dossier est une racine de bibliothèque,
 * `<racine>/<ID>` serait un jeu (affiché et lancé à la place de celui d'un
 * autre dossier) : la copie s'appelle alors « <ID>_copie ».
 */
export async function importLooseItem(
  context: { roots: string[]; root: string; dir: string },
  item: LooseItem & { path: string },
  gameId: string,
  { extract = false, password }: { extract?: boolean; password?: string },
  deps: LooseImportDeps
): Promise<LooseImportResult> {
  const { roots, root, dir } = context;
  const installed = locateGame(roots, gameId);
  if (!extract && installed) return { error: tm("{id} est déjà dans la bibliothèque : rien n'a été importé.", { id: gameId }) };
  if (item.kind === 'folder') {
    try {
      importLooseFolder(item.path, root, gameId);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
      await moveFolderAcrossDisks(item.path, root, gameId, deps.trash);
    }
    return {};
  }
  const beside = extract && installed !== null && path.relative(root, dir) === '';
  const copyName = beside ? `${gameId}_copie` : gameId;
  if (extract && fs.existsSync(path.join(dir, copyName))) return { error: tm('Un dossier {id} existe déjà ici : compare celui-là.', { id: copyName }) };
  // L'import nomme toujours le dossier d'après l'ID : extrait à part, puis renommé.
  const destination = beside ? path.join(dir, `.dlsgm-copy-${Date.now()}`) : extract ? dir : root;
  if (beside) await fs.promises.mkdir(destination);
  else await removeStaleImports(destination);
  try {
    await importArchive(item.path, destination, {
      gameId,
      password,
      passwords: await deps.passwords(),
      isInLibrary: extract ? undefined : id => locateGame(roots, id) !== null,
      onProgress: deps.onProgress
    });
    if (beside) await fs.promises.rename(path.join(destination, gameId), path.join(dir, copyName));
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error), needsPassword: error instanceof ArchivePasswordError };
  } finally {
    if (beside) await fs.promises.rm(destination, { recursive: true, force: true });
  }
  if (extract) return { folder: copyName };
  return { archiveTrashed: await trashSortedArchive(item, deps.trash) };
}

/**
 * Recopie dans la nouvelle version les sauvegardes rangées dans le dossier du
 * jeu remplacé (celles du profil Windows ne bougent pas). Le chemin est pris
 * par rapport à la racine d'installation de chaque copie (dossier de
 * l'exécutable), qui peut différer. Renvoie le nombre de fichiers copiés.
 */
export async function copySaves(
  old: { dir: string; installRoot: string; saves: OldSave[] },
  next: { dir: string; installRoot: string }
): Promise<number> {
  let copied = 0;
  const copyTree = async (source: string, target: string, filter?: RegExp) => {
    for (const entry of await fs.promises.readdir(source, { withFileTypes: true })) {
      if (entry.isDirectory() && !filter) await copyTree(path.join(source, entry.name), path.join(target, entry.name));
      else if (entry.isFile() && (!filter || filter.test(entry.name))) {
        await fs.promises.mkdir(target, { recursive: true });
        await fs.promises.copyFile(path.join(source, entry.name), path.join(target, entry.name));
        copied++;
      }
    }
  };
  for (const save of old.saves) {
    if (!isInside(old.dir, save.path) || !fs.existsSync(save.path)) continue;
    const target = isInside(old.installRoot, save.path)
      ? path.join(next.installRoot, path.relative(old.installRoot, save.path))
      : path.join(contentRoot(next.dir), path.relative(contentRoot(old.dir), save.path));
    if (!isInside(next.dir, target)) continue;
    await copyTree(save.path, target, save.fileFilter);
  }
  return copied;
}

export interface ReplaceDeps {
  /** Zippe l'ancienne version ; lève si le zip n'est pas complet. Absent : pas de copie demandée. */
  zipOld?: (oldDir: string) => Promise<void>;
  /** Racine d'installation et saves détectées de la copie en place. */
  current: () => Promise<{ installRoot: string; saves: OldSave[] }>;
  /** Racine d'installation de la nouvelle copie. */
  installRootOf: (dir: string) => string;
  trash: (target: string) => Promise<void>;
}

/**
 * Remplace la copie en place (`oldDir`) par le dossier `source`. Dans l'ordre :
 * zip de l'ancienne (si demandé), saves recopiées dans la nouvelle, ancienne
 * mise de côté (`<ID>_ancien`), nouvelle renommée, puis ancienne à la
 * corbeille. Tout échec remet l'ancienne à sa place. La nouvelle prend sa
 * place si elle est sur le même disque, sinon elle reste dans la bibliothèque
 * du dossier en vrac (`root`), où elle est parfois déjà sous son ID.
 */
export async function replaceGame(oldDir: string, source: string, root: string, gameId: string, deps: ReplaceDeps): Promise<{ saves: number; target: string }> {
  const sameDisk = path.parse(path.resolve(oldDir)).root.toLowerCase() === path.parse(path.resolve(source)).root.toLowerCase();
  const target = sameDisk ? oldDir : path.join(root, gameId);
  const moves = path.relative(source, target) !== '';
  if (moves && target !== oldDir && fs.existsSync(target)) throw new Error(tm('{id} existe déjà.', { id: gameId }));
  const current = await deps.current();
  await deps.zipOld?.(oldDir);
  const copied = await copySaves({ dir: oldDir, ...current }, { dir: source, installRoot: deps.installRootOf(source) });
  const originalName = path.basename(source);
  let aside = `${oldDir}_ancien`;
  for (let n = 2; fs.existsSync(aside); n++) aside = `${oldDir}_ancien${n}`;
  fs.renameSync(oldDir, aside);
  try {
    if (moves) fs.renameSync(source, target);
    try {
      await deps.trash(aside);
    } catch (error) {
      if (moves) fs.renameSync(target, source);
      throw error;
    }
  } catch (error) {
    fs.renameSync(aside, oldDir);
    throw error;
  }
  rememberOrigin(target, originalName);
  return { saves: copied, target };
}
