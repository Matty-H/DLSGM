import { describe, expect, it } from 'vitest';
import {
  cardRatio,
  DLSITE_CARD_RATIO,
  hasMixedRatios,
  STEAM_CARD_RATIO,
  verticalNeighbor,
  type CardBox
} from '../../src/renderer/src/lib/cardLayout.js';

describe('cardRatio', () => {
  it('un jeu Steam est en paysage, les autres en 4:3', () => {
    expect(cardRatio('ST3576350', true)).toBe(STEAM_CARD_RATIO);
    // À hauteur égale, une vignette Steam fait 1,5 fois la largeur d'une DLsite.
    expect(STEAM_CARD_RATIO / DLSITE_CARD_RATIO).toBeCloseTo(1.5);
    expect(cardRatio('RJ01234567', true)).toBe(DLSITE_CARD_RATIO);
    expect(cardRatio('VJ012345', true)).toBe(DLSITE_CARD_RATIO);
  });

  it('option désactivée : tout est en 4:3', () => {
    expect(cardRatio('ST3576350', false)).toBe(DLSITE_CARD_RATIO);
  });
});

describe('hasMixedRatios', () => {
  it('la grille ne change de mise en page que si un jeu Steam est affiché et que l’option est active', () => {
    expect(hasMixedRatios(['RJ000001', 'RJ000002'], true)).toBe(false);
    expect(hasMixedRatios(['RJ000001', 'ST000440'], true)).toBe(true);
    expect(hasMixedRatios(['RJ000001', 'ST000440'], false)).toBe(false);
    expect(hasMixedRatios([], true)).toBe(false);
  });
});

describe('verticalNeighbor', () => {
  const box = (x: number, y: number, width: number): CardBox => ({ x, y, width, height: 198 });
  // Rangées mesurées dans Chromium (largeur 1200) : DLsite 265 px, Steam 346 px, espace 20 px.
  const rows: CardBox[] = [
    box(0, 0, 265), box(285, 0, 265), box(569, 0, 346), box(935, 0, 265),
    box(0, 218, 265), box(285, 218, 265), box(569, 218, 265), box(854, 218, 346),
    box(0, 437, 346), box(366, 437, 265)
  ];

  it('descend sur la vignette qui recouvre le plus celle de départ', () => {
    expect(verticalNeighbor(rows, 0, 1)).toBe(4);
    expect(verticalNeighbor(rows, 2, 1)).toBe(6); // Steam 569–915 : recouvre 569–834 (265) plus que 854–1200 (61)
    expect(verticalNeighbor(rows, 3, 1)).toBe(7);
    expect(verticalNeighbor(rows, 5, 1)).toBe(9); // 285–550 : 61 px sur la Steam 0–346, 184 px sur 366–631
  });

  it('remonte de même', () => {
    expect(verticalNeighbor(rows, 7, -1)).toBe(3);
    expect(verticalNeighbor(rows, 8, -1)).toBe(4);
    expect(verticalNeighbor(rows, 9, -1)).toBe(5);
  });

  it('rangée incomplète en dessous : la vignette la plus proche', () => {
    expect(verticalNeighbor(rows, 7, 1)).toBe(9);
  });

  it('pas de rangée dans ce sens : null', () => {
    expect(verticalNeighbor(rows, 1, -1)).toBeNull();
    expect(verticalNeighbor(rows, 9, 1)).toBeNull();
    expect(verticalNeighbor(rows, 42, 1)).toBeNull();
  });

  it('grille ordinaire : même résultat que « ± le nombre de colonnes »', () => {
    const grid = Array.from({ length: 10 }, (_, i) => box((i % 4) * 285, Math.floor(i / 4) * 218, 265));
    expect(verticalNeighbor(grid, 1, 1)).toBe(5);
    expect(verticalNeighbor(grid, 5, 1)).toBe(9);
    expect(verticalNeighbor(grid, 6, -1)).toBe(2);
  });
});
