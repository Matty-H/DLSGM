import { describe, expect, it } from 'vitest';
import { isAllSteam } from '../../src/renderer/src/lib/libraryFolders.js';

describe('isAllSteam (en-tête du bandeau de renommage)', () => {
  it('vrai seulement quand tous les dossiers proposés sont des jeux Steam', () => {
    expect(isAllSteam([{ source: 'steam' }])).toBe(true);
    expect(isAllSteam([{ source: 'steam' }, { source: 'steam' }])).toBe(true);
    // Un seul dossier à ID DLsite dans le lot : l'en-tête parle d'ID DLsite.
    expect(isAllSteam([{ source: 'steam' }, {}])).toBe(false);
    expect(isAllSteam([{}])).toBe(false);
    expect(isAllSteam([])).toBe(false);
  });
});
