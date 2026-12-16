import { useCallback, useEffect, useState } from 'react';
import type { FolderRenameResult, MisnamedFolder, SortableFolder, UnidentifiedFolder } from '../../../shared/ipc-types';
import { ipcErrorMessage } from '../lib/gameTools.js';
import { t } from '../lib/i18n.js';
import { misnamedPath } from '../lib/libraryFolders.js';

/**
 * Assistant de renommage : dossiers du dossier de jeux qui contiennent un ID
 * sans porter exactement ce nom, et dossiers de jeux non identifiés (tous
 * invisibles pour la bibliothèque). Cherchés
 * à chaque scan (`scanKey` change) ; « Ignorer » les masque jusqu'au
 * prochain lancement de DLSGM. Rien n'est renommé sans confirmation.
 */
export function useFolderRename(scanKey: string, onRenamed: () => void) {
  const [folders, setFolders] = useState<MisnamedFolder[]>([]);
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<FolderRenameResult[] | null>(null);

  const [unidentified, setUnidentified] = useState<UnidentifiedFolder[]>([]);

  const [sortable, setSortable] = useState<SortableFolder[]>([]);

  const refresh = useCallback(() => {
    window.electronAPI.findSortableFolders().then(setSortable).catch(() => setSortable([]));
    window.electronAPI.findUnidentifiedFolders().then(setUnidentified).catch(() => setUnidentified([]));
    window.electronAPI.findMisnamedFolders().then(setFolders).catch(() => setFolders([]));
  }, []);

  useEffect(refresh, [refresh, scanKey]);

  const rename = useCallback(async (selected: string[]) => {
    if (selected.length === 0) return;
    setBusy(true);
    try {
      const outcome = await window.electronAPI.renameMisnamedFolders(selected);
      setResults(outcome);
      if (outcome.some(r => r.gameId)) onRenamed();
    } catch (error) {
      setResults([{ folder: t('Renommage'), error: ipcErrorMessage(error) }]);
    } finally {
      setBusy(false);
      refresh();
    }
  }, [onRenamed, refresh]);

  const identify = useCallback(async (folder: UnidentifiedFolder, gameId: string) => {
    setBusy(true);
    try {
      const outcome = await window.electronAPI.identifyFolder(misnamedPath(folder), gameId);
      setResults([outcome]);
      if (outcome.gameId) onRenamed();
    } catch (error) {
      setResults([{ folder: folder.folder, error: ipcErrorMessage(error) }]);
    } finally {
      setBusy(false);
      refresh();
    }
  }, [onRenamed, refresh]);

  return {
    folders: dismissed ? [] : folders,
    unidentified: dismissed ? [] : unidentified,
    sortable: dismissed ? [] : sortable,
    identify,
    refresh,
    busy,
    results,
    rename,
    dismiss: () => {
      setDismissed(true);
      setResults(null);
    },
    dismissResults: () => setResults(null)
  };
}
