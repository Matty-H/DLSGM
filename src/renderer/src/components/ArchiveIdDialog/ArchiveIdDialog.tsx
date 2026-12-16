import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import type { ArchiveIdRequest, DlsiteSearchResult, SteamSearchResult } from '../../../../shared/ipc-types';
import CoverThumb from './CoverThumb';
import DlsiteResults from './DlsiteResults';
import { newCustomGameId, steamAppId } from '../../../../shared/game-source';
import { isMakerOnly, parseDlsiteId } from '../../lib/archiveId.js';
import { ipcErrorMessage } from '../../lib/gameTools.js';
import { t } from '../../lib/i18n.js';

export interface ArchiveIdDialogProps {
  request: Pick<ArchiveIdRequest, 'file' | 'searchName' | 'altNames'>;
  /** ID choisi (`RJ…` ou `ST…`), ou null pour abandonner. */
  onAnswer: (gameId: string | null) => void;
  /** Dossier déjà dans la bibliothèque à identifier (au lieu d'une archive à importer). */
  folder?: boolean;
  /** Élément d'un dossier en vrac à identifier : le choix ne renomme ni n'importe rien. */
  pick?: boolean;
  /** Le dossier contient plusieurs jeux : ouvre leur rangement. */
  onSeveralGames?: () => void;
  blurAdultContent?: boolean;
}

/**
 * Archive sans ID dans ses noms : jeu DLsite (ID saisi) ou Steam (cherché par
 * son nom) ? L'import attend la réponse, l'archive déjà extraite. Un clic à
 * côté ne ferme pas : ce serait perdre l'extraction par mégarde. Sert aussi à
 * identifier un dossier que rien ne nomme (`folder`, voir FolderRenameAssistant).
 * Fenêtre `data-nav-scope`/`data-nav-popup` : la manette y reste et B la ferme.
 */
export default function ArchiveIdDialog({ request, onAnswer, folder = false, pick = false, onSeveralGames, blurAdultContent = true }: ArchiveIdDialogProps) {
  const [store, setStore] = useState<'dlsite' | 'steam' | 'custom'>(folder ? 'steam' : 'dlsite');
  // Champ DLsite : un ID, une adresse de page, ou un nom à chercher.
  const [id, setId] = useState(request.searchName);
  const [dlsiteResults, setDlsiteResults] = useState<DlsiteSearchResult[] | null>(null);
  const [name, setName] = useState(request.searchName);
  const [results, setResults] = useState<SteamSearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  // Seule la dernière recherche lancée s'affiche.
  const searchRef = useRef(0);

  const dlsiteId = parseDlsiteId(id);

  const search = async (term: string) => {
    if (!term.trim()) return;
    const current = ++searchRef.current;
    setSearching(true);
    setError('');
    setResults(null);
    try {
      const found = await window.electronAPI.searchSteamGames(term);
      if (current === searchRef.current) setResults(found);
    } catch (cause) {
      if (current === searchRef.current) setError(ipcErrorMessage(cause));
    } finally {
      if (current === searchRef.current) setSearching(false);
    }
  };

  const searchDlsite = async (term: string) => {
    if (!term.trim()) return;
    const current = ++searchRef.current;
    setSearching(true);
    setError('');
    setDlsiteResults(null);
    try {
      // Les noms des exécutables accompagnent le terme proposé, pas un terme retapé.
      const found = await window.electronAPI.searchDlsiteGames(term, term === request.searchName ? request.altNames : undefined);
      if (current === searchRef.current) setDlsiteResults(found);
    } catch (cause) {
      if (current === searchRef.current) setError(ipcErrorMessage(cause));
    } finally {
      if (current === searchRef.current) setSearching(false);
    }
  };

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
    // Le titre tiré du nom de l'archive suffit souvent : cherché d'emblée.
    if (store === 'steam' && results === null && !searching) search(name);
  }, [store]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onAnswer(null);
    }
  };

  // Une vignette qui tourne à la place des résultats pendant la recherche.
  const searchingRow = (
    <div className="flex flex-shrink-0 items-center gap-3">
      <CoverThumb src={null} blur={false} loading />
      <span className="text-[13px] text-text-secondary">{t('Recherche…')}</span>
    </div>
  );

  return createPortal(
    <div className="anim-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6">
      <form
        role="dialog"
        aria-modal="true"
        aria-label={t('Quel est ce jeu ?')}
        data-nav-scope
        data-nav-popup
        onKeyDown={onKeyDown}
        onSubmit={e => {
          e.preventDefault();
          if (store === 'custom') onAnswer(newCustomGameId());
          else if (store === 'steam') search(name);
          else if (dlsiteId) onAnswer(dlsiteId);
          else if (!isMakerOnly(id)) searchDlsite(id);
        }}
        className="panel flex max-h-full w-[560px] max-w-full flex-col gap-3 p-5"
      >
        <div className="flex items-center gap-3">
          <h2 className="m-0 flex-1 text-[18px] font-bold">{t('Quel est ce jeu ?')}</h2>
          <button type="button" onClick={() => onAnswer(null)} aria-label={t('Fermer')} className="btn btn-ghost btn-icon">
            <X size={17} strokeWidth={2.5} />
          </button>
        </div>

        <p className="m-0 break-all text-[14px] font-semibold">{request.file}</p>
        <p className="m-0 text-[13px] text-text-secondary">{pick
            ? t("D'où vient ce jeu ?")
            : folder
              ? t("Ce dossier sera renommé d'après l'ID du jeu (« ST » + numéro pour Steam), et sa fiche récupérée. D'où vient ce jeu ?")
              : t("Aucun ID DLsite dans le nom de l'archive ni dans son contenu. D'où vient ce jeu ?")}</p>

        {onSeveralGames && (
          <button type="button" onClick={onSeveralGames} className="btn justify-center">
            {t('Ce dossier contient plusieurs jeux…')}
          </button>
        )}

        <div className="flex gap-2">
          {(['dlsite', 'steam', 'custom'] as const).map(value => (
            <button
              key={value}
              type="button"
              onClick={() => setStore(value)}
              aria-pressed={store === value}
              className={`btn flex-1 justify-center ${store === value ? 'btn-primary' : ''}`}
            >
              {{ dlsite: 'DLsite', steam: 'Steam', custom: 'Custom' }[value]}
            </button>
          ))}
        </div>

        {store === 'custom' ? (
          <p className="m-0 text-[13px] text-text-secondary">{t('Ni DLsite ni Steam : rien n’est cherché en ligne. La fiche part du nom actuel et se remplit à la main, avec le crayon de la page du jeu.')}</p>
        ) : store === 'dlsite' ? (
          <>
            <div className="flex gap-2">
              <input
                ref={inputRef}
                type="text"
                value={id}
                onChange={e => setId(e.target.value)}
                placeholder={t('Nom du jeu, ID ou adresse de sa page DLsite')}
                aria-label={t('Nom du jeu, ID ou adresse de sa page DLsite')}
                autoComplete="off"
                spellCheck={false}
                className="input min-w-0 flex-1"
              />
              {!dlsiteId && (
                <button type="submit" disabled={searching || !id.trim() || isMakerOnly(id)} className="btn">
                  <Search size={15} strokeWidth={2.25} />
                  {t('Chercher')}
                </button>
              )}
            </div>
            {isMakerOnly(id) && (
              <p className="m-0 text-[13px] text-danger">{t("C'est l'ID d'un cercle, pas d'un jeu : colle celui de la page du jeu.")}</p>
            )}
            {searching && searchingRow}
            {error && <p className="m-0 text-[13px] text-danger">{error}</p>}
            {dlsiteResults?.length === 0 && (
              <p className="m-0 text-[13px] text-text-secondary">{t("Aucun jeu trouvé : essaie un nom plus court ou le titre japonais, ou colle l'adresse de sa page.")}</p>
            )}
            {dlsiteResults && dlsiteResults.length > 0 && (
              <DlsiteResults results={dlsiteResults} blurAdultContent={blurAdultContent} onChoose={result => onAnswer(result.gameId)} />
            )}
          </>
        ) : (
          <>
            <div className="flex gap-2">
              <input
                ref={inputRef}
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder={t('Nom du jeu ou adresse de sa page Steam')}
                aria-label={t('Nom du jeu ou adresse de sa page Steam')}
                autoComplete="off"
                spellCheck={false}
                className="input min-w-0 flex-1"
              />
              <button type="submit" disabled={searching || !name.trim()} className="btn">
                <Search size={15} strokeWidth={2.25} />
                {t('Chercher')}
              </button>
            </div>
            {searching && searchingRow}
            {error && <p className="m-0 text-[13px] text-danger">{error}</p>}
            {results?.length === 0 && (
              <p className="m-0 text-[13px] text-text-secondary">{t("Aucun jeu trouvé : essaie un nom plus court, ou colle l'adresse de sa page Steam.")}</p>
            )}
            {results && results.length > 0 && (
              <ul className="m-0 flex min-h-0 max-h-[240px] list-none flex-col gap-1.5 overflow-y-auto p-0">
                {results.map(result => (
                  <li key={result.gameId} className="flex items-center gap-1.5">
                    {/* Steam ne dit pas ici si le jeu est adulte : flouté comme les autres si le réglage le demande. */}
                    <CoverThumb src={result.cover} blur={blurAdultContent} />
                    <button type="button" onClick={() => onAnswer(result.gameId)} className="btn min-w-0 flex-1 justify-between gap-3 whitespace-normal text-left">
                      <span className="min-w-0">{result.name}</span>
                      <span className="flex-shrink-0 font-mono text-[12px] opacity-70">{steamAppId(result.gameId)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => onAnswer(null)} className="btn btn-ghost">
            {folder || pick ? t('Annuler') : t('Ne pas importer')}
          </button>
          {(store === 'custom' || (store === 'dlsite' && dlsiteId)) && (
            <button type="submit" className="btn btn-primary">
              {pick ? t('Choisir') : folder ? t('Renommer') : t('Importer')}
            </button>
          )}
        </div>
      </form>
    </div>,
    document.body
  );
}
