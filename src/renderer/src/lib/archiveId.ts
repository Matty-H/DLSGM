import { isMakerId } from '../../../shared/game-source';

/**
 * ID DLsite saisi à la main pour une archive qui n'en porte pas : seul, ou
 * pris dans un texte collé (adresse de la page DLsite, nom de dossier).
 * null tant que la saisie n'en contient pas.
 */
export function parseDlsiteId(input: string): string | null {
  return idsIn(input).find(id => !isMakerId(id)) ?? null;
}

/** La saisie ne désigne qu'un créateur (adresse d'une page de cercle) : à dire à l'utilisateur. */
export function isMakerOnly(input: string): boolean {
  const ids = idsIn(input);
  return ids.length > 0 && ids.every(isMakerId);
}

function idsIn(input: string): string[] {
  return [...input.matchAll(/(?:^|[^A-Za-z0-9])([A-Za-z]{2}\d{6,9})(?![0-9])/g)].map(m => m[1].toUpperCase());
}
