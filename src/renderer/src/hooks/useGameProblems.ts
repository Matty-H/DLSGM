import { useEffect, useMemo, useState } from 'react';
import { describeGameProblems, detectGameProblems } from '../lib/gameProblems.js';
import type { GameProblemsReport } from '../../../shared/ipc-types';

/**
 * Problèmes de chaque jeu affiché, constatés par main en tâche de fond. Pas
 * pendant un scan (les images arrivent encore) ; `refreshKey` force une relecture.
 */
export function useGameProblems(games: { id: string; data: any }[], scanning: boolean, refreshKey: string) {
  const [report, setReport] = useState<GameProblemsReport | null>(null);
  // Ce qui, dans une fiche, change un constat.
  const key = games.map(({ id, data }) => `${id},${data.fetchFailed},${data.absentFromDlsite},${data.imagesComplete},${data.imagesVersion},${data.executablePath},${data.category}`).join('|');

  useEffect(() => {
    if (scanning) return;
    let cancelled = false;
    // Regroupe les changements rapprochés en une seule vérification.
    const timer = setTimeout(() => {
      detectGameProblems()
        .then(result => !cancelled && setReport(result))
        .catch(error => console.error('Problèmes des jeux non vérifiés :', error));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, scanning, refreshKey]);

  return useMemo(() => describeGameProblems(games, report), [games, report]);
}
