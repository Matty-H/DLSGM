import { GRID_COLUMNS, type GamePageLayout, type TileId, type TilePlacement } from '../../../shared/game-page-layout.js';

/** Placement des tuiles de la page d'un jeu (sans DOM : hauteurs fournies par la vue). */

export interface TileBox {
  x: number;
  w: number;
  top: number;
  height: number;
}

/** Colonnes affichées selon la largeur de la grille. */
export const columnCount = (width: number): number => (width >= 960 ? GRID_COLUMNS : width >= 640 ? 2 : 1);

/** Colonne et largeur ramenées au nombre de colonnes affichées. */
export function fitColumns(tile: { x: number; w: number }, columns: number): { x: number; w: number } {
  const w = Math.min(tile.w, columns);
  return { x: Math.min(tile.x, columns - w), w };
}

/**
 * Position de chaque tuile : sous la plus basse des tuiles précédentes des
 * colonnes qu'elle couvre. Une tuile sans hauteur (rien à afficher pour ce
 * jeu) n'est pas placée.
 */
export function placeTiles(
  tiles: TilePlacement[],
  heights: Partial<Record<TileId, number>>,
  columns: number,
  gap: number
): { boxes: Partial<Record<TileId, TileBox>>; height: number } {
  const bottoms = new Array<number>(columns).fill(0);
  const boxes: Partial<Record<TileId, TileBox>> = {};
  for (const tile of tiles) {
    const height = heights[tile.id] ?? 0;
    if (height <= 0) continue;
    const { x, w } = fitColumns(tile, columns);
    const top = Math.max(...bottoms.slice(x, x + w));
    boxes[tile.id] = { x, w, top, height };
    bottoms.fill(top + height + gap, x, x + w);
  }
  return { boxes, height: Math.max(0, Math.max(...bottoms) - gap) };
}

const overlaps = (a: { x: number; w: number }, b: { x: number; w: number }) => a.x < b.x + b.w && b.x < a.x + a.w;

/**
 * Monte ou descend une tuile : elle passe de l'autre côté de la voisine la
 * plus proche (dans le rang) qui partage une colonne avec elle et qui est
 * affichée (`visible`) — un échange avec une tuile d'une autre colonne ne se
 * verrait pas.
 */
export function moveVertically(layout: GamePageLayout, id: TileId, direction: -1 | 1, visible: Set<TileId>): GamePageLayout {
  const tiles = [...layout.tiles];
  const from = tiles.findIndex(tile => tile.id === id);
  if (from < 0) return layout;
  let to = from + direction;
  while (to >= 0 && to < tiles.length && !(visible.has(tiles[to].id) && overlaps(tiles[to], tiles[from]))) to += direction;
  if (to < 0 || to >= tiles.length) return layout;
  const [moved] = tiles.splice(from, 1);
  tiles.splice(to, 0, moved);
  return { ...layout, tiles };
}

const patchTile = (layout: GamePageLayout, id: TileId, patch: (tile: TilePlacement) => TilePlacement): GamePageLayout => ({
  ...layout,
  tiles: layout.tiles.map(tile => (tile.id === id ? patch(tile) : tile))
});

export const moveHorizontally = (layout: GamePageLayout, id: TileId, direction: -1 | 1): GamePageLayout =>
  patchTile(layout, id, tile => ({ ...tile, x: Math.min(GRID_COLUMNS - tile.w, Math.max(0, tile.x + direction)) }));

export const resizeTile = (layout: GamePageLayout, id: TileId, delta: -1 | 1): GamePageLayout =>
  patchTile(layout, id, tile => {
    const w = Math.min(GRID_COLUMNS, Math.max(1, tile.w + delta));
    return { ...tile, w, x: Math.min(tile.x, GRID_COLUMNS - w) };
  });

/**
 * Tuile où afficher l'erreur d'un outil : celle où l'action a été faite, sinon
 * (retirée) la première encore affichée parmi celles qui existent pour tous les jeux.
 */
export const errorTile = (source: TileId, hidden: TileId[]): TileId | undefined =>
  [source, 'engine' as const, 'text' as const, 'cheat' as const].find(id => !hidden.includes(id));

export const hideTile = (layout: GamePageLayout, id: TileId): GamePageLayout => ({
  tiles: layout.tiles.filter(tile => tile.id !== id),
  hidden: [...layout.hidden.filter(other => other !== id), id]
});

/** Remet une tuile retirée, en tête de page : elle se voit tout de suite. */
export const showTile = (layout: GamePageLayout, id: TileId, placement: TilePlacement): GamePageLayout => ({
  tiles: [placement, ...layout.tiles.filter(tile => tile.id !== id)],
  hidden: layout.hidden.filter(other => other !== id)
});

/**
 * Tuile glissée à la souris : colonne sous le pointeur, et rang avant la
 * première tuile de ces colonnes dont le milieu est sous le pointeur. Calculé
 * sur la disposition **sans** la tuile glissée, pour ne pas osciller.
 */
export function dropTile(
  layout: GamePageLayout,
  id: TileId,
  pointer: { column: number; y: number },
  heights: Partial<Record<TileId, number>>,
  columns: number,
  gap: number
): GamePageLayout {
  const dragged = layout.tiles.find(tile => tile.id === id);
  if (!dragged) return layout;
  const others = layout.tiles.filter(tile => tile.id !== id);
  const { w } = fitColumns(dragged, columns);
  const x = Math.min(columns - w, Math.max(0, pointer.column - Math.floor((w - 1) / 2)));
  const { boxes } = placeTiles(others, heights, columns, gap);
  let index = others.findIndex(tile => {
    const box = boxes[tile.id];
    return box !== undefined && overlaps(box, { x, w }) && box.top + box.height / 2 > pointer.y;
  });
  if (index < 0) index = others.length;
  // Sur moins de 3 colonnes, la colonne enregistrée ne change que si elle se voit.
  const storedX = columns === GRID_COLUMNS ? x : columns === 1 ? dragged.x : Math.min(x, GRID_COLUMNS - dragged.w);
  others.splice(index, 0, { ...dragged, x: storedX });
  return { ...layout, tiles: others };
}
