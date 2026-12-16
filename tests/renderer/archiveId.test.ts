import { describe, expect, it } from 'vitest';
import { parseDlsiteId } from '../../src/renderer/src/lib/archiveId';

describe('parseDlsiteId', () => {
  it("lit l'ID seul, en minuscules ou dans une adresse de page", () => {
    expect(parseDlsiteId('rj01234567')).toBe('RJ01234567');
    expect(parseDlsiteId('https://www.dlsite.com/maniax/work/=/product_id/RJ01234567.html')).toBe('RJ01234567');
  });

  it('rend null tant que la saisie est incomplète', () => {
    expect(parseDlsiteId('RJ0123')).toBeNull();
    expect(parseDlsiteId('')).toBeNull();
  });
});
