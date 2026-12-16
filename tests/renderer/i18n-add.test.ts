import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeTempDir, removeTempDir } from '../helpers';

const SCRIPT = path.resolve(__dirname, '../../scripts/i18n-add.mjs');
let dir: string;
let file: string;

const original = `${JSON.stringify({ language: { name: 'English', locale: 'en-US' }, ui: { Ancien: 'Old' }, main: {} }, null, 2)}\n`.replace(/\n/g, '\r\n');

beforeEach(() => {
  dir = makeTempDir();
  file = path.join(dir, 'en.json');
  fs.writeFileSync(file, original);
});
afterEach(() => removeTempDir(dir));

const add = (translations: object, ...flags: string[]) =>
  execFileSync(process.execPath, [SCRIPT, JSON.stringify(translations), '--locales', dir, ...flags], { stdio: 'pipe' });

describe('scripts/i18n-add.mjs', () => {
  it('ajoute dans la section du code, clés triées, fins de ligne gardées', () => {
    add({ 'Paramètres': { en: 'Settings' } });
    const text = fs.readFileSync(file, 'utf8');
    expect(text.replace(/\r\n/g, '')).not.toContain('\n');
    const data = JSON.parse(text);
    expect(data.ui['Paramètres']).toBe('Settings');
    expect(Object.keys(data.ui)).toEqual(Object.keys(data.ui).sort());
    expect(data.obsolete).toEqual({ ui: { Ancien: 'Old' } });
  });

  it('--prune supprime les clés que le code n’utilise plus', () => {
    add({}, '--prune');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).obsolete).toBeUndefined();
  });

  it('refuse une clé inconnue ou des {paramètres} perdus, sans rien écrire', () => {
    expect(() => add({ 'Clé que rien n’utilise': { en: 'x' } })).toThrow();
    expect(() => add({ '{n} œuvres': { en: 'works' } })).toThrow();
    expect(fs.readFileSync(file, 'utf8')).toBe(original);
  });
});
