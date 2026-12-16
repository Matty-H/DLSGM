import { useState } from 'react';
import { EyeOff, ImageOff } from 'lucide-react';
import { t } from '../../lib/i18n.js';

/** Vignette d'un jeu ; une couverture R18 reste floutée jusqu'au clic, comme dans la grille. */
export default function CoverThumb({ src, blur }: { src: string | null | undefined; blur: boolean }) {
  const [revealed, setRevealed] = useState(false);
  const box = 'relative flex h-[60px] w-[80px] flex-shrink-0 items-center justify-center overflow-hidden rounded-sm bg-surface-2 text-text-muted';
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
