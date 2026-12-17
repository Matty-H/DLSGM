/**
 * Jeux dont le dossier est en cours de modification (patch, remplacement) :
 * une seule opération à la fois par jeu, et aucun lancement pendant ce temps.
 */
export class GameLocks {
  private readonly held = new Set<string>();

  constructor(private readonly busyMessage: () => string) {}

  /** Lève si le jeu est verrouillé. */
  assertFree(gameId: string): void {
    if (this.held.has(gameId)) throw new Error(this.busyMessage());
  }

  /** Verrouille le jeu le temps de `work` ; le verrou est pris avant le premier `await`. */
  async run<T>(gameId: string, work: () => Promise<T>): Promise<T> {
    this.assertFree(gameId);
    this.held.add(gameId);
    try {
      return await work();
    } finally {
      this.held.delete(gameId);
    }
  }
}
