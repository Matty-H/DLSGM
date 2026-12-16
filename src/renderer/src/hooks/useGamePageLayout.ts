import { useCallback, useEffect, useState } from 'react';
import { sanitizeGamePageLayout, type GamePageLayout } from '../../../shared/game-page-layout';

// Dernière disposition connue : la page suivante s'affiche directement avec elle.
let known: GamePageLayout | null = null;

/** Disposition des tuiles de la page d'un jeu, enregistrée à chaque changement. */
export function useGamePageLayout(): [GamePageLayout, (layout: GamePageLayout) => void] {
  const [layout, setLayout] = useState<GamePageLayout>(() => known ?? sanitizeGamePageLayout(undefined));

  useEffect(() => {
    let cancelled = false;
    window.electronAPI.getSettings().then(settings => {
      if (cancelled) return;
      known = sanitizeGamePageLayout(settings.gamePageLayout);
      setLayout(known);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const save = useCallback((next: GamePageLayout) => {
    known = next;
    setLayout(next);
    window.electronAPI.saveGamePageLayout(next).catch(error => console.error('Disposition non enregistrée :', error));
  }, []);

  return [layout, save];
}
