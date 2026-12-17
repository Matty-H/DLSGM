import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Minus, Plus, X } from 'lucide-react';
import type { GamePageLayout, TileId } from '../../../../shared/game-page-layout';
import {
  columnCount,
  dropTile,
  fitColumns,
  hideTile,
  moveHorizontally,
  moveVertically,
  placeTiles,
  resizeTile,
  showTile,
  type TileBox
} from '../../lib/tileLayout.js';
import { defaultGamePageLayout } from '../../../../shared/game-page-layout';
import { msg, t, tr } from '../../lib/i18n.js';

const GAP = 20;
/** Bord de la page (haut / bas) qui la fait défiler pendant un glisser. */
const SCROLL_EDGE = 70;

export const TILE_NAMES: Record<TileId, string> = {
  about: msg('À propos'),
  tags: msg('Mes tags'),
  details: msg('Informations'),
  collections: msg('Collections'),
  sessions: msg('Dernières sessions'),
  executable: msg('Exécutable'),
  captures: msg('Captures'),
  work: msg('Mes travaux'),
  engine: msg('Moteur'),
  saves: msg('Sauvegardes'),
  debug: msg('Mode debug'),
  rpgsave: msg('Éditeur de sauvegardes'),
  text: msg('Texte du jeu'),
  cheat: msg('Cheat Engine'),
  sandbox: msg('Sandbox'),
  patches: msg('Patchs'),
  keys: msg('Touches')
};

interface GridContext {
  editing: boolean;
  columns: number;
  width: number;
  boxes: Partial<Record<TileId, TileBox>>;
  layout: GamePageLayout;
  setHeight: (id: TileId, height: number) => void;
  edit: (change: (layout: GamePageLayout) => GamePageLayout) => void;
  moveUpDown: (id: TileId, direction: -1 | 1) => void;
  dragged: TileId | null;
  dragStart: (id: TileId, event: PointerEvent<HTMLElement>) => void;
  dragMove: (event: PointerEvent<HTMLElement>) => void;
  dragEnd: () => void;
}

const Context = createContext<GridContext | null>(null);

export interface TileGridProps {
  layout: GamePageLayout;
  editing: boolean;
  onChange: (layout: GamePageLayout) => void;
  onDone: () => void;
  children: ReactNode;
}

/**
 * Grille des tuiles de la page d'un jeu. Les tuiles sont placées en absolu
 * d'après leur hauteur mesurée (lib/tileLayout) : leur ordre dans le DOM ne
 * change jamais, rien n'est remonté quand on les déplace.
 */
export default function TileGrid({ layout, editing, onChange, onDone, children }: TileGridProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [heights, setHeights] = useState<Partial<Record<TileId, number>>>({});
  // Tuile glissée et aperçu de la disposition, enregistrée au relâchement.
  const [drag, setDrag] = useState<{ id: TileId; preview: GamePageLayout } | null>(null);

  useLayoutEffect(() => {
    const grid = gridRef.current!;
    const measure = () => setWidth(grid.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  const setHeight = useCallback((id: TileId, height: number) => {
    setHeights(previous => (previous[id] === height ? previous : { ...previous, [id]: height }));
  }, []);

  const shown = drag?.preview ?? layout;
  const columns = columnCount(width);
  const { boxes, height } = placeTiles(shown.tiles, heights, columns, GAP);

  const context: GridContext = {
    editing,
    columns,
    width,
    boxes,
    layout: shown,
    setHeight,
    edit: change => onChange(change(layout)),
    moveUpDown: (id, direction) => onChange(moveVertically(layout, id, direction, new Set(Object.keys(boxes) as TileId[]))),
    dragged: drag?.id ?? null,
    dragStart: (id, event) => {
      // Les boutons de la barre gardent leur clic.
      if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ id, preview: layout });
    },
    dragMove: event => {
      const grid = gridRef.current;
      if (!drag || !grid) return;
      const rect = grid.getBoundingClientRect();
      const column = Math.min(columns - 1, Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * columns)));
      setDrag({ id: drag.id, preview: dropTile(layout, drag.id, { column, y: event.clientY - rect.top }, heights, columns, GAP) });
      const page = grid.closest<HTMLElement>('[data-nav-scope]');
      if (page) {
        const view = page.getBoundingClientRect();
        if (event.clientY > view.bottom - SCROLL_EDGE) page.scrollBy(0, 24);
        else if (event.clientY < view.top + SCROLL_EDGE + 80) page.scrollBy(0, -24);
      }
    },
    dragEnd: () => {
      if (!drag) return;
      setDrag(null);
      onChange(drag.preview);
    }
  };

  const defaults = defaultGamePageLayout();

  return (
    <Context.Provider value={context}>
      <div className="px-8 py-6">
        {editing && (
          <div className="panel mb-5 flex flex-wrap items-center gap-2 p-3 text-[13px]">
            <span className="text-text-secondary">
              {t('Glisse les tuiles, ou utilise leurs boutons. La disposition vaut pour tous les jeux.')}
            </span>
            {layout.hidden.map(id => (
              <button
                key={id}
                type="button"
                className="btn text-[13px]"
                onClick={() => onChange(showTile(layout, id, defaults.tiles.find(tile => tile.id === id)!))}
              >
                <Plus size={14} strokeWidth={2.5} />
                {tr(TILE_NAMES[id])}
              </button>
            ))}
            <div className="ml-auto flex gap-2">
              <button type="button" className="btn btn-ghost text-[13px]" onClick={() => onChange(defaults)}>
                {t("Disposition d'origine")}
              </button>
              <button type="button" className="btn text-[13px]" onClick={onDone}>
                {t('Terminer')}
              </button>
            </div>
          </div>
        )}
        <div ref={gridRef} className="relative" style={{ height }}>
          {children}
        </div>
      </div>
    </Context.Provider>
  );
}

/** Tuiles retirées par l'utilisateur. */
export const useHiddenTiles = (): TileId[] => useContext(Context)!.layout.hidden;

const TOOL_BUTTON = 'btn h-8 w-8 justify-center p-0';

/**
 * Une tuile de la grille. Retirée par l'utilisateur : rien n'est monté. Vide
 * pour ce jeu (`empty:hidden`) : aucune place occupée.
 */
export function Tile({ id, className = '', children }: { id: TileId; className?: string; children: ReactNode }) {
  const grid = useContext(Context)!;
  const sectionRef = useRef<HTMLElement>(null);
  const placement = grid.layout.tiles.find(tile => tile.id === id);
  const mounted = placement !== undefined;
  const { setHeight } = grid;

  useLayoutEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const measure = () => setHeight(id, section.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(section);
    return () => {
      observer.disconnect();
      setHeight(id, 0);
    };
  }, [id, mounted, setHeight]);

  if (!placement) return null;

  const box = grid.boxes[id];
  const { x, w } = fitColumns(placement, grid.columns);
  const unit = (grid.width + GAP) / grid.columns;
  const name = tr(TILE_NAMES[id]);

  return (
    <div
      className={`absolute ${grid.editing ? 'transition-[top,left,width] duration-150' : ''} ${grid.dragged === id ? 'z-10 opacity-80' : ''}`}
      style={{ left: x * unit, top: box?.top ?? 0, width: Math.max(0, w * unit - GAP), visibility: box ? undefined : 'hidden' }}
    >
      <section ref={sectionRef} className={`panel p-5 empty:hidden ${className}`} inert={grid.editing}>
        {children}
      </section>
      {grid.editing && box && (
        <div
          className="absolute inset-0 flex cursor-grab touch-none select-none flex-col items-center justify-center gap-1.5 overflow-hidden rounded-md border-2 border-dashed border-accent bg-bg/80 p-2 active:cursor-grabbing"
          onPointerDown={event => grid.dragStart(id, event)}
          onPointerMove={grid.dragMove}
          onPointerUp={grid.dragEnd}
          onPointerCancel={grid.dragEnd}
        >
          {box.height >= 80 && <span className="section-title">{name}</span>}
          <div className="flex flex-wrap justify-center gap-1" role="group" aria-label={name} title={name}>
            <button type="button" className={TOOL_BUTTON} title={t('Vers la gauche')} aria-label={t('Vers la gauche')} onClick={() => grid.edit(l => moveHorizontally(l, id, -1))}>
              <ArrowLeft size={15} />
            </button>
            <button type="button" className={TOOL_BUTTON} title={t('Vers le haut')} aria-label={t('Vers le haut')} onClick={() => grid.moveUpDown(id, -1)}>
              <ArrowUp size={15} />
            </button>
            <button type="button" className={TOOL_BUTTON} title={t('Vers le bas')} aria-label={t('Vers le bas')} onClick={() => grid.moveUpDown(id, 1)}>
              <ArrowDown size={15} />
            </button>
            <button type="button" className={TOOL_BUTTON} title={t('Vers la droite')} aria-label={t('Vers la droite')} onClick={() => grid.edit(l => moveHorizontally(l, id, 1))}>
              <ArrowRight size={15} />
            </button>
            <button type="button" className={TOOL_BUTTON} title={t('Moins large')} aria-label={t('Moins large')} onClick={() => grid.edit(l => resizeTile(l, id, -1))}>
              <Minus size={15} />
            </button>
            <button type="button" className={TOOL_BUTTON} title={t('Plus large')} aria-label={t('Plus large')} onClick={() => grid.edit(l => resizeTile(l, id, 1))}>
              <Plus size={15} />
            </button>
            <button type="button" className={TOOL_BUTTON} title={t('Retirer la tuile')} aria-label={t('Retirer la tuile')} onClick={() => grid.edit(l => hideTile(l, id))}>
              <X size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
