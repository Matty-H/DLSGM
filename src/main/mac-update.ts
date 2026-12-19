import { execFile, spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

// Chemins macOS : toujours POSIX, quelle que soit la plateforme qui exécute (tests sous Windows en CI).
const posix = path.posix;
import { app } from 'electron';
import log from 'electron-log';
import { appFetch } from './dlsite-net';
import { tm } from './i18n';

/**
 * Mise à jour automatique sur macOS, sans Squirrel.Mac.
 *
 * DLSGM n'est pas signé avec un Developer ID Apple : ShipIt (le moteur
 * d'electron-updater sur mac) rejette toute mise à jour. On fait donc le
 * travail nous-mêmes : zip de la release (`latest-mac.yml` donne son sha512),
 * décompressé avec `ditto` dans un dossier caché à côté de l'app, puis un
 * petit script remplace le bundle une fois DLSGM fermé et le relance.
 *
 * Mesuré sur macOS 26 (arm64) : un fichier téléchargé par l'app ne reçoit
 * pas l'attribut `com.apple.quarantine` (seulement `com.apple.provenance`),
 * l'app extraite non plus, et Gatekeeper ne l'évalue donc pas : elle se lance
 * sans alerte malgré sa signature ad hoc (`spctl` la dit « rejected »).
 */

const RELEASE_DOWNLOAD = 'https://github.com/Matty-H/DLSGM/releases/download';
/** Dossier de travail, frère du bundle : même volume, donc `mv` = renommage atomique. */
export const STAGING_NAME = '.DLSGM-update';
const SCRIPT_NAME = 'install.sh';

export interface MacUpdateFile {
  url: string;
  sha512: string;
  size: number;
}

/**
 * Liste `files` d'un `latest-mac.yml` d'electron-builder. Lecture ligne à
 * ligne : le format est fixe et une dépendance YAML pour trois champs serait
 * de trop.
 */
export function parseMacUpdateInfo(text: string): MacUpdateFile[] {
  const files: Partial<MacUpdateFile>[] = [];
  let inFiles = false;
  for (const raw of text.split(/\r?\n/)) {
    if (/^\S/.test(raw)) inFiles = raw.startsWith('files:');
    if (!inFiles) continue;
    const match = /^\s*(-\s+)?(url|sha512|size):\s*['"]?(.*?)['"]?\s*$/.exec(raw);
    if (!match) continue;
    if (match[1]) files.push({});
    const current = files.at(-1);
    if (!current) continue;
    const [, , key, value] = match;
    if (key === 'size') current.size = Number(value);
    else current[key as 'url' | 'sha512'] = value;
  }
  return files.filter((f): f is MacUpdateFile => !!f.url && !!f.sha512 && Number.isFinite(f.size));
}

/** Le zip de cette architecture (`…-macOS-arm64-maj-auto.zip`). */
export function pickMacZip(files: MacUpdateFile[], arch: string): MacUpdateFile | null {
  return files.find(f => f.url.endsWith('.zip') && f.url.includes(`-${arch}-`)) ?? null;
}

/** Bundle `.app` qui contient l'exécutable (…/DLSGM.app/Contents/MacOS/DLSGM). */
export function bundlePath(exePath: string): string | null {
  const bundle = posix.resolve(exePath, '..', '..', '..');
  return bundle.endsWith('.app') ? bundle : null;
}

/**
 * Bundle remplaçable par DLSGM lui-même, sinon null (pop-up vers la page des
 * releases) : lancé depuis le dmg (volume en lecture seule), depuis une copie
 * « translocalisée » par Gatekeeper (app en quarantaine lancée hors de son
 * dossier), ou dossier sans droit d'écriture.
 */
export function replaceableBundle(exePath: string, access: (p: string, mode: number) => void = fs.accessSync): string | null {
  const bundle = bundlePath(exePath);
  if (!bundle || bundle.includes('/AppTranslocation/')) return null;
  try {
    // Le dossier parent pour renommer, le bundle lui-même pour changer son `..`.
    access(posix.dirname(bundle), fs.constants.W_OK);
    access(bundle, fs.constants.W_OK);
    return bundle;
  } catch {
    return null;
  }
}

export function macSelfUpdateBundle(): string | null {
  if (process.platform !== 'darwin' || !app.isPackaged) return null;
  return replaceableBundle(app.getPath('exe'));
}

const stagingDir = (bundle: string) => path.join(path.dirname(bundle), STAGING_NAME);

/** Supprime une mise à jour préparée et non installée (refus, plantage, échec). */
export function discardStagedUpdate(bundle: string | null = macSelfUpdateBundle()): void {
  if (!bundle) return;
  try {
    fs.rmSync(stagingDir(bundle), { recursive: true, force: true });
  } catch (error) {
    log.warn('Mise à jour préparée non supprimée :', error);
  }
}

function run(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 5 * 60_000 }, (error, stdout, stderr) =>
      error ? reject(new Error(String(stderr || error.message).trim())) : resolve(String(stdout).trim())
    );
  });
}

/** Téléchargement en flux vers `dest`, sha512 calculé au passage (base64, comme latest-mac.yml). */
async function download(url: string, dest: string, expectedSize: number, onProgress: (percent: number) => void): Promise<string> {
  const response = await appFetch(url);
  if (!response.ok || !response.body) throw new Error(tm('GitHub a répondu {status}.', { status: response.status }));
  const hash = crypto.createHash('sha512');
  const out = fs.createWriteStream(dest);
  let received = 0;
  let lastPercent = -1;
  try {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
      received += value.length;
      if (!out.write(value)) await new Promise<void>(resolve => out.once('drain', () => resolve()));
      const percent = expectedSize > 0 ? Math.min(100, Math.floor((received / expectedSize) * 100)) : 0;
      if (percent !== lastPercent) onProgress((lastPercent = percent));
    }
  } finally {
    await new Promise<void>((resolve, reject) => out.end((error?: Error | null) => (error ? reject(error) : resolve())));
  }
  return hash.digest('base64');
}

export interface StagedUpdate {
  bundle: string;
  version: string;
}

/**
 * Télécharge et prépare la version `version` à côté du bundle : zip vérifié
 * (sha512 de latest-mac.yml), décompressé, version de l'Info.plist contrôlée.
 * Rien n'est remplacé ici.
 */
export async function stageMacUpdate(bundle: string, version: string, onProgress: (percent: number) => void): Promise<StagedUpdate> {
  const base = `${RELEASE_DOWNLOAD}/v${version}`;
  const info = await appFetch(`${base}/latest-mac.yml`);
  if (!info.ok) throw new Error(tm('GitHub a répondu {status}.', { status: info.status }));
  const file = pickMacZip(parseMacUpdateInfo(await info.text()), process.arch);
  if (!file) throw new Error(tm('Aucun fichier de mise à jour pour ce Mac ({arch}) dans cette version.', { arch: process.arch }));

  const staging = stagingDir(bundle);
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  const zip = path.join(staging, 'update.zip');
  const sha512 = await download(`${base}/${encodeURIComponent(path.basename(file.url))}`, zip, file.size, onProgress);
  if (sha512 !== file.sha512) throw new Error(tm('Le fichier téléchargé est corrompu (empreinte différente de celle publiée).'));

  const extracted = path.join(staging, 'new');
  await run('/usr/bin/ditto', ['-x', '-k', zip, extracted]);
  fs.rmSync(zip, { force: true });
  const apps = fs.readdirSync(extracted).filter(name => name.endsWith('.app'));
  if (apps.length !== 1) throw new Error(tm('Archive de mise à jour inattendue.'));
  const plist = path.join(extracted, apps[0], 'Contents', 'Info.plist');
  const found = await run('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', plist]);
  if (found !== version) throw new Error(tm('Archive de mise à jour inattendue.'));
  if (apps[0] !== 'DLSGM.app') fs.renameSync(path.join(extracted, apps[0]), path.join(extracted, 'DLSGM.app'));
  return { bundle, version };
}

/**
 * Script lancé détaché : attend la fin du processus DLSGM, met l'ancien
 * bundle de côté, installe le nouveau à sa place (l'ancien est remis si ça
 * échoue), supprime le dossier de travail, puis relance si demandé.
 */
export const INSTALL_SCRIPT = `#!/bin/sh
# DLSGM : installe une mise à jour une fois l'application fermée.
pid="$1"; app="$2"; staging="$3"; relaunch="$4"
i=0
while kill -0 "$pid" 2>/dev/null; do
  i=$((i + 1))
  if [ "$i" -gt 600 ]; then echo "DLSGM toujours ouvert, abandon"; exit 1; fi
  sleep 0.2
done
new="$staging/new/DLSGM.app"
old="$staging/old.app"
if [ ! -d "$new" ]; then echo "nouvelle version absente"; exit 1; fi
rm -rf "$old"
if ! mv "$app" "$old"; then echo "ancienne version non déplaçable"; exit 1; fi
if mv "$new" "$app"; then
  rm -rf "$staging"
  echo "installé"
else
  mv "$old" "$app"
  echo "échec, ancienne version remise"
fi
if [ "$relaunch" = 1 ]; then open "$app"; fi
`;

/** Lance le script d'installation (il attend que ce processus se termine). */
export function scheduleMacInstall(staged: StagedUpdate, relaunch: boolean): void {
  const staging = stagingDir(staged.bundle);
  const script = path.join(staging, SCRIPT_NAME);
  fs.writeFileSync(script, INSTALL_SCRIPT, { mode: 0o755 });
  let output: number | 'ignore' = 'ignore';
  try {
    const logs = app.getPath('logs');
    fs.mkdirSync(logs, { recursive: true });
    output = fs.openSync(path.join(logs, 'update-install.log'), 'a');
  } catch {
    // journal facultatif
  }
  const child = spawn('/bin/sh', [script, String(process.pid), staged.bundle, staging, relaunch ? '1' : '0'], {
    detached: true,
    stdio: ['ignore', output, output]
  });
  child.unref();
  if (typeof output === 'number') fs.closeSync(output);
}

/** Script d'installation encore actif (DLSGM relancé pendant l'échange). */
export function macInstallerRunning(): Promise<boolean> {
  return new Promise(resolve => {
    execFile('/usr/bin/pgrep', ['-f', `${STAGING_NAME}/${SCRIPT_NAME}`], { timeout: 10_000 }, (error, stdout) =>
      resolve(!error && String(stdout).trim().length > 0)
    );
  });
}
