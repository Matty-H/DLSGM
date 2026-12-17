import { ExternalLink } from 'lucide-react';
import { storePageUrl } from '../../../../shared/game-source';
import type { DlsiteSearchResult } from '../../../../shared/ipc-types';
import { t } from '../../lib/i18n.js';
import CoverThumb from './CoverThumb';

/** Candidats d'une recherche DLsite par nom : un clic choisit, la page s'ouvre dans le navigateur pour vérifier. */
export interface DlsiteResultsProps {
  results: DlsiteSearchResult[];
  blurAdultContent: boolean;
  onChoose: (result: DlsiteSearchResult) => void;
}

export default function DlsiteResults({ results, blurAdultContent, onChoose }: DlsiteResultsProps) {
  return (
    <ul className="m-0 flex max-h-[240px] min-h-0 list-none flex-col gap-1.5 overflow-y-auto p-0">
      {results.map(result => (
        <li key={result.gameId} className="flex items-center gap-1.5">
          <CoverThumb src={result.cover} blur={blurAdultContent && result.adult} />
          <button type="button" onClick={() => onChoose(result)} className="btn min-w-0 flex-1 justify-between gap-3 whitespace-normal text-left">
            <span className="min-w-0">
              {result.name}
              {result.circle && <span className="block text-[11px] opacity-70">{result.circle}</span>}
            </span>
            <span className="flex-shrink-0 font-mono text-[12px] opacity-70">{result.gameId}</span>
          </button>
          <a
            href={storePageUrl(result.gameId)}
            target="_blank"
            rel="noreferrer"
            aria-label={t('Voir la page DLsite')}
            title={t('Voir la page DLsite')}
            className="btn btn-ghost btn-icon flex-shrink-0"
          >
            <ExternalLink size={15} strokeWidth={2.25} />
          </a>
        </li>
      ))}
    </ul>
  );
}
