import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { exeSearchNames, folderExeNames, zipExeNames } from '../../src/main/exe-names';
import { interleaveResults } from '../../src/main/dlsite-search';
import { makeTempDir, makeZip } from '../helpers';

describe('noms d’exécutables à chercher', () => {
  it('écarte les lanceurs génériques et les variantes, les moins profonds d’abord', () => {
    expect(exeSearchNames(['lib/py/魔王の城.exe', 'Game.exe', 'unins000.exe', 'UnityCrashHandler64.exe', 'Demon_Castle-32.exe', 'Demon_Castle.exe']))
      .toEqual(['Demon Castle', '魔王の城']);
  });

  it('lit un dossier enveloppe', () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, 'wrap'));
    fs.writeFileSync(path.join(dir, 'wrap', '聖騎士.exe'), '');
    expect(folderExeNames(dir)).toEqual(['聖騎士']);
  });

  it('lit la table d’un zip sans l’extraire, et ne casse pas sur un fichier illisible', async () => {
    const dir = makeTempDir();
    const zip = path.join(dir, 'a.zip');
    fs.writeFileSync(zip, makeZip([{ name: 'wrap/Mon Jeu.exe', data: 'x' }, { name: 'wrap/nw.exe', data: 'x' }]));
    fs.writeFileSync(path.join(dir, 'b.zip'), 'pas un zip');
    expect(await zipExeNames(zip)).toEqual(['Mon Jeu']);
    expect(await zipExeNames(path.join(dir, 'b.zip'))).toEqual([]);
  });

  it('mêle les résultats de chaque terme, sans doublon', () => {
    const r = (gameId: string) => ({ gameId, name: gameId, circle: '', cover: null, adult: true });
    expect(interleaveResults([[r('a'), r('b'), r('c')], [r('d'), r('a')]]).map(x => x.gameId)).toEqual(['a', 'd', 'b', 'c']);
  });
});
