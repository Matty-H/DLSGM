import fs from 'fs';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '' }, net: {}, session: {}, utilityProcess: {} }));

import { findUnidentifiedFolders } from '../../src/main/folder-rename';
import { GameLocks } from '../../src/main/game-lock';
import { planLibraryMove } from '../../src/main/library-move';
import { locateGame } from '../../src/main/library-folders';
import { importLooseItem, listLooseItems, looseItem, replaceGame, type ReplaceDeps } from '../../src/main/loose-folder';
import { trashGameFolder } from '../../src/main/trash';
import { makeTempDir, makeZip, removeTempDir, writeTree } from '../helpers';

let root: string;
const at = (rel: string) => path.join(root, rel);
const exists = (rel: string) => fs.existsSync(at(rel));
const read = (rel: string) => fs.readFileSync(at(rel), 'utf8');

beforeEach(() => (root = makeTempDir()));
afterEach(() => {
  vi.restoreAllMocks();
  removeTempDir(root);
});

const replaceDeps = (over: Partial<ReplaceDeps> = {}): ReplaceDeps => ({
  current: async () => ({ installRoot: root, saves: [] }),
  installRootOf: dir => dir,
  trash: async target => fs.renameSync(target, at('corbeille')),
  ...over
});

describe('rangement d’une bibliothèque quand le jeu est dans une autre', () => {
  it('extrait à part : le jeu affiché ne change pas, puis la copie le remplace', async () => {
    writeTree(root, { 'extra/RJ123456/Game.exe': 'v1', 'main/a.txt': '' });
    fs.writeFileSync(at('main/[RJ123456] jeu v2.zip'), makeZip([{ name: 'Game.exe', data: 'v2' }]));
    const roots = [at('main'), at('extra')];
    const context = { roots, root: at('main'), dir: at('main') };
    const excluded = [at('extra/RJ123456')];
    const item = looseItem(context.dir, '[RJ123456] jeu v2.zip', excluded);

    const result = await importLooseItem(context, item, 'RJ123456', { extract: true }, { passwords: async () => [], trash: async () => {} });

    expect(result).toEqual({ folder: 'RJ123456_copie' });
    expect(locateGame(roots, 'RJ123456')).toBe(at('extra/RJ123456'));
    expect(listLooseItems(context.dir, excluded).map(i => i.name)).toContain('RJ123456_copie');
    const copy = looseItem(context.dir, 'RJ123456_copie', excluded);
    await replaceGame(at('extra/RJ123456'), copy.path, context.root, 'RJ123456', replaceDeps());
    expect(read('extra/RJ123456/Game.exe')).toBe('v2');
    expect(exists('main/RJ123456')).toBe(false);
  });
});

describe('remplacement', () => {
  it('accepte une copie déjà à <racine>/<ID>, l’installée étant sur un autre disque', async () => {
    writeTree(root, { 'extra/RJ123456/Game.exe': 'v2', 'ancien/RJ123456/Game.exe': 'v1' });
    // Autre disque simulé : seule la racine du chemin compte pour le choix de la cible.
    const parse = path.parse.bind(path);
    vi.spyOn(path, 'parse').mockImplementation(p => ({ ...parse(p), root: p.includes('ancien') ? 'Q:\\' : parse(p).root }));
    const { target } = await replaceGame(at('ancien/RJ123456'), at('extra/RJ123456'), at('extra'), 'RJ123456', replaceDeps());
    expect(target).toBe(at('extra/RJ123456'));
    expect(read('extra/RJ123456/Game.exe')).toBe('v2');
    expect(exists('corbeille/Game.exe')).toBe(true);
  });

  const setup = () => writeTree(root, { 'RJ123456/Game.exe': 'v1', 'Vrac/v2/Game.exe': 'v2' });

  it('remet l’ancien à sa place si le nouveau ne se renomme pas', async () => {
    setup();
    const rename = fs.renameSync.bind(fs);
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (from === at('Vrac/v2')) throw new Error('EPERM');
      rename(from, to);
    });
    const trash = vi.fn(async () => {});
    await expect(replaceGame(at('RJ123456'), at('Vrac/v2'), root, 'RJ123456', replaceDeps({ trash }))).rejects.toThrow('EPERM');
    expect(read('RJ123456/Game.exe')).toBe('v1');
    expect(read('Vrac/v2/Game.exe')).toBe('v2');
    expect(trash).not.toHaveBeenCalled();
  });

  it('remet tout en place si la corbeille refuse', async () => {
    setup();
    const trash = async () => Promise.reject(new Error('corbeille pleine'));
    await expect(replaceGame(at('RJ123456'), at('Vrac/v2'), root, 'RJ123456', replaceDeps({ trash }))).rejects.toThrow('corbeille pleine');
    expect(read('RJ123456/Game.exe')).toBe('v1');
    expect(read('Vrac/v2/Game.exe')).toBe('v2');
    expect(exists('RJ123456_ancien')).toBe(false);
  });
});

describe('verrou d’un jeu', () => {
  it('refuse une autre opération (ou un lancement) tant que la première dure', async () => {
    const locks = new GameLocks(() => 'occupé');
    let release!: () => void;
    const first = locks.run('RJ123456', () => new Promise<void>(resolve => (release = resolve)));
    expect(() => locks.assertFree('RJ123456')).toThrow('occupé');
    await expect(locks.run('RJ123456', async () => {})).rejects.toThrow('occupé');
    expect(() => locks.assertFree('RJ654321')).not.toThrow();
    release();
    await first;
    expect(() => locks.assertFree('RJ123456')).not.toThrow();
  });
});

describe('dossiers nommés d’après un ID de créateur', () => {
  it('sont toujours listés, même sans exécutable', () => {
    writeTree(root, { 'RG12345/index.html': '', 'Notes/a.txt': '' });
    expect(findUnidentifiedFolders(root).map(f => f.folder)).toEqual(['RG12345']);
  });

  it('ne comptent pas comme des jeux (corbeille, déplacement)', async () => {
    writeTree(root, { 'lib/RG12345/a': '', 'lib/RJ123456/a': '', 'cible/.x': '' });
    await expect(trashGameFolder('RG12345', { isRunning: () => false, locate: () => at('lib/RG12345'), trash: async () => {} })).rejects.toThrow();
    expect((await planLibraryMove(at('lib'), at('cible'))).gameCount).toBe(1);
  });
});

describe('jeu avec une archive à sa racine', () => {
  it('garde les noms de ses exécutables pour la recherche', () => {
    writeTree(root, { 'Mon jeu/MaouCastle.exe': '', 'Mon jeu/bonus.zip': '' });
    expect(findUnidentifiedFolders(root)[0].altNames).toEqual(['MaouCastle']);
  });
});
