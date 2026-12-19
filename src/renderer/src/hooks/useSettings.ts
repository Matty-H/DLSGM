import { useCallback, useEffect, useState } from 'react';
import { loadSettings, saveSettings as persistSettings } from '../lib/settings.js';
import type { CustomTheme } from '../../../shared/themes';
import type { SuperPanicSettings, AutoClickerSettings, GameCollection, HomeShelfPrefs, MacroRecorderSettings, OcrTranslateSettings, PixelTriggerSettings, ScreenshotSettings } from '../../../shared/ipc-types';

export interface AppSettings {
  destinationFolder: string;
  refreshRate: number;
  language: string;
  blurAdultContent: boolean;
  /** Animations de l'interface (hooks/animations.ts) ; absent = activées. */
  animations?: boolean;
  /** Vignettes des jeux Steam au format paysage (lib/cardLayout) ; absent = activé. */
  steamCardRatio?: boolean;
  sandboxLaunch: boolean;
  startFullscreen: boolean;
  lanSharePort: number;
  dlsiteProxy: string;
  vpnMode?: import('../../../shared/vpn').VpnMode;
  collections: GameCollection[];
  homeShelves: Record<string, HomeShelfPrefs>;
  hideCompleted: boolean;
  playableOnly?: boolean;
  /** Suivre automatiquement les cercles de la bibliothèque (onglet Souhaits). */
  followLibraryCircles?: boolean;
  autoClicker: AutoClickerSettings;
  pixelTrigger: PixelTriggerSettings;
  overlayEnabled: boolean;
  autoBackupSaves: boolean;
  closeToTray: boolean;
  autoTrashImportedArchives?: boolean;
  autoImportSortedIds?: boolean;
  workspaceFolder: string;
  /** Autres dossiers de bibliothèque (le principal est destinationFolder). */
  extraLibraryFolders?: string[];
  macroRecorder: MacroRecorderSettings;
  keyRemapEnabled: boolean;
  textractorPath: string;
  textractorOutput: 'clipboard' | 'file' | 'both';
  rpgMakerExtractor: boolean;
  ocrTranslate: OcrTranslateSettings;
  localeEmulatorPath: string;
  cheatEnginePath: string;
  screenshot: ScreenshotSettings;
  superPanic: SuperPanicSettings;
  checkUpdatesOnStartup: boolean;
  /** Mode développeur : montre les réglages réservés aux développeurs (voir shared/ipc-types.ts). */
  developerMode?: boolean;
  /** `system` ou le code d'une langue (lib/i18n.ts). */
  uiLanguage: string;
  /** Thème de couleur (src/shared/themes.ts) : id d'une palette, `random` ou `turbo`. */
  theme?: string;
  /** Palettes perso : lues et enregistrées par le sélecteur de thème (`save-custom-themes`). */
  customThemes?: CustomTheme[];
  /** Assistant du premier lancement (voir shared/ipc-types.ts) ; absent des valeurs par défaut du renderer. */
  onboardingPending?: boolean;
  selectedSort: string;



}

/**
 * Charge/sauvegarde les paramètres de l'application. `settings` est `null`
 * tant que le chargement initial n'est pas terminé.
 */
export function useSettings() {
  const [settings, setSettings] = useState<AppSettings | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadSettings().then((loaded: AppSettings) => {
      if (!cancelled) setSettings(loaded);
    });
    // Auto-clicker / détecteur réglés depuis leur témoin (autre fenêtre) : sinon
    // un enregistrement ici remettrait les anciennes valeurs.
    const off = window.electronAPI.onSettingsChanged(() => {
      loadSettings().then((loaded: AppSettings) => {
        if (!cancelled) setSettings(prev => (prev ? { ...prev, autoClicker: loaded.autoClicker, pixelTrigger: loaded.pixelTrigger, checkUpdatesOnStartup: loaded.checkUpdatesOnStartup, destinationFolder: loaded.destinationFolder } : loaded));
      });
    });
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  const save = useCallback(async (next: AppSettings) => {
    setSettings(next);
    await persistSettings(next);
    // Relecture : main réécrit certaines valeurs à l'enregistrement (mot de
    // passe du proxy remplacé par un masque, chiffré à part).
    setSettings(await loadSettings());
  }, []);

  return { settings, save };
}
