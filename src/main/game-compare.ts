import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { readPeArch } from './game-tools';
import { parseReleaseName, readInstallInfo } from './release-names';
import type { ExeInfo, ExeVersionInfo, GameComparison, GameSide } from '../shared/ipc-types';

/**
 * Comparaison de deux copies d'un même jeu (celle de la bibliothèque et celle
 * trouvée dans un dossier en vrac) : taille, version, exécutables et leurs
 * métadonnées, fichiers ajoutés, absents ou différents.
 */

const MAX_LISTED = 100;
const MAX_EXES = 12;
const CHUNK = 1 << 20;
const IGNORED_EXE = ['unins', 'unitycrashhandler', 'vcredist', 'vc_redist', 'dxsetup', 'dxwebsetup'];

export type VersionReader = (executables: string[]) => Promise<(ExeVersionInfo | null)[]>;

/**
 * Racine du contenu : les dossiers enveloppes (un seul sous-dossier, aucun
 * fichier) sont passés, pour que `Titre v1.2/Game.exe` se compare à `Game.exe`.
 */
export function contentRoot(dir: string): string {
  let root = dir;
  for (let depth = 0; depth < 3; depth++) {
    const entries = fs.readdirSync(root, { withFileTypes: true }).filter(e => e.name !== '.dlsgm');
    if (entries.length !== 1 || !entries[0].isDirectory() || /\.app$/i.test(entries[0].name)) break;
    root = path.join(root, entries[0].name);
  }
  return root;
}

interface FileStat {
  size: number;
  full: string;
  modified: string;
}

/** Fichiers sous `root`, par chemin relatif en `/` (sans les métadonnées `.dlsgm`). */
async function listFiles(root: string, prefix = '', out = new Map<string, FileStat>()): Promise<Map<string, FileStat>> {
  for (const entry of await fs.promises.readdir(path.join(root, prefix), { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (entry.name !== '.dlsgm') await listFiles(root, relative, out);
    } else if (entry.isFile()) {
      const full = path.join(root, relative);
      const stat = await fs.promises.stat(full);
      out.set(relative, { size: stat.size, full, modified: stat.mtime.toISOString() });
    }
  }
  return out;
}

async function sameContent(a: string, b: string): Promise<boolean> {
  const [left, right] = [await fs.promises.open(a, 'r'), await fs.promises.open(b, 'r')];
  try {
    const bufferA = Buffer.alloc(CHUNK);
    const bufferB = Buffer.alloc(CHUNK);
    for (;;) {
      const readA = (await left.read(bufferA, 0, CHUNK)).bytesRead;
      const readB = (await right.read(bufferB, 0, CHUNK)).bytesRead;
      if (readA !== readB || !bufferA.subarray(0, readA).equals(bufferB.subarray(0, readB))) return false;
      if (readA === 0) return true;
    }
  } finally {
    await left.close();
    await right.close();
  }
}

/** Métadonnées de version des `.exe` (ressource Windows), lues par PowerShell ; rien ailleurs. */
export const readWindowsVersions: VersionReader = executables => {
  if (process.platform !== 'win32' || executables.length === 0) return Promise.resolve(executables.map(() => null));
  // Chemins passés en base64 : aucun nom de fichier n'est interprété par PowerShell.
  const encoded = Buffer.from(JSON.stringify(executables), 'utf8').toString('base64');
  const script = `[Console]::OutputEncoding=[Text.Encoding]::UTF8
$paths = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}')) | ConvertFrom-Json
$out = foreach ($p in $paths) { $v = (Get-Item -LiteralPath $p -Force).VersionInfo; [pscustomobject]@{ product = $v.ProductName; description = $v.FileDescription; company = $v.CompanyName; fileVersion = $v.FileVersion; productVersion = $v.ProductVersion } }
ConvertTo-Json -Compress -InputObject @($out)`;
  return new Promise(resolve => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 20_000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => {
        try {
          if (error) throw error;
          const parsed = JSON.parse(stdout) as ExeVersionInfo[];
          resolve(executables.map((_, i) => parsed[i] ?? null));
        } catch (cause) {
          console.warn('Métadonnées des exécutables illisibles :', cause);
          resolve(executables.map(() => null));
        }
      }
    );
  });
};

async function describeSide(dir: string, name: string, files: Map<string, FileStat>, readVersions: VersionReader): Promise<GameSide> {
  const exes = [...files.entries()]
    .filter(([relative]) => /\.exe$/i.test(relative) && !IGNORED_EXE.some(word => path.posix.basename(relative).toLowerCase().includes(word)))
    .sort(([a], [b]) => a.split('/').length - b.split('/').length || a.localeCompare(b))
    .slice(0, MAX_EXES);
  const versions = await readVersions(exes.map(([, file]) => file.full));
  const info = readInstallInfo(dir);
  return {
    name,
    version: info?.version ?? parseReleaseName(name).version,
    files: files.size,
    bytes: [...files.values()].reduce((sum, file) => sum + file.size, 0),
    exes: exes.map(([relative, file], i): ExeInfo => ({
      path: relative,
      size: file.size,
      modified: file.modified,
      arch: readPeArch(file.full),
      info: versions[i]
    }))
  };
}

export async function compareGameFolders(
  current: { dir: string; name: string },
  candidate: { dir: string; name: string },
  readVersions: VersionReader = readWindowsVersions
): Promise<GameComparison> {
  const [left, right] = [await listFiles(contentRoot(current.dir)), await listFiles(contentRoot(candidate.dir))];
  const onlyCurrent = [...left.keys()].filter(file => !right.has(file)).sort();
  const onlyCandidate = [...right.keys()].filter(file => !left.has(file)).sort();
  const changed: string[] = [];
  for (const [relative, file] of left) {
    const other = right.get(relative);
    if (other && (other.size !== file.size || !(await sameContent(file.full, other.full)))) changed.push(relative);
  }
  changed.sort();
  const list = (all: string[]) => ({ count: all.length, sample: all.slice(0, MAX_LISTED) });
  return {
    current: await describeSide(current.dir, current.name, left, readVersions),
    candidate: await describeSide(candidate.dir, candidate.name, right, readVersions),
    onlyCurrent: list(onlyCurrent),
    onlyCandidate: list(onlyCandidate),
    changed: list(changed)
  };
}
