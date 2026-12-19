import fs from 'fs';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '' }, net: {}, session: {} }));

import { compareGameFolders, contentRoot } from '../../src/main/game-compare';
import { findUnidentifiedFolders } from '../../src/main/folder-rename';
import { checkExternalFolder, importLooseFolder, importLooseItem, listLooseItems, looseItem, looseItemPaths, replaceGame, resolveLooseFolder, sortableCount, type ReplaceDeps } from '../../src/main/loose-folder';
import { makeTempDir, removeTempDir, writeTree } from '../helpers';

let root: string;
const exists = (rel: string) => fs.existsSync(path.join(root, rel));
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

beforeEach(() => (root = makeTempDir()));
afterEach(() => removeTempDir(root));

describe('dossier en vrac', () => {
  it('est proposé à l’identification, même sans exécutable (archives, jeux rangés plus bas)', () => {
    writeTree(root, {
      'Archives/a.rar': '',
      'Vrac/Jeu A/sous/Game.exe': '',
      'Vrac/Jeu B/Game.exe': '',
      'Profond/Jeu A/Game.exe': '',
      'Documents/notes.txt': ''
    });
    expect(findUnidentifiedFolders(root).map(f => f.folder)).toEqual(['Archives', 'Profond', 'Vrac']);
  });

  it('liste dossiers et archives mélangés, une entrée par archive en parties', () => {
    writeTree(root, {
      'Vrac/[RJ01234567] Titre v1.2/Game.exe': '',
      'Vrac/Mon jeu/Game.exe': '',
      'Vrac/RJ07654321.zip': '',
      'Vrac/gros.part1.exe': '',
      'Vrac/gros.part2.rar': '',
      'Vrac/outil.exe': '',
      'Vrac/.dlsgm-import/x': '',
      'Vrac/notes.txt': ''
    });
    const items = listLooseItems(path.join(root, 'Vrac'));
    expect(items.map(i => [i.name, i.kind, i.gameId])).toEqual([
      ['[RJ01234567] Titre v1.2', 'folder', 'RJ01234567'],
      ['gros.part1.exe', 'archive', null],
      ['Mon jeu', 'folder', null],
      ['RJ07654321.zip', 'archive', 'RJ07654321']
    ]);
    const parts = looseItemPaths(looseItem(path.join(root, 'Vrac'), 'gros.part1.exe'));
    expect(parts.map(p => path.basename(p)).sort()).toEqual(['gros.part1.exe', 'gros.part2.rar']);
  });

  it('ne liste plus un élément ignoré, même par les autres parties de son archive', () => {
    writeTree(root, { 'a.part1.rar': '', 'a.part2.rar': '', 'Jeu/Game.exe': '', 'b.zip': '' });
    const ignored = [path.join(root, 'a.part1.rar'), path.join(root, 'Jeu')];
    expect(listLooseItems(root, ignored).map(i => i.name)).toEqual(['b.zip']);
  });

  it('entre dans un dossier de jeux rangé dans un autre, jamais dans un jeu', () => {
    writeTree(root, {
      'lib/Vrac/autres jeux/RJ01234567/index.html': '',
      'lib/Vrac/autres jeux/Jeu/Game.exe': '',
      'lib/Vrac/Jeu seul/Game.exe': '',
      'lib/Vrac/Jeu seul/data/a.zip': '',
      'lib/RJ07654321/sous/a.zip': ''
    });
    const lib = path.join(root, 'lib');
    const nested = path.join(lib, 'Vrac', 'autres jeux');
    const items = listLooseItems(path.join(lib, 'Vrac'));
    expect(items.map(i => [i.name, i.sortPath])).toEqual([
      ['autres jeux', nested],
      ['Jeu seul', undefined]
    ]);
    expect(resolveLooseFolder([lib], nested)).toEqual({ dir: nested, root: lib });
    for (const bad of ['Vrac/Jeu seul/data', 'RJ07654321/sous', 'Vrac/autres jeux/RJ01234567']) {
      expect(() => resolveLooseFolder([lib], path.join(lib, bad))).toThrow();
    }
  });

  it('refuse un dossier hors bibliothèque, un jeu, ou un élément qui n’est pas listé', () => {
    writeTree(root, { 'lib/RJ01234567/a': '', 'lib/Vrac/notes.txt': '', 'ailleurs/Vrac/a': '' });
    const roots = [path.join(root, 'lib')];
    expect(resolveLooseFolder(roots, path.join(root, 'lib', 'Vrac')).root).toBe(roots[0]);
    for (const bad of ['ailleurs/Vrac', 'lib/RJ01234567', 'ailleurs', 'lib/absent']) {
      expect(() => resolveLooseFolder(roots, path.join(root, bad))).toThrow();
    }
    expect(() => looseItem(path.join(root, 'lib', 'Vrac'), '../RJ01234567')).toThrow();
  });

  it('range un dossier de bibliothèque entier sans toucher à ses jeux installés', () => {
    writeTree(root, { 'RJ01234567/Game.exe': '', 'RJ01234567_copie/Game.exe': '', 'Mon jeu/Game.exe': '', 'a.zip': '' });
    expect(resolveLooseFolder([root], root)).toEqual({ dir: root, root });
    const installed = [path.join(root, 'RJ01234567')];
    expect(listLooseItems(root, installed).map(i => i.name)).toEqual(['a.zip', 'Mon jeu', 'RJ01234567_copie']);
    expect(() => looseItem(root, 'RJ01234567', installed)).toThrow();
  });

  it('propose de ranger un dossier de bibliothèque qui garde des archives ou plusieurs jeux sans ID', () => {
    writeTree(root, { 'RJ01234567/Game.exe': '', 'RJ07654321.zip': '', 'Mon jeu/Game.exe': '' });
    const installed = [path.join(root, 'RJ01234567')];
    expect(sortableCount(root, installed, new Set())).toBe(2);
    // L'archive dont vient un jeu installé ne suffit pas à redemander.
    expect(sortableCount(root, installed, new Set(['RJ07654321.zip']))).toBe(0);
  });

  it('range un dossier sous son ID, sans écraser', () => {
    writeTree(root, { 'Vrac/Titre v1.2/Game.exe': '', 'Vrac/Autre/Game.exe': '' });
    importLooseFolder(path.join(root, 'Vrac', 'Titre v1.2'), root, 'RJ01234567');
    expect(exists('RJ01234567/Game.exe')).toBe(true);
    expect(read('RJ01234567/.dlsgm/install.json')).toContain('Titre v1.2');
    expect(() => importLooseFolder(path.join(root, 'Vrac', 'Autre'), root, 'RJ01234567')).toThrow();
    expect(exists('Vrac/Autre/Game.exe')).toBe(true);
  });
});

describe('dossier à ranger hors bibliothèque', () => {
  const crossDisk = () =>
    vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => {
      throw Object.assign(new Error('cross-device link not permitted'), { code: 'EXDEV' });
    });

  it('accepte un dossier ordinaire, refuse un jeu, un dossier technique ou une bibliothèque', () => {
    writeTree(root, {
      'lib/.keep': '',
      'Telechargements/RJ01234567.zip': '',
      'Dossier jeu/Game.exe': '',
      'RJ01234567/readme.txt': '',
      '.cache/x': ''
    });
    const roots = [path.join(root, 'lib')];
    expect(checkExternalFolder(roots, path.join(root, 'Telechargements'))).toBe(path.join(root, 'Telechargements'));
    for (const refused of ['Dossier jeu', 'RJ01234567', '.cache', 'lib', 'absent']) {
      expect(() => checkExternalFolder(roots, path.join(root, refused)), refused).toThrow();
    }
    expect(() => checkExternalFolder(roots, 42)).toThrow();
  });

  it('copie un dossier d’un autre disque dans la bibliothèque, puis envoie l’original à la corbeille', async () => {
    writeTree(root, { 'lib/.keep': '', 'dl/Mon jeu/Game.exe': 'exe', 'dl/Mon jeu/data/a.bin': 'bin' });
    const dir = path.join(root, 'dl');
    const trashed: string[] = [];
    const rename = crossDisk();
    try {
      const result = await importLooseItem(
        { roots: [path.join(root, 'lib')], root: path.join(root, 'lib'), dir },
        looseItem(dir, 'Mon jeu'),
        'RJ01234567',
        {},
        { passwords: async () => [], trash: async target => void trashed.push(target) }
      );
      expect(result).toEqual({});
    } finally {
      rename.mockRestore();
    }
    expect(read('lib/RJ01234567/data/a.bin')).toBe('bin');
    expect(fs.readdirSync(path.join(root, 'lib')).filter(name => name.startsWith('.dlsgm-copy'))).toEqual([]);
    expect(trashed).toEqual([path.join(dir, 'Mon jeu')]);
  });

  it('garde l’original et ne laisse rien de provisoire si la copie échoue', async () => {
    writeTree(root, { 'lib/.keep': '', 'dl/Mon jeu/Game.exe': 'exe' });
    const dir = path.join(root, 'dl');
    const rename = crossDisk();
    const cp = vi.spyOn(fs.promises, 'cp').mockRejectedValueOnce(new Error('disque plein'));
    try {
      await expect(
        importLooseItem(
          { roots: [path.join(root, 'lib')], root: path.join(root, 'lib'), dir },
          looseItem(dir, 'Mon jeu'),
          'RJ01234567',
          {},
          { passwords: async () => [], trash: async () => {} }
        )
      ).rejects.toThrow('disque plein');
    } finally {
      rename.mockRestore();
      cp.mockRestore();
    }
    expect(exists('dl/Mon jeu/Game.exe')).toBe(true);
    expect(fs.readdirSync(path.join(root, 'lib'))).toEqual(['.keep']);
  });
});

describe('remplacement d’un jeu installé', () => {
  const setup = () =>
    writeTree(root, {
      'RJ01234567/Jeu v1/Game.exe': 'v1',
      'RJ01234567/Jeu v1/save/file1': 'ma partie',
      'Vrac/Jeu v2/Game.exe': 'v2'
    });
  const source = () => path.join(root, 'Vrac', 'Jeu v2');
  const deps = (over: Partial<ReplaceDeps> = {}): ReplaceDeps => ({
    current: async () => ({
      installRoot: path.join(root, 'RJ01234567', 'Jeu v1'),
      saves: [{ path: path.join(root, 'RJ01234567', 'Jeu v1', 'save') }]
    }),
    installRootOf: dir => dir,
    trash: async target => fs.renameSync(target, path.join(root, 'corbeille')),
    ...over
  });

  it('met l’ancien à la corbeille et garde les saves, à la bonne place dans la nouvelle version', async () => {
    setup();
    const result = await replaceGame(path.join(root, 'RJ01234567'), source(), root, 'RJ01234567', deps());
    expect(result.saves).toBe(1);
    expect(read('RJ01234567/Game.exe')).toBe('v2');
    expect(read('RJ01234567/save/file1')).toBe('ma partie');
    expect(exists('corbeille/Jeu v1/Game.exe')).toBe(true);
    expect(exists('Vrac/Jeu v2')).toBe(false);
  });

  it('ne touche à rien si le zip échoue', async () => {
    setup();
    const zipOld = async () => Promise.reject(new Error('disque plein'));
    await expect(replaceGame(path.join(root, 'RJ01234567'), source(), root, 'RJ01234567', deps({ zipOld }))).rejects.toThrow('disque plein');
    expect(read('RJ01234567/Jeu v1/Game.exe')).toBe('v1');
    expect(exists('corbeille')).toBe(false);
    expect(exists('Vrac/Jeu v2/save')).toBe(false);
  });

  it('compare les contenus sans tenir compte du dossier enveloppe', async () => {
    writeTree(root, {
      'a/Titre/Game.exe': 'aaaa',
      'a/Titre/data/map': 'même',
      'a/Titre/ancien': '',
      'b/Game.exe': 'bbbb',
      'b/data/map': 'même',
      'b/nouveau': ''
    });
    expect(contentRoot(path.join(root, 'a'))).toBe(path.join(root, 'a', 'Titre'));
    const comparison = await compareGameFolders(
      { dir: path.join(root, 'a'), name: 'RJ01234567' },
      { dir: path.join(root, 'b'), name: 'Titre v1.3' },
      async files => files.map(() => ({ product: 'Jeu', description: null, company: null, fileVersion: '1.3', productVersion: null }))
    );
    expect(comparison.changed.sample).toEqual(['Game.exe']);
    expect(comparison.onlyCurrent.sample).toEqual(['ancien']);
    expect(comparison.onlyCandidate.sample).toEqual(['nouveau']);
    expect(comparison.candidate.version).toBe('1.3');
    expect(comparison.candidate.exes[0]).toMatchObject({ path: 'Game.exe', size: 4, info: { fileVersion: '1.3' } });
  });
});
