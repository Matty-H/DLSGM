import fs from 'fs';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '' } }));

import { detectGameContent, hasFiles, type GameContentProbes } from '../../src/main/game-content';

let root: string;
const write = (rel: string, content = 'x') => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), content);
};
const probes = (over: Partial<GameContentProbes> = {}): GameContentProbes => ({
  workspaceDir: path.join(root, 'work'),
  patchCount: () => 0,
  backupCount: async () => 0,
  saveLocations: async () => [],
  ...over
});

beforeEach(async () => {
  root = fs.mkdtempSync(path.join((await import('os')).tmpdir(), 'dlsgm-content-'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('detectGameContent', () => {
  it('ne trouve rien, même avec un dossier de travaux aux sous-dossiers vides', async () => {
    fs.mkdirSync(path.join(root, 'work', 'cheat-tables'), { recursive: true });
    expect(await detectGameContent(probes())).toEqual([]);
  });

  it('relève captures, tables, patchs et travaux', async () => {
    write('work/captures/2026-01-02_10-00-00.png');
    write('work/cheat-tables/or.CT');
    const found = await detectGameContent(probes({ patchCount: () => 1 }));
    expect(found).toEqual(expect.arrayContaining(['captures', 'cheat', 'patches', 'work']));
    expect(found).not.toContain('save');
  });

  it('compte une sauvegarde : copie DLSGM, ou fichiers dans un emplacement détecté', async () => {
    const saves = path.join(root, 'save');
    fs.mkdirSync(saves);
    const at = (extra = {}) => probes({ saveLocations: async () => [{ path: saves, exists: true, ...extra }] });
    expect(await detectGameContent(at())).toEqual([]);
    write('save/Game.exe');
    // Racine d'un jeu VX/XP : seuls les SaveNN comptent.
    expect(await detectGameContent(at({ fileFilter: /^Save\d+\.rvdata2$/i }))).toEqual([]);
    write('save/Save01.rvdata2');
    expect(await detectGameContent(at({ fileFilter: /^Save\d+\.rvdata2$/i }))).toEqual(['save']);
    expect(await detectGameContent(probes({ backupCount: async () => 2 }))).toEqual(['save']);
  });

  it('une recherche en échec ne masque pas les autres', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const found = await detectGameContent(
      probes({ patchCount: () => 1, saveLocations: async () => Promise.reject(new Error('dossier illisible')) })
    );
    expect(found).toEqual(['patches']);
  });

  it('hasFiles descend dans les sous-dossiers', async () => {
    write('a/b/c.txt');
    expect(await hasFiles(path.join(root, 'a'))).toBe(true);
    expect(await hasFiles(path.join(root, 'absent'))).toBe(false);
  });
});
