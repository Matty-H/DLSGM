import { useEffect, useRef, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { domKeySource } from './domKeySource';
import { keyLabel } from '../../lib/keyLabels.js';
import type { KeyCaptureSource } from '../../lib/keyCapture.js';
import { sanitizeKeyRemap, type KeyMapping } from '../../../../shared/key-remap';
import { ipcErrorMessage } from '../../lib/gameTools.js';
import { t } from '../../lib/i18n.js';

export interface KeyRemapEditorProps {
  value: KeyMapping[];
  onChange: (value: KeyMapping[]) => void;
  /** D'où viennent les touches (défaut : le clavier de la page). Lu au montage. */
  source?: () => KeyCaptureSource;
}

/** Choix en cours : `from` vide tant que la touche à remplacer n'est pas appuyée. */
type Capture = { from: string | null; refused: boolean } | null;

/** Profil de touches d'un jeu, choisi en appuyant sur les touches (page du jeu et overlay). */
export default function KeyRemapEditor({ value, onChange, source = domKeySource }: KeyRemapEditorProps) {
  const [capture, setCapture] = useState<Capture>(null);
  const [error, setError] = useState<string | null>(null);
  // Lettres marquées sur le clavier de l'utilisateur (AZERTY...).
  const [layout, setLayout] = useState<ReadonlyMap<string, string>>(new Map());
  const [enabled, setEnabled] = useState(true);
  const [keys] = useState(source);
  // Choix en cours, numéroté : un abandon rend les réponses suivantes sans effet.
  const attempt = useRef(0);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  const mappings = sanitizeKeyRemap(value);

  useEffect(() => {
    const keyboard = (navigator as Navigator & { keyboard?: { getLayoutMap(): Promise<ReadonlyMap<string, string>> } }).keyboard;
    keyboard?.getLayoutMap().then(setLayout).catch(() => undefined);
    window.electronAPI.getSettings().then(settings => setEnabled(Boolean(settings.keyRemapEnabled))).catch(() => undefined);
    return () => {
      attempt.current++;
      keys.cancel();
    };
  }, [keys]);

  const stop = () => {
    attempt.current++;
    keys.cancel();
    setCapture(null);
  };

  const add = async () => {
    const current = ++attempt.current;
    setError(null);
    try {
      await keys.prepare();
      let from: string | null = null;
      while (current === attempt.current) {
        setCapture(previous => ({ from, refused: previous?.refused ?? false }));
        const key = await keys.next();
        if (current !== attempt.current) return;
        if (key === undefined) break;
        setCapture({ from, refused: key === null });
        if (key === null) continue;
        if (from === null) {
          from = key;
          continue;
        }
        latest.current.onChange(sanitizeKeyRemap([...latest.current.value, { from, to: key }]));
        break;
      }
    } catch (err) {
      setError(ipcErrorMessage(err));
    }
    if (current === attempt.current) stop();
  };

  return (
    <>
      {!enabled && <p className="m-0 text-text-muted">{t('Remappage désactivé : active-le dans Paramètres › Outils en jeu.')}</p>}

      {mappings.map(({ from, to }) => (
        <div key={from} className="flex items-center gap-2">
          <kbd className="rounded border border-divider px-2 py-0.5">{keyLabel(from, layout)}</kbd>
          <ArrowRight size={14} className="text-text-muted" aria-hidden />
          <kbd className="rounded border border-divider px-2 py-0.5">{keyLabel(to, layout)}</kbd>
          <button
            type="button"
            className="btn ml-auto px-2"
            aria-label={t('Retirer le remplacement de {key}', { key: keyLabel(from, layout) })}
            onClick={() => onChange(mappings.filter(m => m.from !== from))}
          >
            <X size={14} />
          </button>
        </div>
      ))}

      {capture ? (
        <div className="flex flex-col gap-2">
          <div className="font-semibold" role="status">
            {capture.from === null
              ? t('Appuie sur la touche à remplacer.')
              : t('Appuie sur la touche que le jeu doit recevoir à la place de {key}.', { key: keyLabel(capture.from, layout) })}
          </div>
          {capture.refused && <div className="text-danger">{t('Cette touche ne peut pas être remappée.')}</div>}
          <button type="button" className="btn self-start text-[13px]" onClick={stop}>{t('Annuler')}</button>
        </div>
      ) : (
        <button
          type="button"
          className="btn self-start text-[13px]"
          onClick={event => {
            event.currentTarget.blur();
            void add();
          }}
        >
          {t('Ajouter une touche')}
        </button>
      )}
      {error && <p className="m-0 text-danger">{error}</p>}
    </>
  );
}
