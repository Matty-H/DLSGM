import { describe, expect, it } from 'vitest';
import { customWork } from '../../src/main/custom-game';
import { isCustomId, isGameId, newCustomGameId, steamAppId } from '../../src/shared/game-source';
import type { GameMetadata } from '../../src/shared/ipc-types';

describe('jeu Custom', () => {
  it('a un ID qui passe partout où un jeu est attendu, sans être un jeu Steam', () => {
    for (const value of [0, 0.000001234, 0.999999999999]) {
      const id = newCustomGameId(() => value);
      expect([isCustomId(id), isGameId(id), steamAppId(id)]).toEqual([true, true, null]);
    }
    expect(isCustomId('RJ01234567')).toBe(false);
  });

  it('prend pour titre l’ancien nom du dossier ou de l’archive, sinon l’ID', () => {
    expect(customWork('CU000000001', undefined, 'Mon Jeu v1.2.zip').metadata.work_name).toBe('Mon Jeu');
    expect(customWork('CU000000001', undefined, undefined).metadata.work_name).toBe('CU000000001');
  });

  it('ne remplace jamais une fiche déjà remplie', () => {
    const existing = { work_name: 'Saisi à la main', circle: 'Moi' } as GameMetadata;
    expect(customWork('CU000000001', existing, 'autre').metadata).toBe(existing);
    const failed = { work_name: 'CU000000001', fetchFailed: true } as GameMetadata;
    expect(customWork('CU000000001', failed, 'Titre').metadata.work_name).toBe('Titre');
  });
});
