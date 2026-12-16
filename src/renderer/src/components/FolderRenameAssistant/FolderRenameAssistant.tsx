import { useEffect, useState } from 'react';
import { CircleCheck, FolderPen, TriangleAlert, X } from 'lucide-react';
import type { FolderRenameResult, MisnamedFolder, SortableFolder, UnidentifiedFolder } from '../../../../shared/ipc-types';
import { releaseLabel } from '../../lib/releaseInfo.js';
import { isAllSteam, misnamedPath } from '../../lib/libraryFolders.js';
import { t } from '../../lib/i18n.js';
import ArchiveIdDialog from '../ArchiveIdDialog/ArchiveIdDialog';

export interface FolderRenameAssistantProps {
  folders: MisnamedFolder[];
  results: FolderRenameResult[] | null;
  busy: boolean;
  onRename: (folders: string[]) => void;
  /** Dossiers de jeux que rien n'identifie. */
  unidentified: UnidentifiedFolder[];
  /** Dossiers de bibliothèque où il reste des jeux à ranger. */
  sortable: SortableFolder[];
  onIdentify: (folder: UnidentifiedFolder, gameId: string) => void;
  onDismiss: () => void;
  onDismissResults: () => void;
  /** Ouvre le rangement d'un dossier qui contient plusieurs jeux. */
  onSortFolder: (folder: { path: string; name: string }) => void;
  blurAdultContent: boolean;
}

const conflictLabel = (conflict: NonNullable<MisnamedFolder['conflict']>) =>
  conflict === 'exists' ? t('un dossier porte déjà cet ID') : t('plusieurs dossiers pour cet ID');

/** En-tête du bandeau : « ID DLsite », sauf si tous les dossiers proposés sont des jeux Steam (aucun ID dans leur nom). */
function renameHeader(folders: MisnamedFolder[]): string {
  if (isAllSteam(folders)) {
    return folders.length > 1
      ? t("{n} dossiers sont des jeux Steam sans être nommés d'après leur ID : la bibliothèque ne les voit pas. Renommer ?", { n: folders.length })
      : t("1 dossier est un jeu Steam sans être nommé d'après son ID : la bibliothèque ne le voit pas. Renommer ?");
  }
  return folders.length > 1
    ? t("{n} dossiers contiennent un ID DLsite sans être nommés exactement d'après lui : la bibliothèque ne les voit pas. Renommer ?", { n: folders.length })
    : t("1 dossier contient un ID DLsite sans être nommé exactement d'après lui : la bibliothèque ne le voit pas. Renommer ?");
}

/**
 * Bandeau de la bibliothèque : dossiers qui contiennent un ID sans être
 * nommés exactement d'après lui, cochés par défaut (sauf conflit), renommés
 * en un clic. Les conflits sont montrés mais jamais renommés.
 */
export default function FolderRenameAssistant({ folders, results, busy, onRename, unidentified, onIdentify, onDismiss, onDismissResults, onSortFolder, blurAdultContent, sortable }: FolderRenameAssistantProps) {
  // Liste repliée : des dossiers qui ne sont pas des jeux peuvent y rester.
  const [showUnidentified, setShowUnidentified] = useState(false);
  const [identifying, setIdentifying] = useState<UnidentifiedFolder | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const renamable = folders.filter(f => !f.conflict);

  // Nouvelle liste (après un scan ou un renommage) : tout ce qui est renommable est coché.
  useEffect(() => {
    setSelected(new Set(folders.filter(f => !f.conflict).map(misnamedPath)));
  }, [folders]);

  if (folders.length === 0 && unidentified.length === 0 && sortable.length === 0 && !results) return null;

  const toggle = (folder: string) =>
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      return next;
    });

  return (
    <div className="panel animate-steam-in mx-6 mb-3 flex flex-shrink-0 flex-col gap-2 px-5 py-3 text-[13px]">
      <div className="flex items-start gap-3">
        <FolderPen size={16} strokeWidth={2.25} className="mt-px flex-shrink-0 text-accent" />
        <p className="m-0 min-w-0 flex-1">
          {folders.length > 0 ? (
            <>
              {renameHeader(folders)}
              <span className="block text-text-secondary">{t("L'ancien nom (version, DLC) reste visible sur la page du jeu. Un dossier existant n'est jamais écrasé.")}</span>
              {folders.some(f => f.source === 'steam') && (
                <span className="block text-text-secondary">{t("Les dossiers marqués Steam n'ont pas d'ID DLsite : reconnus à leur fichier steam_appid.txt, ils sont renommés « ST » + numéro Steam et leur fiche vient de Steam.")}</span>
              )}
            </>
          ) : results ? (
            t('Renommage terminé.')
          ) : null}
          {unidentified.length > 0 && (
            <button type="button" aria-expanded={showUnidentified} onClick={() => setShowUnidentified(value => !value)} className="block cursor-pointer text-left font-semibold text-accent hover:underline">
              {unidentified.length > 1
                ? t("{n} dossiers de jeux ne sont pas reconnus (ni ID, ni steam_appid.txt)", { n: unidentified.length })
                : t("1 dossier de jeu n'est pas reconnu (ni ID, ni steam_appid.txt)")}
            </button>
          )}
        </p>
        <button type="button" onClick={onDismiss} aria-label={t("Ignorer jusqu'au prochain lancement")} title={t("Ignorer jusqu'au prochain lancement")} className="btn btn-ghost btn-icon flex-shrink-0">
          <X size={16} strokeWidth={2.25} />
        </button>
      </div>

      {folders.length > 0 && (
        <ul className="m-0 flex max-h-[220px] list-none flex-col gap-1 overflow-y-auto p-0 pl-7">
          {folders.map(folder => (
            <li key={misnamedPath(folder)}>
              <label className={`flex items-center gap-2 ${folder.conflict ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
                <input
                  type="checkbox"
                  disabled={Boolean(folder.conflict) || busy}
                  checked={selected.has(misnamedPath(folder))}
                  onChange={() => toggle(misnamedPath(folder))}
                />
                <span className="min-w-0 truncate" title={misnamedPath(folder)}>{folder.folder}</span>
                <span className="flex-shrink-0 text-text-secondary">→</span>
                <span className="flex-shrink-0 font-mono font-semibold">{folder.gameId}</span>
                {folder.source === 'steam' && <span className="flex-shrink-0 rounded-sm border border-current px-1 text-[11px] text-text-secondary">Steam</span>}
                {releaseLabel(folder) && <span className="flex-shrink-0 text-text-secondary">({releaseLabel(folder)})</span>}
                {folder.conflict && <span className="flex-shrink-0 text-danger">— {conflictLabel(folder.conflict)}</span>}
              </label>
            </li>
          ))}
        </ul>
      )}

      {showUnidentified && unidentified.length > 0 && (
        <ul className="m-0 flex max-h-[220px] list-none flex-col gap-1 overflow-y-auto p-0 pl-7">
          {unidentified.map(item => (
            <li key={misnamedPath(item)} className="flex items-center gap-3">
              <span className="min-w-0 truncate" title={misnamedPath(item)}>{item.folder}</span>
              <button type="button" disabled={busy} onClick={() => setIdentifying(item)} className="btn flex-shrink-0 py-1 text-[12px]">
                {t('Identifier…')}
              </button>
              <button type="button" onClick={() => window.electronAPI.revealLooseItem(misnamedPath(item)).catch(console.error)} className="btn btn-ghost flex-shrink-0 py-1 text-[12px]">
                {t('Ouvrir le dossier')}
              </button>
            </li>
          ))}
        </ul>
      )}

      {sortable.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 pl-7">
          {sortable.map(folder => (
            <li key={folder.path} className="flex items-center gap-3">
              <span className="min-w-0 truncate" title={folder.path}>{t('{folder} : éléments à ranger : {n}', { folder: folder.path, n: folder.count })}</span>
              <button type="button" disabled={busy} onClick={() => onSortFolder(folder)} className="btn flex-shrink-0 py-1 text-[12px]">
                {t('Ranger ce dossier…')}
              </button>
            </li>
          ))}
        </ul>
      )}

      {identifying && (
        <ArchiveIdDialog
          folder
          blurAdultContent={blurAdultContent}
          request={{ file: identifying.folder, searchName: identifying.searchName, altNames: identifying.altNames }}
          onAnswer={gameId => {
            setIdentifying(null);
            if (gameId) onIdentify(identifying, gameId);
          }}
          onSeveralGames={() => {
            onSortFolder({ path: misnamedPath(identifying), name: identifying.folder });
            setIdentifying(null);
          }}
        />
      )}

      {results && results.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 pl-7">
          {results.map(result => (
            <li key={result.folder} className="flex items-start gap-2">
              {result.gameId ? (
                <CircleCheck size={14} strokeWidth={2.25} className="mt-0.5 flex-shrink-0 text-play" />
              ) : (
                <TriangleAlert size={14} strokeWidth={2.25} className="mt-0.5 flex-shrink-0 text-danger" />
              )}
              <span className="min-w-0">
                {result.folder} {result.gameId ? `→ ${result.gameId}` : <span className="text-text-secondary">: {result.error}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-2 pl-7">
        {renamable.length > 0 && (
          <button type="button" onClick={() => onRename([...selected])} disabled={busy || selected.size === 0} className="btn btn-primary py-1 text-[12px]">
            {busy ? t('Renommage…') : t('Renommer ({n})', { n: selected.size })}
          </button>
        )}
        {results && (
          <button type="button" onClick={onDismissResults} className="btn btn-ghost py-1 text-[12px]">
            {t('Fermer le bilan')}
          </button>
        )}
      </div>
    </div>
  );
}
