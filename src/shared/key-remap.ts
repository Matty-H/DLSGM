/**
 * Remappage des touches clavier d'un jeu (entrée de cache `keyRemap`).
 * Sans import : compilé par tsc pour main, empaqueté par Vite pour le renderer.
 *
 * Une touche est désignée par sa position physique (`KeyboardEvent.code`),
 * indépendante de la disposition : « KeyW » est la touche marquée Z sur un
 * clavier AZERTY.
 */

export interface KeyMapping {
  /** Touche appuyée. */
  from: string;
  /** Touche que le jeu reçoit à sa place. */
  to: string;
}

/** Code de balayage (set 1), préfixe étendu, et code virtuel (0 : selon la disposition du clavier). */
export type PhysicalKey = [scan: number, extended: 0 | 1, vk: number];

const row = (codes: string[], firstScan: number): Record<string, PhysicalKey> =>
  Object.fromEntries(codes.map((code, i) => [code, [firstScan + i, 0, 0] as PhysicalKey]));

const letters = (keys: string, firstScan: number) => row([...keys].map(letter => `Key${letter}`), firstScan);

const FUNCTION_KEYS: Record<string, PhysicalKey> = Object.fromEntries(
  Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, [i < 10 ? 59 + i : 87 + i - 10, 0, 0x70 + i] as PhysicalKey])
);

/**
 * Touches remappables. Alt et Windows n'y sont pas : Alt+Espace (panique) et
 * les raccourcis de Windows doivent toujours marcher.
 */
export const PHYSICAL_KEYS: Record<string, PhysicalKey> = {
  ...row(['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'], 2),
  ...letters('QWERTYUIOP', 16),
  ...row(['BracketLeft', 'BracketRight'], 26),
  ...letters('ASDFGHJKL', 30),
  ...row(['Semicolon', 'Quote', 'Backquote'], 39),
  ...row(['Backslash'], 43),
  ...letters('ZXCVBNM', 44),
  ...row(['Comma', 'Period', 'Slash'], 51),
  ...row(['IntlBackslash'], 86),
  ...FUNCTION_KEYS,
  Escape: [1, 0, 0x1b],
  Backspace: [14, 0, 0x08],
  Tab: [15, 0, 0x09],
  Enter: [28, 0, 0x0d],
  ControlLeft: [29, 0, 0xa2],
  ControlRight: [29, 1, 0xa3],
  ShiftLeft: [42, 0, 0xa0],
  ShiftRight: [54, 0, 0xa1],
  Space: [57, 0, 0x20],
  CapsLock: [58, 0, 0x14],
  Numpad7: [71, 0, 0x67],
  Numpad8: [72, 0, 0x68],
  Numpad9: [73, 0, 0x69],
  NumpadSubtract: [74, 0, 0x6d],
  Numpad4: [75, 0, 0x64],
  Numpad5: [76, 0, 0x65],
  Numpad6: [77, 0, 0x66],
  NumpadAdd: [78, 0, 0x6b],
  Numpad1: [79, 0, 0x61],
  Numpad2: [80, 0, 0x62],
  Numpad3: [81, 0, 0x63],
  Numpad0: [82, 0, 0x60],
  NumpadDecimal: [83, 0, 0x6e],
  NumpadMultiply: [55, 0, 0x6a],
  NumpadDivide: [53, 1, 0x6f],
  NumpadEnter: [28, 1, 0x0d],
  Home: [71, 1, 0x24],
  ArrowUp: [72, 1, 0x26],
  PageUp: [73, 1, 0x21],
  ArrowLeft: [75, 1, 0x25],
  ArrowRight: [77, 1, 0x27],
  End: [79, 1, 0x23],
  ArrowDown: [80, 1, 0x28],
  PageDown: [81, 1, 0x22],
  Insert: [82, 1, 0x2d],
  Delete: [83, 1, 0x2e]
};

export const isRemappableKey = (code: unknown): code is string =>
  typeof code === 'string' && Object.prototype.hasOwnProperty.call(PHYSICAL_KEYS, code);

/** Touche d'un code de balayage lu par un hook clavier ; null si non remappable. */
export function keyFromScan(scan: number, extended: number): string | null {
  // Maj droite : avec ou sans le drapeau étendu selon Windows.
  const found = Object.entries(PHYSICAL_KEYS).find(([, [s, e]]) => s === scan && (scan === 54 || e === extended));
  return found ? found[0] : null;
}

/** Profil venu du renderer ou de la base : touches connues, une cible par touche, pas de touche sur elle-même. */
export function sanitizeKeyRemap(raw: unknown): KeyMapping[] {
  if (!Array.isArray(raw)) return [];
  const byFrom = new Map<string, string>();
  for (const item of raw) {
    const { from, to } = (item ?? {}) as Partial<KeyMapping>;
    if (isRemappableKey(from) && isRemappableKey(to)) byFrom.set(from, to);
  }
  return [...byFrom].filter(([from, to]) => from !== to).map(([from, to]) => ({ from, to }));
}

/** `scan:étendu:scanCible:étenduCible:vkCible,...` (workers PowerShell) ; `-` si vide. */
export function remapArgument(mappings: KeyMapping[]): string {
  const entries = sanitizeKeyRemap(mappings).map(({ from, to }) => {
    const [scan, ext] = PHYSICAL_KEYS[from];
    return [scan, ext, ...PHYSICAL_KEYS[to]].join(':');
  });
  return entries.join(',') || '-';
}
