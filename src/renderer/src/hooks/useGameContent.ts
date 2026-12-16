import { useEffect, useState } from 'react';
import type { GameContentKind } from '../../../shared/game-content';

/**
 * Contenus de chaque jeu (sauvegardes, captures, patchs...). Relus seulement
 * quand les filtres avancés sont ouverts ou qu'un de ces filtres est actif :
 * c'est un parcours du disque, et ils changent en jouant.
 */
export function useGameContent(gameIds: string[], wanted: boolean, refreshKey: string) {
  const [content, setContent] = useState<Record<string, GameContentKind[]>>({});
  const key = `${wanted}:${refreshKey}:${gameIds.join('|')}`;

  useEffect(() => {
    if (!wanted || gameIds.length === 0) return;
    let cancelled = false;
    window.electronAPI
      .detectGameContent(gameIds)
      .then(result => !cancelled && setContent(result))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return content;
}
