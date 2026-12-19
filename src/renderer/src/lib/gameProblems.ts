import type { GameProblemsReport } from '../../../shared/ipc-types';
import { t } from './i18n.js';

export const detectGameProblems = () => window.electronAPI.detectGameProblems();

export interface ProblemGame {
  id: string;
  data: { fetchFailed?: boolean; error?: string | null; absentFromDlsite?: boolean };
}

/**
 * Explications des problèmes de chaque jeu (badge de sa jaquette). L'échec de
 * récupération se lit sur la fiche : il s'affiche sans attendre le bilan.
 */
export function describeGameProblems(games: ProblemGame[], report: GameProblemsReport | null): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  const add = (gameId: string, line: string) => (result[gameId] ??= []).push(line);

  for (const { id, data } of games) {
    if (data.absentFromDlsite) add(id, t('Fiche introuvable sur DLsite, même par le VPN : plus de récupération automatique. « Actualiser » reste possible.'));
    if (data.fetchFailed) add(id, data.error ? t('Fiche DLsite non récupérée : {error}', { error: data.error }) : t('Fiche DLsite non récupérée'));
  }
  if (!report) return result;

  for (const issue of report.noExecutable) {
    add(issue.gameId, issue.chosenMissing ? t('Exécutable choisi introuvable : {path}', { path: issue.chosenMissing }) : t('Aucun .exe dans le dossier'));
  }
  for (const issue of report.missingImages) {
    const list = [issue.cover ? t('jaquette') : null, issue.samples > 0 ? t('{n} échantillon(s)', { n: issue.samples }) : null].filter(Boolean).join(' · ');
    add(issue.gameId, t('Images manquantes : {list}', { list: list || t('téléchargement incomplet') }));
  }
  for (const issue of report.brokenPatches) add(issue.gameId, t('Patch « {name} » : des fichiers ont disparu', { name: issue.name }));
  for (const issue of report.duplicates) add(issue.gameId, t('Présent dans plusieurs dossiers : {roots}', { roots: issue.roots.join(' · ') }));
  return result;
}
