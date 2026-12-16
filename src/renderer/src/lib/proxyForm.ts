import { msg, t } from './i18n.js';

/**
 * Formulaire du proxy DLsite (type, hôte, port, identifiant, mot de passe)
 * ⇄ adresse enregistrée dans `dlsiteProxy`
 * (`schéma://[identifiant[:mot de passe]@]hôte:port`, voir
 * src/main/proxy-config.ts). Le mot de passe enregistré n'est jamais rendu
 * au renderer : main le remplace par PASSWORD_MASK, qui veut dire
 * « inchangé ». Pur, sans DOM.
 */

export const PASSWORD_MASK = '********';

/** '' = pas de proxy (proxy système). https / socks4 : seulement pour garder une adresse déjà saisie. */
export type ProxyType = '' | 'http' | 'socks5' | 'https' | 'socks4';

export interface ProxyForm {
  type: ProxyType;
  host: string;
  port: string;
  username: string;
  /** Vide avec `hasStoredPassword` : on garde le mot de passe enregistré. */
  password: string;
  /** Un mot de passe est enregistré (chiffré côté main). */
  hasStoredPassword: boolean;
}

export const EMPTY_PROXY_FORM: ProxyForm = { type: '', host: '', port: '', username: '', password: '', hasStoredPassword: false };

const URL_REGEX = /^(https?|socks[45]?):\/\/(?:([^:@/\s]+)(?::([^@/\s]*))?@)?([A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\]):(\d{1,5})$/;

const decode = (text: string | undefined) => {
  if (text === undefined) return '';
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/**
 * Services VPN préréglés : leur proxy, l'utilisateur ne donne que ses
 * identifiants. Seul DLSGM passe par lui, le reste de la machine non.
 * Ajouter un service = une entrée ici (et son aide dans `VpnService`) ;
 * un VPN sans proxy (WireGuard, OpenVPN) demandera un autre mécanisme.
 */
export const VPN_PRESETS = [
  // Adresse prise dans https://serverlist.piaservers.net/proxy (la liste de l'extension de navigateur).
  { id: 'pia-jp', name: msg('PIA (Japon)'), type: 'https', host: 'jp-tokyo.http-proxy.privateinternetbrowsing.com', port: '443' }
] as const;

export type VpnPresetId = (typeof VPN_PRESETS)[number]['id'];
/** Choix affiché : aucun proxy, un service préréglé, ou un proxy saisi à la main. */
export type VpnService = 'none' | 'custom' | VpnPresetId;

export function vpnService(form: ProxyForm): VpnService {
  if (form.type === '') return 'none';
  const preset = VPN_PRESETS.find(p => p.type === form.type && p.host === form.host.trim() && p.port === form.port.trim());
  return preset?.id ?? 'custom';
}

/**
 * Formulaire après un changement de service. Les identifiants d'un service ne
 * sont jamais repris pour un autre ; revenir à celui qui est enregistré
 * (`stored`) les retrouve.
 */
export function selectVpnService(service: VpnService, current: ProxyForm, stored: ProxyForm): ProxyForm {
  if (service === vpnService(current)) return current;
  if (service === vpnService(stored)) return { ...stored };
  if (service === 'none') return { ...EMPTY_PROXY_FORM };
  if (service === 'custom') return { ...EMPTY_PROXY_FORM, type: 'socks5' };
  const { type, host, port } = VPN_PRESETS.find(p => p.id === service)!;
  return { ...EMPTY_PROXY_FORM, type, host, port };
}

/** Champs du formulaire pour une adresse enregistrée ; null si elle n'est pas lisible. */
export function parseProxyForm(value: string): ProxyForm | null {
  const trimmed = value.trim();
  if (!trimmed) return { ...EMPTY_PROXY_FORM };
  const match = URL_REGEX.exec(trimmed);
  if (!match) return null;
  const [, scheme, user, pass, host, port] = match;
  const password = decode(pass);
  return {
    type: (scheme === 'socks' ? 'socks4' : scheme) as ProxyType,
    host: host.replace(/^\[|\]$/g, ''),
    port,
    username: decode(user),
    password: password === PASSWORD_MASK ? '' : password,
    hasStoredPassword: password === PASSWORD_MASK
  };
}

/** Erreur à afficher, ou null si le formulaire est valide. */
export function proxyFormError(form: ProxyForm): string | null {
  if (form.type === '') return null;
  const host = form.host.trim();
  if (!host) return t("Indique l'hôte du proxy.");
  if (!/^[A-Za-z0-9.-]+$/.test(host) && !/^[0-9A-Fa-f:.]+$/.test(host)) return t('Hôte invalide (nom, IPv4 ou IPv6).');
  const port = Number(form.port);
  if (!/^\d{1,5}$/.test(form.port.trim()) || port < 1 || port > 65535) return t('Port invalide (1 à 65535).');
  // Un service préréglé refuse tout sans identifiants : autant le dire avant d'enregistrer.
  const preset = vpnService(form);
  if (preset !== 'none' && preset !== 'custom' && (form.username === '' || (form.password === '' && !form.hasStoredPassword))) {
    return t('Indique ton identifiant et ton mot de passe.');
  }
  const hasCredentials = form.username !== '' || form.password !== '';
  if (hasCredentials && form.type === 'socks4') return t("SOCKS4 n'accepte pas d'identifiants : choisis SOCKS5.");
  if (form.password !== '' && form.username === '') return t('Un mot de passe demande un identifiant.');
  return null;
}

/**
 * Adresse à enregistrer. Identifiants encodés en %XX ; mot de passe laissé
 * vide alors qu'un mot de passe est enregistré (même identifiant) : masque,
 * que main remplace par le mot de passe chiffré.
 */
export function buildProxyUrl(form: ProxyForm, storedUsername?: string): string {
  if (form.type === '' || proxyFormError(form)) return '';
  const host = form.host.trim();
  const hostPart = host.includes(':') ? `[${host}]` : host;
  let credentials = '';
  if (form.username !== '') {
    const keepStored = form.password === '' && form.hasStoredPassword && form.username === storedUsername;
    const password = keepStored ? PASSWORD_MASK : form.password;
    credentials = `${encodeURIComponent(form.username)}${password !== '' ? `:${encodeURIComponent(password)}` : ''}@`;
  }
  return `${form.type}://${credentials}${hostPart}:${Number(form.port)}`;
}
