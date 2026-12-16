import { useCallback, useState } from 'react';

/** Activité d'un rangement : opérations en file, avancement de l'extraction en cours. */
export interface LooseActivity {
  busy: boolean;
  percent: number | null;
}

export interface LooseSession extends LooseActivity {
  path: string;
  name: string;
  /** Travail terminé fenêtre fermée, pas encore revu. */
  finished: boolean;
  /** Dossier dont on vient : la fermeture y ramène. */
  parent?: string;
}

/**
 * Rangements ouverts, un par dossier. La fenêtre se ferme à tout moment : une
 * session qui travaille (ou dont le résultat n'a pas été revu) reste montée,
 * invisible, et se rouvre telle quelle.
 */
export function useLooseSorting() {
  const [sessions, setSessions] = useState<LooseSession[]>([]);
  const [openPath, setOpenPath] = useState<string | null>(null);

  const open = useCallback((folder: { path: string; name: string }, parent?: string) => {
    setSessions(prev => {
      const kept = prev.map(s => (s.path === folder.path ? { ...s, finished: false, parent: parent ?? s.parent } : s));
      return prev.some(s => s.path === folder.path)
        ? kept
        : [...kept, { path: folder.path, name: folder.name, busy: false, percent: null, finished: false, parent }];
    });
    setOpenPath(folder.path);
  }, []);

  const close = useCallback(() => {
    const parent = sessions.find(s => s.path === openPath)?.parent;
    setSessions(prev => prev.filter(s => s.busy || s.path !== openPath));
    setOpenPath(parent && sessions.some(s => s.path === parent) ? parent : null);
  }, [openPath, sessions]);

  const remove = useCallback((path: string) => {
    setSessions(prev => prev.filter(s => s.path !== path));
    setOpenPath(current => (current === path ? null : current));
  }, []);

  const report = useCallback((path: string, activity: LooseActivity) => {
    setSessions(prev => {
      const session = prev.find(s => s.path === path);
      if (!session || (session.busy === activity.busy && session.percent === activity.percent)) return prev;
      const finished = session.busy && !activity.busy && openPath !== path;
      return prev.map(s => (s.path === path ? { ...s, ...activity, finished: finished || (s.finished && !activity.busy) } : s));
    });
  }, [openPath]);

  return { sessions, openPath, open, close, remove, report };
}
