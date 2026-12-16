import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { storeName } from '../../src/shared/game-source';

// Régression : le formulaire d'édition annonçait « DLsite » pour un jeu Steam.
describe('magasin affiché par le formulaire d’édition', () => {
  it('Steam pour un ID ST…, DLsite sinon', () => {
    expect(storeName('ST000440')).toBe('Steam');
    expect(storeName('RJ01234567')).toBe('DLsite');
  });

  it('aucun texte du formulaire ne nomme un magasin en dur', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../../src/renderer/src/components/ManualEditForm/ManualEditForm.tsx'), 'utf8');
    expect(source).not.toMatch(/\bt\((['"])(?:(?!\1).)*(DLsite|Steam)/);
  });
});
