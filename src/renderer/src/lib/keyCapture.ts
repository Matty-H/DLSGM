/** D'où vient la touche choisie : clavier de la page (fiche du jeu) ou jeu en cours (overlay). */
export interface KeyCaptureSource {
  /** Avant la première touche (démarrage du worker). */
  prepare(): Promise<void>;
  /** Code de la prochaine touche ; null : non remappable ; undefined : abandon. */
  next(): Promise<string | null | undefined>;
  cancel(): void;
}

/** Overlay : il ne reçoit pas le clavier, main capte la touche appuyée dans le jeu. */
export const gameKeySource = (gameId: string): KeyCaptureSource => ({
  prepare: () => window.electronAPI.prepareKeyCapture(gameId),
  next: () => window.electronAPI.captureGameKey(),
  cancel: () => void window.electronAPI.cancelKeyCapture()
});
