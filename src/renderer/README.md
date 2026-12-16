# Processus de Rendu (Renderer)

Ce répertoire contient l'interface utilisateur et la logique côté client de l'application, en React + TypeScript + Tailwind CSS (build via Vite).

## Structure

- **`index.html`** : racine Vite, charge `src/main.tsx`.
- **`vite.config.mts`** / **`tsconfig.json`** : configuration du build (voir `package.json` pour les scripts `dev`/`build:renderer`).
- **`src/main.tsx`** : point d'entrée, monte `<App />`.
- **`src/App.tsx`** : composition racine — assemble les hooks et les composants, calcule la liste de jeux filtrée/triée.
- **`src/index.css`** : `@import "tailwindcss"` + tokens de design (`@theme`) de la direction artistique SteamOS (fond bleu-nuit, panneaux gris-bleu, accent tiré du thème choisi (`neon` par défaut), bouton Jouer vert, focus clair façon Steam Deck) + primitives (`.btn`, `.btn-play`, `.panel`, `.pill-tab`, `.toggle`, `.capsule`, `.kbd`...).
- **`src/components/`** : un dossier par composant — TopNav (onglets + horloge), HomeScreen (accueil : étagères horizontales par collection), LibraryToolbar (catégories en onglets pilules, recherche, filtre de collection, tri, filtre cercle/auteur, « Masquer les finis ») — Importer / Réinitialiser sont dans la barre du bas (FooterHints, `actions`), ImportResults (bilan d'un import), GenreTranslationsEditor (dictionnaire des tags JP → EN, Paramètres), WorkspaceSection (dossier de travaux d'un jeu, hors de son dossier : ouverture et aperçu du contenu), WishlistScreen (liste de souhaits : ajout d'IDs ou de liens, retrait manuel ou automatique à l'arrivée du jeu), CollectionsEditor (appartenance d'un jeu aux collections), CollectionsSettings / CollectionRulesEditor / CollectionGamePicker (Paramètres › Collections : jeux, règles, affichage des étagères), ProxyForm (proxy DLsite en champs), AutoClickerSettings / AutoClickerHelp (auto-clicker), PixelTriggerSettings (détecteur de rythme : réglages généraux ; les zones d'un jeu s'éditent dans l'overlay et le témoin), ClickerHud/TriggerHudApp (témoin du détecteur, route #trigger-hud), Overlay/OverlayApp (overlay en jeu, route #overlay), SaveBackups (copies des sauvegardes d'un jeu : liste, restauration), AdvancedFilterPanel, GenreMultiSelect, Select (liste déroulante maison utilisable à la manette — pas de `<select>` natif), SortSelect, GamesGrid, GameCard (jaquette « capsule »), GameInfoPanel (page de jeu plein écran superposée à la grille, + GameInfoDetails), Carousel (bandeau d'images), RatingStars, CustomTagsEditor, GameToolsSection, ManualEditForm, FetchFailedView, StatsScreen (+ PlayTimeChart, temps de jeu par semaine), ShareScreen
 (échange de jeux en réseau local : réception avec code, envoi, miniatures agrandies au survol), SettingsScreen (menu de sections à gauche), FooterHints (barre des raccourcis du bas), PanicOverlay, TileGrid (tuiles déplaçables de la page d'un jeu), VpnService (choix du service VPN), ArchiveIdDialog (« Quel est ce jeu ? »), FolderRenameAssistant (dossiers mal nommés).
- **`src/hooks/`** : état applicatif — `useSettings`, `useFilters`, `useGamesLibrary` (cache, scan, lancement, mutations), `usePanicButton`, `useKeyboardNavigation` (navigation au clavier façon manette : flèches dans la grille, Entrée pour ouvrir/lancer, Échap pour revenir), `useGamepadNavigation` (manette via l'API Gamepad : navigation spatiale du focus, famille de manette Xbox/PlayStation/Switch pour les libellés), `useFullscreen`, `useFileDropGuard`, `useLanShare` (monté dans App : la réception continue hors de l'onglet Partage et chaque jeu reçu relance un scan), `useArchiveImport` (import d'archives, rescan à la fin).
- **`src/lib/`** : logique métier framework-agnostique (communication IPC via `window.electronAPI`), volontairement dépourvue de toute manipulation du DOM — `cacheManager.ts`, `dataFetcher.ts` (fetch DLsite + images, ne réécrit jamais une fiche valide par un échec), `gameScanner.ts` (scan + concurrence), `filterManager.ts` (prédicats de filtre/tri purs, dont le filtre cercle/auteur/série), `genreNames.ts` (tags : clé japonaise de référence, libellé affiché selon la langue), `collections.ts` (collections utilisateur et automatiques, étagères de l'accueil), `statsManager.ts` (statistiques, temps de jeu par semaine), `wishlist.ts` (liste de souhaits, IPC),
 `metadataManager.ts`, `osHandler.ts` (lancement de jeu, playtime), `settings.ts` (persistance), `timeFormatter.ts`, `constants.ts`.

## Pourquoi cette architecture

La logique dans `src/lib/` était auparavant mêlée à de la manipulation directe du DOM (anciens `uiManager.js`/`eventListeners.js`/`gameInfoHandler.js`, supprimés). Elle en a été extraite pour permettre la réécriture de la couche de présentation en composants React réels — notamment en vue d'une synchronisation avec Claude Design (`/design-sync`), qui nécessite une bibliothèque de composants buildable.

## Intégration Electron ↔ Vite

`src/main/main.ts` charge soit le serveur de développement Vite (`process.env.VITE_DEV_SERVER_URL`, positionné par `npm run dev`), soit le build de production (`src/renderer/dist/index.html`, généré par `npm run build:renderer`). Le processus main/preload ne dépend pas de Vite.

## Abstractions importantes

- **Cache mémoire de la liste de dossiers** (`useGamesLibrary`) : le dossier de jeux n'est relu qu'après un scan explicite, pas à chaque frappe de recherche.
- **Chemins d'image `atom://`** construits localement (`atom://img/<ID>/<fichier>`, pas d'aller-retour IPC par carte de jeu) ; le main ne sert que le dossier `img_cache`.
- **Fallback image** : toutes les images utilisent `PLACEHOLDER_IMAGE` (SVG inline, `src/lib/constants.ts`) en cas d'erreur de chargement.
