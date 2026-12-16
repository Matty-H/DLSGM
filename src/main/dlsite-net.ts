import { AsyncLocalStorage } from 'async_hooks';
import { net, safeStorage, session, type Session } from 'electron';
import type { VpnMode } from '../shared/vpn';
import { PASSWORD_MASK, maskProxyUrl, parseProxyUrl, resolveUpstream } from './proxy-config';
import { startProxyRelay, type ProxyRelay } from './proxy-relay';
import { tm } from './i18n';

/**
 * Accès réseau vers DLsite (fiches et images), par la pile réseau de
 * Chromium (`net.fetch`) plutôt que par le `fetch` de Node : Node ignore tout
 * proxy (même celui de Windows) et ses erreurs se résument à "fetch failed",
 * alors que Chromium suit le proxy de la session et nomme la cause
 * (net::ERR_CONNECTION_RESET, net::ERR_PROXY_CONNECTION_FAILED...).
 *
 * VPN : le service du paramètre `dlsiteProxy` (ex: un proxy japonais pour les
 * œuvres réservées au Japon), utilisé selon le mode `vpnMode` (shared/vpn.ts).
 * Deux chemins : la session par défaut (tout DLSGM) et une session à part,
 * toujours par le VPN, pour les reprises après échec et le bouton « Tester ».
 */

/**
 * Proxy à utiliser, avec relais local si le proxy demande des identifiants
 * (Chromium ne sait pas s'authentifier en SOCKS5 — voir proxy-relay.ts).
 */
let relay: ProxyRelay | null = null;

/** Chiffre un mot de passe de proxy pour les paramètres (DPAPI sous Windows). */
export function encryptSecret(plain: string): string {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error(tm("Chiffrement indisponible sur ce système : impossible d'enregistrer le mot de passe du proxy."));
  }
  return safeStorage.encryptString(plain).toString('base64');
}

function decryptSecret(blob: string | undefined): string | null {
  if (!blob) return null;
  try {
    return safeStorage.decryptString(Buffer.from(blob, 'base64'));
  } catch (error) {
    console.error('Mot de passe du proxy illisible (chiffré sur un autre compte Windows ?) :', error);
    return null;
  }
}

/**
 * Valeurs à enregistrer pour le proxy : adresse avec mot de passe masqué, et
 * mot de passe chiffré — un masque inchangé garde le mot de passe précédent.
 */
export function protectProxySettings(value: string | undefined, previousSecret: string | undefined): { dlsiteProxy: string; dlsiteProxySecret: string } {
  const trimmed = (value ?? '').trim();
  const parsed = trimmed ? parseProxyUrl(trimmed) : null;
  if (!parsed?.username || parsed.password === undefined) return { dlsiteProxy: trimmed, dlsiteProxySecret: '' };
  const dlsiteProxySecret = parsed.password === PASSWORD_MASK ? previousSecret ?? '' : encryptSecret(parsed.password);
  return { dlsiteProxy: maskProxyUrl(trimmed), dlsiteProxySecret };
}

/** Session toujours par le VPN (reprises après échec, « Tester »). */
export const VPN_PARTITION = 'dlsgm-vpn';
/** Session des téléchargements d'electron-updater (son nom, dans sa bibliothèque). */
export const UPDATER_PARTITION = 'electron-updater';
// Port « discard » de la boucle locale : rien n'y écoute, toute requête échoue.
const BLOCKED_PROXY = 'socks5://127.0.0.1:9';
// Le réseau local (serveur de dev, traducteur sur une autre machine) ne passe jamais par le VPN.
const BYPASS = '<local>;10.0.0.0/8;172.16.0.0/12;192.168.0.0/16';

let mode: VpnMode = 'off';
let vpnConfigured = false;

const vpnSession = () => session.fromPartition(VPN_PARTITION, { cache: false });
const otherSessions = () => [session.defaultSession, session.fromPartition(UPDATER_PARTITION, { cache: false })];

async function route(target: Session, proxyRules: string | null): Promise<void> {
  await target.setProxy(proxyRules ? { proxyRules, proxyBypassRules: BYPASS } : { mode: 'system' });
  // Les connexions déjà ouvertes garderaient l'ancien chemin.
  await target.closeAllConnections();
}

/** Au démarrage, avant de connaître les réglages : rien ne sort (un killswitch ne doit pas fuir). */
export async function blockNetwork(): Promise<void> {
  for (const target of [...otherSessions(), vpnSession()]) await route(target, BLOCKED_PROXY);
}

/**
 * Applique le mode et le service VPN. En `killswitch`, une adresse absente,
 * illisible ou un relais qui ne démarre pas bloquent tout : jamais de repli
 * en direct. Chromium ne se replie pas non plus quand le proxy ne répond pas.
 */
export async function applyNetwork(vpnMode: VpnMode, proxy: string | undefined, secret?: string): Promise<void> {
  mode = vpnMode;
  await relay?.close();
  relay = null;
  const value = (proxy ?? '').trim();
  const parsed = value ? parseProxyUrl(value) : null;
  let rules: string | null = null;
  if (parsed) {
    try {
      const upstream = resolveUpstream(parsed, decryptSecret(secret));
      if (upstream) relay = await startProxyRelay(upstream);
      rules = relay ? relay.url : `${parsed.scheme}://${parsed.host}:${parsed.port}`;
    } catch (error) {
      console.error('Relais VPN impossible :', error);
      rules = BLOCKED_PROXY;
    }
  } else if (value) {
    console.warn('Adresse du VPN illisible.');
    rules = BLOCKED_PROXY;
  }
  vpnConfigured = rules !== null;
  if (vpnMode === 'killswitch') rules ??= BLOCKED_PROXY;
  for (const target of otherSessions()) await route(target, vpnMode === 'killswitch' ? rules : null);
  await route(vpnSession(), rules);
}

const vpnContext = new AsyncLocalStorage<boolean>();

/** Les requêtes faites par `run` (et ce qu'il attend) passent par le VPN. */
export const throughVpn = <T>(run: () => Promise<T>): Promise<T> => vpnContext.run(true, run);

/** Le VPN ne sert qu'aux reprises : mode « échec » avec un service réglé. */
export const vpnOnFailure = (): boolean => mode === 'failure' && vpnConfigured;

export const vpnMode = (): VpnMode => mode;

/**
 * Par le VPN dès qu'un service est réglé, quel que soit le mode : pour ce qui
 * identifie un jeu. En direct, une œuvre réservée au Japon paraît ne pas
 * exister ; mieux vaut l'erreur d'un VPN en panne qu'une réponse fausse.
 */
export const throughConfiguredVpn = <T>(run: () => Promise<T>): Promise<T> => (vpnConfigured ? throughVpn(run) : run());

/** En mode « échec », refait par le VPN ce qui a échoué en direct. */
export async function withVpnFallback<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!vpnOnFailure()) throw error;
    return throughVpn(run);
  }
}

/**
 * `net.fetch`, ou la session VPN à l'intérieur de `throughVpn`. Sans le cache
 * HTTP : une réponse gardée ferait croire qu'on a joint le serveur alors que
 * le VPN est coupé, ou rendrait à une reprise la réponse reçue en direct.
 */
export function appFetch(url: string, init?: RequestInit): Promise<Response> {
  const options: RequestInit = { ...init, cache: 'no-store' };
  return vpnContext.getStore() ? vpnSession().fetch(url, options) : net.fetch(url, options);
}

/** Test de l'accès à DLsite avec le proxy enregistré (bouton des paramètres). */
export async function testDlsiteConnection(): Promise<{ status: number; ms: number }> {
  const started = Date.now();
  if (relay) relay.lastError = null;
  try {
    // Toujours par le chemin du VPN, quel que soit le mode : c'est lui qu'on teste.
    const response = await throughVpn(() => dlsiteFetch('https://www.dlsite.com/maniax/', { method: 'HEAD', signal: AbortSignal.timeout(15000) }));
    return { status: response.status, ms: Date.now() - started };
  } catch (error) {
    // « Identifiants refusés » plutôt que l'erreur SOCKS générique de Chromium.
    throw relay?.lastError ?? error;
  }
}

/** `net.fetch` avec une erreur réseau lisible (cause Chromium + URL). */
export async function dlsiteFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await appFetch(url, init);
  } catch (error) {
    const message = (error as Error).message || String(error);
    if ((error as Error).name === 'AbortError') throw error;
    if (message.includes('ERR_NETWORK_ACCESS_DENIED')) {
      throw new Error(
        tm("Accès réseau refusé à DLSGM par Windows ({error}) : pare-feu, ou VPN qui bloque l'application.", { error: message })
      );
    }
    if (/ERR_(SOCKS|PROXY|TUNNEL)/.test(message)) {
      throw new Error(tm('Le proxy DLsite refuse la connexion ({error}) : vérifie son adresse et ses identifiants dans Paramètres › Réseau & VPN.', { error: message }));
    }
    throw new Error(tm("Connexion à DLsite impossible ({error}) — {host}. Si DLsite n'est accessible que via un proxy, renseigne-le dans Paramètres › Réseau & VPN.", { error: message, host: new URL(url).host }));
  }
}
