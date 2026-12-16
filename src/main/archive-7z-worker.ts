import { run7z, zip7z, type SevenZipRequest, type SevenZipZipRequest } from './archive-7z';

/**
 * Processus utilitaire (Electron `utilityProcess`) qui extrait une archive (ou
 * compresse un dossier) avec 7-Zip/WASM (archive-7z.ts). Séparé du processus
 * principal : `callMain` est synchrone et bloquerait toute l'application
 * pendant le traitement de plusieurs Go.
 *
 * Message reçu : `{ archive, destination, password? }` ou `{ zipSource, zipTarget }`
 * (chemins absolus). Réponse : `{ code, errors }` (code 7-Zip : 0 = OK,
 * 1 = avertissement, 2+ = erreur), précédée à l'extraction de messages
 * `{ progress }` (0 à 1) — reçus par le parent pendant l'extraction, bien que
 * `callMain` bloque ce processus (vérifié : ~1 ms).
 */
process.parentPort.once('message', async ({ data }: { data: SevenZipRequest | SevenZipZipRequest }) => {
  process.parentPort.postMessage(
    'zipSource' in data ? await zip7z(data) : await run7z(data, progress => process.parentPort.postMessage({ progress }))
  );
});
