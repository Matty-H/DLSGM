import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, EyeOff, X } from 'lucide-react';
import { PLACEHOLDER_IMAGE } from '../../lib/constants.js';
import { t } from '../../lib/i18n.js';
import { standardSize } from '../../lib/imageSizing.js';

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
  // Tailles naturelles, lues à l'ouverture de la visionneuse : toutes les images y sont affichées
  // dans la boîte de taille moyenne (une très grande ne remplit pas tout l'écran, une petite
  // n'est pas ridicule), sans que les plus petites limitent les plus grandes.
  const [naturalSizes, setNaturalSizes] = useState<Record<string, { w: number; h: number }>>({});
  const srcKey = srcs.join('|');
  useEffect(() => {
    if (!zoomed) return;
    let cancelled = false;
    for (const src of srcKey.split('|')) {
      const probe = new Image();
      probe.onload = () => {
        if (!cancelled && probe.naturalWidth > 0) setNaturalSizes(prev => ({ ...prev, [src]: { w: probe.naturalWidth, h: probe.naturalHeight } }));
      };
      probe.src = src;
    }
    return () => {
      cancelled = true;
    };
  }, [zoomed, srcKey]);
  const zoomedSize = zoomed
    ? standardSize(naturalSizes[activeSrc], Object.values(naturalSizes), { w: window.innerWidth * 0.9, h: window.innerHeight * 0.85 })
    : null;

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
    // Molette : image suivante (vers le bas) ou précédente ; espacée pour qu'un coup de molette
    // ou de pavé tactile ne saute pas plusieurs images.
    let lastWheel = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const now = Date.now();
      if (now - lastWheel < 150 || e.deltaY === 0) return;
      lastWheel = now;
      if (e.deltaY > 0) onNext();
      else onPrev();
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('wheel', onWheel);
    };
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
          className={`anim-image-in relative h-full w-full object-contain ${current === i ? 'block' : 'hidden'} ${blurred ? 'scale-105 blur-3xl' : 'cursor-pointer transition-transform duration-300 ease-out hover:scale-[1.04]'}`}
        />
      ))}

      {zoomed && !blurred && (
        <div
          className="anim-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
          role="dialog"
          aria-label={t('Image agrandie')}
          onClick={() => setZoomed(false)}
        >
          <img
            key={activeSrc}
            src={activeSrc}
            alt=""
            className="anim-zoom-in max-h-full max-w-full cursor-pointer object-contain shadow-2xl"
            style={zoomedSize ? { width: zoomedSize.width, height: zoomedSize.height } : undefined}
          />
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
            className="absolute inset-y-0 left-0 z-10 flex cursor-pointer w-24 items-center justify-start bg-gradient-to-r from-black/70 to-transparent pl-4 text-white opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
          >
            <ChevronLeft size={28} strokeWidth={2.5} />
          </button>
          <button
            type="button"
            onClick={onNext}
            aria-label={t('Image suivante')}
            className="absolute inset-y-0 right-0 z-10 flex cursor-pointer w-24 items-center justify-end bg-gradient-to-l from-black/70 to-transparent pr-4 text-white opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
          >
            <ChevronRight size={28} strokeWidth={2.5} />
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
