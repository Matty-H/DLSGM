import { msg, tr } from './i18n.js';

/** Touches sans caractère : leur nom. */
const NAMES: Record<string, string> = {
  Escape: msg('Échap'),
  Backspace: msg('Retour arrière'),
  Tab: msg('Tabulation'),
  Enter: msg('Entrée'),
  Space: msg('Espace'),
  CapsLock: msg('Verr. maj'),
  ControlLeft: msg('Ctrl gauche'),
  ControlRight: msg('Ctrl droit'),
  ShiftLeft: msg('Maj gauche'),
  ShiftRight: msg('Maj droite'),
  ArrowUp: msg('Flèche haut'),
  ArrowDown: msg('Flèche bas'),
  ArrowLeft: msg('Flèche gauche'),
  ArrowRight: msg('Flèche droite'),
  Home: msg('Début'),
  End: msg('Fin'),
  PageUp: msg('Page précédente'),
  PageDown: msg('Page suivante'),
  Insert: msg('Inser'),
  Delete: msg('Suppr')
};

const NUMPAD: Record<string, string> = { Add: '+', Subtract: '-', Multiply: '*', Divide: '/', Decimal: '.' };

/**
 * Nom affiché d'une touche physique (`KeyboardEvent.code`). `layout` :
 * caractères de la disposition de l'utilisateur (« KeyW » → Z en AZERTY).
 */
export function keyLabel(code: string, layout: ReadonlyMap<string, string>): string {
  if (NAMES[code]) return tr(NAMES[code]);
  if (code.startsWith('Numpad')) {
    const key = code.slice(6);
    return tr(msg('Pavé {key}')).replace('{key}', key === 'Enter' ? tr(NAMES.Enter) : NUMPAD[key] ?? key);
  }
  // Rangée des chiffres : le chiffre, même quand la disposition donne & é " sans Maj.
  if (code.startsWith('Digit')) return code.slice(5);
  return layout.get(code)?.toUpperCase() ?? code.replace(/^Key/, '');
}
