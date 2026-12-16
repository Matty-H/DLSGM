import fs from 'fs';
import path from 'path';
import type { GameContentKind } from '../shared/game-content';
import { CHEAT_TABLES_DIR, listCheatTables } from './cheat-engine';
import { listCaptures } from './screenshots';

/** Emplacement de sauvegarde détecté (voir `SaveSource` de game-tools). */
export interface SaveProbe {
  path: string;
  exists: boolean;
  registry?: boolean;
  fileFilter?: RegExp;
}

export interface GameContentProbes {
  /** `<travaux>/<ID>` (captures et tables Cheat Engine comprises). */
  workspaceDir: string;
  patchCount: () => number;
  backupCount: () => Promise<number>;
  saveLocations: () => Promise<SaveProbe[]>;
}

/** Au moins un fichier sous `dir` ; avec `filter`, seuls ceux du premier niveau comptent. */
export async function hasFiles(dir: string, filter?: RegExp): Promise<boolean> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  if (entries.some(e => e.isFile() && (!filter || filter.test(e.name)))) return true;
  if (filter) return false;
  for (const entry of entries) {
    if (entry.isDirectory() && (await hasFiles(path.join(dir, entry.name)))) return true;
  }
  return false;
}

async function hasSave(probes: GameContentProbes): Promise<boolean> {
  if ((await probes.backupCount()) > 0) return true;
  for (const location of await probes.saveLocations()) {
    if (!location.exists) continue;
    if (location.registry || (await hasFiles(location.path, location.fileFilter))) return true;
  }
  return false;
}

/** Contenus présents pour un jeu. Une recherche qui échoue ne masque pas les autres. */
export async function detectGameContent(probes: GameContentProbes): Promise<GameContentKind[]> {
  const checks: [GameContentKind, () => Promise<boolean>][] = [
    ['save', () => hasSave(probes)],
    ['captures', async () => listCaptures(path.join(probes.workspaceDir, 'captures')).length > 0],
    ['patches', async () => probes.patchCount() > 0],
    ['cheat', async () => (await listCheatTables(path.join(probes.workspaceDir, CHEAT_TABLES_DIR))).length > 0],
    ['work', () => hasFiles(probes.workspaceDir)]
  ];
  const found: GameContentKind[] = [];
  for (const [kind, check] of checks) {
    try {
      if (await check()) found.push(kind);
    } catch (error) {
      console.error(`Contenu « ${kind} » de ${probes.workspaceDir} illisible :`, error);
    }
  }
  return found;
}
