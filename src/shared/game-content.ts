/**
 * Ce qu'un jeu possède, pour les filtres avancés de la bibliothèque. Tout est
 * relevé par main (src/main/game-content.ts) sauf `executable`, que la
 * détection des plateformes connaît déjà.
 */
export const GAME_CONTENT_KINDS = ['executable', 'save', 'captures', 'patches', 'cheat', 'work'] as const;

export type GameContentKind = (typeof GAME_CONTENT_KINDS)[number];
