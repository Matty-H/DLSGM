import { describe, expect, it } from 'vitest';
import { countsAsPlay } from '../../src/main/play-session';

describe('countsAsPlay', () => {
  it('ignore les lancements de moins de 10 secondes', () => {
    expect(countsAsPlay({ duration: 0 })).toBe(false);
    expect(countsAsPlay({ duration: 9 })).toBe(false);
    expect(countsAsPlay({})).toBe(false);
    expect(countsAsPlay({ duration: 10 })).toBe(true);
  });

  it('garde un lancement non suivi, de durée inconnue', () => {
    expect(countsAsPlay({ duration: 0, untracked: true })).toBe(true);
  });
});
