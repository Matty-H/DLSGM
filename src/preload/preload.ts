import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { ArchiveIdRequest, ArchiveImportProgress, AutoClickerStatus, DictionaryStatus, ElectronAPI, GameDiskUsage, MacroRecorderStatus, OcrView, TextractorView, PixelTriggerStatus, TriggerZonesView, LanReceiverStatus, LanTransferProgress, ChatEvent, UpdateDownloadProgress } from '../shared/ipc-types';
import type { ActiveTheme } from '../shared/themes';

/**
 * Expose les API sécurisées au processus de rendu. Typé contre `ElectronAPI`
 * (src/shared/ipc-types.ts) : toute divergence entre ce qui est exposé ici et
 * le contrat déclaré devient une erreur de compilation.
 */
const electronAPI: ElectronAPI = {
  // Infos App
  platform: process.platform,
  getUserDataPath: () => ipcRenderer.invoke('get-user-data-path'),

  // Gestion des paramètres
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  updateLanguage: (lang) => ipcRenderer.send('update-language', lang),

  // Gestion du cache (écritures par entrée, fusionnées côté main)
  getCache: () => ipcRenderer.invoke('get-cache'),
  updateCacheEntry: (gameId, patch) => ipcRenderer.invoke('update-cache-entry', gameId, patch),
  replaceCacheEntry: (gameId, data) => ipcRenderer.invoke('replace-cache-entry', gameId, data),
  deleteCacheEntry: (gameId) => ipcRenderer.invoke('delete-cache-entry', gameId),

  // Dialogue de dossier
  openFolderDialog: () => ipcRenderer.invoke('open-folder-dialog'),

  // Opérations système
  listGameFolders: () => ipcRenderer.invoke('list-game-folders'),
  getGameLocation: (gameId) => ipcRenderer.invoke('get-game-location', gameId),
  moveGameToFolder: (gameId, root) => ipcRenderer.invoke('move-game-to-folder', gameId, root),
  detectGamePlatforms: (gameIds) => ipcRenderer.invoke('detect-game-platforms', gameIds),
  searchDlsiteGames: (term, altNames) => ipcRenderer.invoke('search-dlsite-games', term, altNames),
  previewGame: gameId => ipcRenderer.invoke('preview-game', gameId),
  findSortableFolders: () => ipcRenderer.invoke('find-sortable-folders'),
  pickLooseFolder: () => ipcRenderer.invoke('pick-loose-folder'),
  setLooseDestination: (folderPath, root) => ipcRenderer.invoke('set-loose-destination', folderPath, root),
  revealLooseItem: (folderPath, name) => ipcRenderer.invoke('reveal-loose-item', folderPath, name),
  listLooseFolder: folderPath => ipcRenderer.invoke('list-loose-folder', folderPath),
  ignoreLooseItem: (folderPath, name) => ipcRenderer.invoke('ignore-loose-item', folderPath, name),
  countIgnoredItems: () => ipcRenderer.invoke('count-ignored-items'),
  restoreIgnoredItems: folderPath => ipcRenderer.invoke('restore-ignored-items', folderPath),
  importLooseItem: (folderPath, name, gameId, options) => ipcRenderer.invoke('import-loose-item', folderPath, name, gameId, options),
  compareLooseItem: (folderPath, name, gameId) => ipcRenderer.invoke('compare-loose-item', folderPath, name, gameId),
  replaceWithLooseItem: (folderPath, name, gameId, zipOld) => ipcRenderer.invoke('replace-with-loose-item', folderPath, name, gameId, zipOld),
  trashLooseItem: (folderPath, name) => ipcRenderer.invoke('trash-loose-item', folderPath, name),
  trashLooseFolder: folderPath => ipcRenderer.invoke('trash-loose-folder', folderPath),
  onLooseFolderProgress: callback => {
    const listener = (_event: unknown, percent: number) => callback(percent);
    ipcRenderer.on('loose-folder-progress', listener);
    return () => ipcRenderer.removeListener('loose-folder-progress', listener);
  },
  detectGameContent:(gameIds) => ipcRenderer.invoke('detect-game-content', gameIds),
  chooseSuperPanicTarget:() => ipcRenderer.invoke('choose-super-panic-target'),
  planLibraryMove: (target) => ipcRenderer.invoke('plan-library-move', target),
  moveLibrary: (target) => ipcRenderer.invoke('move-library', target),
  onLibraryMoveProgress: (callback) => {
    const listener = (_event: unknown, progress: Parameters<typeof callback>[0]) => callback(progress);
    ipcRenderer.on('library-move-progress', listener);
    return () => ipcRenderer.removeListener('library-move-progress', listener);
  },
  openGameFolder: (gameId) => ipcRenderer.invoke('open-game-folder', gameId),
  trashGameFolder: (gameId) => ipcRenderer.invoke('trash-game-folder', gameId),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  launchGame: (gameId) => ipcRenderer.invoke('launch-game', gameId),
  chooseGameExecutable: (gameId) => ipcRenderer.invoke('choose-game-executable', gameId),
  downloadGameImages: (gameId, metadata, options) => ipcRenderer.invoke('download-game-images', gameId, metadata, options),
  resetImageCache: () => ipcRenderer.invoke('reset-image-cache'),
  applyGameImages: (gameId, plan) => ipcRenderer.invoke('apply-game-images', gameId, plan),

  // Plein écran
  toggleFullscreen: () => ipcRenderer.invoke('toggle-fullscreen'),
  isFullscreen: () => ipcRenderer.invoke('is-fullscreen'),

  // Outils par jeu : moteur, sauvegardes, patchs réversibles
  getGameToolsInfo: (gameId) => ipcRenderer.invoke('get-game-tools-info', gameId),
  openSaveLocation: (gameId, index) => ipcRenderer.invoke('open-save-location', gameId, index),
  installAutoTranslator: (gameId, targetLanguage) => ipcRenderer.invoke('install-auto-translator', gameId, targetLanguage),
  installDemosaic: (gameId, dll) => ipcRenderer.invoke('install-demosaic', gameId, dll),
  applyUserPatch: (gameId, source) => ipcRenderer.invoke('apply-user-patch', gameId, source),
  uninstallLastPatch: (gameId) => ipcRenderer.invoke('uninstall-last-patch', gameId),
  setRenpyDebug: (gameId, enabled) => ipcRenderer.invoke('set-renpy-debug', gameId, enabled),

  // Liste de souhaits
  getWishlist: () => ipcRenderer.invoke('get-wishlist'),
  addToWishlist: (text) => ipcRenderer.invoke('add-to-wishlist', text),
  removeFromWishlist: (gameId) => ipcRenderer.invoke('remove-from-wishlist', gameId),
  getBrowserExtension: () => ipcRenderer.invoke('get-browser-extension'),
  installBrowserExtension: () => ipcRenderer.invoke('install-browser-extension'),
  uninstallBrowserExtension: () => ipcRenderer.invoke('uninstall-browser-extension'),
  revealBrowserExtension: () => ipcRenderer.invoke('reveal-browser-extension'),
  refreshWishlistItem: (gameId) => ipcRenderer.invoke('refresh-wishlist-item', gameId),
  getFollowedCircles: () => ipcRenderer.invoke('get-followed-circles'),
  followCircle: (makerId, site, name) => ipcRenderer.invoke('follow-circle', makerId, site, name),
  unfollowCircle: (makerId) => ipcRenderer.invoke('unfollow-circle', makerId),
  checkFollowedCircles: () => ipcRenderer.invoke('check-followed-circles'),
  onFollowedCirclesChanged: (callback) => {
    const listener = (_event: unknown, progress: Parameters<typeof callback>[0]) => callback(progress);
    ipcRenderer.on('followed-circles-changed', listener);
    return () => ipcRenderer.removeListener('followed-circles-changed', listener);
  },

  // Import d'archives

  importGameArchives: () => ipcRenderer.invoke('import-game-archives'),
  // Les chemins sont lus ici, jamais par la page : un `File` qui ne vient pas du disque donne ''.
  importDroppedArchives: files =>
    ipcRenderer.invoke('import-dropped-archives', Array.from(files).map(file => webUtils.getPathForFile(file)).filter(Boolean)),
  trashImportedArchives: (importIds) => ipcRenderer.invoke('trash-imported-archives', importIds),
  retryArchiveImport: (retryId, password, remember) => ipcRenderer.invoke('retry-archive-import', retryId, password, remember),
  onArchiveIdRequest: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, request: ArchiveIdRequest) => callback(request);
    ipcRenderer.on('archive-id-request', listener);
    return () => {
      ipcRenderer.removeListener('archive-id-request', listener);
    };
  },
  answerArchiveId: (requestId, gameId) => ipcRenderer.invoke('answer-archive-id', requestId, gameId),
  searchSteamGames: term => ipcRenderer.invoke('search-steam-games', term),
  listArchivePasswords: () => ipcRenderer.invoke('list-archive-passwords'),
  addArchivePassword: password => ipcRenderer.invoke('add-archive-password', password),
  removeArchivePassword: password => ipcRenderer.invoke('remove-archive-password', password),
  findMisnamedFolders: () => ipcRenderer.invoke('find-misnamed-folders'),
  renameMisnamedFolders: folders => ipcRenderer.invoke('rename-misnamed-folders', folders),
  findUnidentifiedFolders: () => ipcRenderer.invoke('find-unidentified-folders'),
  identifyFolder: (folderPath, gameId) => ipcRenderer.invoke('identify-folder', folderPath, gameId),
  checkLibraryHealth: () => ipcRenderer.invoke('check-library-health'),
  detectGameProblems: () => ipcRenderer.invoke('detect-game-problems'),
  onArchiveImportProgress: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: ArchiveImportProgress) => callback(progress);
    ipcRenderer.on('archive-import-progress', listener);
    return () => {
      ipcRenderer.removeListener('archive-import-progress', listener);
    };
  },

  snapshotCache: () => ipcRenderer.invoke('snapshot-cache'),

  testDlsiteConnection: () => ipcRenderer.invoke('test-dlsite-connection'),
  checkIp: () => ipcRenderer.invoke('check-ip'),

  // Dossier de travaux d'un jeu


  getGameWorkspace: (gameId) => ipcRenderer.invoke('get-game-workspace', gameId),
  openGameWorkspace: (gameId) => ipcRenderer.invoke('open-game-workspace', gameId),
  getWorkspaceRoot: () => ipcRenderer.invoke('get-workspace-root'),

  // Copies des sauvegardes


  listSaveBackups: (gameId) => ipcRenderer.invoke('list-save-backups', gameId),
  createSaveBackup: (gameId) => ipcRenderer.invoke('create-save-backup', gameId),
  restoreSaveBackup: (gameId, backupId) => ipcRenderer.invoke('restore-save-backup', gameId, backupId),
  deleteSaveBackup: (gameId, backupId) => ipcRenderer.invoke('delete-save-backup', gameId, backupId),


  // Sandbox Sandboxie-Plus
  getSandboxieStatus: () => ipcRenderer.invoke('get-sandboxie-status'),
  clearGameSandbox: (gameId) => ipcRenderer.invoke('clear-game-sandbox', gameId),

  // Récupération des métadonnées DLsite
  fetchGameMetadata: (gameId, options) => ipcRenderer.invoke('fetch-game-metadata', gameId, options),
  prepareVpnRetry: () => ipcRenderer.invoke('prepare-vpn-retry'),
  getGenreTranslations: () => ipcRenderer.invoke('get-genre-translations'),
  setGenreTranslation: (japanese, english) => ipcRenderer.invoke('set-genre-translation', japanese, english),


  // Échange de jeux en réseau local
  getLanReceiverStatus: () => ipcRenderer.invoke('get-lan-receiver-status'),
  startLanReceiver: (port) => ipcRenderer.invoke('start-lan-receiver', port),
  stopLanReceiver: () => ipcRenderer.invoke('stop-lan-receiver'),
  discoverLanPeers: () => ipcRenderer.invoke('discover-lan-peers'),
  sendGamesOverLan: (request) => ipcRenderer.invoke('send-games-over-lan', request),
  cancelLanSend: () => ipcRenderer.invoke('cancel-lan-send'),

  // Discussion en réseau local
  getChatStatus: () => ipcRenderer.invoke('get-chat-status'),
  getChatMessages: () => ipcRenderer.invoke('get-chat-messages'),
  sendChatMessage: (text) => ipcRenderer.invoke('send-chat-message', text),
  joinChat: (host, port) => ipcRenderer.invoke('join-chat', host, port),
  discoverChatPeers: () => ipcRenderer.invoke('discover-chat-peers'),
  setChatEnabled: (enabled) => ipcRenderer.invoke('set-chat-enabled', enabled),
  leaveChat: () => ipcRenderer.invoke('leave-chat'),
  setChatApi: (enabled) => ipcRenderer.invoke('set-chat-api', enabled),

  // Événements (du Main vers le Renderer)
  getOverlayState: () => ipcRenderer.invoke('get-overlay-state'),
  hideOverlay: () => ipcRenderer.invoke('hide-overlay'),
  setGameKeyRemap: (gameId, mappings) => ipcRenderer.invoke('set-game-key-remap', gameId, mappings),
  prepareKeyCapture: (gameId) => ipcRenderer.invoke('prepare-key-capture', gameId),
  captureGameKey: () => ipcRenderer.invoke('capture-game-key'),
  cancelKeyCapture: () => ipcRenderer.invoke('cancel-key-capture'),
  getAutoClickerStatus: () => ipcRenderer.invoke('auto-clicker-status'),
  captureCursorPosition: (delayMs) => ipcRenderer.invoke('capture-cursor-position', delayMs),
  onAutoClickerStatus: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, status: AutoClickerStatus) => callback(status);
    ipcRenderer.on('auto-clicker-status', listener);
    return () => {
      ipcRenderer.removeListener('auto-clicker-status', listener);
    };
  },
  onOverlayStateChanged: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('overlay-state-changed', listener);
    return () => {
      ipcRenderer.removeListener('overlay-state-changed', listener);
    };
  },
  onOverlayShown: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('overlay-shown', listener);
    return () => {
      ipcRenderer.removeListener('overlay-shown', listener);
    };
  },

  setClickerHudExpanded: (expanded) => ipcRenderer.invoke('set-clicker-hud-expanded', expanded),
  saveClickerQuickSettings: (patch) => ipcRenderer.invoke('save-clicker-quick-settings', patch),
  setGameAutoClicker: (gameId, enabled) => ipcRenderer.invoke('set-game-auto-clicker', gameId, enabled),
  onClickerHudExpanded: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, expanded: boolean) => callback(expanded);
    ipcRenderer.on('clicker-hud-expanded', listener);
    return () => {
      ipcRenderer.removeListener('clicker-hud-expanded', listener);
    };
  },
  getPixelTriggerState: () => ipcRenderer.invoke('get-pixel-trigger-state'),
  setTextractorHook: (gameId, hookcode) => ipcRenderer.invoke('set-textractor-hook', gameId, hookcode),
  checkTextractor: dir => ipcRenderer.invoke('check-textractor', dir),
  checkCheatEngine: dir => ipcRenderer.invoke('check-cheat-engine', dir),
  getCheatAutorunStatus: () => ipcRenderer.invoke('cheat-autorun-status'),
  setCheatAutorun: install => ipcRenderer.invoke('set-cheat-autorun', install),
  listCheatTables: gameId => ipcRenderer.invoke('list-cheat-tables', gameId),
  importCheatTables: gameId => ipcRenderer.invoke('import-cheat-tables', gameId),
  openCheatTable: (gameId, name) => ipcRenderer.invoke('open-cheat-table', gameId, name),
  readCheatTable: (gameId, name) => ipcRenderer.invoke('read-cheat-table', gameId, name),
  openGameCheatEngine: gameId => ipcRenderer.invoke('open-game-cheat-engine', gameId),
  deleteCheatTable: (gameId, name) => ipcRenderer.invoke('delete-cheat-table', gameId, name),
  openCheatTablesFolder: gameId => ipcRenderer.invoke('open-cheat-tables-folder', gameId),
  onTextractorChanged: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, gameId: string, view: TextractorView) => callback(gameId, view);
    ipcRenderer.on('textractor-changed', listener);
    return () => {
      ipcRenderer.removeListener('textractor-changed', listener);
    };
  },
  extractRpgMakerAssets: gameId => ipcRenderer.invoke('extract-rpgmaker-assets', gameId),
  listRpgMakerSaves: gameId => ipcRenderer.invoke('list-rpgmaker-saves', gameId),
  readRpgMakerSave: (gameId, file) => ipcRenderer.invoke('read-rpgmaker-save', gameId, file),
  writeRpgMakerSave: (gameId, file, patch) => ipcRenderer.invoke('write-rpgmaker-save', gameId, file, patch),
  onRpgMakerExtractProgress: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: { gameId: string; done: number; total: number }) => callback(progress);
    ipcRenderer.on('rpgmaker-extract-progress', listener);
    return () => {
      ipcRenderer.removeListener('rpgmaker-extract-progress', listener);
    };
  },
  takeScreenshot: () => ipcRenderer.invoke('take-screenshot'),
  listCaptures: gameId => ipcRenderer.invoke('list-captures', gameId),
  deleteCapture: (gameId, file) => ipcRenderer.invoke('delete-capture', gameId, file),
  openCapturesFolder: gameId => ipcRenderer.invoke('open-captures-folder', gameId),
  onCapturesChanged: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, gameId: string) => callback(gameId);
    ipcRenderer.on('captures-changed', listener);
    return () => {
      ipcRenderer.removeListener('captures-changed', listener);
    };
  },
  getDiskUsage: (gameIds, force) => ipcRenderer.invoke('get-disk-usage', gameIds, Boolean(force)),
  onDiskUsageChanged: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, gameId: string, usage: GameDiskUsage, pending: number) => callback(gameId, usage, pending);
    ipcRenderer.on('disk-usage-changed', listener);
    return () => {
      ipcRenderer.removeListener('disk-usage-changed', listener);
    };
  },
  checkLocaleEmulator: dir => ipcRenderer.invoke('check-locale-emulator', dir),
  getOcrView: () => ipcRenderer.invoke('get-ocr-view'),
  onOcrView: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, view: OcrView) => callback(view);
    ipcRenderer.on('ocr-view', listener);
    return () => {
      ipcRenderer.removeListener('ocr-view', listener);
    };
  },
  getOcrLanguages: () => ipcRenderer.invoke('ocr-languages'),
  getDictionaryStatus: () => ipcRenderer.invoke('get-dictionary-status'),
  installDictionary: () => ipcRenderer.invoke('install-dictionary'),
  removeDictionary: () => ipcRenderer.invoke('remove-dictionary'),
  onDictionaryStatus: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, status: DictionaryStatus) => callback(status);
    ipcRenderer.on('dictionary-status', listener);
    return () => {
      ipcRenderer.removeListener('dictionary-status', listener);
    };
  },
  lookupJapanese: text => ipcRenderer.invoke('lookup-japanese', text),
  ocrTranslateNow: () => ipcRenderer.invoke('ocr-translate-now'),
  getTranslationKeys: () => ipcRenderer.invoke('get-translation-keys'),
  setTranslationKey: (engine, key) => ipcRenderer.invoke('set-translation-key', engine, key),
  setGameMacroEnabled: (gameId, enabled) => ipcRenderer.invoke('set-game-macro-enabled', gameId, enabled),
  setActiveMacro: (gameId, macroId) => ipcRenderer.invoke('set-active-macro', gameId, macroId),
  updateMacro: (gameId, macroId, patch) => ipcRenderer.invoke('update-macro', gameId, macroId, patch),
  deleteMacro: (gameId, macroId) => ipcRenderer.invoke('delete-macro', gameId, macroId),
  toggleMacroRecording: () => ipcRenderer.invoke('toggle-macro-recording'),
  toggleMacroPlayback: () => ipcRenderer.invoke('toggle-macro-playback'),
  onMacroStatus: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, status: MacroRecorderStatus) => callback(status);
    ipcRenderer.on('macro-status', listener);
    return () => {
      ipcRenderer.removeListener('macro-status', listener);
    };
  },
  setGamePixelTrigger: (gameId, enabled) => ipcRenderer.invoke('set-game-pixel-trigger', gameId, enabled),
  getTriggerZones: () => ipcRenderer.invoke('get-trigger-zones'),
  setTriggerHudExpanded: (expanded) => ipcRenderer.invoke('set-trigger-hud-expanded', expanded),
  saveTriggerQuickSettings: (patch) => ipcRenderer.invoke('save-trigger-quick-settings', patch),
  onTriggerZones: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, view: TriggerZonesView) => callback(view);
    ipcRenderer.on('trigger-zones', listener);
    return () => {
      ipcRenderer.removeListener('trigger-zones', listener);
    };
  },
  onPixelTriggerStatus: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, status: PixelTriggerStatus) => callback(status);
    ipcRenderer.on('pixel-trigger-status', listener);
    return () => {
      ipcRenderer.removeListener('pixel-trigger-status', listener);
    };
  },
  capturePixelTarget: (delayMs, hideOverlay) => ipcRenderer.invoke('capture-pixel-target', delayMs, Boolean(hideOverlay)),
  setGamePixelTriggers: (gameId, triggers) => ipcRenderer.invoke('set-game-pixel-triggers', gameId, triggers),
  onCacheEntryChanged: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, gameId: string, patch: Record<string, unknown>) => callback(gameId, patch);
    ipcRenderer.on('cache-entry-changed', listener);
    return () => {
      ipcRenderer.removeListener('cache-entry-changed', listener);
    };
  },
  onSettingsChanged: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('settings-changed', listener);
    return () => {
      ipcRenderer.removeListener('settings-changed', listener);
    };
  },
  getAppUpdateInfo: () => ipcRenderer.invoke('get-app-update-info'),
  getSystemLanguages: () => ipcRenderer.invoke('get-system-languages'),
  quitApp: () => ipcRenderer.send('quit-app'),
  getLockScreen: () => ipcRenderer.invoke('get-lock-screen'),
  unlockApp: (code) => ipcRenderer.invoke('unlock-app', code),
  getAppLock: () => ipcRenderer.invoke('get-app-lock'),
  setAppLock: (request) => ipcRenderer.invoke('set-app-lock', request),
  disableAppLock: (current) => ipcRenderer.invoke('disable-app-lock', current),
  setAppLockDecoy: (request) => ipcRenderer.invoke('set-app-lock-decoy', request),
  getActiveTheme: () => ipcRenderer.invoke('get-active-theme'),
  rerollTheme: () => ipcRenderer.invoke('reroll-theme'),
  saveCustomThemes: (list) => ipcRenderer.invoke('save-custom-themes', list),
  saveGamePageLayout: (layout) => ipcRenderer.invoke('save-game-page-layout', layout),
  setAppIcon: (pngDataUrls) => ipcRenderer.send('set-app-icon', pngDataUrls),
  onThemeChanged: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, theme: ActiveTheme) => callback(theme);
    ipcRenderer.on('theme-changed', listener);
    return () => {
      ipcRenderer.removeListener('theme-changed', listener);
    };
  },
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  forgetSkippedUpdate: () => ipcRenderer.invoke('forget-skipped-update'),
  onUpdateDownloadProgress: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: UpdateDownloadProgress | null) => callback(progress);
    ipcRenderer.on('update-download-progress', listener);
    return () => {
      ipcRenderer.removeListener('update-download-progress', listener);
    };
  },

  onPanicTriggered: (callback) => ipcRenderer.on('panic-button-triggered', (_event, active?: boolean) => callback(active)),
  onLanTransferProgress: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: LanTransferProgress) => callback(progress);
    ipcRenderer.on('lan-transfer-progress', listener);
    return () => {
      ipcRenderer.removeListener('lan-transfer-progress', listener);
    };
  },
  onLanReceiverStatus: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, status: LanReceiverStatus) => callback(status);
    ipcRenderer.on('lan-receiver-status', listener);
    return () => {
      ipcRenderer.removeListener('lan-receiver-status', listener);
    };
  },
  onChatEvent: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, event: ChatEvent) => callback(event);
    ipcRenderer.on('lan-chat-event', listener);
    return () => {
      ipcRenderer.removeListener('lan-chat-event', listener);
    };
  },
  onFullscreenChange: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, value: boolean) => callback(value);
    ipcRenderer.on('fullscreen-changed', listener);
    return () => {
      ipcRenderer.removeListener('fullscreen-changed', listener);
    };
  }
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
