import fs from 'fs';
import path from 'path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { run7z, zip7z } from '../../src/main/archive-7z';
import { makeTempDir, removeTempDir } from '../helpers';

let root: string;
beforeEach(() => (root = makeTempDir()));
afterEach(() => removeTempDir(root));

it('zippe tout un dossier : noms japonais, dossiers cachés (.dlsgm), fichiers sans extension', async () => {
  const source = path.join(root, 'jeu');
  const files = ['セーブ/データ１.rvdata2', '.dlsgm/patches.json', 'LISEZMOI'];
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(source, file)), { recursive: true });
    fs.writeFileSync(path.join(source, file), file);
  }
  const zip = path.join(root, 'copie.zip');
  expect((await zip7z({ zipSource: source, zipTarget: zip })).code).toBe(0);

  const out = path.join(root, 'out');
  fs.mkdirSync(out);
  expect((await run7z({ archive: zip, destination: out })).code).toBe(0);
  for (const file of files) expect(fs.readFileSync(path.join(out, file), 'utf8')).toBe(file);
});
