import * as cheerio from 'cheerio';
import type { GameMetadata, SteamSearchResult } from '../shared/ipc-types';
import { steamAppId, steamGameId } from '../shared/game-source';
import type { FetchedWork } from './dlsite-fetcher';
import { tm } from './i18n';
import { appFetch } from './dlsite-net';

/**
 * Fiche d'un jeu présent sur Steam mais acheté ailleurs (ID `ST<numéro>`),
 * lue sur l'API publique du magasin (`appdetails`, sans compte ni clé —
 * vérifié sur des jeux « adultes uniquement »). Même modèle que DLsite : la
 * réponse japonaise fait foi, l'anglaise n'apporte que des traductions
 * (titre, développeur, genres appariés par identifiant Steam) et son échec
 * n'empêche pas le fetch.
 *
 * Par `appFetch` (pile réseau de Chromium), comme DLsite : même VPN.
 */

const REQUEST_TIMEOUT_MS = 30000;
const MAX_SAMPLE_IMAGES = 20;

/** Ce qu'on lit de `data` dans la réponse `appdetails` (tout y est facultatif). */
export interface SteamAppData {
  name?: string;
  type?: string;
  required_age?: number | string;
  short_description?: string;
  supported_languages?: string;
  header_image?: string;
  developers?: string[];
  publishers?: string[];
  genres?: { id?: string | number; description?: string }[];
  screenshots?: { path_full?: string }[];
  release_date?: { coming_soon?: boolean; date?: string };
  content_descriptors?: { ids?: number[] };
}

// Descripteurs de contenu Steam : 1 = nudité ou contenu sexuel, 3 = contenu
// sexuel réservé aux adultes, 4 = nudité ou contenu sexuel fréquents,
// 5 = contenu mature. `required_age` vaut 0 même pour des jeux adultes
// (observé) : à 0 il ne prouve rien, et ne suffit donc pas pour le floutage ;
// à 18 ou plus, en revanche, c'est bien un jeu réservé aux adultes.
function ageCategory(data: SteamAppData): GameMetadata['age_category'] {
  const ids = new Set(data.content_descriptors?.ids ?? []);
  if (ids.has(3) || ids.has(4) || Number(data.required_age) >= 18) return 'R18';
  if (ids.has(1) || ids.has(5) || Number(data.required_age) >= 15) return 'R15';
  return 'ALL_AGES';
}

// Genre Steam (identifiant) → catégorie DLsite la plus proche, par priorité :
// les filtres par type et le bilan de santé (jeu sans exécutable) en dépendent.
const CATEGORY_BY_GENRE: [string, string][] = [['3', 'RPG'], ['25', 'ADV'], ['28', 'SLN'], ['1', 'ACN']];

function category(data: SteamAppData): string {
  const ids = new Set((data.genres ?? []).map(g => String(g.id)));
  return CATEGORY_BY_GENRE.find(([id]) => ids.has(id))?.[1] ?? 'ETC';
}

// Langues de la réponse anglaise → libellés stockés (français, traduits à l'affichage comme ceux de DLsite).
const LANGUAGES: Record<string, string> = {
  'English': 'Anglais',
  'Japanese': 'Japonais',
  'Simplified Chinese': 'Chinois (simplifié)',
  'Traditional Chinese': 'Chinois (traditionnel)',
  'Korean': 'Coréen',
  'French': 'Français',
  'German': 'Allemand',
  'Spanish - Spain': 'Espagnol',
  'Spanish - Latin America': 'Espagnol',
  'Italian': 'Italien',
  'Portuguese - Portugal': 'Portugais',
  'Portuguese - Brazil': 'Portugais',
  'Russian': 'Russe',
  'Ukrainian': 'Ukrainien',
  'Polish': 'Polonais',
  'Dutch': 'Néerlandais',
  'Swedish': 'Suédois',
  'Danish': 'Danois',
  'Finnish': 'Finnois',
  'Czech': 'Tchèque',
  'Hungarian': 'Hongrois',
  'Romanian': 'Roumain',
  'Bulgarian': 'Bulgare',
  'Greek': 'Grec',
  'Thai': 'Thaï',
  'Vietnamese': 'Vietnamien',
  'Indonesian': 'Indonésien'
};

function plainText(html: string): string {
  return cheerio.load(`<div>${html}</div>`)('div').text().normalize('NFKC').trim();
}

/** `supported_languages` anglais (« English<strong>*</strong>, Japanese<br>… ») → libellés connus, sans doublon. */
export function parseSteamLanguages(raw: string | undefined): string[] | null {
  if (!raw) return null;
  // Ce qui suit un <br> est la légende de l'astérisque, pas une langue.
  const list = raw.split(/<br\s*\/?>/i)[0].replace(/<[^>]*>/g, '').replace(/\*/g, '');
  const languages = [...new Set(list.split(',').map(name => LANGUAGES[name.trim()]).filter(Boolean))];
  return languages.length > 0 ? languages : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** « 24 Jun, 2026 », « Jun 24, 2026 » ou « 2026年6月24日 » → date ISO ; null sinon (« Coming soon », « Q3 2027 »). */
export function parseSteamDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const iso = (y: string, month: number, d: string) => `${y}-${String(month).padStart(2, '0')}-${d.padStart(2, '0')}T00:00:00`;
  let m = /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(raw.trim());
  if (m) return iso(m[1], Number(m[2]), m[3]);
  m = /^(\d{1,2}) ([A-Za-z]{3})[a-z]*,? (\d{4})$/.exec(raw.trim());
  if (m && MONTHS.includes(m[2].toLowerCase())) return iso(m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, m[1]);
  m = /^([A-Za-z]{3})[a-z]* (\d{1,2}),? (\d{4})$/.exec(raw.trim());
  if (m && MONTHS.includes(m[1].toLowerCase())) return iso(m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2]);
  return null;
}

const isHttps = (url: unknown): url is string => typeof url === 'string' && url.startsWith('https://');

/** Fiche à partir des réponses japonaise (référence) et anglaise (traductions, facultative). */
export function buildSteamWork(gameId: string, ja: SteamAppData, en: SteamAppData | null, coverUrl?: string | null): FetchedWork {
  const genres = (ja.genres ?? []).filter(g => g.description);
  const enById = new Map((en?.genres ?? []).filter(g => g.description).map(g => [String(g.id), g.description!]));
  const genreTranslations: Record<string, string> = {};
  for (const genre of genres) {
    const english = enById.get(String(genre.id));
    if (english) genreTranslations[genre.description!] = english;
  }

  const developer = ja.developers?.[0] ?? null;
  const publisher = ja.publishers?.find(name => name !== developer) ?? null;
  const releaseDate = ja.release_date?.coming_soon ? null : parseSteamDate(en?.release_date?.date) ?? parseSteamDate(ja.release_date?.date);
  const samples = (ja.screenshots ?? []).map(s => s.path_full).filter(isHttps).slice(0, MAX_SAMPLE_IMAGES);
  const cover = coverUrl ?? ja.header_image;

  return {
    metadata: {
      work_name: ja.name ? plainText(ja.name) : gameId,
      title_name_masked: null,
      age_category: ageCategory(ja),
      circle: developer,
      brand: null,
      publisher,
      label: null,
      work_image: isHttps(cover) ? cover : null,
      description: ja.short_description ? plainText(ja.short_description) || null : null,
      genre: genres.length > 0 ? genres.map(g => g.description!) : null,
      sample_images: samples.length > 0 ? samples : null,
      category: category(ja),
      announce_date: null,
      release_date: releaseDate,
      regist_date: releaseDate,
      modified_date: null,
      file_format: null,
      file_size: null,
      language: parseSteamLanguages(en?.supported_languages),
      options: null,
      platform: 'steam',
      series: null,
      page_count: null,
      author: null,
      writer: null,
      scenario: null,
      illustration: null,
      voice_actor: null,
      music: null,
      event: null,
      maker_id: null,
      work_name_en: en?.name ? plainText(en.name) : null,
      circle_en: en?.developers?.[0] ?? null
    },
    genreTranslations
  };
}

async function steamFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await appFetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (error) {
    throw new Error(tm('Connexion à Steam impossible ({error}).', { error: (error as Error).message || String(error) }));
  }
}

async function fetchAppData(appId: number, language: string): Promise<SteamAppData> {
  const response = await steamFetch(`https://store.steampowered.com/api/appdetails?appids=${appId}&l=${language}`);
  if (!response.ok) {
    throw new Error(tm('Échec de la requête Steam (HTTP {status}) pour {id}', { status: response.status, id: appId }));
  }
  const body = await response.json() as Record<string, { success?: boolean; data?: SteamAppData } | undefined> | null;
  const entry = body?.[String(appId)];
  if (!entry?.success || !entry.data) {
    throw new Error(tm("Aucune fiche Steam pour l'application {id} (retirée du magasin, ou indisponible dans cette région).", { id: appId }));
  }
  return entry.data;
}

/**
 * Jaquette plus grande que `header_image` (460×215) : `capsule_616x353.jpg`
 * au même endroit que `header.jpg`, quand elle existe (les URL portent un
 * hash, elles ne se devinent pas à partir du seul numéro). Un en-tête
 * localisé (`header_japanese.jpg`, fréquent dans la réponse japonaise) n'a
 * pas de grande version à côté de lui (observé) : on essaie alors celui de
 * la réponse anglaise.
 */
export function largerCoverCandidates(headers: (string | undefined)[]): string[] {
  return headers
    .filter(isHttps)
    .filter(header => /\/header\.jpg(\?|$)/.test(header))
    .map(header => header.replace(/\/header\.jpg(\?|$)/, '/capsule_616x353.jpg$1'));
}

async function largerCover(headers: (string | undefined)[]): Promise<string | null> {
  for (const candidate of largerCoverCandidates(headers)) {
    try {
      if ((await steamFetch(candidate, { method: 'HEAD' })).ok) return candidate;
    } catch {
      // Jaquette facultative : on garde l'en-tête.
    }
  }
  return null;
}

const MAX_SEARCH_RESULTS = 10;

/**
 * Jeux du magasin correspondant à un nom (API publique `storesearch`, sans
 * compte, jeux adultes compris — vérifié). Une adresse de page Steam désigne
 * directement son jeu. Les bandes-son et artbooks y sont aussi des « app » :
 * c'est l'utilisateur qui choisit.
 */
export async function searchSteamGames(term: string): Promise<SteamSearchResult[]> {
  const query = term.trim().slice(0, 200);
  if (!query) return [];

  const url = /store\.steampowered\.com\/app\/(\d{1,9})/i.exec(query);
  if (url) {
    const gameId = steamGameId(Number(url[1]));
    if (!gameId) return [];
    const data = await fetchAppData(Number(url[1]), 'english');
    return [{ gameId, name: data.name ? plainText(data.name) : gameId, ...(data.header_image && { cover: data.header_image }) }];
  }

  // Titre japonais : cherché et affiché en japonais, sinon en anglais.
  const language = /[぀-ヿ㐀-鿿]/.test(query) ? 'l=japanese&cc=JP' : 'l=english&cc=US';
  const response = await steamFetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(query)}&${language}`);
  if (!response.ok) throw new Error(tm('Échec de la recherche Steam (HTTP {status}).', { status: response.status }));
  const body = await response.json() as { items?: { type?: string; id?: number; name?: string; tiny_image?: string }[] } | null;
  const results: SteamSearchResult[] = [];
  for (const item of body?.items ?? []) {
    const gameId = item.type === 'app' ? steamGameId(Number(item.id)) : null;
    if (gameId && item.name) results.push({ gameId, name: item.name, ...(item.tiny_image && { cover: item.tiny_image }) });
  }
  return results.slice(0, MAX_SEARCH_RESULTS);
}

export async function fetchSteamWork(gameId: string, { translations = true }: { translations?: boolean } = {}): Promise<FetchedWork> {
  const appId = steamAppId(gameId);
  if (appId === null) throw new Error(tm('ID de jeu invalide.'));
  const ja = await fetchAppData(appId, 'japanese');

  let en: SteamAppData | null = null;
  if (translations) {
    try {
      en = await fetchAppData(appId, 'english');
    } catch (error) {
      console.warn(`Traductions anglaises indisponibles pour ${gameId}:`, (error as Error).message);
    }
  }
  return buildSteamWork(gameId, ja, en, await largerCover([ja.header_image, en?.header_image]));
}
