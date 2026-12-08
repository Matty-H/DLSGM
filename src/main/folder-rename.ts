import fs from 'fs';
import path from 'path';
import { parseReleaseName, readInstallInfo, writeInstallInfo } from './release-names';
import type { FolderRenameResult, MisnamedFolder } from '../shared/ipc-types';
import { tm } from './i18n';
import { steamGameIdFromAppIdFile } from '../shared/game-source';

/**
 * Assistant de renommage : les dossiers du dossier de jeux dont le nom
 * contient un ID DLsite sans être exactement cet ID (`[RJ01234567] Titre
 * v1.2`, `RJ01234567_fixed`, `rj01234567`), ou qui contiennent un jeu Steam
 * (`steam_appid.txt` → `ST<numéro>`), sont invisibles pour DLSGM. On
 * les propose au renommage ; rien n'est renommé sans confirmation, et jamais
 * par-dessus un dossier existant. L'ancien nom (avec version et DLC) est
 * gardé dans `.dlsgm/install.json`.
 */

const GAME_ID_REGEX = /^[A-Z]{2}\d{6,9}$/;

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
  const existing = new Set([...entries.filter(e => e.isDirectory() && GAME_ID_REGEX.test(e.name)).map(e => e.name), ...otherIds]);
  const candidates: MisnamedFolder[] = [];
  for (const entry of entries) {
    // Dossiers techniques de DLSGM (.dlsgm-import, .dlsgm-incoming) et cachés : jamais proposés.
    if (!entry.isDirectory() || entry.name.startsWith('.') || GAME_ID_REGEX.test(entry.name)) continue;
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
    const source = path.join(destinationFolder, folder);
    const target = path.join(destinationFolder, candidate.gameId);
    try {
      if (folder.toUpperCase() === candidate.gameId) {
        const temporary = `${target}.dlsgm-rename`;
        fs.renameSync(source, temporary);
        fs.renameSync(temporary, target);
      } else {
        if (fs.existsSync(target)) throw new Error(tm('{id} existe déjà.', { id: candidate.gameId }));
        fs.renameSync(source, target);
      }
      done.add(candidate.gameId);
      results.push({ folder, gameId: candidate.gameId });
    } catch (error) {
      results.push({ folder, error: error instanceof Error ? error.message : String(error) });
      continue;
    }
    // Une origine déjà connue (import d'archive) n'est pas remplacée par l'ancien nom du dossier.
    if (!readInstallInfo(target)) {
      try {
        writeInstallInfo(target, { source: folder, version: candidate.version, dlc: candidate.dlc, date: new Date().toISOString() });
      } catch (error) {
        console.error(`Origine de ${candidate.gameId} non enregistrée :`, error);
      }
    }
  }
  return results;
}
