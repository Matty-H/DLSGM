import { describe, expect, it } from 'vitest';
import { contentOptions, gameContents, hasAllContent } from '../../src/renderer/src/lib/contentFilter';

describe('filtres de contenu', () => {
  it('ajoute « exécutable » pour un .exe ou un .app, pas pour un .apk seul', () => {
    expect(gameContents(['save'], ['windows'])).toEqual(['executable', 'save']);
    expect(gameContents(undefined, ['android'])).toEqual([]);
  });

  it('exige tous les contenus cochés', () => {
    expect(hasAllContent(['save', 'work'], [])).toBe(true);
    expect(hasAllContent(['save', 'work'], ['save', 'work'])).toBe(true);
    expect(hasAllContent(['save'], ['save', 'work'])).toBe(false);
  });

  it('ne propose pas un filtre sans jeu, sauf s’il est déjà coché', () => {
    expect(contentOptions([['save'], ['save', 'cheat']], [])).toEqual([
      { kind: 'save', count: 2 },
      { kind: 'cheat', count: 1 }
    ]);
    expect(contentOptions([[]], ['patches'])).toEqual([{ kind: 'patches', count: 0 }]);
  });
});
