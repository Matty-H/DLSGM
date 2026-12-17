import { ChevronRight, SlidersHorizontal } from 'lucide-react';
import GameCard from '../GameCard/GameCard';
import type { Shelf, ShelfSize } from '../../lib/collections.js';
import { t } from '../../lib/i18n.js';
import { isAdultBlurred } from '../../lib/adultContent.js';
import { cardRatio, DLSITE_CARD_RATIO } from '../../lib/cardLayout.js';

export interface HomeScreenProps {
  shelves: Shelf[];
  /** Aucun jeu dans la bibliothèque (dossier vide ou non configuré). */
  isLibraryEmpty: boolean;
  runningGames: Set<string>;
  /** Problèmes par jeu (lib/gameProblems). */
  gameProblems: Record<string, string[]>;
  blurAdultContent: boolean;
  /** Réglage « Vignettes Steam au format Steam ». */
  steamRatio: boolean;
  revealedGames: Set<string>;
  getWorkImageSrc: (gameId: string) => string;
  onOpenGame: (gameId: string) => void;
  onReveal: (gameId: string) => void;
  /** "Tout voir" : ouvre la bibliothèque filtrée / triée comme l'étagère. */
  onShowAll: (showAll: Shelf['showAll']) => void;
  /** Ouvre Paramètres › Collections sur cette collection. */
  onEditCollection: (collectionId: string) => void;
}

// Largeur d'une jaquette 4:3 selon la taille choisie pour l'étagère ; une jaquette d'un autre format garde la même hauteur.
const CARD_WIDTH: Record<ShelfSize, number> = { small: 160, medium: 220, large: 300 };

const noop = () => undefined;

/**
 * Accueil façon SteamOS : une étagère horizontale par collection
 * automatique (récemment joués, à finir, ajoutés récemment, jamais lancés)
 * puis par collection de l'utilisateur.
 */
export default function HomeScreen({
  shelves,
  isLibraryEmpty,
  runningGames,
  gameProblems,
  blurAdultContent,
  steamRatio,
  revealedGames,
  getWorkImageSrc,
  onOpenGame,
  onReveal,
  onShowAll,
  onEditCollection
}: HomeScreenProps) {
  return (
    <div data-scroll-root className="anim-stagger min-h-0 flex-1 overflow-y-auto px-6 pb-8 pt-4">
      {isLibraryEmpty && (
        <p className="text-text-secondary">{t('Aucun jeu dans la bibliothèque. Choisis ton dossier de jeux dans les paramètres.')}</p>
      )}

      {shelves.map(shelf => (
        <section key={shelf.key} className="mb-7">
          <div className="mb-3 flex items-baseline gap-3">
            <h2 className="m-0 text-[20px] font-bold">{shelf.title}</h2>
            <span className="section-title">{shelf.total}</span>
            <div className="ml-auto flex items-center gap-1">
              {shelf.collectionId && (
                <button
                  type="button"
                  onClick={() => onEditCollection(shelf.collectionId!)}
                  aria-label={t('Régler la collection {name}', { name: shelf.title })}
                  title={t('Régler la collection (jeux, règles, affichage)')}
                  className="btn btn-ghost btn-icon"
                >
                  <SlidersHorizontal size={15} strokeWidth={2.25} />
                </button>
              )}
              {shelf.total > 0 && (
                <button type="button" onClick={() => onShowAll(shelf.showAll)} className="btn btn-ghost py-1 text-[13px]">
                  {t('Tout voir')}
                  <ChevronRight size={15} strokeWidth={2.25} />
                </button>
              )}
            </div>
          </div>

          {shelf.games.length === 0 ? (
            <p className="m-0 flex flex-wrap items-center gap-2 text-[13px] text-text-muted">
              {t('Il semblerait que cette collection soit vide.')}
              {shelf.collectionId && (
                <button type="button" onClick={() => onEditCollection(shelf.collectionId!)} className="btn py-1 text-[13px]">
                  <SlidersHorizontal size={14} strokeWidth={2.25} />
                  {t('Régler ses paramètres dans « Collections »')}
                </button>
              )}
            </p>
          ) : (
            // Padding : le halo de focus des jaquettes ne doit pas être rogné par le défilement horizontal.
            <div className="-mx-2 flex gap-5 overflow-x-auto px-2 py-2">
              {shelf.games.map(({ id, data }, index) => (
                <div key={id} className="flex-shrink-0" style={{ width: Math.round((CARD_WIDTH[shelf.size] * cardRatio(id, steamRatio)) / DLSITE_CARD_RATIO) }}>
                  <GameCard
                    enterIndex={Math.min(index, 10)}
                    gameId={id}
                    gameData={data}
                    imageSrc={getWorkImageSrc(id)}
                    isRunning={runningGames.has(id)}
                    problems={gameProblems[id]}
                    isFocused={false}
                    isBlurred={isAdultBlurred(data.age_category, blurAdultContent, revealedGames.has(id))}
                    onOpenInfo={onOpenGame}
                    onReveal={onReveal}
                    onFocusGame={noop}
                    ratio={cardRatio(id, steamRatio)}
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
