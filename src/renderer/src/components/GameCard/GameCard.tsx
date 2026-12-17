import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { animationsEnabled } from '../../hooks/animations';
import { Check, Clock, EyeOff, Play, TriangleAlert } from 'lucide-react';
import { PLACEHOLDER_IMAGE } from '../../lib/constants.js';
import { formatPlayTime } from '../../lib/timeFormatter.js';
import { categoryLabel } from '../../lib/metadataManager.js';
import { t } from '../../lib/i18n.js';
import { DLSITE_CARD_RATIO, ROW_BASE_HEIGHT } from '../../lib/cardLayout.js';

const AGE_LABELS: Record<string, string> = { R15: 'R15', R18: 'R18' };

export interface GameCardProps {
  gameId: string;
  gameData: any;
  imageSrc: string;
  isRunning: boolean;
  /** Problèmes identifiés, un par ligne (lib/gameProblems) : triangle rouge, détail au survol. */
  problems?: string[];
  /** Jaquette ciblée par la navigation clavier (halo SteamOS). */
  isFocused: boolean;
  isBlurred: boolean;
  onOpenInfo: (gameId: string) => void;
  onReveal: (gameId: string) => void;
  /** Focus DOM reçu (souris, Tab, manette) : synchronise la jaquette ciblée. */
  onFocusGame: (gameId: string) => void;
  /** Grille : rang dans la cascade d'apparition (animations.css, card-in) ; absent = pas d'animation. */
  enterIndex?: number;
  /** Jeu qui vient d'arriver dans la bibliothèque : entrée mise en avant (card-new) au lieu de la cascade. */
  isNew?: boolean;
  /** Largeur / hauteur de la vignette (lib/cardLayout) ; absent = 4:3. */
  ratio?: number;
  /** Rangée justifiée (GamesGrid) : la vignette partage la largeur de sa rangée selon son format. */
  justified?: boolean;
}

/**
 * Jaquette de la grille, façon capsule SteamOS : l'image seule, le titre et
 * les infos n'apparaissent qu'au survol / focus dans un bandeau en dégradé.
 */
export default function GameCard({
  gameId,
  gameData,
  imageSrc,
  isRunning,
  problems = [],
  isFocused,
  isBlurred,
  onOpenInfo,
  onReveal,
  onFocusGame,
  enterIndex,
  isNew = false,
  ratio = DLSITE_CARD_RATIO,
  justified = false
}: GameCardProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  // Rang figé au montage : le changer en cours d'animation la ferait sauter.
  const [enterRank] = useState(enterIndex);
  // Figé de même : la classe ne doit pas changer (et relancer une animation) quand le jeu cesse d'être « nouveau ».
  const [enteredAsNew] = useState(isNew);
  const gameName = gameData.work_name || gameId;
  const playTimeText = formatPlayTime(gameData.totalPlayTime || 0);
  const category = gameData.category ? categoryLabel(gameData.category) : t('Inconnu');
  const ageLabel = AGE_LABELS[gameData.age_category || 'ALL_AGES'];

  // Ciblée au clavier : prend aussi le focus DOM, pour que manette, Tab et
  // clavier partent tous du même endroit.
  useEffect(() => {
    if (!isFocused || !rootRef.current) return;
    if (document.activeElement !== rootRef.current) rootRef.current.focus({ preventScroll: true });
    rootRef.current.scrollIntoView({ block: 'nearest', behavior: animationsEnabled() ? 'smooth' : 'auto' });
  }, [isFocused]);

  return (
    <div
      ref={rootRef}
      data-game-id={gameId}
      data-nav-default={isFocused || undefined}
      tabIndex={0}
      role="button"
      aria-label={gameName}
      onFocus={() => onFocusGame(gameId)}
      onClick={() => onOpenInfo(gameId)}
      className={`capsule ${isFocused ? 'is-focused' : ''} ${enteredAsNew ? 'anim-card-new' : enterRank !== undefined ? 'anim-card-in' : ''}`}
      style={
        {
          aspectRatio: String(ratio),
          // Même facteur d'étirement et même base (× le format) pour toute la rangée : toutes les vignettes y ont la même hauteur.
          ...(justified ? { flex: `${ratio} 1 ${Math.round(ratio * ROW_BASE_HEIGHT)}px` } : null),
          ...(enterRank && !enteredAsNew ? { '--anim-i': enterRank } : null)
        } as CSSProperties
      }
    >
      <img
        // Jaquette arrivée après l'affichage de la carte (fiche écrite avant ses
        // images) : même URL, donc l'image est remontée pour quitter le substitut.
        key={String(gameData.imagesComplete === true)}
        src={imageSrc}
        alt={gameName}
        loading="lazy"
        onError={e => {
          e.currentTarget.onerror = null;
          e.currentTarget.src = PLACEHOLDER_IMAGE;
        }}
        className="h-full w-full object-cover"
      />

      {isBlurred && (
        <div
          data-reveal
          onClick={e => {
            e.stopPropagation();
            onReveal(gameId);
          }}
          className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-bg/60 p-2 text-center backdrop-blur-2xl"
        >
          <EyeOff size={20} strokeWidth={2} className="text-text-secondary" />
          <span className="text-xs font-bold tracking-wide">{ageLabel}</span>
          <span className="text-[11px] text-text-secondary">{t('Cliquer pour révéler')}</span>
        </div>
      )}

      <div className="absolute left-2 top-2 flex gap-1">
        {problems.length > 0 && (
          <span
            className="flex h-7 w-7 items-center justify-center rounded-full bg-danger text-white shadow-md ring-2 ring-black/30"
            title={problems.join('\n')}
            aria-label={problems.join(', ')}
            role="img"
          >
            <TriangleAlert size={15} strokeWidth={2.5} />
          </span>
        )}
        {isRunning && (
          <span className="anim-live flex items-center gap-1 rounded-sm bg-play px-2 py-0.5 text-[11px] font-bold text-white shadow-sm">
            <Play size={10} strokeWidth={0} fill="currentColor" />
            {t('En cours')}
          </span>
        )}
      </div>

      {gameData.completed && (
        // Macaron "fini" : au-dessus du flou R18 (il ne dévoile rien de l'image).
        <span
          className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-play text-white shadow-md ring-2 ring-black/30"
          title={t('Fini')}
          aria-label={t('Fini')}
        >
          <Check size={16} strokeWidth={3} />
        </span>
      )}

      <div className="capsule-caption pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-3 pb-2.5 pt-10">
        <div className="line-clamp-2 text-[13px] font-bold leading-tight">{gameName}</div>
        <div className="mt-1 flex items-center gap-2 text-[11px] text-text-secondary">
          <span className="truncate">{gameData.circle || gameData.brand || category}</span>
          {ageLabel && <span className="rounded-sm bg-white/15 px-1 font-bold text-white">{ageLabel}</span>}
          {playTimeText && (
            <span className="ml-auto flex flex-shrink-0 items-center gap-1">
              <Clock size={11} strokeWidth={2.25} />
              {playTimeText}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
