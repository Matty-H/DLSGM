import { beforeEach, describe, expect, it, vi } from 'vitest';

const netFetch = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({ net: { fetch: netFetch } }));

import { buildSteamWork, fetchSteamWork, largerCoverCandidates, parseSteamDate, parseSteamLanguages, searchSteamGames, type SteamAppData } from '../../src/main/steam-fetcher';

// Réponses réduites, d'après celles de l'API du magasin pour l'application 3576350 (japonais et anglais).
const ja: SteamAppData = {
  name: 'やらない?中古屋の闇営業',
  type: 'game',
  required_age: 0,
  short_description: 'この中古電子機器ショップには&quot;秘密&quot;が眠っている。',
  header_image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3576350/367e/header.jpg?t=1790694689',
  developers: ['WorkNite Games', '78Games'],
  publishers: ['WorkNite Games', 'Alice Publication'],
  genres: [{ id: '4', description: 'カジュアル' }, { id: '3', description: 'RPG' }, { id: '28', description: 'シミュレーション' }],
  screenshots: [
    { path_full: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3576350/a/ss_a.1920x1080.jpg?t=1' },
    { path_full: 'http://exemple.invalid/pas-https.jpg' }
  ],
  release_date: { coming_soon: false, date: '2026年6月24日' },
  content_descriptors: { ids: [1, 3, 4, 5] }
};
const en: SteamAppData = {
  name: 'Sex, Secrets &amp; Used Tech',
  developers: ['WorkNite Games', '78Games'],
  supported_languages: 'Traditional Chinese, English, Japanese<strong>*</strong>, French, Klingon<br><strong>*</strong>languages with full audio support',
  genres: [{ id: '28', description: 'Simulation' }, { id: '3', description: 'RPG' }, { id: '4', description: 'Casual' }],
  release_date: { coming_soon: false, date: '24 Jun, 2026' }
};

describe('buildSteamWork', () => {
  it('fiche japonaise de référence, traductions anglaises appariées par identifiant de genre', () => {
    const { metadata, genreTranslations } = buildSteamWork('ST3576350', ja, en);
    expect(metadata).toMatchObject({
      work_name: 'やらない?中古屋の闇営業',
      work_name_en: 'Sex, Secrets & Used Tech',
      circle: 'WorkNite Games',
      circle_en: 'WorkNite Games',
      publisher: 'Alice Publication',
      maker_id: null,
      platform: 'steam',
      // `required_age` vaut 0 : c'est le descripteur « adultes uniquement » qui décide du floutage.
      age_category: 'R18',
      category: 'RPG',
      genre: ['カジュアル', 'RPG', 'シミュレーション'],
      description: 'この中古電子機器ショップには"秘密"が眠っている。',
      release_date: '2026-06-24T00:00:00',
      language: ['Chinois (traditionnel)', 'Anglais', 'Japonais', 'Français'],
      work_image: ja.header_image,
      sample_images: [ja.screenshots![0].path_full]
    });
    expect(genreTranslations).toEqual({ 'カジュアル': 'Casual', 'RPG': 'RPG', 'シミュレーション': 'Simulation' });
  });

  it('sans réponse anglaise ni champs facultatifs : valeurs nulles, jamais une exception', () => {
    const { metadata, genreTranslations } = buildSteamWork('ST000440', { name: 'Jeu' }, null);
    expect(metadata).toMatchObject({
      work_name: 'Jeu', work_name_en: null, circle: null, genre: null, sample_images: null, work_image: null,
      release_date: null, language: null, age_category: 'ALL_AGES', category: 'ETC'
    });
    expect(genreTranslations).toEqual({});
    expect(buildSteamWork('ST000440', {}, null).metadata.work_name).toBe('ST000440');
  });

  it('jaquette plus grande quand elle est fournie, classement par âge', () => {
    expect(buildSteamWork('ST000440', ja, null, 'https://x.steamstatic.com/capsule_616x353.jpg').metadata.work_image).toBe('https://x.steamstatic.com/capsule_616x353.jpg');
    expect(buildSteamWork('ST000440', { content_descriptors: { ids: [2, 5] } }, null).metadata.age_category).toBe('R15');
    // `required_age` à 18 ou plus suffit pour R18, même sans descripteur adulte ; à 0 il ne prouve rien.
    expect(buildSteamWork('ST000440', { required_age: '18', content_descriptors: { ids: [2] } }, null).metadata.age_category).toBe('R18');
    expect(buildSteamWork('ST000440', { required_age: 18 }, null).metadata.age_category).toBe('R18');
    expect(buildSteamWork('ST000440', { required_age: 17 }, null).metadata.age_category).toBe('R15');
    expect(buildSteamWork('ST000440', { required_age: 0, content_descriptors: { ids: [3] } }, null).metadata.age_category).toBe('R18');
    expect(buildSteamWork('ST000440', { required_age: 0, content_descriptors: { ids: [2] } }, null).metadata.age_category).toBe('ALL_AGES');
    expect(buildSteamWork('ST000440', { release_date: { coming_soon: true, date: '2027年1月1日' } }, null).metadata.release_date).toBeNull();
  });
});

describe('parseSteamDate / parseSteamLanguages', () => {
  it('formats de date du magasin', () => {
    expect(parseSteamDate('24 Jun, 2026')).toBe('2026-06-24T00:00:00');
    expect(parseSteamDate('Jun 4, 2026')).toBe('2026-06-04T00:00:00');
    expect(parseSteamDate('2026年6月24日')).toBe('2026-06-24T00:00:00');
    expect(parseSteamDate('Coming soon')).toBeNull();
    expect(parseSteamDate(undefined)).toBeNull();
  });

  it("grande jaquette : seulement à côté d'un header.jpg, jamais d'un en-tête localisé", () => {
    expect(largerCoverCandidates([
      'https://shared.akamai.steamstatic.com/apps/1/aaa/header_japanese.jpg?t=1',
      undefined,
      'https://shared.akamai.steamstatic.com/apps/1/bbb/header.jpg?t=2',
      'http://shared.akamai.steamstatic.com/apps/1/ccc/header.jpg'
    ])).toEqual(['https://shared.akamai.steamstatic.com/apps/1/bbb/capsule_616x353.jpg?t=2']);
  });

  it('langues inconnues ignorées, doublons retirés', () => {
    expect(parseSteamLanguages('Spanish - Spain, Spanish - Latin America, English')).toEqual(['Espagnol', 'Anglais']);
    expect(parseSteamLanguages('Klingon')).toBeNull();
  });
});

describe('fetchSteamWork (net.fetch simulé)', () => {
  const HEADER = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/440/abc/header.jpg?t=1';
  const CAPSULE = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/440/abc/capsule_616x353.jpg?t=1';
  const JA_HEADER = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/440/abc/header_japanese.jpg?t=1';
  const details = (data: SteamAppData | null) => new Response(JSON.stringify({ '440': data ? { success: true, data } : { success: false } }));

  /** Réponses par requête : `japanese` / `english` (appdetails) et `HEAD <url>` (jaquette) ; les appels sont notés. */
  function serve(routes: { japanese?: () => Response; english?: () => Response; head?: (url: string) => Response }): string[] {
    const calls: string[] = [];
    netFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'HEAD') {
        calls.push(`HEAD ${url}`);
        return (routes.head ?? (() => new Response(null, { status: 404 })))(url);
      }
      const language = new URL(url).searchParams.get('l') as 'japanese' | 'english';
      expect(url.startsWith('https://store.steampowered.com/api/appdetails?appids=440&')).toBe(true);
      calls.push(language);
      const route = routes[language];
      if (!route) throw new Error('net::ERR_INTERNET_DISCONNECTED');
      return route();
    });
    return calls;
  }

  beforeEach(() => {
    netFetch.mockReset();
  });

  it('réponse `success: false` (application retirée ou indisponible ici) : le fetch échoue', async () => {
    serve({ japanese: () => details(null), english: () => details({ name: 'Game' }) });
    await expect(fetchSteamWork('ST000440')).rejects.toThrow(/Aucune fiche Steam pour l'application 440/);
  });

  it('ID qui n’est pas un ID Steam : refusé sans aucune requête', async () => {
    await expect(fetchSteamWork('RJ01234567')).rejects.toThrow();
    expect(netFetch).not.toHaveBeenCalled();
  });

  it("l'échec de la requête anglaise ne fait pas échouer le fetch : fiche japonaise sans traductions", async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      // Requête anglaise : erreur réseau, puis réponse HTTP 500, puis `success: false`.
      for (const english of [undefined, () => new Response('', { status: 500 }), () => details(null)]) {
        const calls = serve({ japanese: () => details({ name: 'ゲーム', header_image: JA_HEADER, genres: [{ id: '3', description: 'RPG' }] }), english });
        const { metadata, genreTranslations } = await fetchSteamWork('ST000440');
        expect(calls).toEqual(['japanese', 'english']);
        expect(metadata).toMatchObject({ work_name: 'ゲーム', work_name_en: null, circle_en: null, language: null, category: 'RPG', work_image: JA_HEADER });
        expect(genreTranslations).toEqual({});
      }
    } finally {
      warned.mockRestore();
    }
  });

  it('sans traductions demandées : une seule requête, la japonaise', async () => {
    const calls = serve({ japanese: () => details({ name: 'ゲーム' }) });
    await fetchSteamWork('ST000440', { translations: false });
    expect(calls).toEqual(['japanese']);
  });

  it("grande jaquette : celle à côté du header.jpg anglais quand elle existe (l'en-tête japonais localisé n'en a pas)", async () => {
    const calls = serve({
      japanese: () => details({ name: 'ゲーム', header_image: JA_HEADER }),
      english: () => details({ name: 'Game', header_image: HEADER }),
      head: () => new Response(null, { status: 200 })
    });
    expect((await fetchSteamWork('ST000440')).metadata.work_image).toBe(CAPSULE);
    expect(calls).toEqual(['japanese', 'english', `HEAD ${CAPSULE}`]);
  });

  it("grande jaquette absente (404) ou injoignable : repli sur l'en-tête, le fetch réussit", async () => {
    for (const head of [() => new Response(null, { status: 404 }), () => { throw new Error('net::ERR_TIMED_OUT'); }]) {
      serve({ japanese: () => details({ name: 'ゲーム', header_image: HEADER }), english: () => details({ name: 'Game', header_image: HEADER }), head });
      const { metadata } = await fetchSteamWork('ST000440');
      expect(metadata.work_image).toBe(HEADER);
      expect(metadata.work_name_en).toBe('Game');
    }
  });
});

describe('searchSteamGames', () => {
  const json = (body: unknown) => new Response(JSON.stringify(body));
  beforeEach(() => netFetch.mockReset());

  it('rend les applications trouvées sous leur ID DLSGM', async () => {
    netFetch.mockResolvedValue(json({ items: [{ type: 'app', id: 4327690, name: 'Jeu' }, { type: 'sub', id: 12, name: 'Lot' }, { type: 'app', id: 480, name: 'Spacewar' }] }));
    expect(await searchSteamGames(' Mon jeu & co ')).toEqual([{ gameId: 'ST4327690', name: 'Jeu' }]);
    expect(netFetch.mock.calls[0][0]).toContain('term=Mon%20jeu%20%26%20co&l=english');
  });

  it('garde la vignette du magasin', async () => {
    netFetch.mockResolvedValue(json({ items: [{ type: 'app', id: 4327690, name: 'Jeu', tiny_image: 'https://shared.akamai.steamstatic.com/a.jpg' }] }));
    expect((await searchSteamGames('jeu'))[0].cover).toBe('https://shared.akamai.steamstatic.com/a.jpg');
  });

  it("une adresse de page Steam désigne directement son jeu", async () => {
    netFetch.mockResolvedValue(json({ '440': { success: true, data: { name: 'Team Fortress 2' } } }));
    expect(await searchSteamGames('https://store.steampowered.com/app/440/Team_Fortress_2/')).toEqual([{ gameId: 'ST000440', name: 'Team Fortress 2' }]);
  });

  it('cherche un titre japonais en japonais, et ne demande rien pour une saisie vide', async () => {
    netFetch.mockResolvedValue(json({ items: [] }));
    expect(await searchSteamGames('  ')).toEqual([]);
    expect(netFetch).not.toHaveBeenCalled();
    await searchSteamGames('幽霊調教');
    expect(netFetch.mock.calls[0][0]).toContain('l=japanese');
  });
});
