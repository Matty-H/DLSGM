import { describe, expect, it } from 'vitest';
import { isMakerOnly, parseDlsiteId } from '../../src/renderer/src/lib/archiveId';

describe('parseDlsiteId', () => {
  it("lit l'ID seul, en minuscules ou dans une adresse de page", () => {
    expect(parseDlsiteId('rj01234567')).toBe('RJ01234567');
    expect(parseDlsiteId('https://www.dlsite.com/maniax/work/=/product_id/RJ01234567.html')).toBe('RJ01234567');
  });

  it('ne prend jamais un ID de cercle ou de marque pour un jeu', () => {
    const circle = 'https://www.dlsite.com/maniax/circle/profile/=/maker_id/RG01013168.html';
    expect(parseDlsiteId(circle)).toBeNull();
    expect(isMakerOnly(circle)).toBe(true);
    expect(parseDlsiteId('[RG01013168] RJ01310836')).toBe('RJ01310836');
    expect(isMakerOnly('RJ01310836')).toBe(false);
  });

  it('rend null tant que la saisie est incomplète', () => {
    expect(parseDlsiteId('RJ0123')).toBeNull();
    expect(parseDlsiteId('')).toBeNull();
  });
});
