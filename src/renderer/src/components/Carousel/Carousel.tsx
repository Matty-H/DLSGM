import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, EyeOff, X } from 'lucide-react';
import { PLACEHOLDER_IMAGE } from '../../lib/constants.js';
import { t } from '../../lib/i18n.js';

export interface CarouselProps {
  workImageSrc: string;
  sampleSrcs: string[];
  activeIndex: number;
  onPrev: () => void;
  onNext: () => void;
  onSelect: (index: number) => void;
  /** Œuvre R18 non révélée : images floutées sous un voile « Cliquer pour révéler ». */
  blurred?: boolean;
  onReveal?: () => void;
}

/**
 * Bandeau "hero" de la page d'un jeu : l'image active est affichée entière
 * (object-contain) au centre, sur un fond constitué de la même image floutée,
 * comme les illustrations de fond de SteamOS.
 */
export default function Carousel({ workImageSrc, sampleSrcs, activeIndex, onPrev, onNext, onSelect, blurred = false, onReveal }: CarouselProps) {
  const srcs = [workImageSrc, ...sampleSrcs];
  const totalImages = srcs.length;
  // Les flèches clavier incrémentent l'index sans connaître le nombre
  // d'images : on le ramène ici dans l'intervalle (défilement circulaire).
  const current = ((activeIndex % totalImages) + totalImages) % totalImages;
  const activeSrc = srcs[current];
  // Image agrandie (clic sur l'image) : plein écran, ← → pour parcourir, Échap ou clic pour fermer.
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (!zoomed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // En capture : la page du jeu (Échap, flèches du carrousel) ne doit pas réagir en dessous.
      if (e.key === 'Escape') setZoomed(false);
      else if (e.key === 'ArrowLeft') onPrev();
      else if (e.key === 'ArrowRight') onNext();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [zoomed, onPrev, onNext]);

  return (
    <div className="group relative h-full w-full overflow-hidden bg-bg-deep">
      <img src={activeSrc} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-2xl" />

      {srcs.map((src, i) => (
        <img
          key={src}
          src={src}
          onError={e => {
            e.currentTarget.onerror = null;
            if (i === 0) e.currentTarget.src = PLACEHOLDER_IMAGE;
            else e.currentTarget.style.display = 'none';
          }}
          onClick={() => !blurred && setZoomed(true)}
          className={`anim-image-in relative h-full w-full object-contain ${current === i ? 'block' : 'hidden'} ${blurred ? 'scale-105 blur-3xl' : 'cursor-zoom-in'}`}
        />
      ))}

      {zoomed && !blurred && (
        <div
          className="anim-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
          role="dialog"
          aria-label={t('Image agrandie')}
          onClick={() => setZoomed(false)}
        >
          <img src={activeSrc} alt="" className="max-h-full max-w-full cursor-zoom-out object-contain shadow-2xl" />
          {totalImages > 1 && (
            <>
              <button type="button" onClick={e => { e.stopPropagation(); onPrev(); }} aria-label={t('Image précédente')} className="btn btn-icon absolute left-4 top-1/2 -translate-y-1/2 rounded-full bg-black/50">
                <ChevronLeft size={20} strokeWidth={2.5} />
              </button>
              <button type="button" onClick={e => { e.stopPropagation(); onNext(); }} aria-label={t('Image suivante')} className="btn btn-icon absolute right-4 top-1/2 -translate-y-1/2 rounded-full bg-black/50">
                <ChevronRight size={20} strokeWidth={2.5} />
              </button>
            </>
          )}
          <button type="button" onClick={() => setZoomed(false)} aria-label={t('Fermer')} className="btn btn-icon absolute right-4 top-4 rounded-full bg-black/50">
            <X size={18} strokeWidth={2.5} />
          </button>
        </div>
      )}

      {blurred && (
        <button
          type="button"
          data-reveal
          onClick={onReveal}
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 bg-bg/40 text-center"
        >
          <EyeOff size={24} strokeWidth={2} className="text-text-secondary" />
          <span className="text-sm font-bold tracking-wide">R18</span>
          <span className="text-[12px] text-text-secondary">{t('Cliquer pour révéler')}</span>
        </button>
      )}

      {totalImages > 1 && (
        <>
          <button
            type="button"
            onClick={onPrev}
            aria-label={t('Image précédente')}
            className="btn btn-icon absolute left-4 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/50 opacity-0 transition-opacity focus:opacity-100 group-hover:opacity-100"
          >
            <ChevronLeft size={20} strokeWidth={2.5} />
          </button>
          <button
            type="button"
            onClick={onNext}
            aria-label={t('Image suivante')}
            className="btn btn-icon absolute right-4 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/50 opacity-0 transition-opacity focus:opacity-100 group-hover:opacity-100"
          >
            <ChevronRight size={20} strokeWidth={2.5} />
          </button>
          <div className="absolute right-6 top-4 z-10 flex gap-1.5">
            {srcs.map((src, i) => (
              <button
                key={src}
                type="button"
                aria-label={t('Image {n}', { n: i + 1 })}
                onClick={() => onSelect(i)}
                className={`h-1.5 rounded-full transition-all ${current === i ? 'w-6 bg-white' : 'w-1.5 bg-white/40 hover:bg-white/70'}`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
