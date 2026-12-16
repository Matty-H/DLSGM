import { load } from 'cheerio';
import { dlsiteFetch } from './dlsite-net';
import { isGameId } from '../shared/game-source';
import type { DlsiteSearchResult } from '../shared/ipc-types';
import { tm } from './i18n';

/**
 * Recherche d'un jeu DLsite par son nom (dossiers en vrac, archives sans ID) :
 * la page de résultats publique, sans compte. Japonais d'abord ; sans
 * résultat, les titres anglais. Les titres en lettres latines ne donnent pas
 * toujours quelque chose : l'utilisateur corrige alors le terme.
 */

const MAX_RESULTS = 8;
const TIMEOUT_MS = 20_000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Vignette 240×240 citée dans l'élément de résultat (attribut d'un composant, pas une balise img). */
const THUMBNAIL = /\/\/img\.dlsite\.jp\/[^'"\s]+?_img_main_240x240\.jpg/;

export function parseSearchHtml(html: string, adult = true): DlsiteSearchResult[] {
  const $ = load(html);
  const results: DlsiteSearchResult[] = [];
  $('li[data-list_item_product_id]').each((_, element) => {
    const item = $(element);
    const gameId = item.attr('data-list_item_product_id') ?? '';
    const link = item.find('.work_name a').first();
    const name = (link.attr('title') || link.text()).trim();
    if (!isGameId(gameId) || !name || results.some(r => r.gameId === gameId)) return;
    const thumbnail = THUMBNAIL.exec($.html(element))?.[0];
    results.push({ gameId, name, circle: item.find('.maker_name a').first().text().trim(), cover: thumbnail ? `https:${thumbnail}` : null, adult });
  });
  return results.slice(0, MAX_RESULTS);
}

/** Résultats de plusieurs termes, à tour de rôle : le meilleur de chacun reste en tête. */
export function interleaveResults(lists: DlsiteSearchResult[][]): DlsiteSearchResult[] {
  const merged = new Map<string, DlsiteSearchResult>();
  for (let rank = 0; lists.some(list => rank < list.length); rank++) {
    for (const list of lists) {
      if (list[rank] && !merged.has(list[rank].gameId)) merged.set(list[rank].gameId, list[rank]);
    }
  }
  return [...merged.values()].slice(0, MAX_RESULTS);
}

/** « 魔王 の城 » → segment d'URL ; les `/` casseraient le chemin de la recherche. */
export function searchUrl(site: string, term: string, locale: string): string {
  // Espaces en `+` : écrites `%20` dans ce chemin, DLsite répond 403 (mesuré).
  const keyword = encodeURIComponent(term.replace(/[\\/]+/g, ' ').trim().slice(0, 100)).replace(/%20/g, '+');
  return `https://www.dlsite.com/${site}/fsr/=/keyword/${keyword}/work_type_category/game/?locale=${locale}`;
}

/** Image distante en `data:`, sans l'écrire ; null si elle ne vient pas. */
export async function remoteImage(url: string, get: typeof dlsiteFetch = dlsiteFetch): Promise<string | null> {
  try {
    const response = await get(url.startsWith('http') ? url : `https:${url}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const type = response.headers.get('content-type') ?? '';
    if (!response.ok || !type.startsWith('image/')) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    return bytes.length > MAX_IMAGE_BYTES ? null : `data:${type};base64,${bytes.toString('base64')}`;
  } catch (error) {
    console.warn('Vignette non téléchargée :', (error as Error).message);
    return null;
  }
}

export async function searchDlsiteGames(term: string, get: typeof dlsiteFetch = dlsiteFetch): Promise<DlsiteSearchResult[]> {
  if (!term.replace(/[\\/]+/g, ' ').trim()) return [];
  // Adultes d'abord (doujin puis pro), puis tout public.
  for (const locale of ['ja_JP', 'en_US']) {
    for (const site of ['maniax', 'pro', 'home']) {
      const response = await get(searchUrl(site, term, locale), {
        headers: { Cookie: 'adultchecked=1' },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      // 404 : DLsite répond ainsi à certaines recherches sans résultat.
      if (response.status === 404) continue;
      if (!response.ok) throw new Error(tm('DLsite ne répond pas (HTTP {status}).', { status: response.status }));
      const found = parseSearchHtml(await response.text(), site !== 'home');
      if (found.length > 0) return found;
    }
  }
  return [];
}
