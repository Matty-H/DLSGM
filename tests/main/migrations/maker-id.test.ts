import fs from 'fs';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let userData: string;
vi.mock('electron', () => ({ app: { getPath: () => userData } }));

import { adoptMakerData, replayMakerAdoptions, type MakerIdDeps } from '../../../src/main/migrations/maker-id';
import Store from '../../../src/main/store';
import { listTree, makeTempDir, removeTempDir, writeTree } from '../../helpers';

let deps: MakerIdDeps;
let cache: Store;
const at = (rel: string) => path.join(userData, rel);

beforeEach(() => {
  userData = makeTempDir();
  cache = new Store('cache.db', {});
  deps = {
    cache,
    macros: new Store('macros.db', {}),
    pending: new Store('maker-adoptions.db', {}),
    imgCacheDir: at('img_cache'),
    saveBackupsDir: at('save_backups'),
    workspaceDir: at('Work')
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  removeTempDir(userData);
});

// Ce qu'a laissé une 1.9.0 : un jeu enregistré sous l'ID de son cercle.
const oldEntry = {
  work_name: 'RG12345', fetchFailed: true, error: 'introuvable', completed: true, rating: 4, customTags: ['a'],
  collections: ['c1'], totalPlayTime: 100, playSessions: [{ start: '2026-01-01T00:00:00Z', duration: 100 }], executablePath: 'Game.exe'
};

async function oldData() {
  await cache.set('RG12345', oldEntry);
  await deps.macros.insert('RG12345', { macros: [], activeId: null });
  writeTree(userData, {
    'img_cache/RG12345/work_image.jpg': 'img',
    'save_backups/RG12345/20260101-000000-000/manifest.json': '{}',
    'Work/RG12345/captures/a.png': 'old'
  });
}

describe('reprise des données d’un ID de créateur', () => {
  it('ne passe pas à l’ID réel le drapeau « VPN seulement » de l’ID de créateur', async () => {
    await cache.set('RG12345', { ...oldEntry, vpnOnly: true });
    await adoptMakerData('RG12345', 'RJ123456', deps);
    expect(await cache.get('RJ123456')).not.toHaveProperty('vpnOnly', true);
  });

  it('ne passe pas non plus le drapeau « absente de DLsite »', async () => {
    await cache.set('RG12345', { ...oldEntry, absentFromDlsite: true });
    await adoptMakerData('RG12345', 'RJ123456', deps);
    expect(await cache.get('RJ123456')).not.toHaveProperty('absentFromDlsite', true);
  });

  it('déplace fiche, images, copies de saves, dossier de travail et macros', async () => {
    await oldData();
    await adoptMakerData('RG12345', 'RJ123456', deps);

    expect(await cache.get('RG12345')).toBeUndefined();
    expect(await cache.get('RJ123456')).toMatchObject({ completed: true, rating: 4, totalPlayTime: 100, needsFetch: true, work_name: 'RJ123456' });
    expect(await deps.macros.get('RJ123456')).toBeDefined();
    expect(listTree(at('img_cache'))).toEqual(['RJ123456/work_image.jpg']);
    expect(listTree(at('save_backups'))).toEqual(['RJ123456/20260101-000000-000/manifest.json']);
    expect(listTree(at('Work'))).toEqual(['RJ123456/captures/a.png']);
    expect(await deps.pending.getAll()).toEqual({});
  });

  it('n’écrase rien de ce que le nouvel ID a déjà, et se rejoue sans doubler', async () => {
    await oldData();
    await cache.set('RJ123456', { work_name: 'Vrai titre', rating: 5, collections: ['c2'], totalPlayTime: 10 });
    writeTree(userData, { 'img_cache/RJ123456/work_image.jpg': 'neuve', 'Work/RJ123456/captures/a.png': 'neuf', 'Work/RJ123456/captures/b.png': 'neuf' });
    await adoptMakerData('RG12345', 'RJ123456', deps);
    await cache.set('RG12345', oldEntry);
    await adoptMakerData('RG12345', 'RJ123456', deps);

    expect(await cache.get('RJ123456')).toMatchObject({ work_name: 'Vrai titre', rating: 5, completed: true, collections: ['c2', 'c1'], totalPlayTime: 110 });
    expect(fs.readFileSync(at('img_cache/RJ123456/work_image.jpg'), 'utf8')).toBe('neuve');
    expect(fs.readFileSync(at('Work/RJ123456/captures/a.png'), 'utf8')).toBe('neuf');
    // En conflit : l'ancienne reste où elle était.
    expect(fs.readFileSync(at('Work/RG12345/captures/a.png'), 'utf8')).toBe('old');
  });

  it('garde la source après un échec, et termine au démarrage suivant', async () => {
    await oldData();
    const rename = fs.promises.rename.bind(fs.promises);
    const spy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
      if (String(from).includes('Work')) throw new Error('EPERM');
      return rename(from, to);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await adoptMakerData('RG12345', 'RJ123456', deps);
    expect(listTree(at('Work'))).toEqual(['RG12345/captures/a.png']);
    expect(await deps.pending.getAll()).toEqual({ RG12345: 'RJ123456' });

    spy.mockRestore();
    await replayMakerAdoptions(deps);
    expect(listTree(at('Work'))).toEqual(['RJ123456/captures/a.png']);
    expect(await deps.pending.getAll()).toEqual({});
  });

  it('ignore un dossier qui n’était pas un ID de créateur', async () => {
    await cache.set('RJ000001', { work_name: 'x' });
    await adoptMakerData('RJ000001', 'RJ123456', deps);
    expect(await cache.get('RJ123456')).toBeUndefined();
  });
});
