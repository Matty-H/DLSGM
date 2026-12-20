import { useState, type ReactNode } from 'react';
import Select from '../Select/Select';
import {
  TRANSLATION_LANGUAGES,
  applyUserPatch,
  availableDemosaicPlugins,
  canInstallAutoTranslator,
  canInstallDemosaic,
  installAutoTranslator,
  installDemosaic,
  uninstallLastPatch,
  type GameToolsInfo,
  type InstalledPatch
} from '../../lib/gameTools.js';
import { t, tr, uiLocale } from '../../lib/i18n.js';

export interface GamePatchesProps {
  gameId: string;
  info: GameToolsInfo;
  isWindows: boolean;
  /** Action en cours (désactive tout le reste) ; `run` l'exécute et met `info` à jour. */
  busy: string | null;
  run: (label: string, action: () => Promise<GameToolsInfo | null>) => void;
  error: ReactNode;
}

/** Nom affiché d'un patch installé. */
function patchLabel(patch: InstalledPatch): string {
  return patch.kind === 'debug' ? t("Mode debug Ren'Py") : patch.name;
}

/**
 * Tuile « Patchs » de la page d'un jeu, en deux temps : ce qui est installé
 * (avec le seul patch qu'on peut retirer : le dernier), puis ce qu'on peut
 * ajouter (BepInEx pour Unity, ou un patch à soi).
 */
export default function GamePatches({ gameId, info, isWindows, busy, run, error }: GamePatchesProps) {
  const [language, setLanguage] = useState('en');
  const [demosaicDll, setDemosaicDll] = useState('');
  const demosaicChoices = availableDemosaicPlugins(info);
  // Le plugin choisi vient d'être installé (ou retiré) : retomber sur un choix possible.
  const selectedDemosaic = demosaicChoices.find(p => p.dll === demosaicDll) ?? demosaicChoices[0];
  const lastPatch = info.patches[info.patches.length - 1];
  const showTranslator = canInstallAutoTranslator(info);
  const showDemosaic = isWindows && canInstallDemosaic(info) && demosaicChoices.length > 0;
  const il2cpp = info.engine.engine === 'unity' && info.engine.unityBackend === 'il2cpp';
  const disabled = busy !== null;

  return (
    <>
      <h4 className="section-title m-0">{t('Patchs')}</h4>

      <section aria-label={t('Installés')}>
        <div className="mb-1.5 text-[12px] text-text-muted">{t('Installés')}</div>
        {info.patches.length === 0 ? (
          <p className="m-0 text-text-secondary">{t('Aucun patch installé.')}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {info.patches.map(patch => {
              const isLast = patch === lastPatch;
              return (
                <li key={patch.id} className="flex items-center justify-between gap-2 rounded-sm bg-bg-deep px-2.5 py-1.5">
                  <span className="min-w-0 truncate" title={patch.name}>
                    {patchLabel(patch)}
                    <span className="text-text-secondary"> · {new Date(patch.installedAt).toLocaleDateString(uiLocale())}</span>
                  </span>
                  {isLast && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => run('uninstall', () => uninstallLastPatch(gameId))}
                      className="btn btn-ghost flex-shrink-0 px-2 py-1 text-[13px]"
                    >
                      {busy === 'uninstall' ? t('Désinstallation…') : t('Retirer')}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {info.patches.length > 1 && (
          <p className="mt-1 text-text-secondary">{t("Les patchs se retirent du plus récent au plus ancien : retire d'abord celui du dessus.")}</p>
        )}
      </section>

      <section aria-label={t('Ajouter')} className="flex flex-col gap-3">
        <div className="text-[12px] text-text-muted">{t('Ajouter')}</div>

        {il2cpp && <p className="m-0 text-text-secondary">{t('Unity IL2CPP : traduction auto non prise en charge (nécessite BepInEx 6).')}</p>}

        {showTranslator && (
          <div>
            <div>{t('Traduction automatique')}</div>
            <p className="m-0 mb-1.5 text-text-secondary">{t("Traduit le texte du jeu à la volée (BepInEx + XUnity, jeux Unity Mono).")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={language}
                options={TRANSLATION_LANGUAGES.map(l => ({ value: l.code, label: tr(l.label) }))}
                onChange={setLanguage}
                aria-label={t('Langue de traduction')}
                className="w-auto flex-1 text-[13px]"
                disabled={disabled}
              />
              <button type="button" disabled={disabled} onClick={() => run('translate', () => installAutoTranslator(gameId, language))} className="btn text-[13px]">
                {busy === 'translate' ? t('Installation…') : t('Installer')}
              </button>
            </div>
          </div>
        )}

        {showDemosaic && selectedDemosaic && (
          <div>
            <div>{t('Démosaïque')}</div>
            <p className="m-0 mb-1.5 text-text-secondary">
              {tr(selectedDemosaic.hint)} {t("Essaie un plugin ; sans effet, retire-le et prends-en un autre. Ajoute BepInEx s'il manque.")}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={selectedDemosaic.dll}
                options={demosaicChoices.map(p => ({ value: p.dll, label: tr(p.label) }))}
                onChange={setDemosaicDll}
                aria-label={t('Plugin de démosaïque')}
                className="w-auto flex-1 text-[13px]"
                disabled={disabled}
              />
              <button type="button" disabled={disabled} onClick={() => run('demosaic', () => installDemosaic(gameId, selectedDemosaic.dll))} className="btn text-[13px]">
                {busy === 'demosaic' ? t('Installation…') : t('Installer')}
              </button>
            </div>
          </div>
        )}

        <div>
          <div>{t('Mon patch')}</div>
          <p className="m-0 mb-1.5 text-text-secondary">{t('Applique un patch que tu as déjà (décensure, traduction…) par-dessus le jeu. Il pourra être retiré.')}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={disabled} onClick={() => run('zip', () => applyUserPatch(gameId, 'zip'))} className="btn text-[13px]">
              {busy === 'zip' ? t('Application…') : t('Un .zip…')}
            </button>
            <button type="button" disabled={disabled} onClick={() => run('folder', () => applyUserPatch(gameId, 'folder'))} className="btn text-[13px]">
              {busy === 'folder' ? t('Application…') : t('Un dossier…')}
            </button>
          </div>
        </div>
      </section>
      {error}
    </>
  );
}
