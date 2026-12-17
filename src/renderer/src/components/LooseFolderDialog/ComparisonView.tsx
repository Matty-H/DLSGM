import type { ExeInfo, FileList, GameComparison, GameSide } from '../../../../shared/ipc-types';
import { formatBytes } from '../../lib/diskUsage.js';
import { t, uiLocale } from '../../lib/i18n.js';

const date = (iso: string) => new Date(iso).toLocaleString(uiLocale());

function ExeDetails({ exe }: { exe: ExeInfo }) {
  const info = exe.info;
  const details = [info?.product || info?.description, info?.company, info?.fileVersion && `v${info.fileVersion}`].filter(Boolean);
  return (
    <li>
      <span className="break-all font-semibold">{exe.path}</span>
      <span className="block text-text-secondary">
        {formatBytes(exe.size)} · {date(exe.modified)}
        {exe.arch && ` · ${exe.arch}`}
      </span>
      {details.length > 0 && <span className="block text-text-secondary">{details.join(' · ')}</span>}
    </li>
  );
}

function Side({ title, side }: { title: string; side: GameSide }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="section-title m-0 mb-1">{title}</p>
      <p className="m-0 break-all text-text-secondary">{side.name}</p>
      <p className="m-0">
        {formatBytes(side.bytes)} · {t('{n} fichiers', { n: side.files })}
        {side.version && ` · v${side.version}`}
      </p>
      <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
        {side.exes.map(exe => <ExeDetails key={exe.path} exe={exe} />)}
      </ul>
    </div>
  );
}

function Files({ title, files }: { title: string; files: FileList }) {
  if (files.count === 0) return null;
  return (
    <details>
      <summary className="cursor-pointer">{title} ({files.count})</summary>
      <ul className="m-0 max-h-[160px] list-none overflow-y-auto p-0 pl-4 font-mono text-[11px]">
        {files.sample.map(file => <li key={file} className="break-all">{file}</li>)}
        {files.count > files.sample.length && <li>…</li>}
      </ul>
    </details>
  );
}

/** Jeu installé et dossier trouvé côte à côte. */
export default function ComparisonView({ comparison }: { comparison: GameComparison }) {
  const { current, candidate, onlyCurrent, onlyCandidate, changed } = comparison;
  const identical = onlyCurrent.count + onlyCandidate.count + changed.count === 0;
  return (
    <div className="flex flex-col gap-2 rounded-md bg-bg-deep p-3 text-[12px]">
      <div className="flex gap-4">
        <Side title={t('Installé')} side={current} />
        <Side title={t('Trouvé')} side={candidate} />
      </div>
      {identical ? (
        <p className="m-0 font-semibold">{t('Les fichiers sont identiques.')}</p>
      ) : (
        <>
          <Files title={t('Fichiers différents')} files={changed} />
          <Files title={t("Seulement dans le jeu installé")} files={onlyCurrent} />
          <Files title={t('Seulement dans le dossier trouvé')} files={onlyCandidate} />
        </>
      )}
    </div>
  );
}
