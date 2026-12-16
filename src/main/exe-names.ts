import fs from 'fs';
import path from 'path';
import yauzl from 'yauzl';
import { searchNameFromArchive } from './release-names';
import { decodeZipName } from './zip-extract';

/**
 * Noms d'exécutables comme termes de recherche d'un jeu, en plus du nom du
 * dossier ou de l'archive : beaucoup de jeux le donnent à leur `.exe`. Les
 * lanceurs de moteur et les outils (`Game.exe`, `nw.exe`, désinstalleurs…) ne
 * désignent aucun jeu.
 */

const MAX_NAMES = 2;
/** Racine et deux niveaux dessous (dossier enveloppe). */
const DEPTH = 3;
const MAX_ZIP_ENTRIES = 20_000;

const GENERIC = /^(game|ゲーム|起動|ゲーム起動|start|launch(er)?|play|main|app|player|setup|install(er)?|unins\d*|uninstall.*|update(r)?|config(uration)?|settings|editor|nw(jc)?|chromedriver|payload|notification_helper|rpg_rt|crashpad_handler|unitycrashhandler(32|64)?|vc_?redist.*|dxsetup|dxwebsetup|oalinst|pythonw?|zsync(make)?|krkr|tvpwin32|siglusengine|reallive|bgi|cs2|advhd)$/i;

/** Termes tirés de chemins d'exécutables, les moins profonds d'abord. */
export function exeSearchNames(files: string[]): string[] {
  const names: string[] = [];
  const depth = (file: string) => file.split(/[\\/]/).length;
  for (const file of [...files].sort((a, b) => depth(a) - depth(b) || a.localeCompare(b))) {
    const match = /([^\\/]+)\.exe$/i.exec(file);
    // Variante 32 bits d'un même lanceur (Ren'Py) : un seul nom.
    const base = match?.[1].replace(/[-_ ]?(32|64|x86|x64)$/i, '');
    if (!base || GENERIC.test(base)) continue;
    const name = searchNameFromArchive(base);
    if (name.length >= 2 && !names.includes(name)) names.push(name);
  }
  return names.slice(0, MAX_NAMES);
}

export function folderExeNames(dir: string): string[] {
  const files: string[] = [];
  const walk = (relative: string, level: number) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(dir, relative), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const child = path.join(relative, entry.name);
      if (entry.isFile() && /\.exe$/i.test(entry.name)) files.push(child);
      else if (entry.isDirectory() && level < DEPTH && !entry.name.startsWith('.')) walk(child, level + 1);
    }
  };
  walk('', 1);
  return exeSearchNames(files);
}

/** Sans rien extraire : seule la table des matières du zip est lue. Illisible : aucun nom. */
export function zipExeNames(file: string): Promise<string[]> {
  return new Promise(resolve => {
    const files: string[] = [];
    const done = () => resolve(exeSearchNames(files));
    yauzl.open(file, { lazyEntries: true, decodeStrings: false, autoClose: true }, (error, zip) => {
      if (error || !zip) return resolve([]);
      let seen = 0;
      zip.on('error', done);
      zip.on('end', done);
      zip.on('entry', (entry: yauzl.Entry) => {
        const name = decodeZipName(entry.fileName as unknown as Buffer, (entry.generalPurposeBitFlag & 0x800) !== 0);
        if (/\.exe$/i.test(name) && name.split('/').length <= DEPTH) files.push(name);
        if (++seen < MAX_ZIP_ENTRIES) return zip.readEntry();
        zip.close();
        done();
      });
      zip.readEntry();
    });
  });
}
