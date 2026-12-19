import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, RefreshCw, X } from 'lucide-react';
import ImageManager, { type DraftImage } from '../ImageManager/ImageManager';
import Select from '../Select/Select';
import { categoryLabel, categoryMap } from '../../lib/metadataManager.js';
import { applyImageEdit, type ImageEditSource } from '../../lib/gameImages.js';
import { ipcErrorMessage } from '../../lib/gameTools.js';
import { t } from '../../lib/i18n.js';
import { isCustomId, storeName } from '../../../../shared/game-source';

/** Convertit une date ISO en format DDMMYYYY pour l'affichage dans le formulaire. */
function isoToDDMMYYYY(isoString?: string): string {
  if (!isoString || isoString === 'N/A') return '';
  const datePart = isoString.split('T')[0];
  const parts = datePart.split('-');
  if (parts.length !== 3) return isoString;
  return `${parts[2]}${parts[1]}${parts[0]}`;
}

/** Convertit une chaîne DDMMYYYY en format ISO pour le stockage. */
function ddmmToISO(ddmmyyyy: string): string {
  if (!ddmmyyyy) return 'N/A';
  const clean = ddmmyyyy.replace(/\D/g, '');
  if (clean.length !== 8) return ddmmyyyy;
  const day = clean.substring(0, 2);
  const month = clean.substring(2, 4);
  const year = clean.substring(4, 8);
  return `${year}-${month}-${day}T00:00:00`;
}

export interface ManualEditFormProps {
  gameId: string;
  gameData: any;
  getWorkImageSrc: (gameId: string) => string;
  getSampleImageSrc: (gameId: string, index: number) => string;
  /** Genres existants dans la bibliothèque, proposés à la sélection. */
  allGenres: string[];
  onCancel: () => void;
  onSave: (data: any) => void;
  /** Fetch forcé depuis le magasin du jeu (remplace métadonnées et images) ; rejette si le fetch échoue. */
  onRefetch: () => Promise<void>;
}

let draftIdCounter = 0;
const nextDraftId = () => `draft-${++draftIdCounter}`;

export default function ManualEditForm({ gameId, gameData, getWorkImageSrc, getSampleImageSrc, allGenres, onCancel, onSave, onRefetch }: ManualEditFormProps) {
  const store = storeName(gameId);
  // Sans magasin, rien à récupérer, et l'âge (qui décide du flou) se choisit ici.
  const custom = isCustomId(gameId);
  const [age, setAge] = useState<string>(gameData.age_category || 'R18');
  const [name, setName] = useState(gameData.work_name || '');
  const [creator, setCreator] = useState(gameData.circle || gameData.author || '');
  const [releaseDate, setReleaseDate] = useState(isoToDDMMYYYY(gameData.release_date));
  const [category, setCategory] = useState(gameData.category || '');
  const [writer, setWriter] = useState(gameData.writer || '');
  const [scenario, setScenario] = useState(gameData.scenario || '');
  const [illustration, setIllustration] = useState(gameData.illustration || '');
  const [genres, setGenres] = useState<string[]>(() =>
    Array.isArray(gameData.genre) ? gameData.genre : gameData.genre ? [gameData.genre] : []
  );
  // Genres proposés : ceux de la bibliothèque, moins ceux déjà attribués.
  const genreOptions = useMemo(
    () =>
      allGenres
        .filter(g => !genres.includes(g))
        .sort((a, b) => a.localeCompare(b))
        .map(g => ({ value: g, label: g })),
    [allGenres, genres]
  );
  const genresRef = useRef<HTMLDivElement>(null);
  // Jeu Custom : un genre qui n'existe pas encore dans la bibliothèque se saisit à la main.
  const [newGenre, setNewGenre] = useState('');
  const addNewGenre = () => {
    const genre = newGenre.trim().replace(/\s+/g, ' ');
    if (genre && !genres.includes(genre)) setGenres(prev => [...prev, genre]);
    setNewGenre('');
  };

  // Le bouton retiré disparaît : le focus passe au genre suivant (ou au
  // champ d'ajout), sinon il retomberait sur <body> et la navigation
  // clavier/manette repartirait du haut de la page.
  const removeGenre = (genre: string, index: number) => {
    setGenres(prev => prev.filter(g => g !== genre));
    requestAnimationFrame(() => {
      const buttons = genresRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled)');
      if (buttons && buttons.length > 0) buttons[Math.min(index, buttons.length - 1)].focus({ preventScroll: true });
    });
  };
  const [description, setDescription] = useState(gameData.description || '');

  // Galerie : brouillon des images, appliqué seulement à l'enregistrement.
  const [cover, setCover] = useState<DraftImage | null>(() =>
    gameData.work_image ? { id: nextDraftId(), previewSrc: getWorkImageSrc(gameId), source: { keep: 0 } } : null
  );
  const [samples, setSamples] = useState<DraftImage[]>(() =>
    (Array.isArray(gameData.sample_images) ? gameData.sample_images : []).map((_: string, i: number) => ({
      id: nextDraftId(),
      previewSrc: getSampleImageSrc(gameId, i + 1),
      source: { keep: i + 1 }
    }))
  );
  const [imagesDirty, setImagesDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isRefetching, setIsRefetching] = useState(false);

  // URLs d'aperçu des fichiers ajoutés, libérées au démontage.
  const objectUrls = useRef<string[]>([]);
  useEffect(() => () => objectUrls.current.forEach(url => URL.revokeObjectURL(url)), []);

  const draftFromFile = (file: File): DraftImage => {
    const previewSrc = URL.createObjectURL(file);
    objectUrls.current.push(previewSrc);
    return { id: nextDraftId(), previewSrc, source: { file } };
  };

  const editImages = (change: () => void) => {
    change();
    setImagesDirty(true);
  };

  const toEditSource = async (image: DraftImage): Promise<ImageEditSource> =>
    'keep' in image.source ? { keep: image.source.keep } : { data: new Uint8Array(await image.source.file.arrayBuffer()) };

  const handleSave = async () => {
    if (isSaving) return;
    const updatedData: any = {
      ...gameData,
      work_name: name,
      // Sans espaces autour : le filtre « même cercle » compare le texte.
      circle: creator.trim(),
      author: creator.trim(),
      release_date: ddmmToISO(releaseDate),
      category,
      ...(custom && { age_category: age }),
      writer,
      scenario,
      illustration,
      genre: genres,
      description,
      fetchFailed: false,
      error: null,
      // La mise à jour groupée depuis DLsite ne doit pas écraser cette édition.
      manuallyEdited: true
    };


    if (imagesDirty) {
      setIsSaving(true);
      setSaveError(null);
      try {
        const imagesPatch = await applyImageEdit(gameId, gameData, {
          cover: cover ? await toEditSource(cover) : null,
          samples: await Promise.all(samples.map(toEditSource))
        });
        Object.assign(updatedData, imagesPatch);
      } catch (error) {
        setSaveError(t('Enregistrement des images impossible : {error}', { error: (error as Error).message }));
        setIsSaving(false);
        return;
      }
      setIsSaving(false);
    }

    onSave(updatedData);
  };

  const handleRefetch = async () => {
    if (isRefetching || isSaving) return;
    const confirmed = window.confirm(
      t('Récupérer à nouveau la fiche depuis {store} ?', { store }) + '\n\n' +
        t("Les informations et les images seront remplacées par celles de {store}, y compris tes modifications manuelles (celles de ce formulaire non enregistrées sont perdues). Ta note, tes tags, ton temps de jeu et l'exécutable choisi sont conservés. Si {store} ne répond pas, rien n'est modifié.", { store })
    );
    if (!confirmed) return;
    setIsRefetching(true);
    setSaveError(null);
    try {
      await onRefetch();
    } catch (error) {
      setSaveError(t('Récupération depuis {store} impossible, fiche inchangée : {error}', { store, error: ipcErrorMessage(error) }));
      setIsRefetching(false);
    }
  };

  const inputClass = 'input';
  const labelClass = 'text-[13px] text-text-secondary';

  return (
    <div className="panel p-6">
      <div className="relative mb-5">
        <button type="button" onClick={onCancel} aria-label={t('Annuler')} className="btn btn-ghost btn-icon absolute right-0 top-0">
          <X size={17} strokeWidth={2.25} />
        </button>
        <div className="section-title">{t('Modifier la fiche')}</div>
        <h3 className="mt-1 pr-10 font-mono">{gameId}</h3>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2 flex flex-col gap-2">
          <label className={labelClass}>{t('Nom du jeu')}</label>
          <input value={name} onChange={e => setName(e.target.value)} className={inputClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label className={labelClass}>{t('Cercle / Auteur')}</label>
          <input value={creator} onChange={e => setCreator(e.target.value)} className={inputClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label className={labelClass}>{t('Date de sortie (DDMMYYYY)')}</label>
          <input value={releaseDate} onChange={e => setReleaseDate(e.target.value)} className={inputClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label className={labelClass}>{t('Catégorie')}</label>
          <Select
            value={category}
            options={Object.keys(categoryMap).map(code => ({ value: code, label: categoryLabel(code) }))}
            onChange={setCategory}
            aria-label={t('Catégorie')}
          />
        </div>
        {custom && (
          <div className="flex flex-col gap-2">
            <label className={labelClass}>{t('Public')}</label>
            <Select
              value={age}
              options={[
                { value: 'ALL_AGES', label: t('Tout public') },
                { value: 'R15', label: 'R15' },
                { value: 'R18', label: 'R18' }
              ]}
              onChange={setAge}
              aria-label={t('Public')}
            />
          </div>
        )}
        <div className="flex flex-col gap-2">
          <label className={labelClass}>{t('Scénariste')}</label>
          <input value={writer} onChange={e => setWriter(e.target.value)} className={inputClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label className={labelClass}>{t('Scénario')}</label>
          <input value={scenario} onChange={e => setScenario(e.target.value)} className={inputClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label className={labelClass}>{t('Illustration')}</label>
          <input value={illustration} onChange={e => setIllustration(e.target.value)} className={inputClass} />
        </div>
        <div ref={genresRef} className="col-span-2 flex flex-col gap-2">
          <label className={labelClass}>{t('Genres')}</label>
          {genres.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {genres.map((genre, index) => (
                <button
                  key={genre}
                  type="button"
                  onClick={() => removeGenre(genre, index)}
                  title={t('Retirer ce genre')}
                  aria-label={t('Retirer le genre {genre}', { genre })}
                  className="tag flex items-center gap-1.5"
                >
                  {genre}
                  <X size={12} strokeWidth={2.5} />
                </button>
              ))}
            </div>
          )}
          <Select
            value=""
            options={genreOptions}
            onChange={genre => setGenres(prev => [...prev, genre])}
            placeholder={genreOptions.length > 0 ? t('Ajouter un genre…') : t('Aucun autre genre dans la bibliothèque')}
            aria-label={t('Ajouter un genre')}
            disabled={genreOptions.length === 0}
            searchable
          />
          {custom && (
            <div className="flex gap-2">
              <input
                value={newGenre}
                onChange={e => setNewGenre(e.target.value)}
                onKeyDown={e => {
                  // Entrée ajoute le genre ; elle n'enregistre pas tout le formulaire.
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    addNewGenre();
                  }
                }}
                maxLength={60}
                placeholder={t('Saisir un nouveau genre…')}
                aria-label={t('Saisir un nouveau genre')}
                className={`flex-1 ${inputClass}`}
              />
              <button type="button" onClick={addNewGenre} disabled={!newGenre.trim()} aria-label={t('Ajouter ce genre')} className="btn btn-icon">
                <Plus size={17} strokeWidth={2.5} />
              </button>
            </div>
          )}
        </div>
        <div className="col-span-2 flex flex-col gap-2">
          <label className={labelClass}>{t('Résumé')}</label>
          <textarea
            value={description}
            onChange={e => setDescription(e.target.value)}
            className={`min-h-[120px] resize-y ${inputClass}`}
          />
        </div>
        <div className="col-span-2 flex flex-col gap-2">
          <label className={labelClass}>{t('Images')}</label>
          <ImageManager
            cover={cover}
            samples={samples}
            onSetCover={file => editImages(() => setCover(draftFromFile(file)))}
            onRemoveCover={() => editImages(() => setCover(null))}
            onReplaceSample={(index, file) =>
              editImages(() => setSamples(prev => prev.map((image, i) => (i === index ? draftFromFile(file) : image))))
            }
            onRemoveSample={index => editImages(() => setSamples(prev => prev.filter((_, i) => i !== index)))}
            onAddSamples={files => editImages(() => setSamples(prev => [...prev, ...files.map(draftFromFile)]))}
            onMoveSample={(from, to) =>
              editImages(() =>
                setSamples(prev => {
                  const next = [...prev];
                  const [moved] = next.splice(from, 1);
                  next.splice(to, 0, moved);
                  return next;
                })
              )
            }
            onMakeCover={index =>
              editImages(() => {
                const promoted = samples[index];
                // Échange : l'ancienne couverture prend la place de l'image promue.
                setSamples(prev => (cover ? prev.map((image, i) => (i === index ? cover : image)) : prev.filter((_, i) => i !== index)));
                setCover(promoted);
              })
            }
            onDemoteCover={() =>
              editImages(() => {
                if (!cover) return;
                setSamples(prev => [cover, ...prev]);
                setCover(null);
              })
            }
          />
        </div>
        {saveError && <p className="col-span-2 m-0 text-[13px] text-danger">{saveError}</p>}
        <div className="col-span-2 mt-2 flex justify-end gap-2">
          {!custom && (
            <button
              type="button"
              onClick={handleRefetch}
              disabled={isSaving || isRefetching}
              className="btn btn-ghost mr-auto"
              title={t('Remplace les informations et les images par celles de {store}', { store })}
            >
              <RefreshCw size={15} strokeWidth={2.25} className={isRefetching ? 'animate-spin' : ''} />
              {isRefetching ? t('Récupération…') : t('Récupérer depuis {store}', { store })}
            </button>
          )}
          <button type="button" onClick={handleSave} disabled={isSaving || isRefetching} className="btn btn-primary min-w-[140px]">
            {isSaving ? t('Enregistrement…') : t('Enregistrer')}
          </button>
          <button type="button" onClick={onCancel} className="btn">
            {t('Annuler')}
          </button>
        </div>
      </div>
    </div>
  );
}
