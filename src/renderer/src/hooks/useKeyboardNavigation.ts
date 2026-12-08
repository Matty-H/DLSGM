import { useEffect } from 'react';
import { moveFocus } from './useGamepadNavigation';
import { verticalNeighbor } from '../lib/cardLayout.js';

interface KeyboardNavigationOptions {
  displayedGameIds: string[];
  /** Jeu dont la page de détail est ouverte. */
  selectedGameId: string | null;
  /** Jaquette ciblée dans la grille (page de détail fermée). */
  focusedGameId: string | null;
  isLibraryTab: boolean;
  /** Accueil : flèches = navigation spatiale entre les étagères, Entrée = ouvrir la jaquette. */
  isHomeTab: boolean;
  onFocusGame: (gameId: string) => void;
  onOpenGame: (gameId: string) => void;
  onClosePanel: () => void;
  onLeaveTab: () => void;
  onLaunchGame: (gameId: string) => void;
  onCarouselPrev: () => void;
  onCarouselNext: () => void;
}

/**
 * Jaquette au-dessus (-1) ou en dessous (+1) de `gameId`, d'après la place
 * réelle des jaquettes : avec des formats mélangés (jeux Steam en paysage),
 * les colonnes ne s'alignent pas d'une rangée à l'autre.
 */
function verticalGameId(gameId: string, direction: -1 | 1): string | null {
  const grid = document.querySelector<HTMLElement>('[data-games-grid]');
  if (!grid) return null;
  const cards = Array.from(grid.querySelectorAll<HTMLElement>('[data-game-id]'));
  const index = cards.findIndex(card => card.dataset.gameId === gameId);
  const boxes = cards.map(card => ({ x: card.offsetLeft, y: card.offsetTop, width: card.offsetWidth, height: card.offsetHeight }));
  const target = verticalNeighbor(boxes, index, direction);
  return target === null ? null : (cards[target].dataset.gameId ?? null);
}

/**
 * Raccourcis clavier globaux, façon navigation à la manette de SteamOS :
 * - grille : flèches pour déplacer le focus entre les jaquettes (haut/bas
 *   d'une rangée), Entrée pour ouvrir la page du jeu ciblé ;
 * - page d'un jeu : Entrée pour lancer, gauche/droite pour le carrousel
 *   (haut/bas restent au défilement natif), Échap pour revenir à la grille ;
 * - accueil : flèches pour passer d'une jaquette à l'autre (entre les
 *   étagères aussi), Entrée pour ouvrir ;
 * - autre onglet : Échap pour revenir à la bibliothèque.
 */
export function useKeyboardNavigation({
  displayedGameIds,
  selectedGameId,
  focusedGameId,
  isLibraryTab,
  isHomeTab,
  onFocusGame,
  onOpenGame,
  onClosePanel,
  onLeaveTab,
  onLaunchGame,
  onCarouselPrev,
  onCarouselNext
}: KeyboardNavigationOptions) {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      const isPanelOpen = isLibraryTab && selectedGameId !== null;

      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
        if (e.key === 'Escape') target.blur();
        return;
      }

      if (e.key === 'Escape') {
        if (!isLibraryTab) {
          onLeaveTab();
        } else if (isPanelOpen) {
          onClosePanel();
        }
        return;
      }

      if (isHomeTab) {
        const directions: Record<string, 'up' | 'down' | 'left' | 'right'> = {
          ArrowUp: 'up',
          ArrowDown: 'down',
          ArrowLeft: 'left',
          ArrowRight: 'right'
        };
        if (e.key in directions) {
          e.preventDefault();
          moveFocus(directions[e.key]);
        } else if (e.key === 'Enter' && target.dataset.gameId) {
          e.preventDefault();
          target.click();
        }
        return;
      }

      if (!isLibraryTab) return;

      // Entrée sur un bouton focalisé doit activer ce bouton, pas lancer le jeu.
      if (e.key === 'Enter' && target.tagName !== 'BUTTON' && target.tagName !== 'A') {
        if (isPanelOpen && selectedGameId) {
          e.preventDefault();
          onLaunchGame(selectedGameId);
        } else if (!isPanelOpen && focusedGameId) {
          e.preventDefault();
          onOpenGame(focusedGameId);
        }
        return;
      }

      if (isPanelOpen) {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          if (e.key === 'ArrowLeft') onCarouselPrev();
          else onCarouselNext();
        }
        return;
      }

      const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
      if (!arrows.includes(e.key) || displayedGameIds.length === 0) return;
      e.preventDefault();

      const currentIndex = focusedGameId ? displayedGameIds.indexOf(focusedGameId) : -1;
      if (currentIndex === -1 || !focusedGameId) {
        onFocusGame(displayedGameIds[0]);
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const target = verticalGameId(focusedGameId, e.key === 'ArrowUp' ? -1 : 1);
        if (target && displayedGameIds.includes(target)) onFocusGame(target);
        return;
      }
      const nextIndex = currentIndex + (e.key === 'ArrowLeft' ? -1 : 1);
      if (nextIndex >= 0 && nextIndex < displayedGameIds.length) {
        onFocusGame(displayedGameIds[nextIndex]);
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [
    displayedGameIds,
    selectedGameId,
    focusedGameId,
    isLibraryTab,
    isHomeTab,
    onFocusGame,

    onOpenGame,
    onClosePanel,
    onLeaveTab,
    onLaunchGame,
    onCarouselPrev,
    onCarouselNext
  ]);
}
