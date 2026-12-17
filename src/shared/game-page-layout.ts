/**
 * Disposition des tuiles de la page d'un jeu (paramètre `gamePageLayout`),
 * commune à tous les jeux. Sans import : compilé par tsc pour main, empaqueté
 * par Vite pour le renderer.
 *
 * Une tuile a une colonne (`x`), une largeur (`w`) et un rang (sa place dans
 * la liste) : elle remonte aussi haut que les tuiles de rang inférieur le
 * permettent. Une tuile sans objet pour un jeu (éditeur de save RPG Maker...)
 * garde sa place sans rien occuper.
 */

export const GRID_COLUMNS = 3;

export const TILE_IDS = [
  'about', 'tags', 'details', 'collections', 'sessions',
  'executable', 'captures', 'work', 'engine', 'saves', 'debug',
  'rpgsave', 'text', 'cheat', 'sandbox', 'patches', 'keys'
] as const;

export type TileId = (typeof TILE_IDS)[number];

export interface TilePlacement {
  id: TileId;
  x: number;
  w: number;
}

export interface GamePageLayout {
  /** Tuiles affichées, dans l'ordre de placement. */
  tiles: TilePlacement[];
  /** Tuiles retirées par l'utilisateur. */
  hidden: TileId[];
}

const WIDE: TileId[] = ['about', 'details'];
const DEFAULT_COLUMNS: Record<TileId, number> = {
  about: 0, tags: 2, details: 0, collections: 2, sessions: 2,
  executable: 0, captures: 1, work: 2, engine: 0, saves: 1, debug: 2,
  rpgsave: 0, text: 1, cheat: 2, sandbox: 0, patches: 1, keys: 2
};

const defaultPlacement = (id: TileId): TilePlacement => ({ id, x: DEFAULT_COLUMNS[id], w: WIDE.includes(id) ? 2 : 1 });

export const defaultGamePageLayout = (): GamePageLayout => ({ tiles: TILE_IDS.map(defaultPlacement), hidden: [] });

const isTileId = (value: unknown): value is TileId => (TILE_IDS as readonly unknown[]).includes(value);

const integer = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;

/**
 * Disposition lue (paramètres, renderer) : valeurs inconnues ignorées, et les
 * tuiles qu'elle ne cite pas (ajoutées par une version plus récente) placées à
 * la fin, à leur place par défaut.
 */
export function sanitizeGamePageLayout(value: unknown): GamePageLayout {
  const raw = (value && typeof value === 'object' ? value : {}) as { tiles?: unknown; hidden?: unknown };
  const seen = new Set<TileId>();
  const tiles: TilePlacement[] = [];
  const hidden: TileId[] = [];
  for (const id of Array.isArray(raw.hidden) ? raw.hidden : []) {
    if (isTileId(id) && !seen.has(id)) {
      seen.add(id);
      hidden.push(id);
    }
  }
  for (const tile of Array.isArray(raw.tiles) ? raw.tiles : []) {
    const id = tile?.id;
    if (!isTileId(id) || seen.has(id)) continue;
    seen.add(id);
    const fallback = defaultPlacement(id);
    const w = integer(tile.w, 1, GRID_COLUMNS, fallback.w);
    tiles.push({ id, x: integer(tile.x, 0, GRID_COLUMNS - w, Math.min(fallback.x, GRID_COLUMNS - w)), w });
  }
  for (const id of TILE_IDS) if (!seen.has(id)) tiles.push(defaultPlacement(id));
  return { tiles, hidden };
}
