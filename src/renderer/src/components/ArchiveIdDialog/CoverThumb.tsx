import { useState } from 'react';
import { EyeOff, ImageOff, LoaderCircle } from 'lucide-react';
import { t } from '../../lib/i18n.js';

/** Vignette d'un jeu ; une couverture R18 reste floutée jusqu'au clic, comme dans la grille. */
export default function CoverThumb({ src, blur, loading = false }: { src: string | null | undefined; blur: boolean; loading?: boolean }) {
  const [revealed, setRevealed] = useState(false);
  const box = 'relative flex h-[60px] w-[80px] flex-shrink-0 items-center justify-center overflow-hidden rounded-sm bg-surface-2 text-text-muted';
  // Fiche en cours de récupération (« animate-spin » tourne même sans animations : c'est un état).
  if (loading) {
    return (
      <span role="status" aria-label={t('Recherche…')} className={`${box} animate-pulse`}>
        <LoaderCircle size={22} strokeWidth={2.25} className="animate-spin text-accent" />
      </span>
    );
  }
  if (!src) {
    return (
      <span className={box}>
        <ImageOff size={18} strokeWidth={2} />
      </span>
    );
  }
  const hidden = blur && !revealed;
  const image = <img src={src} alt="" className={`h-full w-full object-cover ${hidden ? 'scale-110 blur-md' : ''}`} />;
  if (!hidden) return <span className={box}>{image}</span>;
  return (
    <button type="button" onClick={() => setRevealed(true)} aria-label={t('Afficher la couverture')} title={t('Afficher la couverture')} className={`${box} cursor-pointer border-0 p-0`}>
      {image}
      <EyeOff size={16} strokeWidth={2.25} className="absolute text-white" />
    </button>
  );
}
