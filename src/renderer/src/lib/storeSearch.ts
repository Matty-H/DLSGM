/**
 * Recherche d'un jeu dans un magasin (dialogue « Quel est ce jeu ? ») : son
 * état (en cours, résultats, erreur) n'appartient qu'à ce magasin, et seule la
 * dernière recherche lancée s'affiche.
 */
export interface StoreSearchState<T> {
  searching: boolean;
  results: T[] | null;
  error: string;
}

export const IDLE_SEARCH = { searching: false, results: null, error: '' };

export function createStoreSearch<T>(
  onChange: (state: StoreSearchState<T>) => void,
  message: (error: unknown) => string
): (run: () => Promise<T[]>) => Promise<void> {
  let latest = 0;
  return async run => {
    const current = ++latest;
    onChange({ searching: true, results: null, error: '' });
    try {
      const results = await run();
      if (current === latest) onChange({ searching: false, results, error: '' });
    } catch (error) {
      if (current === latest) onChange({ searching: false, results: null, error: message(error) });
    }
  };
}
