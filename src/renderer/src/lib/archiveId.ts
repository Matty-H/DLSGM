/**
 * ID DLsite saisi à la main pour une archive qui n'en porte pas : seul, ou
 * pris dans un texte collé (adresse de la page DLsite, nom de dossier).
 * null tant que la saisie n'en contient pas.
 */
export function parseDlsiteId(input: string): string | null {
  const match = /(?:^|[^A-Za-z0-9])([A-Za-z]{2}\d{6,9})(?![0-9])/.exec(input);
  return match ? match[1].toUpperCase() : null;
}
