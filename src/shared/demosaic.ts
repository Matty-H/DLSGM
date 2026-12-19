/**
 * Plugins de UniversalUnityDemosaics (BepInEx 5) proposés par DLSGM. Module
 * sans import : compilé par tsc pour main, empaqueté par Vite pour le renderer.
 *
 * Le README du projet dit d'en copier UN, d'essayer, puis d'en changer si
 * rien ne se passe ; certains se combinent. ShaderReplaceDemosaic n'est pas
 * proposé : il ne fait rien sans « Replacement shader name », réglé à la main.
 * Les libellés affichés sont dans `renderer/lib/gameTools.ts` (traduction).
 */
export const DEMOSAIC_DLLS = [
  'DumbRendererDemosaic.dll',
  'CombinedMeshDemosaic.dll',
  'MaterialReplaceDemosaic.dll',
  'DumbTypeDemosaic.dll',
  'CubismModelDemosaic.dll'
] as const;

/** Seul plugin du projet pour les jeux IL2CPP (BepInEx 6, .NET 6). */
export const DEMOSAIC_IL2CPP_DLL = 'DumbRendererDemosaic_Il2Cpp_net6.dll';

export const isDemosaicDll = (dll: unknown): dll is string => dll === DEMOSAIC_IL2CPP_DLL || (DEMOSAIC_DLLS as readonly unknown[]).includes(dll);
