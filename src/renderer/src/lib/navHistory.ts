/**
 * Historique de navigation (bouton « page précédente », Alt + ←, bouton
 * « précédent » de la souris) : une pile d'endroits visités, le dernier étant
 * l'endroit où l'on se trouve. Sans DOM : l'état et les effets sont dans App.
 */

export interface NavLocation {
  tab: string;
  /** Page de jeu ouverte (onglet Bibliothèque), sinon null. */
  gameId: string | null;
}

export const MAX_NAV_HISTORY = 50;

export function sameLocation(a: NavLocation, b: NavLocation): boolean {
  return a.tab === b.tab && a.gameId === b.gameId;
}

/** Ajoute l'endroit visité (rien si c'est déjà le dernier) ; garde les `MAX_NAV_HISTORY` derniers. */
export function pushLocation(history: NavLocation[], location: NavLocation): NavLocation[] {
  const last = history[history.length - 1];
  if (last && sameLocation(last, location)) return history;
  return [...history, location].slice(-MAX_NAV_HISTORY);
}

/**
 * Recule d'un endroit : renvoie l'endroit précédent et l'historique restant
 * (qui se termine par lui), ou null s'il n'y a rien avant. Les endroits que
 * `isValid` refuse (jeu disparu) sont sautés.
 */
export function goBack(
  history: NavLocation[],
  isValid: (location: NavLocation) => boolean = () => true
): { target: NavLocation; history: NavLocation[] } | null {
  let rest = history.slice(0, -1);
  while (rest.length > 0) {
    const target = rest[rest.length - 1];
    if (isValid(target)) return { target, history: rest };
    rest = rest.slice(0, -1);
  }
  return null;
}
