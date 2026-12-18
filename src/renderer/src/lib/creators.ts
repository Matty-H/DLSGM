import type { GameCacheEntry } from './cacheManager.js';
import { msg } from './i18n.js';

/**
 * Champs créateurs d'une fiche (cercle, auteur, série…) et correspondance
 * d'un jeu avec l'un d'eux. Module à part pour que filterManager et
 * collections l'utilisent sans s'importer l'un l'autre. Pur, sans DOM.
 */

/** Champs de fiche qui désignent une personne ou un groupe, filtrables depuis la page d'un jeu. */
export type CreatorField =
  | 'circle'
  | 'brand'
  | 'publisher'
  | 'label'
  | 'series'
  | 'author'
  | 'writer'
  | 'scenario'
  | 'illustration'
  | 'voice_actor'
  | 'music';

/** Clés de traduction : afficher avec tr(). */
export const CREATOR_FIELD_LABELS: Record<CreatorField, string> = {
  circle: msg('Cercle'),
  brand: msg('Marque'),
  publisher: msg('Éditeur'),
  label: msg('Label'),
  series: msg('Série'),
  author: msg('Auteur'),
  writer: msg('Scénariste'),
  scenario: msg('Scénario'),
  illustration: msg('Illustration'),
  voice_actor: msg('Voix'),
  music: msg('Musique')
};

/** Filtre "même cercle / auteur / série..." : correspondance exacte sur un champ. */
export interface CreatorFilter {
  field: CreatorField;
  value: string;
  /**
   * Cercle / marque : identifiant DLsite (RG...), qui ne dépend pas de la
   * langue du fetch ("cat 3" et "猫3" sont le même cercle).
   */
  makerId?: string | null;
  /** Autres noms du même cercle (sa traduction anglaise) : pour les fiches sans identifiant. */
  otherNames?: (string | null | undefined)[];
}

/** Correspondance d'un jeu avec un filtre créateur : par identifiant de cercle si les deux l'ont, sinon par nom. */
export function matchesCreator(game: GameCacheEntry, filter: CreatorFilter): boolean {
  const gameMakerId = (game as Record<string, unknown>).maker_id;
  if ((filter.field === 'circle' || filter.field === 'brand') && filter.makerId && typeof gameMakerId === 'string' && gameMakerId) {
    return gameMakerId === filter.makerId;
  }
  // Espaces autour ignorés : un nom saisi à la main (" ティッシュはこ") reste le même cercle.
  const names = [filter.value, ...(filter.otherNames ?? [])].filter((n): n is string => Boolean(n)).map(n => n.trim());
  const gameNames = creatorValues(game, filter.field);
  if (filter.field === 'circle' && typeof game.circle_en === 'string') gameNames.push(game.circle_en.trim());
  return gameNames.some(name => names.includes(name));
}

/** Valeurs d'un champ créateur d'une fiche (chaîne ou liste selon le champ), sans espaces autour. */
export function creatorValues(game: GameCacheEntry, field: CreatorField): string[] {
  const value = (game as Record<string, unknown>)[field];
  const values = Array.isArray(value) ? value : [value];
  return values.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map(v => v.trim());
}
