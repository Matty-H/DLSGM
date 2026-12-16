import type { GamePreview } from '../shared/ipc-types';

/**
 * Couverture et vrai titre d'un jeu, pour savoir de quoi on parle pendant le
 * rangement d'un dossier en vrac : la fiche de la bibliothèque si elle existe,
 * sinon celle du magasin, sans rien écrire (ni cache, ni image).
 */

/** Champs de fiche utilisés (cache ou magasin). */
export interface PreviewMetadata {
  work_name?: string | null;
  work_name_en?: string | null;
  circle?: string | null;
  work_image?: string | null;
  age_category?: string | null;
  fetchFailed?: boolean;
}

export interface GamePreviewDeps {
  cached: () => Promise<PreviewMetadata | undefined>;
  /** URL `atom://` de la couverture déjà téléchargée, sinon null. */
  cachedCover: () => string | null;
  fetch: () => Promise<PreviewMetadata>;
  /** Image distante en `data:` (la page ne charge aucune image d'un autre site). */
  image: (url: string) => Promise<string | null>;
}

export async function gamePreview(deps: GamePreviewDeps): Promise<GamePreview | null> {
  const entry = await deps.cached();
  let metadata = entry?.work_name && !entry.fetchFailed ? entry : undefined;
  let cover = metadata ? deps.cachedCover() : null;
  // Une erreur (réseau, VPN, œuvre inconnue) remonte telle quelle : la taire ferait croire à un mauvais ID.
  metadata ??= await deps.fetch();
  if (!metadata.work_name) return null;
  const url = metadata.work_image;
  // 'manual' : couverture ajoutée à la main, rien à télécharger.
  if (!cover && url && url !== 'manual') cover = await deps.image(url);
  return {
    name: metadata.work_name,
    nameEn: metadata.work_name_en && metadata.work_name_en !== metadata.work_name ? metadata.work_name_en : null,
    circle: metadata.circle ?? null,
    cover,
    adult: metadata.age_category === 'R18'
  };
}
