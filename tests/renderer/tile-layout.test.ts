import { describe, expect, it } from 'vitest';
import { TILE_IDS, defaultGamePageLayout, sanitizeGamePageLayout, type GamePageLayout } from '../../src/shared/game-page-layout';
import { dropTile, errorTile, hideTile, moveHorizontally, moveVertically, placeTiles, resizeTile, showTile } from '../../src/renderer/src/lib/tileLayout';

const layout: GamePageLayout = {
  tiles: [{ id: 'about', x: 0, w: 2 }, { id: 'tags', x: 2, w: 1 }, { id: 'details', x: 0, w: 2 }, { id: 'collections', x: 2, w: 1 }],
  hidden: []
};
const heights = { about: 300, tags: 100, details: 200, collections: 100 };
const order = (value: GamePageLayout) => value.tiles.map(tile => tile.id);
const all = new Set(TILE_IDS);

describe('disposition enregistrée', () => {
  it('complète une disposition vide ou illisible avec celle par défaut', () => {
    expect(sanitizeGamePageLayout(undefined)).toEqual(defaultGamePageLayout());
    expect(sanitizeGamePageLayout('x')).toEqual(defaultGamePageLayout());
  });

  it('ignore les tuiles inconnues ou en double, borne les valeurs, garde les retirées', () => {
    const result = sanitizeGamePageLayout({
      tiles: [{ id: 'saves', x: 9, w: 9 }, { id: 'saves', x: 0, w: 1 }, { id: 'nope', x: 0, w: 1 }, { id: 'tags', x: 0, w: 1 }],
      hidden: ['tags', 'nope']
    });
    expect(result.hidden).toEqual(['tags']);
    expect(result.tiles[0]).toEqual({ id: 'saves', x: 0, w: 3 });
    expect([...result.tiles.map(t => t.id), ...result.hidden].sort()).toEqual([...TILE_IDS].sort());
  });
});

describe('placement', () => {
  it('fait remonter chaque tuile sous celles de ses colonnes, sans compter les vides', () => {
    const { boxes, height } = placeTiles(layout.tiles, { ...heights, tags: 0 }, 3, 20);
    expect(boxes.tags).toBeUndefined();
    expect(boxes.details).toMatchObject({ x: 0, w: 2, top: 320 });
    expect(boxes.collections).toMatchObject({ x: 2, top: 0 });
    expect(height).toBe(520);
  });

  it('tient dans une seule colonne en fenêtre étroite', () => {
    const { boxes } = placeTiles(layout.tiles, heights, 1, 20);
    expect(boxes.tags).toMatchObject({ x: 0, w: 1, top: 320 });
  });
});

describe('édition', () => {
  it('monte par-dessus la voisine de la même colonne', () => {
    expect(order(moveVertically(layout, 'collections', -1, all))).toEqual(['about', 'collections', 'tags', 'details']);
    expect(order(moveVertically(layout, 'about', 1, all))).toEqual(['tags', 'details', 'about', 'collections']);
    expect(moveVertically(layout, 'about', -1, all)).toBe(layout);
  });

  it('change de colonne et de largeur sans sortir de la grille', () => {
    expect(moveHorizontally(layout, 'tags', 1).tiles[1]).toMatchObject({ x: 2 });
    expect(moveHorizontally(layout, 'tags', -1).tiles[1]).toMatchObject({ x: 1 });
    expect(resizeTile(layout, 'tags', 1).tiles[1]).toEqual({ id: 'tags', x: 1, w: 2 });
  });

  it('retire puis remet une tuile', () => {
    const without = hideTile(layout, 'tags');
    expect(without.hidden).toEqual(['tags']);
    expect(order(without)).not.toContain('tags');
    const back = showTile(without, 'tags', { id: 'tags', x: 2, w: 1 });
    expect(back.hidden).toEqual([]);
    expect(order(back)[0]).toBe('tags');
  });

  // Régression : les erreurs de patch ou de debug ne s'affichaient que dans « Moteur ».
  it('une erreur reste visible quand la tuile « Moteur » est retirée', () => {
    expect(errorTile('patches', ['engine'])).toBe('patches');
    expect(errorTile('debug', [])).toBe('debug');
    expect(errorTile('engine', ['engine'])).toBe('text');
    expect(errorTile('engine', ['engine', 'text'])).toBe('cheat');
  });

  it('pose une tuile glissée dans la colonne et au rang du pointeur', () => {
    const top = dropTile(layout, 'collections', { column: 0, y: 10 }, heights, 3, 20);
    expect(order(top)).toEqual(['collections', 'about', 'tags', 'details']);
    expect(top.tiles[0].x).toBe(0);
    const bottom = dropTile(layout, 'tags', { column: 2, y: 5000 }, heights, 3, 20);
    expect(order(bottom)).toEqual(['about', 'details', 'collections', 'tags']);
  });
});
