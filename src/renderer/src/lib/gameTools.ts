import type { GameToolsInfo, InstalledPatch, SandboxieStatus, SaveBackup } from '../../../shared/ipc-types';
import { DEMOSAIC_DLLS, DEMOSAIC_IL2CPP_DLL } from '../../../shared/demosaic';
import { msg, t, tr, uiLocale } from './i18n.js';
/**
 * Outils par jeu (moteur, sauvegardes, patchs) : fines surcouches IPC, sans
 * DOM. Les erreurs sont propagées telles quelles, à charge du composant de
 * les afficher.
 */

export type { GameToolsInfo, InstalledPatch, SandboxieStatus, SaveBackup };

/** Clés de traduction : afficher avec tr(). */
export const BACKUP_REASON_LABELS: Record<SaveBackup['reason'], string> = {
  auto: msg('Auto'),
  manual: msg('Manuelle'),
  'pre-restore': msg('Avant restauration'),
  'pre-edit': msg('Avant modification')
};

/** Taille lisible (ex: "340 Ko", "1,2 Mo"). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${t('o')}`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} ${t('Ko')}`;
  return `${(bytes / 1024 / 1024).toLocaleString(uiLocale(), { maximumFractionDigits: 1 })} ${t('Mo')}`;
}

/**
 * Libellés d'emplacements de sauvegarde envoyés par main (game-tools.ts) :
 * identifiants stables en anglais (une restauration associe une copie à son
 * emplacement par ce libellé), traduits ici à l'affichage.
 */
const SAVE_LOCATION_LABELS: Record<string, string> = {
  Saves: msg('Sauvegardes'),
  'Saves (game)': msg('Sauvegardes (jeu)'),
  'Game folder (SaveNN)': msg('Dossier du jeu (SaveNN)'),
  'Godot (Roaming, dedicated folder)': msg('Godot (Roaming, dossier dédié)'),
  'Unreal (game)': msg('Unreal (jeu)'),
  'Unity (registry)': msg('Unity (registre)')
};

/** Libellé affiché d'un emplacement de sauvegarde (« … (sandbox) » compris). */
export function saveLocationLabel(label: string): string {
  const sandbox = label.endsWith(' (sandbox)');
  const base = sandbox ? label.slice(0, -' (sandbox)'.length) : label;
  const key = SAVE_LOCATION_LABELS[base];
  const shown = key ? tr(key) : base;
  return sandbox ? `${shown} (sandbox)` : shown;
}

/** Langues cibles proposées pour la traduction automatique (codes XUnity ; `label` : clé, tr()). */
export const TRANSLATION_LANGUAGES: { code: string; label: string }[] = [
  { code: 'en', label: msg('Anglais') },
  { code: 'fr', label: msg('Français') },
  { code: 'es', label: msg('Espagnol') },
  { code: 'de', label: msg('Allemand') },
  { code: 'zh-CN', label: msg('Chinois (simplifié)') },
  { code: 'ko', label: msg('Coréen') }
];

/** Le patch de traduction automatique ne s'applique qu'aux jeux Unity Mono. */
export function canInstallAutoTranslator(info: GameToolsInfo): boolean {
  return (
    info.engine.engine === 'unity' &&
    info.engine.unityBackend === 'mono' &&
    info.engine.arch !== null &&
    !info.patches.some(p => p.kind === 'auto-translator')
  );
}

/** Le démosaïque s'applique aux jeux Unity (Mono : BepInEx 5 ; IL2CPP : BepInEx 6 déjà dans le jeu). */
export function canInstallDemosaic(info: GameToolsInfo): boolean {
  return info.engine.engine === 'unity' && info.engine.unityBackend !== null;
}

/** Plugins de démosaïque (`label` et `hint` : clés, tr()), dans l'ordre à essayer. */
// La liste des DLL (et leur ordre) vient de `shared/demosaic.ts`, que main valide aussi : ici, seuls les textes.
const DEMOSAIC_TEXTS: Record<(typeof DEMOSAIC_DLLS)[number], { label: string; hint: string }> = {
  'DumbRendererDemosaic.dll': { label: msg('Standard (à essayer en premier)'), hint: msg('Désactive les objets de mosaïque. Marche avec le plus de jeux.') },
  'CombinedMeshDemosaic.dll': { label: msg('Maillages combinés'), hint: msg("Pour les jeux dont les mosaïques sont fondues dans d'autres maillages. À combiner avec Standard.") },
  'MaterialReplaceDemosaic.dll': { label: msg('Live2D'), hint: msg('Pour certains jeux Live2D où les autres plugins font disparaître les parties.') },
  'DumbTypeDemosaic.dll': { label: msg('Code du jeu'), hint: msg('Désactive les méthodes de mosaïque du code. Marche rarement, mais nécessaire pour certains jeux.') },
  'CubismModelDemosaic.dll': { label: msg('Cubism'), hint: msg("Pour les jeux qui utilisent le framework Cubism, si Standard ne suffit pas.") }
};

export const DEMOSAIC_PLUGINS: { dll: string; label: string; hint: string }[] = DEMOSAIC_DLLS.map(dll => ({ dll, ...DEMOSAIC_TEXTS[dll] }));

/** Le seul plugin des jeux IL2CPP. */
const DEMOSAIC_IL2CPP = {
  dll: DEMOSAIC_IL2CPP_DLL,
  label: msg('Standard IL2CPP'),
  hint: msg("Version IL2CPP du plugin Standard. Demande BepInEx 6 (IL2CPP) déjà installé dans le jeu : ajoute-le d'abord avec « Mon patch › Un .zip… ».")
};

/** Plugins de démosaïque pas encore installés sur ce jeu. */
export function availableDemosaicPlugins(info: GameToolsInfo): typeof DEMOSAIC_PLUGINS {
  const installed = new Set(info.patches.filter(p => p.kind === 'demosaic').flatMap(p => p.added.map(rel => rel.split(/[\\/]/).pop())));
  const candidates = info.engine.unityBackend === 'il2cpp' ? [DEMOSAIC_IL2CPP] : DEMOSAIC_PLUGINS;
  return candidates.filter(p => !installed.has(p.dll));
}

/** Ligne de détail du moteur (ex: "Mono · 2021.3.16f1 · x64"). */
export function describeEngine(info: GameToolsInfo): string {
  const { engine } = info;
  const parts: string[] = [];
  if (engine.unityBackend) parts.push(engine.unityBackend === 'il2cpp' ? 'IL2CPP' : 'Mono');
  if (engine.unityVersion) parts.push(engine.unityVersion);
  if (engine.arch) parts.push(engine.arch);
  return parts.join(' · ');
}

/** Message d'une erreur IPC, sans le préfixe technique ajouté par Electron. */
export function ipcErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

export const getGameToolsInfo = (gameId: string) => window.electronAPI.getGameToolsInfo(gameId);
export const openSaveLocation = (gameId: string, index: number) => window.electronAPI.openSaveLocation(gameId, index);
export const installAutoTranslator = (gameId: string, language: string) => window.electronAPI.installAutoTranslator(gameId, language);
export const installDemosaic = (gameId: string, dll: string) => window.electronAPI.installDemosaic(gameId, dll);
export const applyUserPatch = (gameId: string, source: 'zip' | 'folder') => window.electronAPI.applyUserPatch(gameId, source);
export const uninstallLastPatch = (gameId: string) => window.electronAPI.uninstallLastPatch(gameId);
export const listSaveBackups = (gameId: string) => window.electronAPI.listSaveBackups(gameId);
export const createSaveBackup = (gameId: string) => window.electronAPI.createSaveBackup(gameId);
export const restoreSaveBackup = (gameId: string, backupId: string) => window.electronAPI.restoreSaveBackup(gameId, backupId);
export const deleteSaveBackup = (gameId: string, backupId: string) => window.electronAPI.deleteSaveBackup(gameId, backupId);
export const getSandboxieStatus = () => window.electronAPI.getSandboxieStatus();

export const clearGameSandbox = (gameId: string) => window.electronAPI.clearGameSandbox(gameId);
