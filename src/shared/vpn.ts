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
 * Mode effectif. Jamais choisi : un proxy déjà réglé servait à tout, sans
 * repli en direct (`killswitch`) ; sinon désactivé.
 */
export function resolveVpnMode(mode: unknown, proxy: string | undefined): VpnMode {
  if ((VPN_MODES as readonly unknown[]).includes(mode)) return mode as VpnMode;
  return proxy?.trim() ? 'killswitch' : 'off';
}
