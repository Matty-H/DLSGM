import RatingStars from '../RatingStars/RatingStars';
import GenreMultiSelect from '../GenreMultiSelect/GenreMultiSelect';
import { t, tr } from '../../lib/i18n.js';
import { CONTENT_LABELS } from '../../lib/contentFilter.js';
import type { GameContentKind } from '../../../../shared/game-content';

export interface AdvancedFilterPanelProps {
  show: boolean;
  selectedRating: number;
  onRatingChange: (value: number) => void;
  genres: string[];
  selectedGenres: string[];
  onToggleGenre: (genre: string) => void;
  onResetGenres: () => void;
  genreLabel: (genre: string) => string;
  /** Filtres « possède » qui ont au moins un jeu, avec leur nombre. */
  contentOptions: { kind: GameContentKind; count: number }[];
  selectedContents: GameContentKind[];
  onToggleContent: (kind: GameContentKind) => void;
}

export default function AdvancedFilterPanel({
  show,
  selectedRating,
  onRatingChange,
  genres,
  selectedGenres,
  onToggleGenre,
  onResetGenres,
  genreLabel,
  contentOptions,
  selectedContents,
  onToggleContent
}: AdvancedFilterPanelProps) {
  if (!show) return null;

  return (
    <div className="panel animate-steam-in mx-6 mb-3 flex flex-shrink-0 items-start gap-10 px-5 py-4">
      <div className="flex flex-col gap-2">
        <span className="section-title">{t('Note minimale')}</span>
        <div className="flex h-[38px] items-center">
          <RatingStars value={selectedRating} onChange={val => onRatingChange(val === selectedRating ? 0 : val)} />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="section-title">{t('Genres')}</span>
        <GenreMultiSelect genres={genres} selectedGenres={selectedGenres} onToggleGenre={onToggleGenre} onReset={onResetGenres} labelFor={genreLabel} />
      </div>

      {contentOptions.length > 0 && (
        <div className="flex min-w-0 flex-col gap-2">
          <span className="section-title">{t('Avec')}</span>
          <div className="flex min-h-[38px] flex-wrap items-center gap-2">
            {contentOptions.map(({ kind, count }) => {
              const selected = selectedContents.includes(kind);
              return (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onToggleContent(kind)}
                  className={`tag cursor-pointer border-0 ${selected ? 'tag-accent' : ''}`}
                >
                  {tr(CONTENT_LABELS[kind])} <span className="opacity-70">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
