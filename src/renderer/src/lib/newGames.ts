/**
 * Jeux qui viennent d'arriver dans la bibliothèque (import d'archive,
 * réception réseau, dossier ajouté) : leur jaquette entre avec une animation à
 * part (animations.css, card-new).
 *
 * `known` = les jeux présents au rendu précédent, `null` tant que la
 * bibliothèque n'a pas été lue : ce premier contenu sert de référence, rien
 * n'y est nouveau. Est nouveau tout jeu présent maintenant et absent juste
 * avant — y compris un jeu supprimé puis réimporté (sa fiche reste dans le
 * cache, mais c'est bien une arrivée).
 *
 * Au-delà de `MAX_NEW_AT_ONCE` arrivées d'un coup, ce n'est pas un import
 * (les jeux arrivent un par un) mais une autre bibliothèque qui s'affiche —
 * dossier changé, disque rebranché : rien n'est signalé.
 *
 * Même règle pour une bibliothèque sans fiches (premier scan, cache vidé) :
 * le scan affiche les jeux au fil de l'eau, donc un par un, et le plafond par
 * rendu ne joue plus. C'est le scan qui le sait d'avance (`isBulkScan`, sur le
 * nombre de fiches qu'il va récupérer) ; tant qu'il dure, la bibliothèque est
 * tenue pour « pas encore lue » (`trackNewGames` avec `ready` à faux) et son
 * contenu à la fin du scan ressert de référence.
 */
export const MAX_NEW_AT_ONCE = 8;

export function detectNewGames(known: ReadonlySet<string> | null, ids: readonly string[]): { known: Set<string>; added: string[] } {
  const next = new Set(ids);
  if (known === null) return { known: next, added: [] };
  const added = ids.filter(id => !known.has(id));
  return { known: next, added: added.length > MAX_NEW_AT_ONCE ? [] : added };
}

/** Un scan qui doit récupérer autant de fiches construit une bibliothèque : ce ne sont pas des imports. */
export function isBulkScan(gamesToFetch: number): boolean {
  return gamesToFetch > MAX_NEW_AT_ONCE;
}

/**
 * `detectNewGames` tant que la bibliothèque est lisible (`ready`) ; sinon la
 * référence est oubliée (`known: null`) et rien n'est signalé — la prochaine
 * lecture resservira de référence.
 */
export function trackNewGames(known: ReadonlySet<string> | null, ids: readonly string[], ready: boolean): { known: Set<string> | null; added: string[] } {
  return ready ? detectNewGames(known, ids) : { known: null, added: [] };
}
