import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '' }, net: {}, session: {} }));

import { parseSearchHtml, searchDlsiteGames, searchUrl } from '../../src/main/dlsite-search';

// Forme relevée sur la page de résultats réelle (juillet-décembre 2026).
const item = (id: string, name: string, circle: string) => `
  <li data-component="search-result-item" data-list_item_product_id="${id}" class="search_result_img_box_inner">
    <dl class="work_img_main"><dd class="work_name"><div class="multiline_truncate">
      <a href="https://www.dlsite.com/maniax/work/=/product_id/${id}.html" title="${name}">${name}</a></div></dd>
    <dd class="maker_name"><a href="#">${circle}</a></dd></dl></li>`;
const page = (body: string) => `<ul id="search_result_img_box">${body}</ul>`;

describe('recherche DLsite par nom', () => {
  it('lit ID, titre et cercle, sans doublon', () => {
    const html = page(item('RJ01234567', '魔王の城', 'あんみつや') + item('RJ01234567', '魔王の城', 'あんみつや') + item('RG12345', 'x', 'y'));
    expect(parseSearchHtml(html)).toEqual([{ gameId: 'RJ01234567', name: '魔王の城', circle: 'あんみつや', cover: null, adult: true }]);
  });

  it('relève la vignette citée par le composant de l’élément', () => {
    const thumb = `<thumb-with-ng-filter-block :thumb-candidates="['//img.dlsite.jp/resize/a_img_main_240x240.webp','//img.dlsite.jp/resize/a_img_main_240x240.jpg']"></thumb-with-ng-filter-block>`;
    const html = page(item('RJ01234567', 'n', 'c').replace('<dl class="work_img_main">', `<dl class="work_img_main">${thumb}`));
    expect(parseSearchHtml(html, false)[0]).toMatchObject({ cover: 'https://img.dlsite.jp/resize/a_img_main_240x240.jpg', adult: false });
  });

  it('encode le terme sans casser le chemin', () => {
    expect(searchUrl('maniax', 'a/b 魔', 'ja_JP')).toContain('/keyword/a+b+%E9%AD%94/');
    // Un « + » du titre reste un « + », pas une espace.
    expect(searchUrl('maniax', 'A+B', 'ja_JP')).toContain('/keyword/A%2BB/');
  });

  it('passe au site suivant sans résultat, et ne cherche rien sans terme', async () => {
    const urls: string[] = [];
    const get = (async (url: string) => {
      urls.push(url);
      return { ok: true, status: 200, text: async () => page(url.includes('/pro/') ? item('VJ01000000', 't', 'c') : '') };
    }) as unknown as Parameters<typeof searchDlsiteGames>[1];
    expect((await searchDlsiteGames('jeu', get))[0].gameId).toBe('VJ01000000');
    expect(urls).toHaveLength(2);
    expect(await searchDlsiteGames(' / ', get)).toEqual([]);
    expect(urls).toHaveLength(2);
  });
});
