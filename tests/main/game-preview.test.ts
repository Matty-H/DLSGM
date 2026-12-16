import { describe, expect, it, vi } from 'vitest';
import { gamePreview, type GamePreviewDeps } from '../../src/main/game-preview';

const deps = (over: Partial<GamePreviewDeps> = {}): GamePreviewDeps => ({
  cached: async () => undefined,
  cachedCover: () => null,
  fetch: async () => ({ work_name: '魔王の城', work_name_en: 'Demon Castle', work_image: '//img.dlsite.jp/a.jpg', age_category: 'R18' }),
  image: async url => `data:${url}`,
  ...over
});

describe('aperçu d’un jeu', () => {
  it('prend la fiche de la bibliothèque sans rien demander au magasin', async () => {
    const fetch = vi.fn();
    const preview = await gamePreview(deps({ cached: async () => ({ work_name: '城', work_image: '//x.jpg' }), cachedCover: () => 'atom://img/X/work_image.jpg', fetch }));
    expect(preview).toMatchObject({ name: '城', cover: 'atom://img/X/work_image.jpg', adult: false });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('interroge le magasin pour un jeu absent ou dont la fiche a échoué', async () => {
    const preview = await gamePreview(deps({ cached: async () => ({ fetchFailed: true }) }));
    expect(preview).toEqual({ name: '魔王の城', nameEn: 'Demon Castle', circle: null, cover: 'data://img.dlsite.jp/a.jpg', adult: true });
  });

  it('laisse remonter l’erreur : un VPN en panne n’est pas un jeu introuvable', async () => {
    await expect(gamePreview(deps({ fetch: async () => Promise.reject(new Error('407')) }))).rejects.toThrow('407');
  });
});
