import type { FetchedWork } from './dlsite-fetcher';
import { searchNameFromArchive } from './release-names';
import type { GameMetadata } from '../shared/ipc-types';

/**
 * Fiche d'un jeu « Custom » (ni DLsite ni Steam) : rien à récupérer, seulement
 * un titre de départ tiré de l'ancien nom du dossier ou de l'archive. Une fiche
 * déjà en place est rendue telle quelle : aucun « fetch » ne peut effacer ce que
 * l'utilisateur a saisi.
 */
export function customWork(gameId: string, existing: GameMetadata | undefined, source: string | undefined): FetchedWork {
  if (existing?.work_name && !existing.fetchFailed) return { metadata: existing, genreTranslations: {} };
  const metadata: GameMetadata = {
    work_name: (source && (searchNameFromArchive(source) || source)) || gameId,
    title_name_masked: null,
    // Inconnu : flouté par défaut, à changer dans la fiche.
    age_category: 'R18',
    circle: null,
    brand: null,
    publisher: null,
    label: null,
    work_image: null,
    description: null,
    genre: null,
    sample_images: null,
    category: null,
    announce_date: null,
    release_date: null,
    regist_date: null,
    modified_date: null,
    file_format: null,
    file_size: null,
    language: null,
    platform: 'custom',
    series: null,
    page_count: null,
    author: null,
    writer: null,
    scenario: null,
    illustration: null,
    voice_actor: null,
    music: null,
    event: null,
    // Hors de la mise à jour groupée.
    manuallyEdited: true
  };
  return { metadata, genreTranslations: {} };
}
