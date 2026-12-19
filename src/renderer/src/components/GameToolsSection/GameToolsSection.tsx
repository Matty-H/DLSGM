import { useEffect, useState } from 'react';
import Select from '../Select/Select';
import SaveBackups from '../SaveBackups/SaveBackups';
import TextTools from './TextTools';
import CheatTables from './CheatTables';
import KeyRemapEditor from '../KeyRemapEditor/KeyRemapEditor';
import type { KeyMapping } from '../../../../shared/key-remap';
import RpgSaveEditor from './RpgSaveEditor';
import GameLocation from './GameLocation';
import {
  TRANSLATION_LANGUAGES,
  saveLocationLabel,
  applyUserPatch,
  canInstallAutoTranslator,
  canInstallDemosaic,
  availableDemosaicPlugins,
  DEMOSAIC_PLUGINS,
  installDemosaic,
  clearGameSandbox,
  describeEngine,
  getGameToolsInfo,
  installAutoTranslator,
  ipcErrorMessage,
  openSaveLocation,
  uninstallLastPatch,
  type GameToolsInfo
} from '../../lib/gameTools.js';
import { releaseLabel } from '../../lib/releaseInfo.js';
import { t, tr, uiLocale } from '../../lib/i18n.js';
import Trans from '../Trans/Trans';
import { Tile, useHiddenTiles } from '../TileGrid/TileGrid';
import { errorTile } from '../../lib/tileLayout.js';
import type { TileId } from '../../../../shared/game-page-layout';

export interface GameToolsSectionProps {
  gameId: string;
  /** Exécutable choisi : le changer peut changer le dossier d'installation détecté. */
  executablePath?: string;
  /** Jeu exclu de la sandbox Sandboxie (entrée de cache `sandboxDisabled`). */
  sandboxDisabled: boolean;
  onSandboxDisabledChange: (disabled: boolean) => void;
  /** Dernière session : rafraîchit la liste des copies des sauvegardes après une partie. */
  lastPlayed?: string;
  /** Lancer avec Textractor (entrée de cache `textractorEnabled`). */
  textractorEnabled: boolean;
  onTextractorEnabledChange: (enabled: boolean) => void;
  localeEmulator: boolean;
  onLocaleEmulatorChange: (enabled: boolean) => void;
  /** Mode debug RPG Maker MV/MZ (entrée de cache `debugMode`) ; Ren'Py passe par un patch. */
  debugMode: boolean;
  onDebugModeChange: (enabled: boolean) => void;
  /** Table Cheat Engine ouverte au lancement (entrée `cheatTableAuto`, vide : aucune). */
  cheatTableAuto: string;
  onCheatTableAutoChange: (name: string) => void;
  /** Profil de touches du jeu (entrée de cache `keyRemap`). */
  keyRemap: KeyMapping[];
  onKeyRemapChange: (mappings: KeyMapping[]) => void;
}

const LABEL_CLASS = 'text-[12px] text-text-muted';
// Une tuile par outil, placée par la grille de la page du jeu (TileGrid) ; un
// outil qui n'affiche rien pour ce jeu ne laisse pas de tuile vide.
const TILE_CLASS = 'flex flex-col gap-4 text-[13px]';

/**
 * Moteur détecté, emplacements de sauvegarde, et patchs réversibles
 * (traduction automatique BepInEx + XUnity pour Unity Mono, patchs .zip ou
 * dossier fournis par l'utilisateur — décensure, traduction...), et sandbox
 * Sandboxie quand le lancement en sandbox est activé dans les paramètres.
 * Rend une tuile par outil, sans conteneur : à placer dans une TileGrid.
 */
export default function GameToolsSection({
  gameId,
  executablePath,
  sandboxDisabled,
  onSandboxDisabledChange,
  lastPlayed,
  textractorEnabled,
  onTextractorEnabledChange,
  localeEmulator,
  onLocaleEmulatorChange,
  debugMode,
  onDebugModeChange,
  cheatTableAuto,
  onCheatTableAutoChange,
  keyRemap,
  onKeyRemapChange
}: GameToolsSectionProps) {
  const [info, setInfo] = useState<GameToolsInfo | null>(null);
  // Erreur et tuile d'où elle vient : affichée là où l'action a été faite.
  const [error, setError] = useState<{ tile: TileId; message: string } | null>(null);
  const hiddenTiles = useHiddenTiles();
  const [busy, setBusy] = useState<string | null>(null);
  const [language, setLanguage] = useState('en');
  const [demosaicDll, setDemosaicDll] = useState(DEMOSAIC_PLUGINS[0].dll);
  // Sauvegarde modifiée par l'éditeur : la liste des copies (nouvelle copie « Avant modification ») est à relire.
  const [savesVersion, setSavesVersion] = useState(0);
  // Jeu déplacé vers un autre dossier de bibliothèque : chemins (sauvegardes, patchs) à relire.
  const [locationVersion, setLocationVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setInfo(null);
    setError(null);
    getGameToolsInfo(gameId)
      .then(result => !cancelled && setInfo(result))
      .catch(err => !cancelled && setError({ tile: 'engine', message: ipcErrorMessage(err) }));
    return () => {
      cancelled = true;
    };
  }, [gameId, executablePath, lastPlayed, locationVersion]);

  const errorIn = (tile: TileId) =>
    error && errorTile(error.tile, hiddenTiles) === tile ? <p className="text-danger">{error.message}</p> : null;

  const run = async (tile: TileId, label: string, action: () => Promise<GameToolsInfo | null>) => {
    setBusy(label);
    setError(null);
    try {
      const result = await action();
      if (result) setInfo(result);
    } catch (err) {
      setError({ tile, message: ipcErrorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const handleClearSandbox = () => {
    const confirmed = window.confirm(
      t("Vider la sandbox de ce jeu ? Tout ce qu'il a écrit hors de son dossier (configuration, sauvegardes dans AppData, registre) sera définitivement supprimé. Son dossier n'est pas touché.")
    );
    if (confirmed) run('sandbox', 'clear-sandbox', () => clearGameSandbox(gameId));
  };

  const lastPatch = info?.patches[info.patches.length - 1];
  const demosaicChoices = info ? availableDemosaicPlugins(info) : [];
  // Le plugin choisi vient d'être installé (ou retiré) : retomber sur un choix possible.
  if (demosaicChoices.length > 0 && !demosaicChoices.some(p => p.dll === demosaicDll)) setDemosaicDll(demosaicChoices[0].dll);
  const isWindows = window.electronAPI.platform === 'win32';
  const isRpgMakerWeb = info?.engine.engine === 'rpgmaker-mv' || info?.engine.engine === 'rpgmaker-mz';
  const renpyDebug = Boolean(info?.patches.some(patch => patch.kind === 'debug'));
  const sandboxed = info !== null && info.sandbox.globallyEnabled && !sandboxDisabled;
  const engineDetails = info ? describeEngine(info) : '';

  return (
    <>
      <Tile id="engine" className={TILE_CLASS}>
      <div>
        <h4 className="section-title m-0 mb-2">{t('Moteur')}</h4>
        {info ? (
          <div>
            {info.engine.label}
            {engineDetails && <span className="text-text-secondary"> · {engineDetails}</span>}
          </div>
        ) : (
          !error && <div className="text-text-secondary">{t('Analyse…')}</div>
        )}
      </div>

      {info?.install && (
        <div>
          <div className={LABEL_CLASS}>{t('Installé depuis')}</div>
          <div className="min-w-0 truncate" title={info.install.source}>
            {info.install.source}
            {releaseLabel(info.install) && <span className="text-text-secondary"> · {releaseLabel(info.install)}</span>}
          </div>
          {info.install.date && (
            <div className="text-text-secondary">{t('le {date}', { date: new Date(info.install.date).toLocaleDateString(uiLocale()) })}</div>
          )}
        </div>
      )}

      <GameLocation gameId={gameId} onMoved={() => setLocationVersion(v => v + 1)} />
      {errorIn('engine')}
      </Tile>

      {info && info.saveLocations.length > 0 && (
        <Tile id="saves" className={TILE_CLASS}>
        <div>
          <h4 className="section-title m-0 mb-2">{t('Sauvegardes')}</h4>
          {info.saveLocations.map((location, index) => (
            <div key={location.path} className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate" title={location.path}>
                {saveLocationLabel(location.label)}
                {!location.exists && <span className="text-text-secondary"> {t('(pas encore créé)')}</span>}
              </span>
              {location.exists && !location.registry && (
                <button type="button" onClick={() => openSaveLocation(gameId, index)} className="btn btn-ghost flex-shrink-0 px-2 py-1 text-[13px]">
                  {t('Ouvrir')}
                </button>
              )}
            </div>
          ))}
        </div>
        <SaveBackups gameId={gameId} lastPlayed={lastPlayed} refreshKey={savesVersion} />
        </Tile>
      )}

      {info && isWindows && (isRpgMakerWeb || info.engine.engine === 'renpy') && (
        <Tile id="debug" className={TILE_CLASS}>
          <h4 className="section-title m-0 mb-2">{t('Mode debug')}</h4>
          <label className="flex cursor-pointer items-center justify-between gap-3">
            {isRpgMakerWeb ? t('Lancer en mode test') : t('Console et passage du texte non lu')}
            <input
              type="checkbox"
              className="toggle"
              disabled={busy !== null}
              checked={isRpgMakerWeb ? debugMode : renpyDebug}
              onChange={e => {
                const enabled = e.target.checked;
                if (isRpgMakerWeb) onDebugModeChange(enabled);
                else run('debug', 'debug', () => window.electronAPI.setRenpyDebug(gameId, enabled));
              }}
            />
          </label>
          <p className="mt-1 text-text-secondary">
            {isRpgMakerWeb
              ? t("Menu de debug F9 sur la carte (interrupteurs, variables, téléportation), outils de développement F8 si le jeu les inclut. Rien n'est modifié dans le dossier du jeu.")
              : t("Console développeur (Maj+O), menu développeur (Maj+D) et passage du texte non lu. Un petit script est ajouté dans game/, retiré en décochant.")}
          </p>
          {errorIn('debug')}
        </Tile>
      )}

      {(info?.engine.engine === 'rpgmaker-mv' || info?.engine.engine === 'rpgmaker-mz') && (
        <Tile id="rpgsave" className={TILE_CLASS}>
          <RpgSaveEditor gameId={gameId} lastPlayed={lastPlayed} onSaved={() => setSavesVersion(v => v + 1)} />
        </Tile>
      )}

      <Tile id="text" className={TILE_CLASS}>
      <TextTools
        gameId={gameId}
        info={info}
        textractorEnabled={textractorEnabled}
        onTextractorEnabledChange={onTextractorEnabledChange}
        localeEmulator={localeEmulator}
        onLocaleEmulatorChange={onLocaleEmulatorChange}
        sandboxed={sandboxed}
      />
      {errorIn('text')}
      </Tile>

      {isWindows && (
        <Tile id="cheat" className={TILE_CLASS}>
          <CheatTables gameId={gameId} autoTable={cheatTableAuto} onAutoTableChange={onCheatTableAutoChange} />
          {errorIn('cheat')}
        </Tile>
      )}

      {info?.sandbox.globallyEnabled && (
        <Tile id="sandbox" className={TILE_CLASS}>
          <h4 className="section-title m-0 mb-2">{t('Sandbox')}</h4>
          <label className="flex cursor-pointer items-center justify-between gap-3">
            {t('Lancer ce jeu dans Sandboxie')}
            <input type="checkbox" className="toggle" checked={!sandboxDisabled} onChange={e => onSandboxDisabledChange(!e.target.checked)} />
          </label>
          {sandboxed && !info.sandbox.available && (
            <p className="mt-1 text-danger">{t('Sandboxie-Plus introuvable : le jeu ne pourra pas être lancé.')}</p>
          )}
          {sandboxed && info.sandbox.available && (
            <>
              <p className="mt-1 text-text-secondary">
                <Trans
                  text={t('Sandbox {box}. Les sauvegardes écrites hors du dossier du jeu (AppData, registre) y sont isolées : les emplacements ci-dessus peuvent sembler vides.')}
                  values={{ box: <span className="font-mono">{info.sandbox.boxName}</span> }}
                />
              </p>
              <button type="button" disabled={busy !== null} onClick={handleClearSandbox} className="btn btn-ghost mt-1 px-2 py-1 text-[13px]">
                {busy === 'clear-sandbox' ? t('Nettoyage…') : t('Vider la sandbox')}
              </button>
            </>
          )}
          {errorIn('sandbox')}
        </Tile>
      )}

      {info && (
        <Tile id="patches" className={TILE_CLASS}>
          <h4 className="section-title m-0 mb-2">{t('Patchs')}</h4>

          {canInstallAutoTranslator(info) && (
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Select
                value={language}
                options={TRANSLATION_LANGUAGES.map(l => ({ value: l.code, label: tr(l.label) }))}
                onChange={setLanguage}
                aria-label={t('Langue de traduction')}
                className="w-auto flex-1 text-[13px]"
                disabled={busy !== null}
              />
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => run('patches', 'translate', () => installAutoTranslator(gameId, language))}
                className="btn text-[13px]"
              >
                {busy === 'translate' ? t('Installation…') : t('Traduction auto (BepInEx)')}
              </button>
            </div>
          )}
          {isWindows && canInstallDemosaic(info) && demosaicChoices.length > 0 && (
            <div className="mb-2">
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={demosaicDll}
                  options={demosaicChoices.map(p => ({ value: p.dll, label: tr(p.label) }))}
                  onChange={setDemosaicDll}
                  aria-label={t('Plugin de démosaïque')}
                  className="w-auto flex-1 text-[13px]"
                  disabled={busy !== null}
                />
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => run('patches', 'demosaic', () => installDemosaic(gameId, demosaicDll))}
                  className="btn text-[13px]"
                >
                  {busy === 'demosaic' ? t('Installation…') : t('Démosaïque (BepInEx)')}
                </button>
              </div>
              <p className="mt-1 text-text-secondary">
                {tr(demosaicChoices.find(p => p.dll === demosaicDll)?.hint ?? '')}{' '}
                {t("Essaie un plugin ; sans effet, retire-le (« Retirer le dernier patch ») et prends-en un autre. Ajoute BepInEx s'il manque.")}
              </p>
            </div>
          )}
          {info.engine.engine === 'unity' && info.engine.unityBackend === 'il2cpp' && (
            <p className="mb-2 text-text-secondary">{t('Unity IL2CPP : traduction auto non prise en charge (nécessite BepInEx 6).')}</p>
          )}

          {info.patches.map(patch => (
            <div key={patch.id} className="mb-1 truncate rounded-sm bg-bg-deep px-2.5 py-1.5" title={patch.name}>
              {patch.kind === 'debug' ? t("Mode debug Ren'Py") : patch.name}
            </div>
          ))}

          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={busy !== null} onClick={() => run('patches', 'zip', () => applyUserPatch(gameId, 'zip'))} className="btn text-[13px]">
              {busy === 'zip' ? t('Application…') : t('Patch .zip…')}
            </button>
            <button type="button" disabled={busy !== null} onClick={() => run('patches', 'folder', () => applyUserPatch(gameId, 'folder'))} className="btn text-[13px]">
              {busy === 'folder' ? t('Application…') : t('Patch dossier…')}
            </button>
            {lastPatch && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => run('patches', 'uninstall', () => uninstallLastPatch(gameId))}
                className="btn btn-ghost text-[13px]"
                title={t('Désinstaller : {name}', { name: lastPatch.name })}
              >
                {busy === 'uninstall' ? t('Désinstallation…') : t('Retirer le dernier patch')}
              </button>
            )}
          </div>
          {errorIn('patches')}
        </Tile>
      )}

      {isWindows && (
        <Tile id="keys" className={TILE_CLASS}>
          <h4 className="section-title m-0">{t('Touches')}</h4>
          <KeyRemapEditor key={gameId} value={keyRemap} onChange={onKeyRemapChange} />
        </Tile>
      )}
    </>
  );
}
