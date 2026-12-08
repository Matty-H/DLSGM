import fs from 'fs';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: {} }));

import { finishImportedArchive, trashFiles, trashGameFolder } from '../../src/main/trash';
import { makeTempDir, removeTempDir, writeTree } from '../helpers';

let root: string;
beforeEach(() => {
  root = makeTempDir();
});
afterEach(() => removeTempDir(root));

describe('trashGameFolder', () => {
  const deps = (overrides: Partial<Parameters<typeof trashGameFolder>[1]> = {}) => ({
    isRunning: vi.fn(() => false),
    locate: vi.fn((id: string) => path.join(root, id)),
    trash: vi.fn(async () => undefined),
    ...overrides
  });

  it("met à la corbeille le dossier trouvé d'après l'ID validé", async () => {
    const d = deps();
    expect(await trashGameFolder('RJ01234567', d)).toBe(true);
    expect(d.locate).toHaveBeenCalledWith('RJ01234567');
    expect(d.trash).toHaveBeenCalledTimes(1);
    expect(d.trash).toHaveBeenCalledWith(path.join(root, 'RJ01234567'));
  });

  it('refuse pendant que le jeu tourne, sans rien chercher ni supprimer', async () => {
    const d = deps({ isRunning: vi.fn(() => true) });
    await expect(trashGameFolder('RJ01234567', d)).rejects.toThrow(/en cours d'exécution/);
    expect(d.locate).not.toHaveBeenCalled();
    expect(d.trash).not.toHaveBeenCalled();
  });

  it("refuse tout ce qui n'est pas un ID de jeu (chemin, autre type) avant d'y toucher", async () => {
    for (const bad of ['..\\..\\Windows', 'C:\\Jeux\\RJ01234567', 'RJ01234567/..', 'rj01234567', '', null, 42, ['RJ01234567']]) {
      const d = deps();
      await expect(trashGameFolder(bad, d)).rejects.toThrow(/ID de jeu invalide/);
      expect(d.isRunning).not.toHaveBeenCalled();
      expect(d.locate).not.toHaveBeenCalled();
      expect(d.trash).not.toHaveBeenCalled();
    }
  });

  it('aucun dossier pour cet ID : false, rien à la corbeille', async () => {
    const d = deps({ locate: vi.fn(async () => null) });
    expect(await trashGameFolder('ST000440', d)).toBe(false);
    expect(d.trash).not.toHaveBeenCalled();
  });
});

describe('finishImportedArchive (option « supprimer les archives importées »)', () => {
  const imported = { file: 'jeu.part1.rar', gameId: 'RJ01234567', version: null, dlc: false };
  const volumes = () => {
    writeTree(root, { 'jeu.part1.rar': 'a', 'jeu.part2.rar': 'b' });
    return [path.join(root, 'jeu.part1.rar'), path.join(root, 'jeu.part2.rar')];
  };

  it('option active : tous les volumes à la corbeille, `archiveTrashed` et pas d’`importId`', async () => {
    const files = volumes();
    const trash = vi.fn(async (_file: string) => undefined);
    const remember = vi.fn(() => 'id-1');
    const result = await finishImportedArchive(imported, files, { autoTrash: true, trash, remember });
    expect(trash.mock.calls.map(call => call[0])).toEqual(files);
    expect(result).toEqual({ ...imported, archiveTrashed: true });
    expect(remember).not.toHaveBeenCalled();
  });

  it('option inactive : rien à la corbeille, un `importId` pour la proposer plus tard', async () => {
    const files = volumes();
    const trash = vi.fn(async () => undefined);
    const remember = vi.fn(() => 'id-1');
    const result = await finishImportedArchive(imported, files, { autoTrash: false, trash, remember });
    expect(trash).not.toHaveBeenCalled();
    expect(remember).toHaveBeenCalledWith(files);
    expect(result).toEqual({ ...imported, importId: 'id-1' });
  });

  it('la corbeille échoue pour un volume : repli sur l’`importId`, sans `archiveTrashed`', async () => {
    const files = volumes();
    const trash = vi.fn(async (file: string) => {
      if (file.endsWith('part2.rar')) throw new Error('fichier utilisé');
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const result = await finishImportedArchive(imported, files, { autoTrash: true, trash, remember: () => 'id-2' });
      expect(result).toEqual({ ...imported, importId: 'id-2' });
      expect(result.archiveTrashed).toBeUndefined();
    } finally {
      logged.mockRestore();
    }
  });

  it('trashFiles : un fichier déjà parti est ignoré, un échec est noté par nom sans arrêter les autres', async () => {
    const files = volumes();
    fs.rmSync(files[0]);
    writeTree(root, { 'c.rar': 'c' });
    const result = { trashed: 0, errors: [] as string[] };
    const trash = vi.fn(async (file: string) => {
      if (file.endsWith('part2.rar')) throw new Error('refusé');
    });
    await trashFiles([...files, path.join(root, 'c.rar')], result, trash);
    expect(trash).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ trashed: 1, errors: ['jeu.part2.rar : refusé'] });
  });
});
