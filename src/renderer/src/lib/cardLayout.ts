/**
 * Format des vignettes de la bibliothèque. Une jaquette DLsite est en 4:3
 * (560×420) ; celle d'un jeu Steam (`ST…`) est une image de boutique en
 * paysage (capsule 616×353), rognée d'un quart en 4:3. Avec l'option
 * « Vignettes Steam au format Steam », une vignette Steam est en paysage 2:1
 * (1,5 fois la largeur d'une DLsite) et la grille passe en rangées justifiées : dans une rangée, toutes
 * les vignettes ont la même hauteur et se partagent la largeur selon leur
 * format.
 *
 * Module sans DOM : les composants lui donnent les places déjà mesurées.
 */
import { steamAppId } from '../../../shared/game-source';

export const DLSITE_CARD_RATIO = 4 / 3;
/** 2:1 : à hauteur égale, une vignette Steam fait 1,5 fois la largeur d'une vignette DLsite (choix de l'utilisateur). La capsule 616×353 y perd 13 % de sa hauteur, l'en-tête 460×215 presque rien. */
export const STEAM_CARD_RATIO = DLSITE_CARD_RATIO * 1.5;

/** Hauteur de base d'une rangée justifiée : celle d'une vignette 4:3 de 220 px, la largeur minimale de la grille ordinaire. */
export const ROW_BASE_HEIGHT = 165;

/** Largeur / hauteur de la vignette d'un jeu. */
export function cardRatio(gameId: string, steamRatio: boolean): number {
  return steamRatio && steamAppId(gameId) !== null ? STEAM_CARD_RATIO : DLSITE_CARD_RATIO;
}

/** Vrai si la liste mélange les formats : la grille doit alors passer en rangées justifiées. */
export function hasMixedRatios(gameIds: string[], steamRatio: boolean): boolean {
  return steamRatio && gameIds.some(id => steamAppId(id) !== null);
}

export interface CardBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Vignette atteinte par « haut » (-1) ou « bas » (+1) depuis `index` : dans la
 * rangée voisine, celle qui recouvre le plus la vignette de départ à
 * l'horizontale, sinon la plus proche de son centre (rangée incomplète). Les
 * colonnes ne s'alignent plus d'une rangée à l'autre quand les formats sont
 * mélangés : compter « ± le nombre de colonnes » ne vaut que pour la grille
 * ordinaire. null s'il n'y a pas de rangée dans ce sens.
 */
export function verticalNeighbor(boxes: CardBox[], index: number, direction: -1 | 1): number | null {
  const from = boxes[index];
  if (!from) return null;
  // Rangée voisine : la position verticale la plus proche dans le bon sens (1 px de tolérance d'arrondi).
  let rowY: number | null = null;
  for (const box of boxes) {
    const delta = (box.y - from.y) * direction;
    if (delta <= 1) continue;
    if (rowY === null || delta < (rowY - from.y) * direction) rowY = box.y;
  }
  if (rowY === null) return null;

  const center = from.x + from.width / 2;
  let best: number | null = null;
  let bestOverlap = -1;
  let bestDistance = Infinity;
  boxes.forEach((box, i) => {
    if (Math.abs(box.y - rowY!) > 1) return;
    const overlap = Math.max(0, Math.min(box.x + box.width, from.x + from.width) - Math.max(box.x, from.x));
    const distance = Math.abs(box.x + box.width / 2 - center);
    if (overlap > bestOverlap + 0.5 || (Math.abs(overlap - bestOverlap) <= 0.5 && distance < bestDistance)) {
      best = i;
      bestOverlap = overlap;
      bestDistance = distance;
    }
  });
  return best;
}
