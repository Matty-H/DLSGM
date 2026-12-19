import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Archive, Folder, X } from 'lucide-react';
import type { DlsiteSearchResult, GameComparison, GamePreview,LooseFolderListing, LooseImportResult, LooseItem } from '../../../../shared/ipc-types';
import ArchiveIdDialog from '../ArchiveIdDialog/ArchiveIdDialog';
import DlsiteResults from '../ArchiveIdDialog/DlsiteResults';
import CoverThumb from '../ArchiveIdDialog/CoverThumb';
import ComparisonView from './ComparisonView';
import { ipcErrorMessage } from '../../lib/gameTools.js';
import { autoImportCandidates } from '../../lib/looseAutoImport.js';
import { t } from '../../lib/i18n.js';
import { createSerialQueue } from '../../../../shared/serial-queue';
import type { LooseActivity } from '../../hooks/useLooseSorting';

export interface LooseFolderDialogProps {
  /** Chemin complet du dossier en vrac, et son nom. */
  path: string;
  name: string;
  /** Fenêtre fermée ou bouton panique : rien n'est affiché, les opérations continuent. */
  hidden: boolean;
  blurAdultContent: boolean;
  /** Réglage « importer d'office ceux dont l'ID est connu » : à l'ouverture, les importe en file. */
  autoImportIds: boolean;
  onClose: () => void;
  /** Un élément vient d'être rangé : la bibliothèque est à rescanner. */
  onChanged: () => void;
  /** Le dossier est parti à la corbeille : plus rien à ranger. */
  onRemoved: () => void;
  onActivity: (path: string, activity: LooseActivity) => void;
  /** Ouvre le rangement d'un dossier de jeux rangé dans celui-ci. */
  onSortFolder: (folder: { path: string; name: string }, parent: string) => void;
}

/** Une seule opération lourde à la fois, tous dossiers confondus. */
const queue = createSerialQueue();

/** Sort de l'archive rangée ; rien pour un dossier. */
const archiveMessage = (trashed: boolean | undefined) =>
  trashed === undefined ? '' : trashed ? t('Archive mise à la corbeille.') : t('Archive gardée : la corbeille l’a refusée.');

/**
 * Rangement d'un dossier qui contient plusieurs jeux (dossiers et archives
 * mélangés) : chacun est identifié (ID du nom, sinon recherche DLsite
 * confirmée par l'utilisateur), puis importé, comparé, substitué à la copie
 * installée, ignoré (« Ignorer ») ou mis à la corbeille. Rien ne se range sans ID.
 */
export default function LooseFolderDialog({ path, name, hidden, blurAdultContent, autoImportIds, onClose, onChanged, onRemoved, onActivity, onSortFolder }: LooseFolderDialogProps) {
  // Couverture et vrai titre par ID ; null = introuvable.
  const [previews, setPreviews] = useState<Record<string, GamePreview | null>>({});
  const [previewErrors, setPreviewErrors] = useState<Record<string, string>>({});
  const requested = useRef(new Set<string>());
  const [listing, setListing] = useState<LooseFolderListing | null>(null);
  // Choix de l'utilisateur, par nom d'élément (l'ID lu dans le nom vient de la liste).
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [candidates, setCandidates] = useState<Record<string, DlsiteSearchResult[]>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [comparisons, setComparisons] = useState<Record<string, GameComparison>>({});
  /** Comparaison à amener à l'écran. */
  const [revealed, setRevealed] = useState<string | null>(null);
  const [locked, setLocked] = useState<Set<string>>(new Set());
  const [password, setPassword] = useState('');
  const [identifying, setIdentifying] = useState<LooseItem | null>(null);
  /** Panneau de confirmation ouvert : `replace:<nom>` ou `trash:<nom>`. */
  const [confirm, setConfirm] = useState<string | null>(null);
  const [zipOld, setZipOld] = useState(true);
  /** Éléments en file (`*` : le dossier lui-même) : en attente de leur tour, ou en cours. */
  const [jobs, setJobs] = useState<Record<string, 'waiting' | 'running'>>({});
  const pending = useRef(new Set<string>());
  const [searching, setSearching] = useState(false);
  /** Élément dont la recherche DLsite est en cours. */
  const [searched, setSearched] = useState<string | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState('');
  const open = useRef(true);
  const dialogRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      setListing(await window.electronAPI.listLooseFolder(path));
    } catch (cause) {
      // Dossier mis à la corbeille ou renommé entre-temps.
      setListing({ items: [], libraryIds: [], installedFrom: {} });
      setError(ipcErrorMessage(cause));
    }
  }, [path]);

  useEffect(() => {
    open.current = true;
    refresh();
    const unsubscribe = window.electronAPI.onLooseFolderProgress(setPercent);
    return () => {
      open.current = false;
      unsubscribe();
    };
  }, [refresh]);

  // Réaffichée : un sous-dossier rangé entre-temps a pu changer la liste.
  useEffect(() => {
    if (hidden) return;
    dialogRef.current?.focus();
    refresh();
  }, [hidden, refresh]);

  // Avancement de l'opération en cours de ce dossier, pour la barre du bas.
  const working = Object.keys(jobs).length > 0;
  const activePercent = Object.values(jobs).includes('running') ? percent : null;
  useEffect(() => {
    onActivity(path, { busy: working || searching, percent: activePercent });
  }, [onActivity, path, working, searching, activePercent]);

  const items = listing?.items ?? [];
  const idOf = (item: LooseItem) => chosen[item.name] ?? item.gameId;
  const unidentified = items.filter(item => !idOf(item) && !candidates[item.name] && !item.sortPath);

  const note = (item: string, text: string) => setNotes(prev => ({ ...prev, [item]: text }));

  const wantedIds = items.map(idOf).filter((id): id is string => Boolean(id)).join('|');
  useEffect(() => {
    for (const gameId of wantedIds.split('|')) {
      if (!gameId || requested.current.has(gameId)) continue;
      requested.current.add(gameId);
      window.electronAPI
        .previewGame(gameId)
        .then(preview => open.current && setPreviews(prev => ({ ...prev, [gameId]: preview })))
        .catch(cause => open.current && setPreviewErrors(prev => ({ ...prev, [gameId]: ipcErrorMessage(cause) })));
    }
  }, [wantedIds]);

  const forget = (item: string) =>
    setJobs(prev => {
      const next = { ...prev };
      delete next[item];
      return next;
    });

  /** Met l'action en file (une par élément) ; son erreur s'affiche sous l'élément. */
  const act = (item: string, work: () => Promise<void>) => {
    if (pending.current.has(item)) return;
    pending.current.add(item);
    setJobs(prev => ({ ...prev, [item]: 'waiting' }));
    setConfirm(null);
    note(item, '');
    void queue(async () => {
      setPercent(null);
      setJobs(prev => ({ ...prev, [item]: 'running' }));
      try {
        await work();
      } catch (cause) {
        note(item, ipcErrorMessage(cause));
      } finally {
        pending.current.delete(item);
        forget(item);
      }
    });
  };

  /**
   * Après un rangement : les comparaisons de l'élément (et de l'installé qu'il a
   * remplacé) sont périmées, les autres restent.
   */
  const done = async (message: string, item: string, replaced?: string) => {
    setLog(prev => [...prev, message]);
    setComparisons(prev =>
      Object.fromEntries(Object.entries(prev).filter(([key, comparison]) => key !== item && comparison.current.name !== replaced))
    );
    await refresh();
    onChanged();
  };

  const searchAll = async () => {
    setSearching(true);
    for (const item of unidentified) {
      if (!open.current) return;
      setSearched(item.name);
      try {
        const found = await window.electronAPI.searchDlsiteGames(item.searchName, item.altNames);
        setCandidates(prev => ({ ...prev, [item.name]: found }));
        if (found.length === 0) note(item.name, t('Rien trouvé à ce nom : « Identifier… » pour chercher autrement.'));
      } catch (cause) {
        note(item.name, ipcErrorMessage(cause));
      }
    }
    setSearched(null);
    setSearching(false);
  };

  const importResult = async (item: LooseItem, result: LooseImportResult, message: string) => {
    if (result.needsPassword) setLocked(prev => new Set(prev).add(item.name));
    if (result.error) note(item.name, result.error);
    else await done(message, item.name);
  };

  /** Compare le dossier `folder` avec le jeu installé, et l'amène à l'écran. */
  const showComparison = async (folder: string, gameId: string) => {
    try {
      const comparison = await window.electronAPI.compareLooseItem(path, folder, gameId);
      setComparisons(prev => ({ ...prev, [folder]: comparison }));
      setRevealed(folder);
    } catch (cause) {
      note(folder, ipcErrorMessage(cause));
    }
  };

  const runImport = (item: LooseItem, gameId: string, extract: boolean) =>
    act(item.name, async () => {
      const options = { extract, password: locked.has(item.name) && password ? password : undefined };
      const result = await window.electronAPI.importLooseItem(path, item.name, gameId, options);
      await importResult(item, result, extract
        ? t('{name} : extrait dans le dossier {id}.', { name: item.name, id: result.folder ?? gameId })
        : [t('{name} : importé ({id}).', { name: item.name, id: gameId }), archiveMessage(result.archiveTrashed)].join(' ').trim());
      if (extract && !result.error) {
        setPercent(null);
        // La copie extraite porte l'ID pour nom : comparée sans autre clic.
        const copy = result.folder ?? gameId;
        pending.current.add(copy);
        setJobs(prev => ({ ...prev, [copy]: 'running' }));
        try {
          await showComparison(copy, gameId);
        } finally {
          pending.current.delete(copy);
          forget(copy);
        }
      }
    });

  const compare = (item: LooseItem, gameId: string) => act(item.name, () => showComparison(item.name, gameId));

  // Réglage « importer d'office » : une seule fois, à la première liste lue. Seuls
  // les éléments dont l'ID est déjà connu (nom, steam_appid.txt) et pas installés ;
  // le reste (déjà installé, sans ID) attend l'utilisateur.
  const autoImported = useRef(false);
  useEffect(() => {
    if (!autoImportIds || !listing || autoImported.current) return;
    autoImported.current = true;
    for (const { item, gameId } of autoImportCandidates(listing)) runImport(item, gameId, false);
  }, [autoImportIds, listing]);

  useEffect(() => {
    if (hidden || !revealed || !comparisons[revealed]) return;
    const rows = dialogRef.current?.querySelectorAll<HTMLElement>('li[data-item]') ?? [];
    [...rows].find(element => element.dataset.item === revealed)?.scrollIntoView({ block: 'nearest' });
    setRevealed(null);
  }, [hidden, revealed, comparisons]);

  const replace = (item: LooseItem, gameId: string) =>
    act(item.name, async () => {
      const result = await window.electronAPI.replaceWithLooseItem(path, item.name, gameId, zipOld);
      const parts = [t('{id} remplacé, ancienne version à la corbeille.', { id: gameId })];
      if (result.saves > 0) parts.push(t('Fichiers de sauvegarde recopiés : {n}.', { n: result.saves }));
      if (result.patches.length > 0) parts.push(t('Patchs à réappliquer : {names}.', { names: result.patches.join(', ') }));
      if (result.zip) parts.push(t('Ancienne version zippée : {path}', { path: result.zip }));
      if (result.archiveTrashed !== undefined) parts.push(archiveMessage(result.archiveTrashed));
      await done(parts.join(' '), item.name, gameId);
    });

  const trash = (item: LooseItem) =>
    act(item.name, async () => {
      await window.electronAPI.trashLooseItem(path, item.name);
      await done(t('{name} : mis à la corbeille.', { name: item.name }), item.name);
    });

  const trashFolder = () =>
    act('*', async () => {
      await window.electronAPI.trashLooseFolder(path);
      onChanged();
      onRemoved();
    });

  const ignore = (item: LooseItem) =>
    act(item.name, async () => {
      await window.electronAPI.ignoreLooseItem(path, item.name);
      await done(t('{name} : ignoré.', { name: item.name }), item.name);
    });

  const restoreIgnored = () =>
    act('*', async () => {
      await window.electronAPI.restoreIgnoredItems(path);
      await refresh();
      onChanged();
    });

  const row = (item: LooseItem) => {
    const gameId = idOf(item);
    const present = gameId ? listing!.libraryIds.includes(gameId) : false;
    // Archive d'un jeu installé : inutile de l'extraire si elle en est l'origine, ou si une copie est déjà là.
    const isInstalledSource = present && item.kind === 'archive' && listing!.installedFrom[gameId!] === item.name;
    const hasCopy = item.kind === 'archive' && items.some(other => other.kind === 'folder' && (other.name === gameId || other.name === `${gameId}_copie`));
    const job = jobs[item.name];
    const disabled = job !== undefined;
    const found = candidates[item.name];
    const comparison = comparisons[item.name];
    const preview = gameId ? previews[gameId] : undefined;
    // Recherche par le nom, ou fiche de l'ID pas encore arrivée.
    const fetching = searched === item.name || (Boolean(gameId) && preview === undefined && !previewErrors[gameId!]);
    const Icon = item.kind === 'archive' ? Archive : Folder;
    const button = (label: string, onClick: () => void, extra = '') => (
      <button type="button" disabled={disabled} onClick={onClick} className={`btn py-1 text-[12px] ${extra}`}>{label}</button>
    );
    return (
      <li key={item.name} data-item={item.name} className="flex flex-col gap-2 border-b border-divider pb-3">
        <div className="flex items-center gap-3">
          <CoverThumb key={gameId ?? ''} src={preview?.cover} blur={blurAdultContent && (preview?.adult ?? true)} loading={fetching} />
          <div className="min-w-0 flex-1">
            {preview && <span className="block text-[14px] font-semibold">{preview.name}</span>}
            {preview?.nameEn && <span className="block text-text-secondary">{preview.nameEn}</span>}
            {preview?.circle && <span className="block text-[12px] text-text-muted">{preview.circle}</span>}
            {/* Nom sur le disque : le seul repère tant que le jeu n'est pas identifié. */}
            <span className={`flex items-center gap-1.5 break-all ${preview ? 'text-[12px] text-text-muted' : 'font-semibold'}`}>
              <Icon size={13} strokeWidth={2.25} className="flex-shrink-0" />
              {item.name}
            </span>
            {gameId && !preview && previewErrors[gameId] && <span className="block text-danger">{t('Fiche non récupérée : {error}', { error: previewErrors[gameId] })}</span>}
          </div>
          {gameId && <span className="tag flex-shrink-0 font-mono">{gameId}</span>}
          {present && <span className="tag tag-accent flex-shrink-0">{t('déjà installé')}</span>}
        </div>

        <div className="flex flex-wrap gap-2">
            {item.sortPath && !gameId && button(t('Ranger ce dossier…'), () => onSortFolder({ path: item.sortPath!, name: item.name }, path), 'btn-primary')}
            {gameId && !present && button(t('Importer'), () => runImport(item, gameId, false), 'btn-primary')}
            {gameId && present && item.kind === 'folder' && (
              <>
                {button(t('Comparer'), () => compare(item, gameId))}
                {button(t("Remplacer l'installé…"), () => setConfirm(`replace:${item.name}`))}
              </>
            )}
            {gameId && present && item.kind === 'archive' && !isInstalledSource && !hasCopy && button(t('Extraire et comparer'), () => runImport(item, gameId, true))}
            {button(t('Identifier…'), () => setIdentifying(item), 'btn-ghost')}
            {button(t('Ouvrir le dossier'), () => void window.electronAPI.revealLooseItem(path, item.name).catch(cause => note(item.name, ipcErrorMessage(cause))), 'btn-ghost')}
            {button(t('Ignorer'), () => ignore(item), 'btn-ghost')}
            {button(t('Supprimer'), () => setConfirm(`trash:${item.name}`), 'btn-ghost')}
        </div>

        {item.sortPath && !gameId && <p className="m-0 text-text-secondary">{t('Ce dossier contient plusieurs jeux.')}</p>}
        {isInstalledSource && (
          <p className="m-0 text-text-secondary">{t('Le jeu installé vient de cette archive : rien à comparer.')}</p>
        )}
        {present && !isInstalledSource && hasCopy && (
          <p className="m-0 text-text-secondary">{t('Un dossier {id} est déjà là : c’est lui qu’on compare et qui remplace.', { id: gameId! })}</p>
        )}

        {!gameId && found && found.length > 0 && (
          <DlsiteResults results={found.slice(0, 4)} blurAdultContent={blurAdultContent} onChoose={result => setChosen(prev => ({ ...prev, [item.name]: result.gameId }))} />
        )}

        {locked.has(item.name) && (
          <input
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder={t("Mot de passe de l'archive, puis relance l'import")}
            aria-label={t("Mot de passe de l'archive, puis relance l'import")}
            className="input"
          />
        )}

        {confirm === `trash:${item.name}` && (
          <div className="flex flex-wrap items-center justify-end gap-2 rounded-md bg-bg-deep p-3">
            <span className="min-w-0 flex-1 break-all">{t('Mettre « {name} » à la corbeille ?', { name: item.name })}</span>
            {button(t('Annuler'), () => setConfirm(null), 'btn-ghost')}
            {button(t('Mettre à la corbeille'), () => trash(item), 'btn-primary')}
          </div>
        )}

        {confirm === `replace:${item.name}` && gameId && (
          <div className="flex flex-col gap-2 rounded-md bg-bg-deep p-3">
            <p className="m-0">{t("L'installé part à la corbeille. Les sauvegardes rangées dans son dossier sont recopiées dans la nouvelle version ; les patchs sont à réappliquer.")}</p>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={zipOld} onChange={e => setZipOld(e.target.checked)} />
              {t("Zipper d'abord l'ancienne version dans Work, pour pouvoir revenir en arrière")}
            </label>
            <div className="flex justify-end gap-2">
              {button(t('Annuler'), () => setConfirm(null), 'btn-ghost')}
              {button(t('Remplacer'), () => replace(item, gameId), 'btn-primary')}
            </div>
          </div>
        )}

        {comparison && <ComparisonView comparison={comparison} />}
        {job === 'waiting' && <p className="m-0 text-text-secondary">{t('En attente…')}</p>}
        {job === 'running' && (
          <p className="m-0 text-text-secondary">{percent === null ? t('En cours…') : t('Extraction : {percent} %', { percent })}</p>
        )}
        {notes[item.name] && <p className="m-0 text-danger">{notes[item.name]}</p>}
      </li>
    );
  };

  // Rien dans la page quand elle est fermée : la manette ne doit pas y rester enfermée.
  if (hidden) return null;

  return createPortal(
    <div className="anim-backdrop fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-6">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={t('Plusieurs jeux dans « {name} »', { name })}
        data-nav-scope
        data-nav-popup
        onKeyDown={e => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
        }}
        className="panel flex max-h-full w-[760px] max-w-full flex-col gap-3 p-5 text-[13px]"
      >
        <div className="flex items-center gap-3">
          <h2 className="m-0 min-w-0 flex-1 break-all text-[18px] font-bold">{t('Plusieurs jeux dans « {name} »', { name })}</h2>
          <button type="button" onClick={onClose} aria-label={t('Fermer')} className="btn btn-ghost btn-icon">
            <X size={17} strokeWidth={2.5} />
          </button>
        </div>

        {working && <p className="m-0 text-text-secondary">{t('Tu peux fermer cette fenêtre : le rangement continue en arrière-plan.')}</p>}

        {unidentified.length > 0 && (
          <button type="button" disabled={searching} onClick={searchAll} className="btn btn-primary justify-center">
            {searching ? t('Recherche…') : t('Chercher sur DLsite les jeux non identifiés ({n})', { n: unidentified.length })}
          </button>
        )}

        <ul className="m-0 flex min-h-0 list-none flex-col gap-3 overflow-y-auto p-0">{items.map(row)}</ul>

        {listing && items.length === 0 && (
          <div className="flex items-center gap-3">
            <span className="flex-1">{t('Plus aucun jeu à ranger dans ce dossier.')}</span>
            {!error && !listing.isRoot && !listing.ignored && (
              <button type="button" disabled={working} onClick={trashFolder} className="btn">
                {t('Mettre le dossier à la corbeille')}
              </button>
            )}
          </div>
        )}
        {Boolean(listing?.ignored) && (
          <button type="button" disabled={working} onClick={restoreIgnored} className="btn btn-ghost self-start py-1 text-[12px]">
            {t('Réafficher les éléments ignorés ({n})', { n: listing!.ignored! })}
          </button>
        )}
        {(error || notes['*']) &&<p className="m-0 text-danger">{error || notes['*']}</p>}
        {log.length > 0 && (
          <ul className="m-0 max-h-[110px] flex-shrink-0 list-none overflow-y-auto break-all p-0 text-text-secondary">
            {log.map((line, i) => <li key={i}>{line}</li>)}
          </ul>
        )}
      </div>

      {identifying && !hidden && (
        <ArchiveIdDialog
          pick
          blurAdultContent={blurAdultContent}
          request={{ file: identifying.name, searchName: identifying.searchName, altNames: identifying.altNames }}
          onAnswer={gameId => {
            const item = identifying.name;
            setIdentifying(null);
            if (gameId) {
              setChosen(prev => ({ ...prev, [item]: gameId }));
              note(item, '');
            }
          }}
        />
      )}
    </div>,
    document.body
  );
}
