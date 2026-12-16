/**
 * File d'attente : les travaux confiés s'exécutent un par un, dans l'ordre.
 * L'échec de l'un n'arrête pas les suivants. Sans import : utilisée par main
 * (écritures dans la bibliothèque) et par le renderer (rangement en arrière-plan).
 */
export function createSerialQueue(): <T>(work: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const run = tail.then(work);
    tail = run.catch(() => undefined);
    return run;
  };
}
