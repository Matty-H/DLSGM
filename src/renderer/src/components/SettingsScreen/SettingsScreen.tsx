import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Power, Bug, Camera, ChevronDown, Clapperboard, Flag, PackageOpen, Save, ScanText, ShieldCheck, Download, ExternalLink, Eye, FolderOpen, Gamepad2, Globe, HardDrive, Keyboard, Layers, Languages, Library, MousePointerClick, PanelsTopLeft, RefreshCw, ScanEye, type LucideIcon } from 'lucide-react';
import { resetAndRedownloadImages, updateAllMetadata, type BulkUpdateResult } from '../../lib/dataFetcher.js';
import { ipcErrorMessage } from '../../lib/gameTools.js';
import GenreTranslationsEditor from '../GenreTranslationsEditor/GenreTranslationsEditor';
import IpChecker from '../IpChecker/IpChecker';
import ArchivePasswords from '../ArchivePasswords/ArchivePasswords';
import SuperPanicSettings from '../SuperPanicSettings/SuperPanicSettings';
import AppLockSettings from '../AppLockSettings/AppLockSettings';
import LibraryMove from '../LibraryMove/LibraryMove';
import LibraryHealth from '../LibraryHealth/LibraryHealth';
import { resolveVpnMode, type VpnMode } from '../../../../shared/vpn';
import { addExtraFolder } from '../../lib/libraryFolders.js';
import { setChatApi } from '../../lib/lanChat.js';
import { DEFAULT_SUPER_PANIC_SETTINGS } from '../../lib/superPanic.js';
import type { GenreNames, GenreTranslations } from '../../lib/genreNames.js';
import { getSandboxieStatus, type SandboxieStatus } from '../../lib/gameTools.js';
import type { AppSettings } from '../../hooks/useSettings';
import type { GameCollection, HomeShelfPrefs } from '../../lib/collections.js';
import type { GameListItem } from '../../lib/filterManager.js';
import { buildProxyUrl, parseProxyForm, proxyFormError, EMPTY_PROXY_FORM, type ProxyForm as ProxyFormValue } from '../../lib/proxyForm.js';
import CollectionsSettings from '../CollectionsSettings/CollectionsSettings';
import VpnService from '../VpnService/VpnService';
import AutoClickerSettings from '../AutoClickerSettings/AutoClickerSettings';
import PixelTriggerSettings from '../PixelTriggerSettings/PixelTriggerSettings';
import MacroSettings from '../MacroSettings/MacroSettings';
import OcrSettings from '../OcrSettings/OcrSettings';
import type { AppUpdateInfo, BrowserExtensionStatus, OcrTranslateSettings, PickedLooseFolder, ScreenshotSettings } from '../../../../shared/ipc-types';
import { HOTKEY_OPTIONS } from '../../lib/autoClicker.js';
import type { MacroRecorderSettings } from '../../lib/macros.js';
import type { PixelTriggerSettings as TriggerSettings } from '../../lib/pixelTrigger.js';
import type { AutoClickerSettings as ClickerSettings } from '../../lib/autoClicker.js';
import Select from '../Select/Select';
import ThemePicker from '../ThemePicker/ThemePicker';
import { DEFAULT_THEME } from '../../../../shared/themes';
import { msg, t, tr, uiLanguages, uiLocale } from '../../lib/i18n.js';


export interface SettingsScreenProps {
  settings: AppSettings;
  onSave: (settings: AppSettings) => void;
  /** Genres bruts (non canonicalisés) présents dans la bibliothèque, pour les sélecteurs de liaison. */
  allGenres: string[];
  genreTranslations: GenreTranslations;
  onSetGenreTranslation: (japanese: string, english: string | null) => Promise<void>;
  /** Après une mise à jour groupée des fiches : relire le cache. */
  onMetadataUpdated: () => void;
  /** Bibliothèque déplacée (main a changé `destinationFolder`) : à rescanner. */
  onLibraryMoved: () => void;
  /** Jeux présents (choix des jeux d'une collection, valeurs proposées pour ses règles). */
  games: GameListItem[];
  genreNames: GenreNames;
  onUpdateGame: (gameId: string, patch: Record<string, unknown>) => void;
  getWorkImageSrc: (gameId: string) => string;
  /** Ouverture sur une section (et une collection dépliée) — lien depuis l'accueil. */
  initialSection?: SettingsSection;
  initialCollectionId?: string | null;
  /** Bilan de santé : ouvrir la page d'un jeu, choisir son exécutable, relire après une correction. */
  onOpenGame: (gameId: string) => void;
  onChooseExecutable: (gameId: string) => Promise<void>;
  onLibraryChanged: () => void;
  /** Ouvre le rangement d'un dossier (fenêtre de rangement, au-dessus des réglages). */
  onSortFolder: (folder: { path: string; name: string }) => void;
}

/** Version installée et vérification manuelle ; les pop-ups (mise à jour disponible, à jour, erreur) viennent de main. */
function UpdateCheck() {
  const [info, setInfo] = useState<AppUpdateInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.electronAPI.getAppUpdateInfo().then(setInfo).catch(() => setInfo(null));
  }, []);

  const refresh = () => window.electronAPI.getAppUpdateInfo().then(setInfo).catch(() => setInfo(null));

  const check = async () => {
    setChecking(true);
    setError(null);
    try {
      const result = await window.electronAPI.checkForUpdates();
      if (result.status === 'error') setError(result.message);
    } catch (err) {
      setError(ipcErrorMessage(err));
    } finally {
      setChecking(false);
      void refresh();
    }
  };

  const forget = async () => {
    await window.electronAPI.forgetSkippedUpdate();
    await refresh();
  };

  const mode = !info ? '' : info.portable
    ? t('Version portable : une nouvelle version est signalée par un pop-up, à télécharger soi-même sur GitHub.')
    : info.selfUpdate
      ? t('Version installée : une nouvelle version peut être téléchargée et installée depuis DLSGM.')
      : info.packaged
        ? t('Mise à jour automatique indisponible : une nouvelle version est seulement signalée, à télécharger soi-même sur GitHub.')
        : t('Version de développement : une nouvelle version est seulement signalée.');

  return (
    <SettingRow
      label={info ? `DLSGM ${info.version}` : 'DLSGM'}
      description={
        <>
          {mode}
          {info?.skippedVersion && (
            <span className="mt-1 block">
              {t("Version {version} refusée : elle n'est plus proposée au démarrage.", { version: info.skippedVersion })}{' '}
              <button type="button" className="underline" onClick={forget}>{t('La proposer à nouveau')}</button>
            </span>
          )}
          {error && <span className="mt-1 block text-danger">{error}</span>}
        </>
      }
    >
      <button type="button" onClick={check} disabled={checking} className="btn">
        {checking ? t('Vérification…') : t('Rechercher une mise à jour')}
      </button>
    </SettingRow>
  );
}

/** Extension Chrome « DLsite → liste de souhaits » : copiée par DLSGM, chargée à la main dans Chrome (pas de Web Store). */
function BrowserExtension() {
  const [status, setStatus] = useState<BrowserExtensionStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.electronAPI.getBrowserExtension().then(setStatus).catch(() => setStatus(null));
  }, []);

  const run = async (action: () => Promise<BrowserExtensionStatus>) => {
    setBusy(true);
    setError(null);
    try {
      setStatus(await action());
    } catch (err) {
      setError(ipcErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const seen = status?.lastSeen ? new Date(status.lastSeen).toLocaleTimeString(uiLocale(), { hour: '2-digit', minute: '2-digit' }) : null;

  return (
    <SettingRow
      label={t('Extension Chrome pour DLsite')}
      description={
        <>
          {t("Ajoute un bouton « Ajouter à DLSGM » sur les pages et les listes de DLsite (liste de souhaits), et indique les œuvres que tu as déjà. DLSGM ouvre un petit serveur local (127.0.0.1, protégé par un jeton) tant que l'extension est installée.")}
          {status?.installed && (
            <span className="mt-2 block text-text-secondary">
              {t("Copiée dans {folder}. Dans Chrome : chrome://extensions › activer le mode développeur › « Charger l'extension non empaquetée » › choisir ce dossier.", { folder: status.folder })}
              {' '}
              {seen ? t('Extension vue à {time}.', { time: seen }) : t("Extension pas encore vue depuis l'ouverture de DLSGM.")}
            </span>
          )}
          {error && <span className="mt-1 block text-danger">{error}</span>}
        </>
      }
    >
      <div className="flex flex-wrap justify-end gap-2">
        {status?.installed && (
          <button type="button" className="btn" disabled={busy} onClick={() => window.electronAPI.revealBrowserExtension()}>
            {t('Ouvrir le dossier')}
          </button>
        )}
        <button type="button" className="btn" disabled={busy || !status} onClick={() => run(status?.installed ? window.electronAPI.uninstallBrowserExtension : window.electronAPI.installBrowserExtension)}>
          {status?.installed ? t('Désinstaller') : t('Installer')}
        </button>
      </div>
    </SettingRow>
  );
}

/** Mise à jour groupée des fiches depuis DLsite (Paramètres › Stockage). */
function BulkMetadataUpdate({ onDone }: { onDone: () => void }) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<BulkUpdateResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef(false);

  const start = async () => {
    const confirmed = window.confirm(
      t('Récupérer à nouveau les métadonnées de toutes les fiches depuis DLsite, en japonais avec leurs traductions anglaises ?') + '\n\n' +
        t('Titres, cercles et tags passeront tous en japonais (langue de référence). Images, notes, tags perso, temps de jeu et collections ne sont pas touchés, ni les fiches modifiées à la main. Une copie de la base est faite avant.')
    );
    if (!confirmed) return;
    cancelRef.current = false;
    setResult(null);
    setError(null);
    try {
      await window.electronAPI.snapshotCache();
      setResult(await updateAllMetadata({ onProgress: (done, total) => setProgress({ done, total }), isCancelled: () => cancelRef.current }));
      onDone();
    } catch (err) {
      setError(ipcErrorMessage(err));
    } finally {
      setProgress(null);
    }
  };

  return (
    <SettingRow
      label={t('Mettre à jour toutes les fiches')}
      description={
        <>
          {t("Récupère à nouveau chaque fiche depuis DLsite en japonais (langue de référence), avec les traductions anglaises : une bibliothèque récupérée en plusieurs langues redevient homogène (ex: « cat 3 » et « 猫3 », même cercle), le dictionnaire des tags se complète, et les anciennes fiches gagnent l'identifiant de cercle. Une fiche dont la récupération échoue (œuvre retirée, restriction régionale) reste telle quelle. Copie de la base dans userData/db_backups avant de commencer.")}
          {progress && (
            <span className="mt-2 block text-text-secondary">
              {progress.done} / {progress.total}…
            </span>
          )}
          {result && (
            <span className="mt-2 block text-text-secondary">
              {result.cancelled ? t('Interrompu.') + ' ' : ''}
              {result.updated.length > 1 ? t('{n} mises à jour', { n: result.updated.length }) : t('{n} mise à jour', { n: result.updated.length })}
              {result.skipped.length > 0 && ' · ' + (result.skipped.length > 1 ? t('{n} ignorées (modifiées à la main ou en échec)', { n: result.skipped.length }) : t('{n} ignorée (modifiée à la main ou en échec)', { n: result.skipped.length }))}
              {result.failed.length > 0 && (
                <span className="block text-danger">
                  {t('Échec, fiche conservée : {ids}', { ids: result.failed.map(f => f.gameId).join(', ') })}
                </span>
              )}
            </span>
          )}
          {error && <span className="mt-2 block text-danger">{error}</span>}
        </>
      }
    >
      {progress ? (
        <button type="button" onClick={() => (cancelRef.current = true)} className="btn">
          {t('Interrompre')}
        </button>
      ) : (
        <button type="button" onClick={start} className="btn">
          {t('Mettre à jour')}
        </button>
      )}
    </SettingRow>
  );
}

const REFRESH_PRESETS = [
  { value: 0, label: msg('Jamais (manuel)') },
  { value: 30, label: msg('Toutes les 30 min') },
  { value: 60, label: msg('Toutes les heures') },
  { value: 1440, label: msg('Une fois par jour') }
];

/** Ramène une valeur libre de rafraîchissement (minutes) au préréglage le plus proche. */
function nearestPreset(minutes: number): number {
  return REFRESH_PRESETS.reduce((closest, { value }) =>
    Math.abs(value - minutes) < Math.abs(closest - minutes) ? value : closest
  , REFRESH_PRESETS[0].value);
}

// `health` : pas une section du menu, mais le bilan de santé dans Stockage (retour depuis la page d'un jeu ouverte par le bilan).
export type SettingsSection = 'library' | 'health' | 'network' | 'display' | 'launch' | 'clicker' | 'collections' | 'storage' | 'updates';

const SECTIONS: { id: SettingsSection; label: string; Icon: LucideIcon }[] = [
  { id: 'library', label: msg('Bibliothèque'), Icon: Library },
  { id: 'network', label: msg('Réseau & VPN'), Icon: Globe },
  { id: 'display', label: msg('Affichage'), Icon: Eye },
  { id: 'launch', label: msg('Lancement'), Icon: Gamepad2 },
  { id: 'clicker', label: msg('Outils en jeu'), Icon: MousePointerClick },
  { id: 'collections', label: msg('Collections et tags'), Icon: Layers },
  { id: 'storage', label: msg('Stockage'), Icon: HardDrive },
  { id: 'updates', label: msg('Mises à jour'), Icon: RefreshCw }
];

/** Section du menu qui affiche `target` (le bilan de santé est dans Stockage). */
function menuSection(target: SettingsSection): SettingsSection {
  return target === 'health' ? 'storage' : target;
}

/** Éléments « ignorés » au rangement : les faire reparaître. Rien tant qu'il n'y en a pas. */
function IgnoredItems({ onRestored }: { onRestored: () => void }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    window.electronAPI.countIgnoredItems().then(setCount).catch(() => setCount(0));
  }, []);
  if (count === 0) return null;
  return (
    <SettingRow
      label={t('Éléments ignorés au rangement')}
      description={t('Les dossiers et archives « ignorés » ne sont plus proposés. Rien n’a été touché sur le disque.')}
    >
      <button
        type="button"
        onClick={async () => {
          await window.electronAPI.restoreIgnoredItems();
          setCount(0);
          onRestored();
        }}
        className="btn"
      >
        {t('Réafficher les éléments ignorés ({n})', { n: count })}
      </button>
    </SettingRow>
  );
}

/**
 * « Ranger un dossier… » : choisit un dossier quelconque (téléchargements, disque
 * externe) et ouvre son rangement. Hors bibliothèque, demande d'abord où ranger les jeux.
 */
function SortAnyFolder({ onSortFolder }: { onSortFolder: (folder: { path: string; name: string }) => void }) {
  const [pending, setPending] = useState<PickedLooseFolder | null>(null);
  const [error, setError] = useState('');

  const start = async (folder: PickedLooseFolder, root?: string) => {
    try {
      if (root) await window.electronAPI.setLooseDestination(folder.path, root);
      setPending(null);
      onSortFolder(folder);
    } catch (cause) {
      setError(ipcErrorMessage(cause));
    }
  };

  const choose = async () => {
    setError('');
    setPending(null);
    try {
      const folder = await window.electronAPI.pickLooseFolder();
      if (!folder) return;
      if (folder.roots.length <= 1) await start(folder, folder.roots[0]);
      else setPending(folder);
    } catch (cause) {
      setError(ipcErrorMessage(cause));
    }
  };

  return (
    <SettingRow
      label={t('Ranger un dossier')}
      description={
        <>
          {t("Choisis n'importe quel dossier (téléchargements, disque externe) : ses jeux et archives sont identifiés puis rangés dans ta bibliothèque, comme pour un dossier de bibliothèque.")}
          {pending && (
            <span className="mt-2 flex flex-col items-start gap-2">
              <span className="text-text-secondary">{t('Ranger les jeux de « {name} » dans quelle bibliothèque ?', { name: pending.name })}</span>
              {pending.roots.map(root => (
                <button key={root} type="button" onClick={() => start(pending, root)} className="btn py-1 text-[12px] break-all">
                  {root}
                </button>
              ))}
            </span>
          )}
          {error && <span className="mt-1 block text-danger">{error}</span>}
        </>
      }
    >
      <button type="button" onClick={choose} className="btn">
        <FolderOpen size={16} strokeWidth={2.25} />
        {t('Ranger un dossier…')}
      </button>
    </SettingRow>
  );
}

/** Ligne de réglage SteamOS : libellé et description à gauche, contrôle à droite. */
function SettingRow({ label, description, children }: { label: ReactNode; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-divider py-4 last:border-0">
      <div className="min-w-0">
        <div className="text-[15px] font-semibold">{label}</div>
        {description && <div className="mt-1 text-[13px] leading-relaxed text-text-muted">{description}</div>}
      </div>
      {children && <div className="flex flex-shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

/**
 * Fichier `autorun` chez Cheat Engine (le Cheat Engine **enregistré** : d'où
 * la relecture quand le dossier enregistré change). Agit tout de suite, sans
 * « Enregistrer ».
 */
function CheatAutorunRow({ cheatEnginePath }: { cheatEnginePath: string }) {
  const [state, setState] = useState<'absent' | 'installed' | 'outdated' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.electronAPI.getCheatAutorunStatus().then(result => !cancelled && setState(result)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [cheatEnginePath]);

  if (state === null) return null;

  const apply = async (install: boolean) => {
    setBusy(true);
    setError(null);
    try {
      setState(await window.electronAPI.setCheatAutorun(install));
    } catch (cause) {
      setError(ipcErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingRow
      label={t("Ouvrir les tables sans la question « Execute this lua script? »")}
      description={
        <>
          {t("Pose un fichier dans le dossier autorun de Cheat Engine (droits administrateur demandés une fois). Il n'agit que pour les tables ouvertes depuis DLSGM ; une table qui a son propre script Lua pose toujours la question.")}
          <span className="mt-1 block text-text-secondary">
            {state === 'installed' ? t('Installé.') : state === 'outdated' ? t('Installé par une autre version : à réinstaller.') : t('Non installé.')}
          </span>
          {error && <span className="mt-1 block text-danger">{error}</span>}
        </>
      }
    >
      {state !== 'installed' && (
        <button type="button" disabled={busy} onClick={() => apply(true)} className="btn">
          {t('Installer')}
        </button>
      )}
      {state !== 'absent' && (
        <button type="button" disabled={busy} onClick={() => apply(false)} className="btn btn-ghost">
          {t('Retirer')}
        </button>
      )}
    </SettingRow>
  );
}

/** Pastille d'état d'un outil (en-tête d'un ToolGroup) : vert d'accent quand il est actif ou prêt. */
function ToolStatus({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <span className={`flex-shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${on ? 'bg-accent/15 text-accent' : 'bg-bg-deep text-text-muted'}`}>
      {children}
    </span>
  );
}

/** État d'un outil qu'on active ou non. */
function OnOff({ on }: { on: boolean }) {
  return <ToolStatus on={on}>{on ? t('Activé') : t('Désactivé')}</ToolStatus>;
}

/** État d'un outil externe : dossier trouvé (prêt) ou pas encore réglé. */
function ReadyStatus({ ready }: { ready: boolean }) {
  return <ToolStatus on={ready}>{ready ? t('Prêt') : t('À configurer')}</ToolStatus>;
}

// Cartes ouvertes (par titre), gardées le temps de la session : changer d'onglet ou quitter les
// paramètres ne les referme pas ; relancer l'appli les referme toutes (état en mémoire, jamais écrit).
const openToolGroups = new Set<string>();

/**
 * Un outil qui n'a qu'un interrupteur : pas de menu déroulant, son réglage est
 * affiché tel quel dans une carte à l'icône de l'outil.
 */
function ToolToggleCard({ Icon, children }: { Icon: LucideIcon; children: ReactNode }) {
  return (
    <section className="panel mb-4 flex items-center gap-3 border border-divider px-5">
      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md bg-accent/15 text-accent">
        <Icon size={18} strokeWidth={2.25} />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </section>
  );
}

/**
 * Un outil des onglets « Lancement » et « Outils en jeu » : en-tête cliquable
 * (icône, nom, résumé, état) qui déplie ses réglages. Replié au lancement de
 * l'appli : un onglet se lit d'un coup d'œil, on ouvre l'outil qu'on veut régler.
 */
function ToolGroup({
  Icon,
  title,
  summary,
  status,
  children
}: {
  Icon: LucideIcon;
  title: string;
  summary: ReactNode;
  status?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => openToolGroups.has(title));
  const toggle = () => {
    if (open) openToolGroups.delete(title);
    else openToolGroups.add(title);
    setOpen(!open);
  };
  return (
    <section className="panel mb-4 border border-divider px-5">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className={`flex w-full items-center gap-3 rounded-md bg-transparent py-4 text-left text-text focus-visible:outline-2 focus-visible:outline-accent ${open ? 'border-b border-divider' : ''}`}
      >
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md bg-accent/15 text-accent">
          <Icon size={18} strokeWidth={2.25} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="m-0 block text-[17px] font-bold">{title}</span>
          <span className="m-0 block text-[12px] text-text-muted">{summary}</span>
        </span>
        {status}
        <ChevronDown size={18} className={`flex-shrink-0 text-text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="pb-1">{children}</div>}
    </section>
  );
}

/**
 * Paramètres façon SteamOS : menu de sections à gauche, lignes de réglage à
 * droite. Les modifications restent locales jusqu'à "Enregistrer" (le
 * parent rescanne la bibliothèque à l'enregistrement).
 */
export default function SettingsScreen({
  settings,
  onSave,
  allGenres,
  onMetadataUpdated,
  onLibraryMoved,
  genreTranslations,
  onSetGenreTranslation,
  games,
  genreNames,
  onUpdateGame,
  getWorkImageSrc,
  initialSection = 'library',
  initialCollectionId,
  onOpenGame,
  onChooseExecutable,
  onLibraryChanged,
  onSortFolder
}: SettingsScreenProps) {
  // Sandboxie, Locale Emulator, Textractor, l'OCR et les captures reposent sur des
  // outils/API Windows (PowerShell, LEProc.exe, TextractorCLI.exe, Windows.Media.Ocr) :
  // inutile de les proposer ailleurs.
  const isWindows = window.electronAPI.platform === 'win32';
  const [destinationFolder, setDestinationFolder] = useState(settings.destinationFolder);
  const [refreshRate, setRefreshRate] = useState(settings.refreshRate);
  const [language, setLanguage] = useState(settings.language);
  const [uiLanguage, setUiLanguageSetting] = useState(settings.uiLanguage ?? 'system');
  const [theme, setTheme] = useState(settings.theme ?? DEFAULT_THEME);
  const [blurAdultContent, setBlurAdultContent] = useState(settings.blurAdultContent);
  const [animations, setAnimations] = useState(settings.animations !== false);
  const [steamCardRatio, setSteamCardRatio] = useState(settings.steamCardRatio !== false);
  const [sandboxLaunch, setSandboxLaunch] = useState(settings.sandboxLaunch);
  const [startFullscreen, setStartFullscreen] = useState(settings.startFullscreen);
  const storedVpnMode = resolveVpnMode(settings.vpnMode, settings.dlsiteProxy);
  const [vpnMode, setVpnMode] = useState<VpnMode>(storedVpnMode);
  const storedProxyForm = useMemo(() => parseProxyForm(settings.dlsiteProxy ?? ''), [settings.dlsiteProxy]);
  const [proxyForm, setProxyForm] = useState<ProxyFormValue>(storedProxyForm ?? EMPTY_PROXY_FORM);
  const [proxyTest, setProxyTest] = useState<string | null>(null);
  const [proxyTestFailed, setProxyTestFailed] = useState(false);
  const [collections, setCollections] = useState<GameCollection[]>(settings.collections ?? []);
  const [homeShelves, setHomeShelves] = useState<Record<string, HomeShelfPrefs>>(settings.homeShelves ?? {});
  const [autoClicker, setAutoClicker] = useState<ClickerSettings>(settings.autoClicker);
  const [pixelTrigger, setPixelTrigger] = useState<TriggerSettings>(settings.pixelTrigger);
  const [macroRecorder, setMacroRecorder] = useState<MacroRecorderSettings>(settings.macroRecorder);
  const [keyRemapEnabled, setKeyRemapEnabled] = useState(settings.keyRemapEnabled);
  const [textractorPath, setTextractorPath] = useState(settings.textractorPath ?? '');
  const [textractorOutput, setTextractorOutput] = useState(settings.textractorOutput ?? 'both');
  const [rpgMakerExtractor, setRpgMakerExtractor] = useState(Boolean(settings.rpgMakerExtractor));
  const [ocrTranslate, setOcrTranslate] = useState<OcrTranslateSettings>(settings.ocrTranslate);
  const [localeEmulatorPath, setLocaleEmulatorPath] = useState(settings.localeEmulatorPath ?? '');
  const [cheatEnginePath, setCheatEnginePath] = useState(settings.cheatEnginePath ?? '');
  // Exécutable trouvé (undefined : vérification en cours).
  const [cheatEngineExe, setCheatEngineExe] = useState<string | null | undefined>(undefined);
  const [screenshot, setScreenshot] = useState<ScreenshotSettings>(settings.screenshot);
  const [leStatus, setLeStatus] = useState<{ found: boolean; installed: boolean } | null>(null);
  const [textractorFound, setTextractorFound] = useState<{ x86: boolean; x64: boolean } | null>(null);
  const [overlayEnabled, setOverlayEnabled] = useState(settings.overlayEnabled);
  const [autoBackupSaves, setAutoBackupSaves] = useState(settings.autoBackupSaves);
  const [closeToTray, setCloseToTray] = useState(settings.closeToTray);
  const [autoTrashArchives, setAutoTrashArchives] = useState(settings.autoTrashImportedArchives === true);
  const [autoImportIds, setAutoImportIds] = useState(settings.autoImportSortedIds === true);
  const [superPanic, setSuperPanic] = useState(settings.superPanic ?? DEFAULT_SUPER_PANIC_SETTINGS);
  const [checkUpdatesOnStartup, setCheckUpdatesOnStartup] = useState(settings.checkUpdatesOnStartup !== false);
  const [developerMode, setDeveloperMode] = useState(settings.developerMode === true);
  const [workspaceFolder, setWorkspaceFolder] = useState(settings.workspaceFolder ?? '');
  const [extraFolders, setExtraFolders] = useState<string[]>(settings.extraLibraryFolders ?? []);
  const [extraFolderError, setExtraFolderError] = useState<string | null>(null);
  const [defaultWorkspaceRoot, setDefaultWorkspaceRoot] = useState('');
  const [sandboxieStatus, setSandboxieStatus] = useState<SandboxieStatus | null>(null);
  const [isResettingImages, setIsResettingImages] = useState(false);
  const [section, setSection] = useState<SettingsSection>(menuSection(initialSection));
  const healthRef = useRef<HTMLElement>(null);
  // Version affichée sous « Enregistrer ».
  const [appInfo, setAppInfo] = useState<AppUpdateInfo | null>(null);
  useEffect(() => {
    window.electronAPI.getAppUpdateInfo().then(setAppInfo).catch(() => undefined);
  }, []);

  useEffect(() => {
    setSection(menuSection(initialSection));
    if (initialSection === 'health') requestAnimationFrame(() => healthRef.current?.scrollIntoView({ block: 'start' }));
  }, [initialSection, initialCollectionId]);

  useEffect(() => {
    setDestinationFolder(settings.destinationFolder);
    setRefreshRate(settings.refreshRate);
    setLanguage(settings.language);
    setUiLanguageSetting(settings.uiLanguage ?? 'system');
    setTheme(settings.theme ?? DEFAULT_THEME);
    setBlurAdultContent(settings.blurAdultContent);
    setAnimations(settings.animations !== false);
    setSteamCardRatio(settings.steamCardRatio !== false);
    setSandboxLaunch(settings.sandboxLaunch);
    setStartFullscreen(settings.startFullscreen);
    setProxyForm(parseProxyForm(settings.dlsiteProxy ?? '') ?? EMPTY_PROXY_FORM);
    setVpnMode(resolveVpnMode(settings.vpnMode, settings.dlsiteProxy));
    setCollections(settings.collections ?? []);
    setHomeShelves(settings.homeShelves ?? {});
    setAutoClicker(settings.autoClicker);
    setPixelTrigger(settings.pixelTrigger);
    setMacroRecorder(settings.macroRecorder);
    setKeyRemapEnabled(settings.keyRemapEnabled);
    setTextractorPath(settings.textractorPath ?? '');
    setTextractorOutput(settings.textractorOutput ?? 'both');
    setRpgMakerExtractor(Boolean(settings.rpgMakerExtractor));
    setOcrTranslate(settings.ocrTranslate);
    setLocaleEmulatorPath(settings.localeEmulatorPath ?? '');
    setCheatEnginePath(settings.cheatEnginePath ?? '');
    setScreenshot(settings.screenshot);
    setOverlayEnabled(settings.overlayEnabled);
    setAutoBackupSaves(settings.autoBackupSaves);
    setCloseToTray(settings.closeToTray);
    setAutoTrashArchives(settings.autoTrashImportedArchives === true);
    setAutoImportIds(settings.autoImportSortedIds === true);
    setSuperPanic(settings.superPanic ?? DEFAULT_SUPER_PANIC_SETTINGS);
    setCheckUpdatesOnStartup(settings.checkUpdatesOnStartup !== false);
    setDeveloperMode(settings.developerMode === true);
    setWorkspaceFolder(settings.workspaceFolder ?? '');
    setExtraFolders(settings.extraLibraryFolders ?? []);
  }, [settings]);

  // LEProc présent et LE installé dans le dossier choisi.
  useEffect(() => {
    let cancelled = false;
    setLeStatus(null);
    if (!localeEmulatorPath) return;
    window.electronAPI
      .checkLocaleEmulator(localeEmulatorPath)
      .then(status => !cancelled && setLeStatus(status))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [localeEmulatorPath]);

  // TextractorCLI présent (x86 / x64) dans le dossier choisi.
  useEffect(() => {
    let cancelled = false;
    setTextractorFound(null);
    if (!textractorPath) return;
    window.electronAPI
      .checkTextractor(textractorPath)
      .then(found => !cancelled && setTextractorFound(found))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [textractorPath]);

  // Cheat Engine présent dans le dossier choisi, ou (sans dossier) dans Program Files.
  useEffect(() => {
    let cancelled = false;
    setCheatEngineExe(undefined);
    window.electronAPI
      .checkCheatEngine(cheatEnginePath)
      .then(exe => !cancelled && setCheatEngineExe(exe))
      .catch(() => !cancelled && setCheatEngineExe(null));
    return () => {
      cancelled = true;
    };
  }, [cheatEnginePath]);

  // Racine effective quand le champ est vide (Documents/DLSGM/Work), pour l'afficher.
  useEffect(() => {
    if (settings.workspaceFolder) return;
    window.electronAPI.getWorkspaceRoot().then(setDefaultWorkspaceRoot).catch(() => undefined);
  }, [settings.workspaceFolder]);

  useEffect(() => {
    let cancelled = false;
    getSandboxieStatus()
      .then(status => !cancelled && setSandboxieStatus(status))
      .catch(() => !cancelled && setSandboxieStatus({ available: false, installDir: null }));
    return () => {
      cancelled = true;
    };
  }, []);


  const dlsiteProxy = buildProxyUrl(proxyForm, storedProxyForm?.username);
  const proxyError = proxyFormError(proxyForm);
  const vpnModeError = vpnMode !== 'off' && proxyForm.type === '' ? t('Choisis un service VPN ci-dessous, ou le mode Désactivé.') : null;
  const proxyValid = proxyError === null && vpnModeError === null;
  const proxyDirty = dlsiteProxy !== (settings.dlsiteProxy ?? '').trim();

  const clickerDirty = JSON.stringify(autoClicker) !== JSON.stringify(settings.autoClicker);
  const triggerDirty = JSON.stringify(pixelTrigger) !== JSON.stringify(settings.pixelTrigger);
  const macroDirty = JSON.stringify(macroRecorder) !== JSON.stringify(settings.macroRecorder);
  const ocrDirty = JSON.stringify(ocrTranslate) !== JSON.stringify(settings.ocrTranslate);

  const isDirty =
    destinationFolder !== settings.destinationFolder ||
    refreshRate !== settings.refreshRate ||
    language !== settings.language ||
    uiLanguage !== (settings.uiLanguage ?? 'system') ||
    theme !== (settings.theme ?? DEFAULT_THEME) ||
    blurAdultContent !== settings.blurAdultContent ||
    animations !== (settings.animations !== false) ||
    steamCardRatio !== (settings.steamCardRatio !== false) ||
    sandboxLaunch !== settings.sandboxLaunch ||
    startFullscreen !== settings.startFullscreen ||
    proxyDirty ||
    vpnMode !== storedVpnMode ||
    autoBackupSaves !== settings.autoBackupSaves ||
    closeToTray !== settings.closeToTray ||
    autoTrashArchives !== (settings.autoTrashImportedArchives === true) ||
    autoImportIds !== (settings.autoImportSortedIds === true) ||
    JSON.stringify(superPanic) !== JSON.stringify(settings.superPanic ?? DEFAULT_SUPER_PANIC_SETTINGS) ||
    checkUpdatesOnStartup !== (settings.checkUpdatesOnStartup !== false) ||
    developerMode !== (settings.developerMode === true) ||
    workspaceFolder !== (settings.workspaceFolder ?? '') ||
    JSON.stringify(extraFolders) !== JSON.stringify(settings.extraLibraryFolders ?? []) ||
    JSON.stringify(collections) !== JSON.stringify(settings.collections ?? []) ||
    JSON.stringify(homeShelves) !== JSON.stringify(settings.homeShelves ?? {}) ||
    clickerDirty ||
    triggerDirty ||
    macroDirty ||
    Boolean(keyRemapEnabled) !== Boolean(settings.keyRemapEnabled) ||
    textractorPath !== (settings.textractorPath ?? '') ||
    textractorOutput !== (settings.textractorOutput ?? 'both') ||
    rpgMakerExtractor !== Boolean(settings.rpgMakerExtractor) ||
    ocrDirty ||
    localeEmulatorPath !== (settings.localeEmulatorPath ?? '') ||
    cheatEnginePath !== (settings.cheatEnginePath ?? '') ||
    JSON.stringify(screenshot) !== JSON.stringify(settings.screenshot) ||
    overlayEnabled !== settings.overlayEnabled;

  const handleBrowse = async () => {
    const folderPath = await window.electronAPI.openFolderDialog();
    if (folderPath) setDestinationFolder(folderPath);
  };

  // Noms de collections renommées : ni vides, ni en double.
  const collectionNames = collections.map(c => c.name.trim().toLocaleLowerCase());
  const collectionsValid = collectionNames.every((name, i) => name !== '' && collectionNames.indexOf(name) === i);

  const handleSave = () => {
    if (!proxyValid || !collectionsValid) return;
    // Quitter le mode développeur coupe aussi ce qu'il a ouvert (l'API IA de la discussion) : plus rien de caché ne reste actif.
    if (settings.developerMode === true && !developerMode) setChatApi(false).catch(() => undefined);
    onSave({
      ...settings,
      destinationFolder,
      refreshRate,
      language,
      uiLanguage,
      theme,
      blurAdultContent,
      animations,
      steamCardRatio,
      sandboxLaunch,
      startFullscreen,
      dlsiteProxy,
      vpnMode,
      collections: collections.map(c => ({ ...c, name: c.name.trim().replace(/\s+/g, ' ') })),
      homeShelves,
      autoClicker,
      pixelTrigger,
      macroRecorder,
      keyRemapEnabled,
      textractorPath,
      textractorOutput,
      rpgMakerExtractor,
      ocrTranslate,
      localeEmulatorPath,
      cheatEnginePath,
      screenshot,
      overlayEnabled,
      autoBackupSaves,
      closeToTray,
      autoTrashImportedArchives: autoTrashArchives,
      autoImportSortedIds: autoImportIds,
      superPanic,
      checkUpdatesOnStartup,
      developerMode,
      workspaceFolder,
      extraLibraryFolders: extraFolders
    });
  };

  const handleResetImages = async () => {
    const confirmed = window.confirm(
      t('Supprimer et retélécharger toutes les jaquettes et images depuis DLsite ? Cette action est irréversible et peut prendre du temps.')
    );
    if (!confirmed) return;
    setIsResettingImages(true);
    try {
      await resetAndRedownloadImages();
    } finally {
      setIsResettingImages(false);
    }
  };


  return (
    <div className="animate-steam-in flex min-h-0 flex-1 gap-6 overflow-hidden px-6 pb-6 pt-4">
      <nav className="anim-stagger flex w-[240px] flex-shrink-0 flex-col gap-1">
        <h1 className="mb-4 px-3">{t('Paramètres')}</h1>
        {SECTIONS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={`flex items-center gap-3 rounded-sm px-3 py-2.5 text-left text-[15px] font-semibold transition-colors ${
              section === id ? 'bg-focus text-on-focus' : 'text-text-secondary hover:bg-white/10 hover:text-text'
            }`}
          >
            <Icon size={18} strokeWidth={2.25} />
            {tr(label)}
          </button>
        ))}

        <div className="mt-auto flex flex-col gap-2 px-1">
          {isDirty && <span className="text-[12px] text-text-muted">{t('Modifications non enregistrées')}</span>}
          <button type="button" onClick={handleSave} disabled={!isDirty || !proxyValid || !collectionsValid} className="btn btn-primary btn-block py-3">
            {t('Enregistrer')}
          </button>
          <button
            type="button"
            onClick={() => {
              if (isDirty && !window.confirm(t('Quitter sans enregistrer les modifications ?'))) return;
              window.electronAPI.quitApp();
            }}
            className="btn btn-ghost btn-block"
          >
            <Power size={16} strokeWidth={2.25} />
            {t('Quitter DLSGM')}
          </button>
          {appInfo && (
            <span className="text-center text-[11px] tabular-nums text-text-muted">
              DLSGM {appInfo.version}
              {appInfo.portable ? ` · ${t('portable')}` : ''}
            </span>
          )}
        </div>
      </nav>

      <div data-scroll-root className="panel max-h-full min-h-0 flex-1 self-start overflow-y-auto px-6 py-2">
        {/* key : le contenu est remonté à chaque section, ce qui rejoue son entrée (animations.css, section-in). */}
        <div key={section} className="anim-section-in anim-stagger">
        {section === 'library' && (
          <>
            <SettingRow label={t('Dossier principal de la bibliothèque')} description={destinationFolder || t('Aucun dossier sélectionné')}>
              <LibraryMove
                currentFolder={settings.destinationFolder}
                disabledReason={isDirty ? t("Enregistre d'abord les paramètres modifiés") : null}
                onMoved={onLibraryMoved}
              />
              <button type="button" onClick={handleBrowse} className="btn">
                <FolderOpen size={16} strokeWidth={2.25} />
                {t('Parcourir')}
              </button>
            </SettingRow>

            <SettingRow
              label={t('Autres dossiers de bibliothèque')}
              description={
                <>
                  {t("Un dossier par disque, par exemple : leurs jeux s'affichent dans la même bibliothèque. Les imports d'archives et les jeux reçus en réseau vont dans le dossier principal ci-dessus ; « Déplacer vers… » sur la page d'un jeu le change de dossier.")}
                  {extraFolders.length > 0 && (
                    <span className="mt-2 flex flex-col gap-1">
                      {extraFolders.map(folder => (
                        <span key={folder} className="flex items-center gap-2 text-text-secondary">
                          <span className="min-w-0 flex-1 truncate" title={folder}>{folder}</span>
                          <button
                            type="button"
                            onClick={() => setExtraFolders(prev => prev.filter(f => f !== folder))}
                            className="btn btn-ghost py-0.5 text-[12px]"
                            title={t('Retirer de la bibliothèque (rien n’est supprimé sur le disque)')}
                          >
                            {t('Retirer')}
                          </button>
                        </span>
                      ))}
                    </span>
                  )}
                  {extraFolderError && <span className="mt-1 block text-danger">{extraFolderError}</span>}
                </>
              }
            >
              <button
                type="button"
                onClick={async () => {
                  setExtraFolderError(null);
                  const folder = await window.electronAPI.openFolderDialog();
                  if (!folder) return;
                  const next = addExtraFolder(destinationFolder, extraFolders, folder);
                  if (next) setExtraFolders(next);
                  else setExtraFolderError(t('Ce dossier est déjà dans la bibliothèque, ou dans / autour d’un de ses dossiers.'));
                }}
                className="btn"
              >
                <FolderOpen size={16} strokeWidth={2.25} />
                {t('Ajouter')}
              </button>
            </SettingRow>

            <SettingRow
              label={t('Dossier des travaux')}
              description={
                <>
                  {t('Un sous-dossier par jeu (<ID>) pour ranger ce que tu fais sur un jeu (data mining, extractions, notes), ouvert depuis sa page. Hors du dossier du jeu : jamais envoyé en partage réseau, jamais touché par les patchs ni supprimé.')}
                  <span className="mt-1 block text-text-secondary">{workspaceFolder || t('{path} (par défaut)', { path: defaultWorkspaceRoot })}</span>
                </>
              }
            >
              {workspaceFolder && (
                <button type="button" onClick={() => setWorkspaceFolder('')} className="btn btn-ghost" title={t('Revenir au dossier par défaut')}>
                  {t('Par défaut')}
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  const folder = await window.electronAPI.openFolderDialog();
                  if (folder) setWorkspaceFolder(folder);
                }}
                className="btn"
              >
                <FolderOpen size={16} strokeWidth={2.25} />
                {t('Parcourir')}
              </button>
            </SettingRow>

            <SettingRow
              label={t('Supprimer les archives importées')}
              description={t("Quand un jeu est importé sans erreur, son archive (toutes ses parties) est mise à la corbeille automatiquement. Désactivé : DLSGM le propose après chaque import.")}
            >
              <input
                type="checkbox"
                className="toggle"
                aria-label={t('Supprimer les archives importées')}
                checked={autoTrashArchives}
                onChange={e => setAutoTrashArchives(e.target.checked)}
              />
            </SettingRow>

            <SortAnyFolder onSortFolder={onSortFolder} />

            <SettingRow
              label={t('Importer d’office ceux dont l’ID est connu')}
              description={t("À l'ouverture d'un rangement, les jeux dont l'ID se lit dans le nom (ou steam_appid.txt) et qui ne sont pas encore installés sont importés en arrière-plan. Les jeux déjà installés (à comparer ou remplacer) et ceux sans ID restent à ranger à la main.")}
            >
              <input
                type="checkbox"
                className="toggle"
                aria-label={t('Importer d’office ceux dont l’ID est connu')}
                checked={autoImportIds}
                onChange={e => setAutoImportIds(e.target.checked)}
              />
            </SettingRow>

            <IgnoredItems onRestored={onLibraryChanged} />

            <SettingRow
              label={t("Mots de passe d'archives")}
              description={t("Gestionnaire de mots de passe : quand une archive est protégée, DLSGM essaie d'abord ceux devinés d'après son nom (site de diffusion) et ses fichiers texte, puis ceux-ci, avant de te demander le mot de passe.")}
            >
              <ArchivePasswords />
            </SettingRow>

            <SettingRow label={t('Rafraîchissement du cache')}
 description={t('Relit périodiquement le cache pour afficher les données mises à jour en arrière-plan.')}>
              <Select
                value={nearestPreset(refreshRate)}
                options={REFRESH_PRESETS.map(p => ({ ...p, label: tr(p.label) }))}
                onChange={setRefreshRate}
                aria-label={t('Fréquence de rafraîchissement du cache')}
                className="w-[200px]"
              />
            </SettingRow>

            <SettingRow
              label={t('Langue des tags')}
              description={t('Les fiches sont toujours récupérées en japonais (langue de référence), avec la traduction anglaise de DLsite. Choisis la langue dans laquelle afficher les tags ; titres et cercles restent en japonais (la recherche trouve aussi leur nom anglais).')}
            >
              <div className="seg">
                <label className="seg-opt">
                  <input type="radio" name="language" checked={language === 'en_US'} onChange={() => setLanguage('en_US')} />
                  {t('English (traduction)')}
                </label>
                <label className="seg-opt">
                  <input type="radio" name="language" checked={language === 'ja_JP'} onChange={() => setLanguage('ja_JP')} />
                  {t('日本語 (original)')}
                </label>
              </div>
            </SettingRow>
          </>
        )}

        {section === 'network' && (
          <>
            <SettingRow
              label={t('Mode VPN')}
              description={
                <>
                  {vpnMode === 'off' && t('DLSGM utilise le réseau de Windows. Le service réglé ci-dessous est gardé sans être utilisé.')}
                  {vpnMode === 'failure' && t("Tout passe en direct. Dès qu'une fiche ou des images échouent, toutes celles en échec ou incomplètes sont reprises en une fois par le VPN.")}
                  {vpnMode === 'killswitch' && t('Tout le réseau de DLSGM passe par le VPN, et rien ne passe s’il ne répond pas. Les jeux, le navigateur et les autres applications ne sont pas concernés.')}
                  {vpnModeError && <span className="mt-1 block text-danger">{vpnModeError}</span>}
                </>
              }
            >
              <div className="seg" role="group" aria-label={t('Mode VPN')}>
                {(
                  [
                    ['off', t('Désactivé')],
                    ['failure', t("En cas d'échec")],
                    ['killswitch', t('Killswitch')]
                  ] as const
                ).map(([value, label]) => (
                  <button key={value} type="button" className="seg-opt" aria-pressed={vpnMode === value} onClick={() => setVpnMode(value)}>
                    {label}
                  </button>
                ))}
              </div>
            </SettingRow>
            <SettingRow
              label={t('VPN pour DLsite')}
              description={
                <>
                  {t("Le service utilisé selon le mode ci-dessus, par DLSGM seul (ex : un VPN japonais pour les œuvres réservées au Japon). Le mot de passe est chiffré (Windows) et ne s'affiche plus ensuite.")}
                  {storedProxyForm === null && (
                    <span className="mt-1 block text-danger">{t('Adresse enregistrée illisible : {address}', { address: settings.dlsiteProxy })}</span>
                  )}
                  {proxyTest && proxyTest !== 'running' && (
                    <span className={`mt-1 block ${proxyTestFailed ? 'text-danger' : 'text-text-secondary'}`}>{proxyTest}</span>
                  )}
                  {proxyError && <span className="mt-1 block text-danger">{proxyError}</span>}
                  <span className="mt-3 block">
                    <VpnService value={proxyForm} stored={storedProxyForm ?? EMPTY_PROXY_FORM} onChange={setProxyForm} />
                  </span>
                </>
              }
            >
              <button
                type="button"
                className="btn"
                disabled={proxyTest === 'running' || proxyDirty}
                title={proxyDirty ? t("Enregistre d'abord") : t('Tester l’accès à DLsite avec ce réglage')}
                onClick={async () => {
                  setProxyTest('running');
                  setProxyTestFailed(false);
                  try {
                    const { status, ms } = await window.electronAPI.testDlsiteConnection();
                    setProxyTest(status < 400 ? t('DLsite répond (HTTP {status}, {ms} ms).', { status, ms }) : t('DLsite répond, mais avec une erreur HTTP {status}.', { status }));
                  } catch (error) {
                    setProxyTestFailed(true);
                    setProxyTest(t('Échec : {error}', { error: ipcErrorMessage(error) }));
                  }
                }}
              >
                {proxyTest === 'running' ? t('Test…') : t('Tester')}
              </button>
            </SettingRow>
            <IpChecker />
            <BrowserExtension />
          </>
        )}

        {section === 'display' && (
          <>
            <SettingRow
              label={t("Langue de l'interface")}
              description={t("Par défaut, celle du système si l'interface y est traduite, sinon l'anglais. Changer de langue recharge la fenêtre.")}
            >
              <Select
                value={uiLanguage}
                options={[
                  { value: 'system', label: t('Langue du système') },
                  ...uiLanguages().map(language => ({ value: language.code, label: language.name }))
                ]}
                onChange={setUiLanguageSetting}
                aria-label={t("Langue de l'interface")}
                className="w-[200px]"
              />
            </SettingRow>
            <div className="border-b border-divider pt-4">
              <div className="text-[15px] font-semibold">{t('Thème')}</div>
              <div className="mb-3 mt-1 text-[13px] leading-relaxed text-text-muted">
                {t("Couleurs de l'interface, du logo et de l'icône. « Aléatoire » tire un thème à chaque démarrage, « Super random turbo 2000 remix » invente les couleurs à chaque démarrage.")}
              </div>
              <ThemePicker value={theme} savedValue={settings.theme ?? DEFAULT_THEME} onChange={setTheme} />
            </div>
            <SettingRow label={t('Flouter le contenu adulte (R18)')} description={t("Les jaquettes R18 restent floutées dans la grille jusqu'à un clic.")}>
              <input
                type="checkbox"
                className="toggle"
                aria-label={t('Flouter le contenu adulte')}
                checked={blurAdultContent}
                onChange={e => setBlurAdultContent(e.target.checked)}
              />
            </SettingRow>
            <SettingRow
              label={t('Animations')}
              description={t("Apparitions en cascade, transitions et reflets de l'interface. Désactivé : tout s'affiche d'un coup ; seuls les indicateurs d'activité restent animés.")}
            >
              <input
                type="checkbox"
                className="toggle"
                aria-label={t('Animations')}
                checked={animations}
                onChange={e => setAnimations(e.target.checked)}
              />
            </SettingRow>
            <SettingRow
              label={t('Vignettes Steam au format Steam')}
              description={t("Les jeux Steam gardent le format paysage de leur image et les autres vignettes se répartissent autour, rangée par rangée. Désactivé : toutes les vignettes sont en 4:3, l'image des jeux Steam est rognée sur les côtés.")}
            >
              <input
                type="checkbox"
                className="toggle"
                aria-label={t('Vignettes Steam au format Steam')}
                checked={steamCardRatio}
                onChange={e => setSteamCardRatio(e.target.checked)}
              />
            </SettingRow>
            <SettingRow
              label={t('Démarrer en plein écran')}
              description={t('F11, le bouton en haut à droite ou le bouton View de la manette basculent le plein écran à tout moment.')}
            >
              <input
                type="checkbox"
                className="toggle"
                aria-label={t('Démarrer en plein écran')}
                checked={startFullscreen}
                onChange={e => setStartFullscreen(e.target.checked)}
              />
            </SettingRow>
            <SettingRow
              label={t('Réduire dans la zone de notification')}
              description={t("Fermer la fenêtre la cache au lieu de quitter : le suivi du temps de jeu, la copie des sauvegardes et la réception réseau local continuent. Clic sur l'icône pour rouvrir, « Quitter » dans son menu pour quitter.")}
            >
              <input
                type="checkbox"
                className="toggle"
                aria-label={t('Réduire dans la zone de notification')}
                checked={closeToTray}
                onChange={e => setCloseToTray(e.target.checked)}
              />
            </SettingRow>
            {(isWindows || window.electronAPI.platform === 'darwin') && (
              <SuperPanicSettings
                value={superPanic}
                onChange={setSuperPanic}
                takenHotkeys={[autoClicker.hotkey, pixelTrigger.hotkey, macroRecorder.recordHotkey, macroRecorder.playHotkey, ocrTranslate.hotkey, screenshot.hotkey]}
              />
            )}
            <AppLockSettings />
          </>
        )}

        {section === 'launch' && (
          <>
          <ToolToggleCard Icon={Save}>
          <SettingRow
            label={t("Copier les sauvegardes à la fermeture d'un jeu")}
            description={t('Copie les dossiers de sauvegarde détectés (page du jeu › Outils) dans les données de DLSGM à chaque fin de partie, si quelque chose a changé. Les 10 dernières copies automatiques sont gardées par jeu ; restauration depuis la page du jeu.')}
          >
            <input
              type="checkbox"
              className="toggle"
              aria-label={t("Copier les sauvegardes à la fermeture d'un jeu")}
              checked={autoBackupSaves}
              onChange={e => setAutoBackupSaves(e.target.checked)}
            />
          </SettingRow>
          </ToolToggleCard>
          {isWindows && (
          <>
          <ToolToggleCard Icon={ShieldCheck}>
          <SettingRow
            label={t('Lancer les jeux dans Sandboxie-Plus')}
            description={
              <>
                {t("Chaque jeu tourne dans sa propre sandbox : ce qu'il écrit hors de son dossier (AppData, registre) y est isolé au lieu de polluer Windows. Son dossier reste en accès direct (sauvegardes locales, patchs). Ce n'est pas une machine virtuelle : ça limite les dégâts d'un exécutable douteux sans les rendre impossibles.")}
                {sandboxieStatus && (
                  <span className={`mt-2 block ${!sandboxieStatus.available && sandboxLaunch ? 'text-danger' : ''}`}>
                    {sandboxieStatus.available ? (
                      t('Sandboxie détecté : {path}', { path: sandboxieStatus.installDir ?? '' })
                    ) : (
                      <>
                        {sandboxLaunch ? t("Sandboxie-Plus n'est pas installé — les jeux ne pourront pas être lancés tant que ce sera le cas.") : t("Sandboxie-Plus n'est pas installé.")}{' '}
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 font-semibold text-accent hover:underline"
                          onClick={() => window.electronAPI.openExternal('https://sandboxie-plus.com/downloads/')}
                        >
                          <Download size={13} strokeWidth={2.5} />
                          {t('Télécharger')}
                        </button>
                      </>
                    )}
                  </span>
                )}
              </>
            }
          >
            <input
              type="checkbox"
              className="toggle"
              aria-label={t('Lancer les jeux dans Sandboxie-Plus')}
              checked={sandboxLaunch}
              onChange={e => setSandboxLaunch(e.target.checked)}
            />
          </SettingRow>
          </ToolToggleCard>
          <ToolGroup Icon={Flag} title="Locale Emulator" summary={t('Lance un jeu en locale japonaise sans changer celle du PC.')} status={<ReadyStatus ready={Boolean(localeEmulatorPath && leStatus?.installed)} />}>
          <SettingRow
            label={t('Dossier de Locale Emulator')}
            description={
              <>
                {t("Pour « Lancer en japonais » (page du jeu) : les jeux qui supposent un Windows japonais (textes illisibles, plantage au démarrage, fichiers mal nommés) tournent en locale japonaise sans changer celle du PC. Jeux 32 bits seulement. Lance une fois LEInstaller.exe après l'avoir décompressé.")}
                <span className={`mt-1 block ${localeEmulatorPath && leStatus && !leStatus.installed ? 'text-danger' : 'text-text-secondary'}`}>
                  {!localeEmulatorPath
                    ? t('Aucun dossier choisi.')
                    : !leStatus
                      ? localeEmulatorPath
                      : !leStatus.found
                        ? t('{path} — LEProc.exe introuvable', { path: localeEmulatorPath })
                        : leStatus.installed
                          ? t('{path} — prêt', { path: localeEmulatorPath })
                          : t('{path} — pas encore installé (lance LEInstaller.exe une fois)', { path: localeEmulatorPath })}
                </span>
                {!localeEmulatorPath && (
                  <button
                    type="button"
                    className="mt-1 inline-flex items-center gap-1 font-semibold text-accent hover:underline"
                    onClick={() => window.electronAPI.openExternal('https://github.com/xupefei/Locale-Emulator/releases')}
                  >
                    <Download size={13} strokeWidth={2.5} />
                    {t('Télécharger Locale Emulator')}
                  </button>
                )}
              </>
            }
          >
            <button
              type="button"
              onClick={async () => {
                const folder = await window.electronAPI.openFolderDialog();
                if (folder) setLocaleEmulatorPath(folder);
              }}
              className="btn"
            >
              <FolderOpen size={16} strokeWidth={2.25} />
              {t('Parcourir')}
            </button>
          </SettingRow>
          </ToolGroup>
          <ToolGroup Icon={ScanText} title="Textractor" summary={t("Extrait le texte d'un jeu pendant la partie.")} status={<ReadyStatus ready={Boolean(textractorPath && (textractorFound?.x86 || textractorFound?.x64))} />}>
          <SettingRow
            label={t('Dossier de Textractor')}
            description={
              <>
                {t('Pour « Lancer avec Textractor » (page du jeu) : le dossier de Textractor, avec ses sous-dossiers x86 et x64 (TextractorCLI.exe).')}
                <span className={`mt-1 block ${textractorPath && textractorFound && !textractorFound.x86 && !textractorFound.x64 ? 'text-danger' : 'text-text-secondary'}`}>
                  {!textractorPath
                    ? t('Aucun dossier choisi.')
                    : !textractorFound
                      ? textractorPath
                      : textractorFound.x86 || textractorFound.x64
                        ? `${textractorPath} — ${textractorFound.x86 && textractorFound.x64 ? t('32 et 64 bits') : textractorFound.x86 ? t('32 bits') : t('64 bits')}`
                        : t('{path} — TextractorCLI.exe introuvable', { path: textractorPath })}
                </span>
                {!textractorPath && (
                  <button
                    type="button"
                    className="mt-1 inline-flex items-center gap-1 font-semibold text-accent hover:underline"
                    onClick={() => window.electronAPI.openExternal('https://github.com/Artikash/Textractor/releases')}
                  >
                    <Download size={13} strokeWidth={2.5} />
                    {t('Télécharger Textractor')}
                  </button>
                )}
              </>
            }
          >
            <button
              type="button"
              onClick={async () => {
                const folder = await window.electronAPI.openFolderDialog();
                if (folder) setTextractorPath(folder);
              }}
              className="btn"
            >
              <FolderOpen size={16} strokeWidth={2.25} />
              {t('Parcourir')}
            </button>
          </SettingRow>
          <SettingRow label={t('Texte extrait par Textractor')} description={t("Le fil choisi dans l'overlay (Maj+Tab) part au presse-papiers (pour un dictionnaire ou un traducteur), dans un fichier du jour du dossier de travaux, ou les deux.")}>
            <div className="seg">
              {(
                [
                  ['clipboard', t('Presse-papiers')],
                  ['file', t('Fichier')],
                  ['both', t('Les deux')]
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="seg-opt">
                  <input type="radio" name="textractorOutput" checked={textractorOutput === value} onChange={() => setTextractorOutput(value)} />
                  {label}
                </label>
              ))}
            </div>
          </SettingRow>
          </ToolGroup>
          <ToolGroup Icon={Bug} title="Cheat Engine" summary={t('Ouvre les tables de triche (.CT) des jeux.')} status={<ReadyStatus ready={Boolean(cheatEngineExe)} />}>
          <SettingRow
            label={t('Dossier de Cheat Engine')}
            description={
              <>
                {t('Pour les tables de triche (.CT) de la page du jeu : les ouvrir dans Cheat Engine, à la demande ou à chaque lancement du jeu.')}
                <span className={`mt-1 block ${cheatEngineExe === null ? 'text-danger' : 'text-text-secondary'}`}>
                  {cheatEngineExe === undefined
                    ? cheatEnginePath
                    : cheatEnginePath
                      ? cheatEngineExe
                        ? t('{path} — prêt', { path: cheatEnginePath })
                        : t('{path} — Cheat Engine.exe introuvable', { path: cheatEnginePath })
                      : cheatEngineExe
                        ? t('Détecté automatiquement : {path}', { path: cheatEngineExe })
                        : t('Aucun dossier choisi, et Cheat Engine introuvable dans Program Files.')}
                </span>
                {cheatEngineExe === null && !cheatEnginePath && (
                  <button
                    type="button"
                    className="mt-1 inline-flex items-center gap-1 font-semibold text-accent hover:underline"
                    onClick={() => window.electronAPI.openExternal('https://www.cheatengine.org/downloads.php')}
                  >
                    <Download size={13} strokeWidth={2.5} />
                    {t('Télécharger Cheat Engine')}
                  </button>
                )}
              </>
            }
          >
            <button
              type="button"
              onClick={async () => {
                const folder = await window.electronAPI.openFolderDialog();
                if (folder) setCheatEnginePath(folder);
              }}
              className="btn"
            >
              <FolderOpen size={16} strokeWidth={2.25} />
              {t('Parcourir')}
            </button>
          </SettingRow>
          {window.electronAPI.platform === 'win32' && <CheatAutorunRow cheatEnginePath={settings.cheatEnginePath ?? ''} />}
          </ToolGroup>
          </>
          )}
          <ToolToggleCard Icon={PackageOpen}>
          <SettingRow
            label={t("Extracteur d'images RPG Maker")}
            description={t('Ajoute « Extraire images et sons » sur la page des jeux RPG Maker MV / MZ chiffrés (.rpgmvp, .png_, .ogg_…) : les fichiers sont déchiffrés dans le dossier de travaux du jeu, jamais dans le dossier du jeu.')}
          >
            <input type="checkbox" className="toggle" aria-label={t("Extracteur d'images RPG Maker")} checked={rpgMakerExtractor} onChange={e => setRpgMakerExtractor(e.target.checked)} />
          </SettingRow>
          </ToolToggleCard>
          </>
        )}

        {section === 'clicker' && (
          <>
            <ToolToggleCard Icon={PanelsTopLeft}>
              <SettingRow
                label={t("Activer l'overlay (Maj+Tab)")}
                description={t("Affiche par-dessus le jeu : temps de session, temps de jeu total, et une case par outil pour l'ajouter à ce jeu. Fenêtré ou plein écran sans bordure seulement (pas le plein écran exclusif). Maj+Tab n'est pris que pendant la partie.")}
              >
                <input type="checkbox" className="toggle" aria-label={t('Overlay en jeu')} checked={overlayEnabled} onChange={e => setOverlayEnabled(e.target.checked)} />
              </SettingRow>
            </ToolToggleCard>

            {isWindows && (
            <>
            <ToolGroup Icon={MousePointerClick} title={t('Auto-clicker')} summary={t('Clics à intervalle régulier, au curseur ou sur un point fixe — raccourci {hotkey}.', { hotkey: autoClicker.hotkey })} status={<OnOff on={autoClicker.enabled} />}>
              <AutoClickerSettings value={autoClicker} onChange={setAutoClicker} isDirty={clickerDirty} />
            </ToolGroup>

            <ToolGroup Icon={ScanEye} title={t('Détecteur de rythme')} summary={t('Clique (ou appuie sur une touche) quand une note passe dans une zone — raccourci {hotkey}.', { hotkey: pixelTrigger.hotkey })} status={<OnOff on={pixelTrigger.enabled} />}>
              <PixelTriggerSettings value={pixelTrigger} onChange={setPixelTrigger} clickerHotkey={autoClicker.hotkey} isDirty={triggerDirty} />
            </ToolGroup>

            <ToolGroup Icon={Clapperboard} title={t('Enregistreur de macros')} summary={t('Enregistre clics et touches dans le jeu, puis les rejoue — {record} enregistre, {play} rejoue.', { record: macroRecorder.recordHotkey, play: macroRecorder.playHotkey })} status={<OnOff on={macroRecorder.enabled} />}>
              <MacroSettings value={macroRecorder} onChange={setMacroRecorder} takenHotkeys={[autoClicker.hotkey, pixelTrigger.hotkey, ocrTranslate.hotkey, screenshot.hotkey]} isDirty={macroDirty} />
            </ToolGroup>

            <ToolToggleCard Icon={Keyboard}>
              <SettingRow
                label={t('Activer le remappage des touches')}
                description={t("Les touches se choisissent sur la page de chaque jeu. Elles ne changent que pendant une partie lancée depuis DLSGM, quand le jeu est au premier plan. Un jeu lancé en administrateur ne les reçoit pas si DLSGM ne l'est pas.")}
              >
                <input type="checkbox" className="toggle" aria-label={t('Activer le remappage des touches')} checked={Boolean(keyRemapEnabled)} onChange={e => setKeyRemapEnabled(e.target.checked)} />
              </SettingRow>
            </ToolToggleCard>

            <ToolGroup Icon={Languages} title={t("Traduction à l'écran")} summary={t('Lit le texte du jeu (OCR de Windows) et affiche sa traduction par-dessus — raccourci {hotkey}.', { hotkey: ocrTranslate.hotkey })} status={<OnOff on={ocrTranslate.enabled} />}>
              <OcrSettings
                value={ocrTranslate}
                onChange={setOcrTranslate}
                takenHotkeys={[autoClicker.hotkey, pixelTrigger.hotkey, macroRecorder.recordHotkey, macroRecorder.playHotkey, screenshot.hotkey]}
                isDirty={ocrDirty}
              />
            </ToolGroup>

            <ToolGroup Icon={Camera} title={t("Captures d'écran")} summary={t('La fenêtre du jeu seule, dans le dossier de travaux du jeu (captures/) — raccourci {hotkey}.', { hotkey: screenshot.hotkey })} status={<OnOff on={screenshot.enabled} />}>
              <SettingRow
                label={t('Activer les captures')}
                description={t("Pendant une partie lancée depuis DLSGM, le raccourci capture la fenêtre du jeu (pas tout l'écran) dans <travaux>/<ID>/captures/ : jamais envoyées en partage réseau, gardées si le jeu est supprimé. Galerie sur la page du jeu et dans l'overlay. Les témoins et fenêtres de DLSGM n'apparaissent pas sur les captures.")}
              >
                <input type="checkbox" className="toggle" aria-label={t('Activer les captures')} checked={screenshot.enabled} onChange={e => setScreenshot({ ...screenshot, enabled: e.target.checked })} />
              </SettingRow>
              <SettingRow label={t('Raccourci')} description={t('Différent de ceux des autres outils.')}>
                <Select
                  value={screenshot.hotkey}
                  options={HOTKEY_OPTIONS.filter(o => ![autoClicker.hotkey, pixelTrigger.hotkey, macroRecorder.recordHotkey, macroRecorder.playHotkey, ocrTranslate.hotkey].some(k => k.toLowerCase() === o.value.toLowerCase()))}
                  onChange={hotkey => setScreenshot({ ...screenshot, hotkey })}
                  aria-label={t('Raccourci de capture')}
                  className="w-[150px]"
                />
              </SettingRow>
            </ToolGroup>
            </>
            )}
          </>
        )}

        {section === 'collections' && (
          <CollectionsSettings
            collections={collections}
            onCollectionsChange={setCollections}
            homeShelves={homeShelves}
            onHomeShelvesChange={setHomeShelves}
            games={games}
            genreNames={genreNames}
            onUpdateGame={onUpdateGame}
            getWorkImageSrc={getWorkImageSrc}
            initialExpandedId={initialCollectionId}
          />
        )}
        {section === 'collections' && (
          <div className="mt-6 border-t border-divider">
            <GenreTranslationsEditor translations={genreTranslations} libraryGenres={allGenres} onSetTranslation={onSetGenreTranslation} />
          </div>
        )}

        {section === 'storage' && (
          <>
          <BulkMetadataUpdate onDone={onMetadataUpdated} />
          <SettingRow
            label={t('Cache images')}
            description={t('Supprime et retélécharge toutes les jaquettes et images depuis DLsite. Irréversible, et peut prendre du temps.')}
          >
            <button type="button" onClick={handleResetImages} disabled={isResettingImages} className="btn">
              {isResettingImages ? t('Réinitialisation en cours…') : t('Réinitialiser')}
            </button>
          </SettingRow>
          <section ref={healthRef} className="mt-6 scroll-mt-4">
            <LibraryHealth
              nameOf={gameId => (games.find(game => game.id === gameId)?.data.work_name as string | undefined) || gameId}
              onOpenGame={onOpenGame}
              onChooseExecutable={onChooseExecutable}
              onChanged={onLibraryChanged}
            />
          </section>
          </>
        )}

        {section === 'updates' && (
          <>
          <UpdateCheck />
          <SettingRow
            label={t('Rechercher une mise à jour au démarrage')}
            description={t("Quelques secondes après le lancement, DLSGM regarde sur GitHub si une nouvelle version existe et propose de l'installer (version installée) ou la signale (version portable). Rien n'est téléchargé sans votre accord.")}
          >
            <input
              type="checkbox"
              className="toggle"
              aria-label={t('Rechercher une mise à jour au démarrage')}
              checked={checkUpdatesOnStartup}
              onChange={e => setCheckUpdatesOnStartup(e.target.checked)}
            />
          </SettingRow>
          <SettingRow
            label={t('DLSGM sur GitHub')}
            description={t('Code source, notes de version et téléchargements de toutes les versions.')}
          >
            <button type="button" className="btn btn-ghost" onClick={() => window.electronAPI.openExternal('https://github.com/Matty-H/DLSGM')}>
              <ExternalLink size={15} />
              {t('Ouvrir sur GitHub')}
            </button>
          </SettingRow>
          <SettingRow
            label={t('Mode développeur')}
            description={t('Fait apparaître des réglages avancés réservés aux développeurs. En le désactivant, ils sont coupés.')}
          >
            <input
              type="checkbox"
              className="toggle"
              aria-label={t('Mode développeur')}
              checked={developerMode}
              onChange={e => setDeveloperMode(e.target.checked)}
            />
          </SettingRow>
          </>
        )}

        </div>
      </div>
    </div>
  );
}
