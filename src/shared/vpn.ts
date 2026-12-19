/**
 * Mode du VPN propre à DLSGM (paramètre `vpnMode`), appliqué au service réglé
 * dans `dlsiteProxy`. Sans import : compilé par tsc pour main, empaqueté par
 * Vite pour le renderer.
 *
 * `off` : réseau de Windows ; `failure` : réseau de Windows, et le VPN
 * seulement pour reprendre ce qui a échoué ; `killswitch` : tout par le VPN,
 * rien ne passe s'il ne répond pas.
 */
export const VPN_MODES = ['off', 'failure', 'killswitch'] as const;
export type VpnMode = (typeof VPN_MODES)[number];

/**
 * Début du message d'erreur d'un fetch **direct** que DLsite a laissé sans
 * réponse (ajax vide : œuvre réservée au Japon). Main l'ajoute, le renderer le
 * reconnaît (sans dépendre de la langue du message) puis le retire : il pose
 * alors `vpnOnly` sur la fiche. Les erreurs perdent leur classe à travers l'IPC.
 */
export const EMPTY_DIRECT_TAG = '[vpn-only] ';

/**
 * Même chose pour un fetch passé **par le VPN** (`viaVpn`, ou mode `killswitch`) resté sans
 * réponse : la fiche est absente de DLsite en direct comme par le VPN. Le renderer pose alors
 * `absentFromDlsite` : plus aucun fetch automatique.
 */
export const EMPTY_VPN_TAG = '[vpn-empty] ';

/**
 * Faut-il envoyer ce jeu par le VPN de son propre chef ? Seulement en mode « échec » (ailleurs le
 * chemin est déjà choisi par le mode) : sur demande (`viaVpn`, reprise) ou fiche `vpnOnly`.
 */
export function shouldRouteThroughVpn(failureModeWithVpn: boolean, viaVpn: boolean | undefined, vpnOnly: boolean | undefined): boolean {
  return failureModeWithVpn && (viaVpn === true || vpnOnly === true);
}

/**
 * Cette requête de fetch passe-t-elle par le VPN ? `viaVpnDecided` (résultat de
 * `shouldRouteThroughVpn`) ne compte qu'en mode « échec » ; en `killswitch` tout y passe ; en `off` jamais.
 */
export function fetchGoesThroughVpn(mode: VpnMode, viaVpnDecided: boolean): boolean {
  return mode === 'killswitch' || (mode === 'failure' && viaVpnDecided);
}

/**
 * Mode effectif. Jamais choisi : un proxy déjà réglé servait à tout, sans
 * repli en direct (`killswitch`) ; sinon désactivé.
 */
export function resolveVpnMode(mode: unknown, proxy: string | undefined): VpnMode {
  if ((VPN_MODES as readonly unknown[]).includes(mode)) return mode as VpnMode;
  return proxy?.trim() ? 'killswitch' : 'off';
}
