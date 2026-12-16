import { GAME_CONTENT_KINDS, type GameContentKind } from '../../../shared/game-content.js';
import type { OsPlatform } from '../../../shared/platforms.js';
import { msg } from './i18n.js';

export const CONTENT_LABELS: Record<GameContentKind, string> = {
  executable: msg('Exécutable'),
  save: msg('Sauvegarde'),
  captures: msg('Captures'),
  patches: msg('Patchs'),
  cheat: msg('Cheat Engine'),
  work: msg('Dossier Work')
};

/** Contenus d'un jeu : ceux relevés par main, plus « exécutable » (Windows ou Mac). */
export function gameContents(found: GameContentKind[] | undefined, platforms: OsPlatform[] | undefined): GameContentKind[] {
  const executable = platforms?.some(platform => platform === 'windows' || platform === 'mac') ?? false;
  return executable ? ['executable', ...(found ?? [])] : (found ?? []);
}

/** Le jeu possède tous les contenus demandés. */
export function hasAllContent(contents: GameContentKind[], selected: GameContentKind[]): boolean {
  return selected.every(kind => contents.includes(kind));
}

/** Filtres à proposer : ceux qui ont au moins un jeu, plus ceux déjà cochés (pour pouvoir les retirer). */
export function contentOptions(
  contentsByGame: GameContentKind[][],
  selected: GameContentKind[]
): { kind: GameContentKind; count: number }[] {
  return GAME_CONTENT_KINDS.map(kind => ({ kind, count: contentsByGame.filter(c => c.includes(kind)).length })).filter(
    option => option.count > 0 || selected.includes(option.kind)
  );
}
