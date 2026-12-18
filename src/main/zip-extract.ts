import path from 'path';
import fs from 'fs';
import { Transform } from 'stream';
import { pipeline } from 'stream/promises';
import yauzl from 'yauzl';
import { tm } from './i18n';

/**
 * Extraction de .zip (yauzl), partagée par l'import d'archives et les patchs
 * (game-tools.ts). Chaque entrée devient un fichier ordinaire sous la
 * destination : chemin validé (pas de `..`, de chemin absolu ni de nom
 * réservé), jamais de lien symbolique — une entrée « lien » est écrite comme
 * un fichier contenant sa cible, elle ne peut donc pas rediriger une
 * écriture hors de la destination (faille d'extract-zip ≤ 2.0.1, remplacé).
 */

const FORBIDDEN_CHARS = /[<>:"|?*\u0000-\u001f]/;
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

const utf8 = new TextDecoder('utf-8', { fatal: true });
const shiftJis = new TextDecoder('shift_jis', { fatal: true });

export type ZipNameEncoding = 'ascii' | 'utf8' | 'shift-jis' | 'latin1';

/**
 * Nom d'une entrée de zip et encodage retenu : UTF-8 si l'archive le déclare
 * (bit 11), ou si les octets sont de l'UTF-8 valide ; sinon Shift-JIS (outils
 * japonais, page de code 932) ; sinon latin1 plutôt qu'un échec.
 */
export function decodeZipNameDetailed(raw: Buffer, utf8Flag: boolean): { name: string; encoding: ZipNameEncoding } {
  if (raw.every(b => b < 0x80)) return { name: raw.toString('utf8'), encoding: 'ascii' };
  if (utf8Flag) return { name: raw.toString('utf8'), encoding: 'utf8' };
  try {
    return { name: utf8.decode(raw), encoding: 'utf8' };
  } catch {
    // encodage suivant
  }
  try {
    return { name: shiftJis.decode(raw), encoding: 'shift-jis' };
  } catch {
    return { name: raw.toString('latin1'), encoding: 'latin1' };
  }
}

export function decodeZipName(raw: Buffer, utf8Flag: boolean): string {
  return decodeZipNameDetailed(raw, utf8Flag).name;
}

/**
 * Nom dont le décodage est douteux : latin1 (ni UTF-8 ni Shift-JIS valides),
 * ou Shift-JIS qui donne des katakana demi-chasse / un caractère de
 * remplacement — signe d'un zip d'une autre page de code (occidentale,
 * chinoise) lu à tort comme japonais. Un jeu qui cherche ses fichiers par leur
 * nom ne les retrouverait pas.
 */
export function isSuspiciousZipName(name: string, encoding: ZipNameEncoding): boolean {
  if (encoding === 'latin1') return true;
  return encoding === 'shift-jis' && /[\uFF61-\uFF9F\uFFFD]/.test(name);
}

/** Bilan des noms d'un zip extrait : de quoi avertir quand le décodage est incertain. */
export interface ZipNameReport {
  total: number;
  shiftJis: number;
  suspicious: number;
  /** Premier nom douteux, pour le message. */
  example?: string;
}

/** Chemin d'une entrée d'archive → segments sûrs (rien hors de la destination), ou null. */
export function safeEntrySegments(name: string): string[] | null {
  const segments = name.replace(/\\/g, '/').split('/').filter(s => s !== '' && s !== '.');
  if (segments.length === 0 || /^[A-Za-z]:/.test(name) || name.startsWith('/') || name.startsWith('\\')) return null;
  for (const segment of segments) {
    if (segment === '..' || FORBIDDEN_CHARS.test(segment) || WINDOWS_RESERVED_NAME.test(segment)) return null;
  }
  return segments;
}

function openZip(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, decodeStrings: false, autoClose: true }, (error, zip) => {
      if (error || !zip) reject(error ?? new Error(tm('Archive illisible.')));
      else resolve(zip);
    });
  });
}

/** Zip chiffré : yauzl ne sait pas le lire (l'import passe alors par 7-Zip). */
export class EncryptedZipError extends Error {}

/**
 * Extrait `archive` dans `destination`. Un fichier déjà présent fait
 * échouer, sauf avec `overwrite` (deux archives superposées dans un même
 * dossier temporaire, ex. BepInEx puis XUnity). `onProgress` reçoit la part
 * de l'archive déjà extraite (0 à 1, en octets compressés).
 */
export async function extractZip(
  archive: string,
  destination: string,
  { overwrite = false, onProgress }: { overwrite?: boolean; onProgress?: (fraction: number) => void } = {}
): Promise<ZipNameReport> {
  const names: ZipNameReport = { total: 0, shiftJis: 0, suspicious: 0 };
  const zip = await openZip(archive);
  const totalBytes = onProgress ? fs.statSync(archive).size : 0;
  let doneBytes = 0;
  const report = (bytes: number) => {
    if (totalBytes > 0) onProgress?.(Math.min(1, bytes / totalBytes));
  };
  await new Promise<void>((resolve, reject) => {
    const fail = (error: unknown) => {
      zip.close();
      reject(error);
    };
    zip.on('error', fail);
    zip.on('end', resolve);
    zip.on('entry', (entry: yauzl.Entry) => {
      (async () => {
        const rawName = entry.fileName as unknown as Buffer;
        const { name, encoding } = decodeZipNameDetailed(rawName, (entry.generalPurposeBitFlag & 0x800) !== 0);
        names.total++;
        if (encoding === 'shift-jis') names.shiftJis++;
        if (isSuspiciousZipName(name, encoding)) {
          names.suspicious++;
          names.example ??= name;
        }
        if ((entry.generalPurposeBitFlag & 0x1) !== 0) throw new EncryptedZipError();
        const segments = safeEntrySegments(name);
        if (!segments) throw new Error(tm("Chemin refusé dans l'archive : {path}", { path: name }));
        const target = path.join(destination, ...segments);
        if (/\/$/.test(name) || /\\$/.test(name)) {
          await fs.promises.mkdir(target, { recursive: true });
        } else {
          await fs.promises.mkdir(path.dirname(target), { recursive: true });
          const stream = await new Promise<NodeJS.ReadableStream>((res, rej) =>
            zip.openReadStream(entry, (error, s) => (error || !s ? rej(error ?? new Error(tm('Entrée illisible.'))) : res(s)))
          );
          const output = fs.createWriteStream(target, { flags: overwrite ? 'w' : 'wx' });
          if (onProgress && entry.uncompressedSize > 0) {
            // Avancement à l'intérieur d'un gros fichier, au prorata de sa taille compressée.
            let written = 0;
            const counter = new Transform({
              transform(chunk: Buffer, _encoding, callback) {
                written += chunk.length;
                report(doneBytes + entry.compressedSize * Math.min(1, written / entry.uncompressedSize));
                callback(null, chunk);
              }
            });
            await pipeline(stream, counter, output);
          } else {
            await pipeline(stream, output);
          }
          doneBytes += entry.compressedSize;
          report(doneBytes);
        }
        zip.readEntry();
      })().catch(fail);
    });
    zip.readEntry();
  });
  return names;
}
