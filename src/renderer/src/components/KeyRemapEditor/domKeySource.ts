import type { KeyCaptureSource } from '../../lib/keyCapture.js';
import { isRemappableKey } from '../../../../shared/key-remap';

/** Page du jeu : la prochaine touche appuyée dans la fenêtre. */
export function domKeySource(): KeyCaptureSource {
  let stop: (() => void) | null = null;
  return {
    prepare: () => Promise.resolve(),
    next: () =>
      new Promise(resolve => {
        // En phase de capture : la touche ne doit ni fermer la page ni activer un bouton.
        const onKey = (event: KeyboardEvent) => {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (event.type !== 'keydown' || event.repeat) return;
          stop?.();
          resolve(isRemappableKey(event.code) ? event.code : null);
        };
        stop = () => {
          stop = null;
          window.removeEventListener('keydown', onKey, true);
          window.removeEventListener('keyup', onKey, true);
          resolve(undefined);
        };
        window.addEventListener('keydown', onKey, true);
        window.addEventListener('keyup', onKey, true);
      }),
    cancel: () => stop?.()
  };
}
