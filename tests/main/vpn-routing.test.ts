import { describe, expect, it } from 'vitest';
import { fetchGoesThroughVpn, shouldRouteThroughVpn } from '../../src/shared/vpn';

describe('chemin d’un fetch DLsite', () => {
  it('mode « échec » : par le VPN sur demande ou pour une fiche « VPN seulement », sinon direct', () => {
    expect(shouldRouteThroughVpn(true, true, undefined)).toBe(true);
    expect(shouldRouteThroughVpn(true, undefined, true)).toBe(true);
    expect(shouldRouteThroughVpn(true, false, false)).toBe(false);
    expect(shouldRouteThroughVpn(true, undefined, undefined)).toBe(false);
  });

  it('hors mode « échec » : jamais décidé de son propre chef', () => {
    expect(shouldRouteThroughVpn(false, true, true)).toBe(false);
  });

  it('une réponse vide ne compte « par le VPN » qu’en mode échec (si décidé) ou killswitch', () => {
    expect(fetchGoesThroughVpn('off', true)).toBe(false);
    expect(fetchGoesThroughVpn('failure', false)).toBe(false);
    expect(fetchGoesThroughVpn('failure', true)).toBe(true);
    expect(fetchGoesThroughVpn('killswitch', false)).toBe(true);
  });
});
