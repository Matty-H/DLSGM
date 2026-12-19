import { useEffect, useMemo, useRef, useState } from 'react';
import TopNav, { TABS, type AppTab } from './components/TopNav/TopNav';
import UpdateProgressBar from './components/UpdateProgressBar/UpdateProgressBar';
import ImportProgressBar from './components/ImportProgressBar/ImportProgressBar';
import { useUpdateDownloadProgress } from './hooks/useUpdateDownloadProgress';
import LibraryToolbar from './components/LibraryToolbar/LibraryToolbar';
import AdvancedFilterPanel from './components/AdvancedFilterPanel/AdvancedFilterPanel';
import GamesGrid from './components/GamesGrid/GamesGrid';
import GameInfoPanel from './components/GameInfoPanel/GameInfoPanel';
import StatsScreen from './components/StatsScreen/StatsScreen';
import { FolderCog, PackagePlus, RotateCcw } from 'lucide-react';
import SettingsScreen, { type SettingsSection } from './components/SettingsScreen/SettingsScreen';
import ShareScreen from './components/ShareScreen/ShareScreen';
import HomeScreen from './components/HomeScreen/HomeScreen';
import WishlistScreen from './components/WishlistScreen/WishlistScreen';
import ImportResults from './components/ImportResults/ImportResults';
import ArchiveCleanupToast from './components/ArchiveCleanupToast/ArchiveCleanupToast';
import { useArchiveImport } from './hooks/useArchiveImport';
import { useArchiveDrop } from './hooks/useArchiveDrop';
import ArchiveIdDialog from './components/ArchiveIdDialog/ArchiveIdDialog';
import ArchivePasswordDialog from './components/ArchivePasswordDialog/ArchivePasswordDialog';
import { useDiskUsage } from './hooks/useDiskUsage';
import { useGamePlatforms } from './hooks/useGamePlatforms';
import { useGameContent } from './hooks/useGameContent';
import { contentOptions, gameContents, hasAllContent } from './lib/contentFilter.js';
import { currentPlatform, isPlayableHere } from './lib/platforms.js';
import { goBack, pushLocation, type NavLocation } from './lib/navHistory.js';
import FolderRenameAssistant from './components/FolderRenameAssistant/FolderRenameAssistant';
import { useFolderRename } from './hooks/useFolderRename';
import { useLooseSorting } from './hooks/useLooseSorting';
import LooseFolderDialog from './components/LooseFolderDialog/LooseFolderDialog';
import PanicOverlay from './components/PanicOverlay/PanicOverlay';
import Onboarding from './components/Onboarding/Onboarding';
import FooterHints, { type FooterHint } from './components/FooterHints/FooterHints';
import { useSettings } from './hooks/useSettings';
import { useFilters } from './hooks/useFilters';
import { useGamesLibrary } from './hooks/useGamesLibrary';
import { usePanicButton } from './hooks/usePanicButton';
import { useKeyboardNavigation } from './hooks/useKeyboardNavigation';
import { useGamepadNavigation } from './hooks/useGamepadNavigation';
import { useFullscreen } from './hooks/useFullscreen';
import { useFileDropGuard } from './hooks/useFileDropGuard';
import { useLanShare } from './hooks/useLanShare';
import { useLanChat } from './hooks/useLanChat';
import { applyAnimationsSetting } from './hooks/animations';
import { useNewGames } from './hooks/useNewGames';
import { useGameProblems } from './hooks/useGameProblems';
import { collectAllCategories, collectAllGenres } from './lib/metadataManager.js';
import { matchesFilters, compareGames, type CreatorFilter } from './lib/filterManager.js';
import { addCollection, buildShelves, collectionFilterOptions, normalizeCollectionFilter, type Shelf } from './lib/collections.js';
import { collectCanonicalGenres, makeGenreNames } from './lib/genreNames.js';
import { useGenreTranslations } from './hooks/useGenreTranslations';
import { collectLibraryCircles } from './lib/followedCircles.js';
import { openGameFolder } from './lib/osHandler.js';
import { ipcErrorMessage } from './lib/gameTools.js';
import { PAD_LABELS } from './lib/gamepadLayout.js';
import { t } from './lib/i18n.js';

export default function App() {
  const { settings, save: saveSettings } = useSettings();
  const library = useGamesLibrary();
  const filters = useFilters('name_asc');
  const panicActive = usePanicButton();
  const fullscreen = useFullscreen();
  useFileDropGuard();
  // Un jeu reçu d'un autre PC apparaît dans le dossier : rescan pour l'afficher.
  const lanShare = useLanShare({ onGameReceived: () => library.rescan() });
  // Même principe pour un jeu extrait de son archive.
  const archiveImport = useArchiveImport(library.rescan);
  // Archives lâchées sur la bibliothèque : comme le bouton « Importer ».
  const archiveDrop = useArchiveDrop(!archiveImport.running, archiveImport.startDropped);
  // Taille des jeux présents : mesurée en tâche de fond (tri, statistiques).
  const diskUsage = useDiskUsage(library.gameFolders);
  const diskSizes = useMemo(
    () => Object.fromEntries(Object.entries(diskUsage.report?.games ?? {}).map(([id, usage]) => [id, usage.bytes])),
    [diskUsage.report]
  );
  // Versions présentes dans chaque dossier (.exe, .app/.dmg, .apk) : filtre
  // « Jouable sur ce Mac » et icônes de la page du jeu.
  const gamePlatforms = useGamePlatforms(library.gameFolders, library.status);
  const host = currentPlatform(window.electronAPI.platform);
  // Le filtre n'est proposé que sur Mac (sous Windows, presque tout est jouable).
  const playableFilterAvailable = host === 'mac';
  const playableOnly = playableFilterAvailable && (settings?.playableOnly ?? false);
  // Dossiers mal nommés (« [RJ…] Titre v1.2 ») : revus à chaque scan, renommés sur confirmation.
  const folderRename = useFolderRename(`${library.status}:${library.gameFolders.join('|')}`, library.rescan);
  // Rangement de dossiers en vrac, en arrière-plan : hors des onglets.
  const looseSorting = useLooseSorting();
  const importStatus = archiveImport.running
    ? archiveImport.progress
      ? t('Import {index}/{total} : {percent} %', {
          index: archiveImport.progress.index,
          total: archiveImport.progress.total,
          percent: archiveImport.progress.percent
        })
      : t('Import…')
    : null;

  const [activeTab, setActiveTab] = useState<AppTab>('library');
  // Sous-onglet de l'écran Partage ; la discussion compte ses messages « non lus » tant qu'il n'est pas à l'écran.
  const [shareTab, setShareTab] = useState<'games' | 'chat'>('games');
  const lanChat = useLanChat(activeTab === 'share' && shareTab === 'chat');
  // Onglet d'où la page de jeu a été ouverte (accueil, statistiques) : on
  // y revient en la fermant, au lieu de tomber sur la grille.
  const [returnTab, setReturnTab] = useState<AppTab | null>(null);
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [focusedGameId, setFocusedGameId] = useState<string | null>(null);
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [revealedGames, setRevealedGames] = useState<Set<string>>(new Set());
  // Retours à la grille depuis la page d'un jeu : à chacun, la grille rejoue sa cascade (animations.css, library-back).
  const [libraryReturns, setLibraryReturns] = useState(0);
  const updateProgress = useUpdateDownloadProgress();

  const sortSyncedRef = useRef(false);

  // Synchronise le tri sélectionné avec les paramètres sauvegardés, une seule
  // fois au chargement (les changements suivants viennent de l'utilisateur).
  useEffect(() => {
    if (settings && !sortSyncedRef.current) {
      sortSyncedRef.current = true;
      if (settings.selectedSort) {
        filters.setSelectedSort(settings.selectedSort);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  // Persiste le tri dès qu'il change (après la synchronisation initiale).
  useEffect(() => {
    if (settings && sortSyncedRef.current) {
      saveSettings({ ...settings, selectedSort: filters.selectedSort });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.selectedSort]);

  // Rafraîchissement périodique du cache (dossier de jeux inchangé, mais les
  // données peuvent avoir été mises à jour en tâche de fond par un scan).
  useEffect(() => {
    if (!settings || settings.refreshRate <= 0) return;
    const intervalMs = settings.refreshRate * 60 * 1000;
    const interval = setInterval(() => {
      library.reloadCache();
    }, intervalMs);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.refreshRate]);

  // Option « Animations » : appliquée dès l'enregistrement (main.tsx l'a posée au chargement).
  useEffect(() => {
    if (settings) applyAnimationsSetting(settings.animations !== false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.animations]);

  useEffect(() => {
    setCarouselIndex(0);
  }, [selectedGameId]);

  useEffect(() => {
    if (activeTab !== 'library') setReturnTab(null);
  }, [activeTab]);

  // Historique de navigation : « page précédente » (bouton, Alt + ←, bouton précédent de la souris).
  const navHistory = useRef<NavLocation[]>([]);
  const [canGoBack, setCanGoBack] = useState(false);
  useEffect(() => {
    navHistory.current = pushLocation(navHistory.current, { tab: activeTab, gameId: activeTab === 'library' ? selectedGameId : null });
    setCanGoBack(navHistory.current.length > 1);
  }, [activeTab, selectedGameId]);

  useEffect(() => {
    if (activeTab !== 'settings') setSettingsTarget(null);
  }, [activeTab]);

  // Les fiches des jeux absents du dossier sont conservées dans le cache (pas
  // de purge), mais seuls les jeux présents alimentent les filtres
  // et les statistiques.
  const presentGamesCache = useMemo(
    () => Object.fromEntries(library.gameFolders.filter(id => library.cache[id]).map(id => [id, library.cache[id]])),
    [library.gameFolders, library.cache]
  );

  const categories = useMemo(() => collectAllCategories(presentGamesCache), [presentGamesCache]);
  const rawGenres = useMemo(() => collectAllGenres(presentGamesCache), [presentGamesCache]);
  // Tags : clé japonaise (référence), affichés selon la langue choisie.
  const genreTranslations = useGenreTranslations(library.cache);
  const displayLanguage = settings?.language ?? 'ja_JP';
  const genreNames = useMemo(
    () => makeGenreNames(genreTranslations.translations, displayLanguage),
    [genreTranslations.translations, displayLanguage]
  );
  const genres = useMemo(() => collectCanonicalGenres(rawGenres, genreNames), [rawGenres, genreNames]);

  const collections = useMemo(() => settings?.collections ?? [], [settings?.collections]);
  // Une collection supprimée depuis les paramètres ne doit pas laisser un filtre fantôme.
  const collectionFilter = normalizeCollectionFilter(filters.collectionFilter, collections);
  const collectionOptions = useMemo(() => collectionFilterOptions(collections), [collections]);

  const presentGames = useMemo(
    () => library.gameFolders.filter(id => library.cache[id]).map(id => ({ id, data: library.cache[id] })),
    [library.gameFolders, library.cache]
  );
  // Jeux arrivés depuis le premier affichage (import, réception) : jaquette mise en avant à son entrée.
  const presentGameIds = useMemo(() => presentGames.map(game => game.id), [presentGames]);
  const newGameIds = useNewGames(presentGameIds, (library.status === 'ok' || library.status === 'empty') && !library.bulkScan);
  // Triangle rouge des jaquettes : revu après un scan, et au retour d'une page de jeu ou des réglages (patchs, corrections).
  const gameProblems = useGameProblems(presentGames, library.scanning, `${activeTab}:${selectedGameId === null}`);
  const libraryCircles = useMemo(() => collectLibraryCircles(presentGames), [presentGames]);
  const homeShelves = settings?.homeShelves;
  const shelves = useMemo(
    () => buildShelves(presentGames, collections, { genreNames, prefs: homeShelves }),
    [presentGames, collections, genreNames, homeShelves]
  );
  // Paramètres ouverts sur une collection précise (lien d'une étagère vide de l'accueil).
  const [settingsTarget, setSettingsTarget] = useState<{ section: SettingsSection; collectionId: string | null } | null>(null);
  // Section des paramètres d'où la page d'un jeu a été ouverte (bilan de santé).
  const settingsReturnSection = useRef<SettingsSection | null>(null);

  // Filtres « possède » : captures, patchs, sauvegardes... (lus à l'ouverture des filtres).
  const gameContent = useGameContent(
    library.gameFolders,
    activeTab === 'library' && (showAdvancedFilters || filters.selectedContents.length > 0),
    `${library.status}:${selectedGameId ?? ''}:${library.runningGames.size}`
  );
  const contentsById = useMemo(
    () => Object.fromEntries(presentGames.map(({ id, data }) => [id, gameContents(gameContent[id], data.launchArguments)])),
    [presentGames, gameContent]
  );
  const availableContents = useMemo(
    () => contentOptions(Object.values(contentsById), filters.selectedContents),
    [contentsById, filters.selectedContents]
  );

  const displayedGames = useMemo(() => {
    const filterState = {
      selectedCategoryCode: filters.selectedCategoryCode,
      searchTerm: filters.searchTerm.toLowerCase(),
      selectedGenres: filters.selectedGenres,
      selectedRating: filters.selectedRating,
      genreNames,
      creatorFilter: filters.creatorFilter,
      collectionFilter,
      collections,
      hideCompleted: settings?.hideCompleted ?? false
    };

    return presentGames
      .filter(game => !playableOnly || isPlayableHere(gamePlatforms[game.id], host))
      .filter(game => matchesFilters(game.data, filterState, game.id))
      .filter(game => hasAllContent(contentsById[game.id] ?? [], filters.selectedContents))
      .sort((a, b) => compareGames(a, b, filters.selectedSort, diskSizes));
  }, [
    presentGames,
    filters.selectedCategoryCode,
    filters.searchTerm,
    filters.selectedGenres,
    filters.selectedRating,
    filters.selectedSort,
    diskSizes,
    filters.creatorFilter,
    collectionFilter,
    collections,
    settings?.hideCompleted,
    genreNames,
    playableOnly,
    gamePlatforms,
    host,
    contentsById,
    filters.selectedContents
  ]);

  const displayedGameIds = useMemo(() => displayedGames.map(g => g.id), [displayedGames]);

  const shareableGames = useMemo(
    () =>
      library.gameFolders.map(id => ({
        id,
        name: (library.cache[id]?.work_name as string | undefined) || id,
        isAdult: library.cache[id]?.age_category === 'R18'
      })),
    [library.gameFolders, library.cache]
  );

  const handleResetFilters = () => {
    filters.resetFilters();
    setSelectedGameId(null);
    library.rescan();
  };

  const handleSaveSettings = async (newSettings: NonNullable<typeof settings>) => {
    await saveSettings(newSettings);
    library.rescan();
  };

  const handleOpenGame = (gameId: string) => {
    setFocusedGameId(gameId);
    setSelectedGameId(gameId);
  };

  /** Ouvre la page d'un jeu depuis un autre onglet, qui redeviendra l'onglet actif à sa fermeture. */
  const handleOpenGameFrom = (tab: AppTab, gameId: string) => {
    setActiveTab('library');
    handleOpenGame(gameId);
    setReturnTab(tab);
  };

  // Au retour à la grille, le focus revient sur la jaquette du jeu quitté
  // (sinon il retombe sur <body> et la navigation repart du début).
  const handleCloseGame = () => {
    const gameId = selectedGameId;
    setSelectedGameId(null);
    if (returnTab) {
      if (returnTab === 'settings' && settingsReturnSection.current) {
        setSettingsTarget({ section: settingsReturnSection.current, collectionId: null });
        settingsReturnSection.current = null;
      }
      setActiveTab(returnTab);
      return;
    }
    setLibraryReturns(count => count + 1);
    if (gameId) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-game-id="${gameId}"]`)?.focus({ preventScroll: true }));
    }
  };

  // L'onglet Bibliothèque de la barre du haut mène toujours à la grille, même
  // depuis la page d'un jeu (ouverte ici ou laissée derrière un autre onglet).
  const handleTabChange = (tab: AppTab) => {
    if (tab === 'library' && selectedGameId) {
      const gameId = selectedGameId;
      setReturnTab(null);
      setSelectedGameId(null);
      setLibraryReturns(count => count + 1);
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-game-id="${gameId}"]`)?.focus({ preventScroll: true }));
    }
    setActiveTab(tab);
  };

  // Dossier introuvable (supprimé ou déplacé hors de DLSGM) : la bibliothèque
  // affichée est périmée, on la relit — le jeu quitte la grille, sa fiche reste.
  const handleOpenFolder = async (gameId: string) => {
    if (await openGameFolder(gameId)) return;
    if (selectedGameId === gameId) handleCloseGame();
    library.rescan();
  };

  /** Bouton rouge de la page du jeu (Ctrl + clic) : dossier à la corbeille, fiche conservée. */
  const handleDeleteGameFolder = async (gameId: string) => {
    try {
      await window.electronAPI.trashGameFolder(gameId);
    } catch (error) {
      alert(ipcErrorMessage(error));
      return;
    }
    if (selectedGameId === gameId) handleCloseGame();
    library.rescan();
  };

  const handleReveal = (gameId: string) => {
    setRevealedGames(prev => new Set(prev).add(gameId));
  };

  /** Quitte la page de jeu vers la grille filtrée (genre, cercle...), quel que soit l'onglet d'origine. */
  const showFilteredLibrary = () => {
    setReturnTab(null);
    setSelectedGameId(null);
    setLibraryReturns(count => count + 1);
  };

  // "Œuvres de ce cercle" : dans toute la bibliothèque, pas dans la
  // collection ou la recherche en cours.
  const handleCreatorClick = (creator: CreatorFilter) => {
    const sort = filters.selectedSort;
    filters.resetFilters();
    filters.setSelectedSort(sort);
    filters.setCreatorFilter(creator);
    showFilteredLibrary();
  };

  const handleShowShelf = (showAll: Shelf['showAll']) => {
    filters.resetFilters();
    if (showAll.collectionFilter) filters.setCollectionFilter(showAll.collectionFilter);
    if (showAll.sort) filters.setSelectedSort(showAll.sort);
    setActiveTab('library');
  };

  /** Crée une collection (paramètres) ; renvoie son ID, ou null si le nom est vide ou déjà pris. */
  const handleCreateCollection = (name: string): string | null => {
    if (!settings) return null;
    const result = addCollection(collections, name);
    if (!result) return null;
    saveSettings({ ...settings, collections: result.collections });
    return result.created.id;
  };

  const handleGoBack = () => {
    const back = goBack(navHistory.current, place => place.gameId === null || library.gameFolders.includes(place.gameId));
    if (!back) return;
    // L'historique se termine par la destination : l'effet ci-dessus n'y ajoute rien.
    navHistory.current = back.history;
    setCanGoBack(back.history.length > 1);
    const { tab, gameId } = back.target;
    setReturnTab(null);
    if (gameId) setFocusedGameId(gameId);
    else if (tab === 'library') setLibraryReturns(count => count + 1);
    setSelectedGameId(gameId);
    setActiveTab(tab as AppTab);
  };
  const goBackRef = useRef(handleGoBack);
  goBackRef.current = handleGoBack;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        goBackRef.current();
      }
    };
    // Bouton « précédent » de la souris.
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        goBackRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mouseup', onMouseUp);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  useKeyboardNavigation({
    displayedGameIds,
    selectedGameId,
    focusedGameId,
    isLibraryTab: activeTab === 'library',
    isHomeTab: activeTab === 'home',
    onFocusGame: setFocusedGameId,
    onOpenGame: handleOpenGame,
    onClosePanel: handleCloseGame,
    onLeaveTab: () => setActiveTab('library'),
    onLaunchGame: library.launch,
    onCarouselPrev: () => setCarouselIndex(i => i - 1),
    onCarouselNext: () => setCarouselIndex(i => i + 1)
  });

  const isGamePageOpen = activeTab === 'library' && selectedGameId !== null;

  const { padType, inPopup } = useGamepadNavigation({
    enabled: !panicActive,
    onBack: () => {
      if (isGamePageOpen) handleCloseGame();
      else if (activeTab !== 'library') setActiveTab('library');
    },
    // LB/RB : images sur la page d'un jeu, catégories dans la grille.
    onShoulder: delta => {
      if (isGamePageOpen) {
        setCarouselIndex(i => i + delta);
      } else if (activeTab === 'library') {
        const codes = ['all', ...categories.map(c => c.code)];
        const index = Math.max(0, codes.indexOf(filters.selectedCategoryCode));
        filters.setSelectedCategoryCode(codes[(index + delta + codes.length) % codes.length]);
      }
    },
    // LT/RT : onglets principaux.
    onTrigger: delta => {
      if (isGamePageOpen) return;
      const index = TABS.findIndex(t => t.id === activeTab);
      setActiveTab(TABS[(index + delta + TABS.length) % TABS.length].id);
    },
    onSearch: () => {
      if (isGamePageOpen) return;
      setActiveTab('library');
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[data-search-input]')?.focus());
    },
    onToggleFullscreen: fullscreen.toggle
  });

  // Indications du bas : boutons de manette si elle est le dernier
  // périphérique utilisé (avec les symboles de sa famille : Xbox,
  // PlayStation, Switch), raccourcis clavier sinon.
  const pad = padType ? PAD_LABELS[padType] : null;
  const footerHints: FooterHint[] = pad
    ? inPopup
      ? [
          { keys: ['↑', '↓'], label: t('Parcourir') },
          { keys: [pad.south], label: t('Choisir') },
          { keys: [pad.east], label: t('Fermer') }
        ]
      : activeTab !== 'library'
        ? [
            { keys: [pad.lt, pad.rt], label: t('Onglets') },
            { keys: [pad.south], label: t('Valider') },
            { keys: [pad.east], label: t('Bibliothèque') }
          ]
        : isGamePageOpen
          ? [
              { keys: [pad.lb, pad.rb], label: t('Images') },
              { keys: [pad.south], label: t('Valider') },
              { keys: [pad.east], label: t('Retour') }
            ]
          : [
              { keys: [pad.lb, pad.rb], label: t('Catégories') },
              { keys: [pad.lt, pad.rt], label: t('Onglets') },
              { keys: [pad.north], label: t('Rechercher') },
              { keys: [pad.south], label: t('Ouvrir') }
            ]
    : activeTab !== 'library'
      ? [{ keys: [t('Échap')], label: t('Bibliothèque') }]
      : isGamePageOpen
        ? [
            { keys: ['←', '→'], label: t('Images') },
            { keys: [t('Entrée')], label: t('Jouer') },
            { keys: [t('Échap')], label: t('Retour') }
          ]
        : [
            { keys: ['←', '↑', '↓', '→'], label: t('Naviguer') },
            { keys: [t('Entrée')], label: t('Ouvrir') }
          ];
  footerHints.push(
    pad ? { keys: [pad.view], label: t('Plein écran') } : { keys: ['F11'], label: t('Plein écran') },
    { keys: ['Alt', t('Espace')], label: t("Masquer l'application") }
  );

  return (
    <div className="flex h-screen flex-col overflow-clip font-body">
      <TopNav
        activeTab={activeTab}
        onTabChange={handleTabChange}
        isFullscreen={fullscreen.isFullscreen}
        onToggleFullscreen={fullscreen.toggle}
        isReceiving={lanShare.receiver?.running ?? false}
        unreadChat={lanChat.unread}
        canGoBack={canGoBack}
        onBack={handleGoBack}
      />

      {activeTab === 'library' && (
        // overflow-clip (et non hidden) : un conteneur overflow-hidden reste
        // défilable par script, et le scrollIntoView de la jaquette ciblée le
        // décalerait, masquant le haut de la page de jeu superposée.
        <div className="relative flex min-h-0 flex-1 flex-col overflow-clip" {...archiveDrop.handlers}>
          {archiveDrop.dragging && (
            // pointer-events-none : le dépôt reste reçu par le conteneur, sans clignotement.
            <div className="anim-drop-in pointer-events-none absolute inset-3 z-40 flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-accent bg-bg-deep/85 text-center backdrop-blur-sm">
              <PackagePlus size={40} strokeWidth={1.75} className="text-accent" />
              <p className="m-0 text-[16px] font-bold">{t('Dépose les archives pour les importer')}</p>
              <p className="m-0 text-[13px] text-text-secondary">{t('.zip, .rar, .7z, .part1.exe — extraites dans le dossier de la bibliothèque')}</p>
            </div>
          )}
          <LibraryToolbar
            searchTerm={filters.searchTerm}
            onSearchTermChange={filters.setSearchTerm}
            selectedCategoryCode={filters.selectedCategoryCode}
            onCategoryChange={filters.setSelectedCategoryCode}
            categories={categories}
            selectedSort={filters.selectedSort}
            onSortChange={filters.setSelectedSort}
            showAdvancedFilters={showAdvancedFilters}
            onToggleAdvancedFilters={() => setShowAdvancedFilters(prev => !prev)}
            resultCount={displayedGames.length}
            collectionFilter={collectionFilter}
            collectionOptions={collectionOptions}
            onCollectionFilterChange={filters.setCollectionFilter}
            creatorFilter={filters.creatorFilter}
            onClearCreatorFilter={() => filters.setCreatorFilter(null)}
            hideCompleted={settings?.hideCompleted ?? false}
            onHideCompletedChange={hideCompleted => settings && saveSettings({ ...settings, hideCompleted })}
            playableOnly={playableFilterAvailable ? playableOnly : null}
            onPlayableOnlyChange={value => settings && saveSettings({ ...settings, playableOnly: value })}
          />

          {archiveImport.results && (
            <ImportResults
              results={archiveImport.results}
              onDismiss={archiveImport.dismiss}
              onAskPassword={archiveImport.askPassword}
            />
          )}
          {archiveImport.passwordPrompt?.retryId && !panicActive && (
            <ArchivePasswordDialog
              file={archiveImport.passwordPrompt.file}
              wrongPassword={archiveImport.passwordPrompt.wrongPassword === true}
              busy={archiveImport.running}
              onSubmit={(password, remember) => archiveImport.retry(archiveImport.passwordPrompt!.retryId!, password, remember)}
              onSkip={() => archiveImport.skipPassword(archiveImport.passwordPrompt!.retryId!)}
            />
          )}

          <FolderRenameAssistant
            folders={folderRename.folders}
            results={folderRename.results}
            busy={folderRename.busy}
            onRename={folderRename.rename}
            unidentified={folderRename.unidentified}
            sortable={folderRename.sortable}
            onIdentify={folderRename.identify}
            onDismiss={folderRename.dismiss}
            onDismissResults={folderRename.dismissResults}
            onSortFolder={looseSorting.open}
            blurAdultContent={settings?.blurAdultContent ?? true}
          />


          <AdvancedFilterPanel
            show={showAdvancedFilters}
            selectedRating={filters.selectedRating}
            onRatingChange={filters.setSelectedRating}
            genres={genres}
            selectedGenres={filters.selectedGenres}
            onToggleGenre={filters.toggleGenre}
            onResetGenres={() => filters.setSelectedGenres([])}
            genreLabel={genreNames.label}
            contentOptions={availableContents}
            selectedContents={filters.selectedContents}
            onToggleContent={filters.toggleContent}
          />

          <div data-scroll-root className="min-h-0 flex-1 overflow-y-auto px-6 pb-8 pt-2">
            {library.status === 'loading' && <p className="text-text-secondary">{t('Chargement…')}</p>}
            {library.status === 'no-folder' && (
              <p className="text-text-secondary">
                {t('Dossier des jeux non configuré ou introuvable. Veuillez le définir dans les paramètres.')}
              </p>
            )}
            {library.status === 'empty' && <p className="text-text-secondary">{t('Aucun jeu trouvé dans le dossier sélectionné.')}</p>}
            {library.status === 'ok' && (
              <GamesGrid
                games={displayedGames}
                runningGames={library.runningGames}
                gameProblems={gameProblems}
                focusedGameId={focusedGameId}
                blurAdultContent={settings?.blurAdultContent ?? true}
                revealedGames={revealedGames}
                newGameIds={newGameIds}
                replayToken={libraryReturns}
                steamRatio={settings?.steamCardRatio !== false}
                getWorkImageSrc={library.getWorkImageSrc}
                onOpenInfo={handleOpenGame}
                onReveal={handleReveal}
                onFocusGame={setFocusedGameId}
              />
            )}
          </div>

          <GameInfoPanel
            gameId={selectedGameId}
            gameData={selectedGameId ? library.cache[selectedGameId] : undefined}
            platforms={selectedGameId ? gamePlatforms[selectedGameId] : undefined}
            carouselIndex={carouselIndex}
            onCarouselIndexChange={setCarouselIndex}
            getWorkImageSrc={library.getWorkImageSrc}
            getSampleImageSrc={library.getSampleImageSrc}
            onClose={handleCloseGame}
            onLaunch={library.launch}
            isRunning={selectedGameId ? library.runningGames.has(selectedGameId) : false}
            isAnyGameRunning={library.isAnyGameRunning}
            onUpdateGame={library.updateGame}
            onReplaceGame={library.replaceGame}
            onChooseExecutable={library.chooseExecutable}
            onOpenFolder={handleOpenFolder}
            onDeleteFolder={handleDeleteGameFolder}
            onGenreClick={genre => {
              filters.setSelectedGenres([genre]);
              showFilteredLibrary();
            }}
            onCreatorClick={handleCreatorClick}
            onAfterRetryFetch={library.reloadCache}
            genreNames={genreNames}
            allGenres={rawGenres}
            collections={collections}
            onCreateCollection={handleCreateCollection}
            blurAdultContent={settings?.blurAdultContent ?? true}
            revealedGames={revealedGames}
            onReveal={handleReveal}
          />
        </div>
      )}

      {activeTab === 'home' && (
        <HomeScreen
          shelves={shelves}
          isLibraryEmpty={library.status !== 'loading' && presentGames.length === 0}
          runningGames={library.runningGames}
          gameProblems={gameProblems}
          blurAdultContent={settings?.blurAdultContent ?? true}
          steamRatio={settings?.steamCardRatio !== false}
          revealedGames={revealedGames}
          getWorkImageSrc={library.getWorkImageSrc}
          onOpenGame={gameId => handleOpenGameFrom('home', gameId)}
          onReveal={handleReveal}
          onShowAll={handleShowShelf}
          onEditCollection={collectionId => {
            setSettingsTarget({ section: 'collections', collectionId });
            setActiveTab('settings');
          }}
        />
      )}

      {activeTab === 'wishlist' && (
        <WishlistScreen
          gameFolders={library.gameFolders}
          blurAdultContent={settings?.blurAdultContent ?? true}
          libraryCircles={libraryCircles}
          followLibraryCircles={settings?.followLibraryCircles ?? false}
          onFollowLibraryCirclesChange={async value => {
            if (!settings) return;
            await saveSettings({ ...settings, followLibraryCircles: value });
            // Activé : les cercles de la bibliothèque sont ajoutés et vérifiés tout de suite.
            if (value) window.electronAPI.checkFollowedCircles().catch(() => undefined);
          }}
        />
      )}

      {activeTab === 'stats' && (

        <StatsScreen
          cache={presentGamesCache}
          getWorkImageSrc={library.getWorkImageSrc}
          genreNames={genreNames}
          diskUsage={diskUsage.report}
          onRecomputeSizes={diskUsage.recompute}
          onOpenGame={gameId => handleOpenGameFrom('stats', gameId)}
          blurAdultContent={settings?.blurAdultContent ?? true}
          revealedGames={revealedGames}
        />
      )}

      {activeTab === 'share' && settings && (
        <ShareScreen
          share={lanShare}
          chat={lanChat}
          tab={shareTab}
          onTabChange={setShareTab}
          developerMode={settings.developerMode === true}
          games={shareableGames}
          port={settings.lanSharePort}
          onPortChange={lanSharePort => saveSettings({ ...settings, lanSharePort })}
          getWorkImageSrc={library.getWorkImageSrc}
          blurAdultContent={settings.blurAdultContent}

        />
      )}

      {activeTab === 'settings' && settings && (
        <SettingsScreen settings={settings} onSave={handleSaveSettings} allGenres={rawGenres} onMetadataUpdated={library.reloadCache}
          onLibraryMoved={library.rescan}
          genreTranslations={genreTranslations.translations}
          onSetGenreTranslation={genreTranslations.setTranslation}
          games={presentGames}
          genreNames={genreNames}
          onUpdateGame={library.updateGame}
          getWorkImageSrc={library.getWorkImageSrc}
          initialSection={settingsTarget?.section}
          initialCollectionId={settingsTarget?.collectionId}
          onOpenGame={gameId => {
            // Retour sur le bilan de santé à la fermeture de la page du jeu.
            settingsReturnSection.current = 'health';
            handleOpenGameFrom('settings', gameId);
          }}
          onChooseExecutable={library.chooseExecutable}
          onLibraryChanged={() => {
            folderRename.refresh();
            library.rescan();
          }}
          onSortFolder={folder => looseSorting.open(folder)}
        />

      )}

      <UpdateProgressBar progress={updateProgress} />
      <ImportProgressBar progress={archiveImport.running ? archiveImport.progress : null} />
      <FooterHints
        hints={footerHints}
        actions={
          <>
          {/* Rangements fermés qui travaillent ou ont fini : sur tous les onglets. */}
          {looseSorting.sessions
            .filter(session => session.path !== looseSorting.openPath && (session.busy || session.finished))
            .map(session => (
              <button
                key={session.path}
                type="button"
                onClick={() => looseSorting.open(session)}
                className="btn btn-ghost py-1 text-[12px]"
                title={t('Plusieurs jeux dans « {name} »', { name: session.name })}
              >
                <FolderCog size={14} strokeWidth={2.25} />
                {session.finished
                  ? t('Rangement terminé')
                  : session.percent === null
                    ? t('Rangement…')
                    : t('Rangement : {percent} %', { percent: session.percent })}
              </button>
            ))}
          {activeTab === 'library' &&
          !isGamePageOpen && (
            <>
              <button
                type="button"
                onClick={archiveImport.start}
                disabled={importStatus !== null}
                className="btn btn-ghost py-1 text-[12px]"
                title={t('Extraire des archives de jeux (.zip, .rar, .7z, .part1.exe) dans le dossier de la bibliothèque — ou glisse-les sur la bibliothèque')}
              >
                <PackagePlus size={14} strokeWidth={2.25} />
                {importStatus ?? t('Importer')}
              </button>
              <button type="button" onClick={handleResetFilters} className="btn btn-ghost py-1 text-[12px]" title={t('Réinitialiser les filtres et rescanner')}>
                <RotateCcw size={14} strokeWidth={2.25} />
                {t('Réinitialiser')}
              </button>
            </>
          )}
          </>
        }
      />

      {looseSorting.sessions.map(session => (
        <LooseFolderDialog
          key={session.path}
          path={session.path}
          name={session.name}
          hidden={panicActive || session.path !== looseSorting.openPath}
          blurAdultContent={settings?.blurAdultContent ?? true}
          autoImportIds={settings?.autoImportSortedIds === true}
          onClose={looseSorting.close}
          onChanged={() => {
            folderRename.refresh();
            library.rescan();
          }}
          onRemoved={() => looseSorting.remove(session.path)}
          onActivity={looseSorting.report}
          onSortFolder={looseSorting.open}
        />
      ))}

      {/* Hors des onglets : l'import attend la réponse, quel que soit l'écran affiché. */}
      {archiveImport.idRequest && !panicActive && (
        <ArchiveIdDialog
          key={archiveImport.idRequest.requestId}
          request={archiveImport.idRequest}
          onAnswer={archiveImport.answerId}
          blurAdultContent={settings?.blurAdultContent ?? true}
        />
      )}

      {archiveImport.cleanup && !panicActive && (
        <ArchiveCleanupToast
          cleanup={archiveImport.cleanup}
          onTrash={archiveImport.trashArchives}
          onDismiss={archiveImport.dismissCleanup}
        />
      )}

      {settings?.onboardingPending === true && !panicActive && <Onboarding settings={settings} onSave={handleSaveSettings} />}

      <PanicOverlay active={panicActive} />
    </div>
  );
}
