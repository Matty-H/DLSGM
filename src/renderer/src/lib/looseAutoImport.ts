import type { LooseFolderListing, LooseItem } from '../../../shared/ipc-types';

/**
 * Éléments qu'un rangement importe d'office (réglage `autoImportSortedIds`) :
 * ceux dont l'ID est déjà connu (nom, `steam_appid.txt`) et qui ne sont pas
 * installés, un seul par ID. Jamais un jeu déjà installé (comparer ou
 * remplacer reste un choix de l'utilisateur), ni un élément sans ID.
 */
export function autoImportCandidates(listing: Pick<LooseFolderListing, 'items' | 'libraryIds'>): { item: LooseItem; gameId: string }[] {
  const seen = new Set<string>();
  const found: { item: LooseItem; gameId: string }[] = [];
  for (const item of listing.items) {
    const gameId = item.gameId;
    if (!gameId || listing.libraryIds.includes(gameId) || seen.has(gameId)) continue;
    seen.add(gameId);
    found.push({ item, gameId });
  }
  return found;
}
