/** En dessous, un lancement n'est pas une partie (plantage au démarrage, fermé aussitôt). */
export const MIN_PLAY_SECONDS = 10;

/**
 * Le lancement compte-t-il (temps de jeu, session, « Dernière session ») ?
 * Un lancement non suivi (droits administrateur : durée inconnue) compte
 * toujours pour « Dernière session ».
 */
export function countsAsPlay(result: { duration?: number; untracked?: boolean }): boolean {
  return Boolean(result.untracked) || (result.duration ?? 0) >= MIN_PLAY_SECONDS;
}
