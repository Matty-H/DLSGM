/**
 * Ce qu'un jeu possède, pour les filtres avancés de la bibliothèque. Tout est
 * relevé par main (src/main/game-content.ts) sauf `launchArguments`, déjà
 * dans la fiche du jeu.
 */
export const GAME_CONTENT_KINDS = ['launchArguments','save', 'captures', 'patches', 'cheat', 'work'] as const;

export type GameContentKind = (typeof GAME_CONTENT_KINDS)[number];
