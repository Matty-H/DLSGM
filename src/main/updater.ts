import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { app, dialog, net, shell, type BrowserWindow, type MessageBoxOptions } from 'electron';
import { autoUpdater } from 'electron-updater';
import log from 'electron-log';
import type { AppUpdateInfo, UpdateCheckResult, UpdateDownloadProgress } from '../shared/ipc-types';
import { tm } from './i18n';
import { showUpdateNotice, UPDATE_WITNESS_ARG } from './update-notice';
import { discardStagedUpdate, macInstallerRunning, macSelfUpdateBundle, scheduleMacInstall, stageMacUpdate, type StagedUpdate } from './mac-update';

/**
 * Mises à jour via GitHub Releases (config `publish` d'electron-builder).
 *
 * - Installeur NSIS (Windows) : une nouvelle version est téléchargée dès
 *   qu'elle est trouvée (barre de progression dans l'interface), puis
 *   l'utilisateur choisit : installer maintenant (l'app se ferme, s'installe
 *   en silence et se relance) ou au redémarrage (installation silencieuse
 *   quand il ferme DLSGM).
 * - macOS : même parcours (téléchargement, puis maintenant / au redémarrage),
 *   mais sans electron-updater : DLSGM n'est pas signé avec un certificat
 *   Apple Developer ID payant, et Squirrel.Mac/ShipIt rejette alors toute
 *   mise à jour (« Code signature ... did not pass validation », observé à
 *   chaque tentative). On ne tente donc jamais `autoUpdater.checkForUpdates()`
 *   sur mac : `mac-update.ts` télécharge le zip de la release et remplace
 *   lui-même le bundle. Si l'app n'est pas remplaçable (lancée depuis le dmg,
 *   dossier en lecture seule), pop-up vers la page de téléchargement.
 * - Version portable et build de dev : pas de mise à jour automatique, on
 *   interroge juste l'API GitHub et on se contente d'un pop-up qui renvoie
 *   vers la page de téléchargement.
 */

export const RELEASES_PAGE = 'https://github.com/Matty-H/DLSGM/releases/latest';
const LATEST_RELEASE_API = 'https://api.github.com/repos/Matty-H/DLSGM/releases/latest';

/** Variable posée par le lanceur de la cible `portable` d'electron-builder. */
export function isPortable(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.PORTABLE_EXECUTABLE_FILE);
}

export function getAppUpdateInfo(skippedVersion: string | null = null): AppUpdateInfo {
  const portable = isPortable();
  return {
    skippedVersion,
    version: app.getVersion(),
    portable,
    // Installeur Windows, ou app macOS remplaçable (voir la note en tête de fichier).
    selfUpdate: windowsSelfUpdate(portable) || macSelfUpdateBundle() !== null,
    packaged: app.isPackaged
  };
}

function windowsSelfUpdate(portable = isPortable()): boolean {
  return app.isPackaged && !portable && process.platform === 'win32';
}

/**
 * Compare deux versions semver (`v` initial toléré). Une pré-version
 * (`1.0.1-test`) passe avant la version finale du même numéro.
 * > 0 si a est plus récente que b.
 */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core, pre = ''] = v.trim().replace(/^v/i, '').split('+')[0].split(/-(.*)/s);
    return { nums: core.split('.').map(n => parseInt(n, 10) || 0), pre };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    const diff = (pa.nums[i] ?? 0) - (pb.nums[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

let configured = false;
let checking = false;

function configure(): void {
  if (configured) return;
  configured = true;
  log.transports.file.level = 'info';
  autoUpdater.logger = log;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
}

async function showBox(getWindow: () => BrowserWindow | null, options: MessageBoxOptions): Promise<number> {
  const window = getWindow();
  const { response } = window && !window.isDestroyed()
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options);
  return response;
}

/** Dernière version publiée, lue sur l'API GitHub (portable, macOS, dev). */
async function latestReleaseVersion(): Promise<string> {
  const response = await net.fetch(LATEST_RELEASE_API, { headers: { Accept: 'application/vnd.github+json' } });
  if (!response.ok) throw new Error(tm('GitHub a répondu {status}.', { status: response.status }));
  const release = await response.json() as { tag_name?: unknown };
  if (typeof release.tag_name !== 'string') throw new Error(tm('Réponse de GitHub inattendue.'));
  return release.tag_name.replace(/^v/i, '');
}

/** Avancement envoyé à la fenêtre principale (barre de l'interface) et à la barre des tâches. */
function reportProgress(getWindow: () => BrowserWindow | null, progress: UpdateDownloadProgress | null): void {
  const window = getWindow();
  if (!window || window.isDestroyed()) return;
  window.setProgressBar(progress ? progress.percent / 100 : -1);
  window.webContents.send('update-download-progress', progress);
}

// --- Installation à la fermeture : reprise si DLSGM est relancé pendant ---------
//
// L'installation silencieuse lancée à la fermeture dure plusieurs secondes,
// sans rien afficher. Relancé entre-temps, DLSGM serait encore l'ancienne
// version et reproposerait la mise à jour : on note la version en attente,
// et un démarrage qui trouve l'installeur encore actif attend sa fin, puis
// redémarre sur la nouvelle version.

const PENDING_FILE = 'pending-update.json';
const INSTALL_WAIT_MS = 5 * 60_000;
const INSTALLER_APPEAR_MS = 30_000;

function pendingFile(): string {
  return path.join(app.getPath('userData'), PENDING_FILE);
}

function writePendingInstall(version: string): void {
  try {
    fs.writeFileSync(pendingFile(), JSON.stringify({ version }));
  } catch (error) {
    log.warn('Mise à jour en attente non notée :', error);
  }
}

function readPendingInstall(): string | null {
  try {
    const { version } = JSON.parse(fs.readFileSync(pendingFile(), 'utf8')) as { version?: unknown };
    return typeof version === 'string' ? version : null;
  } catch {
    return null;
  }
}

function clearPendingInstall(): void {
  fs.rmSync(pendingFile(), { force: true });
}

/** Installeur de mise à jour en cours d'exécution (lancé depuis le cache d'electron-updater). */
function updateInstallerRunning(): Promise<boolean> {
  if (process.platform === 'darwin') return macInstallerRunning();
  if (process.platform !== 'win32') return Promise.resolve(false);
  const script = "@(Get-Process | Where-Object { $_.Path -like '*\\dlsgm-updater\\pending\\*' }).Count";
  return new Promise(resolve => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15_000 }, (error, stdout) =>
      resolve(!error && Number(String(stdout).trim()) > 0)
    );
  });
}

export interface PendingInstallDeps {
  installerRunning?: () => Promise<boolean>;
  sleep?: (ms: number) => Promise<void>;
  /** Fin de l'attente : relance sur la nouvelle version (app.relaunch + exit par défaut). */
  restart?: () => void;
  /** Relance-témoin (argument UPDATE_WITNESS_ARG) : attend d'abord que l'installeur démarre. */
  witness?: boolean;
  /** Ouvre la fenêtre de progression ; renvoie sa fermeture. */
  notice?: (version: string) => () => void;
}

/**
 * Au démarrage, avant d'ouvrir la fenêtre : si une mise à jour s'installe
 * encore (fermeture juste avant), affiche « Installation de la mise à jour… »,
 * attend la fin de l'installeur puis relance DLSGM. Renvoie true dans ce cas
 * (le démarrage normal ne doit pas continuer).
 */
export async function finishPendingInstall(deps: PendingInstallDeps = {}): Promise<boolean> {
  deps = { witness: process.argv.includes(UPDATE_WITNESS_ARG), ...deps };
  const version = readPendingInstall();
  if (!version || compareVersions(version, app.getVersion()) <= 0) {
    if (version) clearPendingInstall(); // déjà installée
    // macOS : une version préparée mais jamais installée (refus, plantage) ne sert plus.
    discardStagedUpdate();
    return false;
  }
  const installerRunning = deps.installerRunning ?? updateInstallerRunning;
  if (deps.witness) {
    // Relance-témoin : l'installeur vient d'être lancé par l'instance qui se ferme, il peut mettre un instant à apparaître.
    const sleepFirst = deps.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
    const closeNotice = (deps.notice ?? showUpdateNotice)(version);
    const appearDeadline = Date.now() + INSTALLER_APPEAR_MS;
    let seen = await installerRunning();
    while (!seen && Date.now() < appearDeadline) {
      await sleepFirst(500);
      seen = await installerRunning();
    }
    closeNotice();
    if (!seen) {
      clearPendingInstall();
      discardStagedUpdate();
      return false;
    }
  } else if (!(await installerRunning())) {
    // Rien en cours (installation pas lancée ou échouée) : la vérification habituelle la reproposera.
    clearPendingInstall();
    discardStagedUpdate();
    return false;
  }
  await waitForInstall(version, installerRunning, deps);
  return true;
}

/** Affiche la fenêtre de progression, attend la fin de l'installeur, puis relance DLSGM. */
async function waitForInstall(version: string, installerRunning: () => Promise<boolean>, deps: PendingInstallDeps): Promise<void> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const closeNotice = (deps.notice ?? showUpdateNotice)(version);
  const deadline = Date.now() + INSTALL_WAIT_MS;
  while (Date.now() < deadline && (await installerRunning())) await sleep(1000);
  closeNotice();
  clearPendingInstall();
  (deps.restart ?? (() => {
    app.relaunch();
    app.exit(0);
  }))();
}

/**
 * Télécharge la mise à jour (barre de progression dans l'interface), puis
 * demande : maintenant, ou au redémarrage (à la fermeture de DLSGM).
 */
async function downloadAndOfferInstall(getWindow: () => BrowserWindow | null, version: string, onSkip: (version: string) => void, macBundle: string | null): Promise<void> {
  const onProgress = (progress: { percent: number }) => reportProgress(getWindow, { version, percent: progress.percent });
  let staged: StagedUpdate | null = null;
  reportProgress(getWindow, { version, percent: 0 });
  if (macBundle) {
    cancelMacInstallOnQuit();
    try {
      staged = await stageMacUpdate(macBundle, version, percent => onProgress({ percent }));
    } catch (error) {
      discardStagedUpdate(macBundle);
      throw error;
    } finally {
      reportProgress(getWindow, null);
    }
  } else {
    // Un refus précédent (« Ne pas installer ») a coupé l'installation à la fermeture.
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('download-progress', onProgress);
    try {
      await autoUpdater.downloadUpdate();
    } finally {
      autoUpdater.removeListener('download-progress', onProgress);
      reportProgress(getWindow, null);
    }
  }
  // Notée dans les deux cas : un DLSGM relancé pendant l'installation attendra sa fin.
  writePendingInstall(version);
  const choice = await showBox(getWindow, {
    type: 'info',
    title: tm('Mise à jour prête'),
    message: tm('La version {version} est téléchargée.', { version }),
    detail: tm("Maintenant : DLSGM se ferme, installe la mise à jour et redémarre. Au redémarrage : elle s'installe quand vous fermez DLSGM."),
    buttons: [tm('Mettre à jour maintenant'), tm('Au redémarrage'), tm('Ne pas installer')],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  });
  if (choice === 2) {
    // Refus : rien ne s'installe à la fermeture, et cette version n'est plus proposée au démarrage.
    if (staged) discardStagedUpdate(staged.bundle);
    else autoUpdater.autoInstallOnAppQuit = false;
    clearPendingInstall();
    onSkip(version);
    return;
  }
  if (staged) {
    // macOS : le script attend la fin de ce processus pour échanger les bundles.
    if (choice === 0) {
      scheduleMacInstall(staged, true);
      app.quit();
    } else {
      installMacOnQuit(staged);
    }
    return;
  }
  // Installation silencieuse (/S) puis relance : sans ces arguments,
  // electron-updater ouvre l'assistant de l'installeur NSIS, comme une
  // première installation. « Au redémarrage » installe aussi en silence, à
  // la fermeture (autoInstallOnAppQuit).
  if (choice === 0) {
    // L'installeur tourne sans rien afficher : une relance « témoin » montre la fenêtre de progression
    // pendant ce temps, puis ouvre la nouvelle version (finishPendingInstall).
    app.relaunch({ args: [...process.argv.slice(1).filter(a => a !== UPDATE_WITNESS_ARG), UPDATE_WITNESS_ARG] });
    autoUpdater.quitAndInstall(true, true);
  }
}

// macOS, « Au redémarrage » : l'échange des bundles est lancé à la fermeture.
let macInstallOnQuit: (() => void) | null = null;

function installMacOnQuit(staged: StagedUpdate): void {
  cancelMacInstallOnQuit();
  macInstallOnQuit = () => {
    macInstallOnQuit = null;
    scheduleMacInstall(staged, false);
  };
  app.once('will-quit', macInstallOnQuit);
}

function cancelMacInstallOnQuit(): void {
  if (macInstallOnQuit) app.removeListener('will-quit', macInstallOnQuit);
  macInstallOnQuit = null;
}

export interface CheckOptions {
  /** Vérification demandée depuis les Paramètres : on signale aussi « à jour » et les erreurs. */
  manual: boolean;
  getWindow: () => BrowserWindow | null;
  /** Version refusée par l'utilisateur : une vérification automatique ne la propose plus. */
  skippedVersion?: string | null;
  /** Mémorise le refus d'une version (Paramètres › Mises à jour permet de l'oublier). */
  onSkip?: (version: string) => void;
}

/** Une vérification automatique ne repropose pas une version déjà refusée ; une vérification manuelle, si. */
export function isSkippedVersion(latest: string, skipped: string | null | undefined, manual: boolean): boolean {
  return !manual && !!skipped && compareVersions(latest, skipped) === 0;
}

export async function checkForUpdates({ manual, getWindow, skippedVersion, onSkip = () => undefined }: CheckOptions): Promise<UpdateCheckResult> {
  if (checking) return { status: 'busy' };
  checking = true;
  const current = app.getVersion();
  const { selfUpdate } = getAppUpdateInfo();
  const macBundle = selfUpdate ? macSelfUpdateBundle() : null;
  try {
    let latest: string;
    if (selfUpdate && !macBundle) {
      configure();
      const result = await autoUpdater.checkForUpdates();
      latest = result?.isUpdateAvailable ? result.updateInfo.version : current;
    } else {
      latest = await latestReleaseVersion();
    }

    if (compareVersions(latest, current) <= 0) {
      if (manual) {
        await showBox(getWindow, {
          type: 'info',
          title: tm('Mises à jour'),
          message: tm('DLSGM est à jour.'),
          detail: tm('Version installée : {version}.', { version: current }),
          buttons: ['OK'],
          noLink: true
        });
      }
      return { status: 'up-to-date', version: current };
    }

    if (isSkippedVersion(latest, skippedVersion, manual)) return { status: 'available', version: latest };

    if (!selfUpdate) {
      const open = await showBox(getWindow, {
        type: 'info',
        title: tm('Mise à jour disponible'),
        message: tm('La version {version} de DLSGM est disponible.', { version: latest }),
        detail: tm('Version utilisée : {version}. Mise à jour automatique indisponible : téléchargez la nouvelle version sur GitHub.', { version: current }),
        buttons: [tm('Ouvrir la page de téléchargement'), tm('Fermer'), tm('Ignorer cette version')],
        defaultId: 0,
        cancelId: 1,
        noLink: true
      });
      if (open === 0) await shell.openExternal(RELEASES_PAGE);
      if (open === 2) onSkip(latest);
      return { status: 'available', version: latest };
    }

    await downloadAndOfferInstall(getWindow, latest, onSkip, macBundle).catch(async (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      log.error('Téléchargement de la mise à jour impossible :', message);
      // Au démarrage, un échec réseau reste dans le journal : rien n'a été demandé.
      if (!manual) return;
      await showBox(getWindow, {
        type: 'error',
        title: tm('Mises à jour'),
        message: tm('Le téléchargement de la mise à jour a échoué.'),
        detail: message,
        buttons: ['OK'],
        noLink: true
      });
    });
    return { status: 'available', version: latest };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error('Vérification des mises à jour impossible :', message);
    if (manual) {
      await showBox(getWindow, {
        type: 'error',
        title: tm('Mises à jour'),
        message: tm('Impossible de vérifier les mises à jour.'),
        detail: message,
        buttons: ['OK'],
        noLink: true
      });
    }
    return { status: 'error', message };
  } finally {
    checking = false;
  }
}
