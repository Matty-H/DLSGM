import fs from 'fs';
import path from 'path';
import { isArchiveName } from './archive-import';
import { folderExeNames } from './exe-names';
import { parseReleaseName, readInstallInfo, searchNameFromArchive, writeInstallInfo } from './release-names';
import type { FolderRenameResult, MisnamedFolder, UnidentifiedFolder } from '../shared/ipc-types';
import { tm } from './i18n';
import { isGameId, isMakerId, steamGameIdFromAppIdFile } from '../shared/game-source';

/**
 * Assistant de renommage : les dossiers du dossier de jeux dont le nom
 * contient un ID DLsite sans être exactement cet ID (`[RJ01234567] Titre
 * v1.2`, `RJ01234567_fixed`, `rj01234567`), ou qui contiennent un jeu Steam
 * (`steam_appid.txt` → `ST<numéro>`), sont invisibles pour DLSGM. On
 * les propose au renommage ; rien n'est renommé sans confirmation, et jamais
 * par-dessus un dossier existant. L'ancien nom (avec version et DLC) est
 * gardé dans `.dlsgm/install.json`.
 */

const STEAM_APPID_FILE = 'steam_appid.txt';
const STEAM_SEARCH_DEPTH = 3;
const STEAM_SEARCH_MAX_ENTRIES = 3000;

function readSteamAppIdFile(file: string): string | null {
  try {
    if (fs.statSync(file).size > 64) return null;
    return steamGameIdFromAppIdFile(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * ID `ST<numéro>` d'un jeu Steam acheté ailleurs, d'après son
 * `steam_appid.txt` : à la racine du dossier, ou plus bas (`export/`,
 * `<Projet>/Binaries/Win64/`) seulement si la racine contient un exécutable —
 * sans quoi un dossier fourre-tout prendrait l'ID d'un des jeux qu'il range.
 * Plusieurs numéros différents : aucun.
 */
export function findSteamGameId(dir: string): string | null {
  const atRoot = readSteamAppIdFile(path.join(dir, STEAM_APPID_FILE));
  if (atRoot) return atRoot;
  let rootEntries: fs.Dirent[];
  try {
    rootEntries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  if (!rootEntries.some(e => (e.isFile() && /\.exe$/i.test(e.name)) || (e.isDirectory() && /\.app$/i.test(e.name)))) return null;

  const found = new Set<string>();
  let seen = rootEntries.length;
  let level = rootEntries.filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => path.join(dir, e.name));
  for (let depth = 1; depth <= STEAM_SEARCH_DEPTH && level.length > 0 && seen < STEAM_SEARCH_MAX_ENTRIES; depth++) {
    const next: string[] = [];
    for (const folder of level) {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(folder, { withFileTypes: true });
      } catch {
        continue;
      }
      seen += entries.length;
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (!entry.name.startsWith('.')) next.push(path.join(folder, entry.name));
        } else if (entry.name.toLowerCase() === STEAM_APPID_FILE) {
          const id = readSteamAppIdFile(path.join(folder, entry.name));
          if (id) found.add(id);
        }
      }
      if (seen >= STEAM_SEARCH_MAX_ENTRIES) break;
    }
    level = next;
  }
  return found.size === 1 ? [...found][0] : null;
}

/** `otherIds` : jeux des autres dossiers de bibliothèque (un renommage vers l'un d'eux ferait un doublon). */
export function findMisnamedFolders(destinationFolder: string, otherIds: Iterable<string> = []): MisnamedFolder[] {
  const entries = fs.readdirSync(destinationFolder, { withFileTypes: true });
  const existing = new Set([...entries.filter(e => e.isDirectory() && isGameId(e.name)).map(e => e.name), ...otherIds]);
  const candidates: MisnamedFolder[] = [];
  for (const entry of entries) {
    // Dossiers techniques de DLSGM (.dlsgm-import, .dlsgm-incoming) et cachés : jamais proposés.
    if (!entry.isDirectory() || entry.name.startsWith('.') || isGameId(entry.name)) continue;
    const { gameId, version, dlc } = parseReleaseName(entry.name);
    if (gameId) {
      candidates.push({ folder: entry.name, root: destinationFolder, gameId, version, dlc });
      continue;
    }
    // Pas d'ID dans le nom : jeu Steam acheté ailleurs, reconnu à son steam_appid.txt.
    const steamId = findSteamGameId(path.join(destinationFolder, entry.name));
    if (steamId) candidates.push({ folder: entry.name, root: destinationFolder, gameId: steamId, version, dlc, source: 'steam' });
  }
  const counts = new Map<string, number>();
  for (const c of candidates) counts.set(c.gameId, (counts.get(c.gameId) ?? 0) + 1);
  for (const c of candidates) {
    if (existing.has(c.gameId)) c.conflict = 'exists';
    else if (counts.get(c.gameId)! > 1) c.conflict = 'duplicate';
  }
  return candidates.sort((a, b) => a.gameId.localeCompare(b.gameId));
}

/** Renomme un dossier vérifié en son ID, et garde son ancien nom. */
function moveToId(root: string, { folder, gameId, version, dlc }: Pick<MisnamedFolder, 'folder' | 'gameId' | 'version' | 'dlc'>): FolderRenameResult {
  const source = path.join(root, folder);
  const target = path.join(root, gameId);
  try {
    if (folder.toUpperCase() === gameId) {
      const temporary = `${target}.dlsgm-rename`;
      fs.renameSync(source, temporary);
      fs.renameSync(temporary, target);
    } else {
      if (fs.existsSync(target)) throw new Error(tm('{id} existe déjà.', { id: gameId }));
      fs.renameSync(source, target);
    }
  } catch (error) {
    return { folder, error: error instanceof Error ? error.message : String(error) };
  }
  // Une origine déjà connue (import d'archive) n'est pas remplacée par l'ancien nom du dossier.
  if (!readInstallInfo(target)) {
    try {
      writeInstallInfo(target, { source: folder, version, dlc, date: new Date().toISOString() });
    } catch (error) {
      console.error(`Origine de ${gameId} non enregistrée :`, error);
    }
  }
  return { folder, gameId };
}

/** Un exécutable à la racine ou juste en dessous : sans quoi ce n'est sans doute pas un jeu. */
function looksLikeGame(dir: string, depth = 2): boolean {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  if (entries.some(e => (e.isFile() && /\.exe$/i.test(e.name)) || (e.isDirectory() && /\.app$/i.test(e.name)))) return true;
  return depth > 1 && entries.some(e => e.isDirectory() && !e.name.startsWith('.') && looksLikeGame(path.join(dir, e.name), depth - 1));
}

/** Un exécutable directement dans le dossier : c'est un jeu, pas un dossier de rangement. */
export function hasExecutable(dir: string): boolean {
  return looksLikeGame(dir, 1);
}

/**
 * Dossier de rangement à l'intérieur d'un autre : des archives ou des jeux
 * dedans, aucun exécutable à sa racine.
 */
export function isGameContainer(dir: string): boolean {
  return !hasExecutable(dir) && holdsSeveralGames(dir);
}

/** Rien que des archives de jeux à la racine, ou des jeux rangés un niveau plus bas : un dossier en vrac. */
function holdsSeveralGames(dir: string): boolean {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  if (entries.some(e => e.isFile() && isArchiveName(e.name))) return true;
  // Un sous-dossier nommé d'après un ID est un jeu, même sans exécutable (jeu HTML).
  return entries.filter(e => e.isDirectory() && !e.name.startsWith('.') && (isGameId(e.name) || looksLikeGame(path.join(dir, e.name)))).length >= 2;
}

/**
 * Dossiers de jeux que rien n'identifie : ni ID dans le nom, ni
 * `steam_appid.txt`. L'utilisateur dit de quel jeu il s'agit (`identifyFolder`).
 * Un dossier nommé d'après un ID de créateur (`RG…`) en fait toujours partie,
 * même sans exécutable (jeu HTML) : sinon il n'apparaîtrait nulle part. Le nom
 * à chercher est alors celui qu'il portait avant (`install.json`).
 */
export function findUnidentifiedFolders(root: string): UnidentifiedFolder[] {
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.name.startsWith('.') && !isGameId(e.name) && !parseReleaseName(e.name).gameId)
    .filter(e => {
      const dir = path.join(root, e.name);
      return (isMakerId(e.name) || looksLikeGame(dir) || holdsSeveralGames(dir)) && !findSteamGameId(dir);
    })
    .map(e => {
      const name = (isMakerId(e.name) && readInstallInfo(path.join(root, e.name))?.source) || e.name;
      const dir = path.join(root, e.name);
      // Dossier en vrac : ses exécutables sont ceux de plusieurs jeux.
      const altNames = isGameContainer(dir) ? [] : folderExeNames(dir);
      return { folder: e.name, root, searchName: searchNameFromArchive(name) || name, ...(altNames.length > 0 && { altNames }) };
    })
    .sort((a, b) => a.folder.localeCompare(b.folder));
}

/**
 * Renomme un dossier non identifié en l'ID choisi (`ST…`, `RJ…`), jamais
 * par-dessus un jeu existant. Le nom est revérifié ici : la liste du renderer
 * peut être périmée.
 */
export function identifyFolder(root: string, folder: string, gameId: string, otherIds: Iterable<string> = []): FolderRenameResult {
  if (!isGameId(gameId) ||!findUnidentifiedFolders(root).some(f => f.folder === folder)) {
    return { folder, error: tm('Dossier introuvable ou déjà renommé.') };
  }
  if (fs.existsSync(path.join(root, gameId)) || [...otherIds].includes(gameId)) {
    return { folder, error: tm("Un dossier {id} existe déjà (ou plusieurs dossiers portent cet ID) : rien n'a été renommé.", { id: gameId }) };
  }
  const { version, dlc } = parseReleaseName(folder);
  return moveToId(root, { folder, gameId, version, dlc });
}

/**
 * Renomme les dossiers demandés (noms tels que proposés par
 * `findMisnamedFolders`, revérifiés ici : la liste du renderer peut être
 * périmée). Un dossier ne différant de son ID que par la casse passe par un
 * nom temporaire (Windows ne distingue pas `rj…` de `RJ…`).
 */
export function renameMisnamedFolders(destinationFolder: string, folders: string[], otherIds: Iterable<string> = []): FolderRenameResult[] {
  const candidates = new Map(findMisnamedFolders(destinationFolder, otherIds).map(c => [c.folder, c]));
  const results: FolderRenameResult[] = [];
  const done = new Set<string>();
  for (const folder of folders) {
    const candidate = candidates.get(folder);
    if (!candidate) {
      results.push({ folder, error: tm('Dossier introuvable ou déjà renommé.') });
      continue;
    }
    if (candidate.conflict || done.has(candidate.gameId)) {
      results.push({ folder, error: tm("Un dossier {id} existe déjà (ou plusieurs dossiers portent cet ID) : rien n'a été renommé.", { id: candidate.gameId }) });
      continue;
    }
    const result = moveToId(destinationFolder, candidate);
    if (result.gameId) done.add(result.gameId);
    results.push(result);
  }
  return results;
}
