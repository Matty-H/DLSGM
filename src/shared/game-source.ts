/**
 * D'où vient la fiche d'un jeu, d'après son ID. Un jeu acheté ailleurs que
 * sur DLsite mais présent sur Steam porte l'ID `ST<numéro Steam>` (complété
 * par des zéros jusqu'à 6 chiffres : `ST000440`), qui a la même forme qu'un
 * ID DLsite — dossiers, cache, images et canaux IPC le traitent donc comme
 * n'importe quel jeu ; seules la récupération de la fiche et les liens vers
 * le magasin diffèrent.
 *
 * Module sans import (partagé par main et le renderer).
 */

const STEAM_GAME_ID = /^ST(\d{6,9})$/;
/** Numéro utilisé par les jeux de test et les émulateurs Steam (« Spacewar ») : n'identifie aucun jeu. */
const SPACEWAR_APP_ID = 480;

/**
 * ID d'un créateur DLsite (cercle `RG`, marque `VG`, éditeur `BG`) : la même
 * forme qu'un ID d'œuvre, mais aucune fiche à récupérer.
 */
export function isMakerId(id: string): boolean {
  return /^(RG|VG|BG)\d{5,9}$/i.test(id);
}

/** ID d'un jeu (dossier, fiche) : deux lettres et 6 à 9 chiffres, hors ID de créateur. */
export function isGameId(id: string): boolean {
  return /^[A-Z]{2}\d{6,9}$/.test(id) && !isMakerId(id);
}

/** Numéro Steam d'un ID `ST…`, null pour tout autre ID. */
export function steamAppId(gameId: string): number | null {
  const match = STEAM_GAME_ID.exec(gameId);
  if (!match) return null;
  const appId = Number(match[1]);
  return appId > 0 ? appId : null;
}

/** ID DLSGM d'un numéro Steam, null s'il n'identifie pas un jeu. */
export function steamGameId(appId: number): string | null {
  if (!Number.isInteger(appId) || appId <= 0 || appId > 999_999_999 || appId === SPACEWAR_APP_ID) return null;
  return `ST${String(appId).padStart(6, '0')}`;
}

/** Contenu d'un `steam_appid.txt` (le numéro, seul sur la première ligne) → ID DLSGM. */
export function steamGameIdFromAppIdFile(content: string): string | null {
  const match = /^﻿?\s*(\d{1,9})\s*(?:\r?\n|$)/.exec(content);
  return match ? steamGameId(Number(match[1])) : null;
}

/**
 * Jeu « Custom » : ni DLsite ni Steam, fiche remplie à la main. Son ID
 * `CU<9 chiffres>` est tiré au hasard, pas numéroté : deux PC qui se partagent
 * des jeux ne doivent pas donner le même ID à deux jeux différents.
 */
export function isCustomId(id: string): boolean {
  return /^CU\d{9}$/.test(id);
}

export function newCustomGameId(random: () => number = Math.random): string {
  return `CU${String(Math.floor(random() * 1_000_000_000)).padStart(9, '0')}`;
}

/** Nom du magasin d'où vient la fiche (nom propre, jamais traduit). */
export const storeName = (gameId: string): 'DLsite' | 'Steam' => (steamAppId(gameId) !== null ? 'Steam' : 'DLsite');

/** Page du jeu sur son magasin (DLsite, ou Steam pour un ID `ST…`). */
export function storePageUrl(gameId: string): string {
  const appId = steamAppId(gameId);
  return appId !== null
    ? `https://store.steampowered.com/app/${appId}/`
    : `https://www.dlsite.com/maniax/work/=/product_id/${encodeURIComponent(gameId)}.html`;
}
