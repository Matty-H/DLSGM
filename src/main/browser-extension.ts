import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import type { BrowserExtensionStatus, WishlistAddResult } from '../shared/ipc-types';
import { isGameId } from '../shared/game-source';

/**
 * Extension Chrome (dossier `extension/`) qui relie la navigation sur DLsite
 * à DLSGM : bouton « Ajouter à DLSGM » (liste de souhaits) sur les pages et
 * les listes, avec l'état de chaque œuvre (souhaits, bibliothèque).
 *
 * Pas de Chrome Web Store : DLSGM copie l'extension dans son dossier de
 * données (`installExtension`) et la retire (`uninstallExtension`) ; Chrome
 * ne permet de charger qu'à la main une extension non publiée (mode
 * développeur › « Charger l'extension non empaquetée »).
 *
 * Elle parle à un petit serveur HTTP local, ouvert seulement tant que
 * l'extension est installée : 127.0.0.1 uniquement, jeton secret généré à
 * l'installation (écrit dans le `config.json` de l'extension, comparé en
 * temps constant), origine `chrome-extension://` exigée, `Host` vérifié
 * (pas de DNS rebinding), aucun en-tête CORS (une page web ne lit jamais
 * une réponse). Il ne fait que : `/ping`, `/state`, `/wishlist`.
 */

export const BRIDGE_PORTS = Array.from({ length: 10 }, (_, i) => 47823 + i);
const MAX_IDS = 200;
const MAX_BODY = 64 * 1024;
const EXTENSION_FILES = ['manifest.json', 'background.js', 'content.js', 'content.css', 'icon.png'];

export type WorkState = 'library' | 'wishlist' | null;

export interface BridgeDeps {
  /** Jeton attendu dans `X-DLSGM-Token`. */
  token: () => string | null;
  version: string;
  /** Version de l'extension installée sur disque (manifest.json). */
  extensionVersion?: () => string | null;
  states: (ids: string[]) => Promise<Record<string, WorkState>>;
  addToWishlist: (id: string) => Promise<WishlistAddResult>;
  /** Appelé à chaque requête authentifiée (dernière vue de l'extension). */
  onSeen?: () => void;
}

/** Comparaison en temps constant de deux textes. */
export function sameToken(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function readJson(request: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('too large'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (error) {
        reject(error);
      }
    });
    request.on('error', reject);
  });
}

/** Gestionnaire des requêtes (séparé du serveur pour les tests). */
export function createBridgeHandler(deps: BridgeDeps, getPort: () => number): http.RequestListener {
  const send = (response: http.ServerResponse, status: number, body: unknown) => {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(body));
  };
  return async (request, response) => {
    try {
      // Anti DNS rebinding : seul l'hôte local, sur le bon port.
      const host = request.headers.host ?? '';
      if (host !== `127.0.0.1:${getPort()}`) return send(response, 403, { error: 'host' });
      // Une extension envoie son origine ; une page web ne peut pas l'imiter.
      const origin = request.headers.origin;
      if (origin !== undefined && !origin.startsWith('chrome-extension://')) return send(response, 403, { error: 'origin' });
      const token = deps.token();
      const given = request.headers['x-dlsgm-token'];
      if (!token || typeof given !== 'string' || !sameToken(given, token)) return send(response, 401, { error: 'token' });
      deps.onSeen?.();

      // `extensionVersion` : celle des fichiers sur disque ; l'extension se recharge si la sienne diffère.
      if (request.method === 'GET' && request.url === '/ping') {
        return send(response, 200, { app: 'DLSGM', version: deps.version, extensionVersion: deps.extensionVersion?.() ?? null });
      }
      if (request.method !== 'POST') return send(response, 404, { error: 'not found' });

      const body = await readJson(request) as { ids?: unknown; id?: unknown };
      if (request.url === '/state') {
        if (!Array.isArray(body.ids) || body.ids.length > MAX_IDS) return send(response, 400, { error: 'ids' });
        const ids = [...new Set(body.ids.filter((id): id is string => typeof id === 'string' && /^[A-Z]{2}\d{6,9}$/.test(id) && isGameId(id)))];
        return send(response, 200, { states: await deps.states(ids) });
      }
      if (request.url === '/wishlist') {
        if (typeof body.id !== 'string' || !/^[A-Z]{2}\d{6,9}$/.test(body.id) || !isGameId(body.id)) return send(response, 400, { error: 'id' });
        return send(response, 200, await deps.addToWishlist(body.id));
      }
      return send(response, 404, { error: 'not found' });
    } catch {
      // Jamais le message d'erreur : il peut porter des chemins.
      send(response, 500, { error: 'internal' });
    }
  };
}

/** Serveur local ; premier port libre de `BRIDGE_PORTS`. */
export class BrowserBridge {
  private server: http.Server | null = null;
  private port = 0;
  lastSeen: number | null = null;

  constructor(private deps: BridgeDeps) {}

  get running(): boolean {
    return this.server !== null;
  }

  async start(): Promise<void> {
    if (this.server) return;
    const handler = createBridgeHandler({ ...this.deps, onSeen: () => { this.lastSeen = Date.now(); } }, () => this.port);
    for (const port of BRIDGE_PORTS) {
      const server = http.createServer(handler);
      const listening = await new Promise<boolean>(resolve => {
        server.once('error', () => resolve(false));
        server.listen(port, '127.0.0.1', () => resolve(true));
      });
      if (listening) {
        this.server = server;
        this.port = port;
        return;
      }
    }
    throw new Error('no free port');
  }

  stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.lastSeen = null;
    if (!server) return Promise.resolve();
    return new Promise(resolve => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
}

// --- Installation de l'extension ------------------------------------------------

function configFile(folder: string): string {
  return path.join(folder, 'config.json');
}

export function isExtensionInstalled(folder: string): boolean {
  return fs.existsSync(configFile(folder)) && fs.existsSync(path.join(folder, 'manifest.json'));
}

export function readExtensionToken(folder: string): string | null {
  try {
    const { token } = JSON.parse(fs.readFileSync(configFile(folder), 'utf8')) as { token?: unknown };
    return typeof token === 'string' && token.length >= 32 ? token : null;
  } catch {
    return null;
  }
}

/**
 * Copie l'extension de `source` vers `folder` avec un jeton neuf (une
 * réinstallation invalide donc l'ancienne copie). Ne touche qu'à ses propres
 * fichiers.
 */
export function installExtension(source: string, folder: string): string {
  fs.mkdirSync(folder, { recursive: true });
  for (const file of EXTENSION_FILES) fs.copyFileSync(path.join(source, file), path.join(folder, file));
  const token = crypto.randomBytes(32).toString('hex');
  const target = configFile(folder);
  fs.writeFileSync(`${target}.tmp`, JSON.stringify({ token }));
  fs.renameSync(`${target}.tmp`, target);
  return token;
}

/** Version déclarée par le manifest de l'extension copiée dans `folder`. */
export function installedExtensionVersion(folder: string): string | null {
  try {
    const { version } = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8')) as { version?: unknown };
    return typeof version === 'string' ? version : null;
  } catch {
    return null;
  }
}

/**
 * Mise à jour de l'extension installée : recopie les fichiers de DLSGM s'ils
 * ont changé (jeton conservé). Renvoie true si quelque chose a été remplacé.
 * Chrome ne surveille pas le dossier : l'extension se recharge d'elle-même en
 * voyant, au `/ping`, une `extensionVersion` différente de la sienne — il faut
 * donc changer la `version` du manifest à chaque modification des fichiers.
 */
export function syncExtension(source: string, folder: string): boolean {
  if (!isExtensionInstalled(folder)) return false;
  let changed = false;
  for (const file of EXTENSION_FILES) {
    const from = path.join(source, file);
    const to = path.join(folder, file);
    const current = fs.existsSync(to) ? fs.readFileSync(to) : null;
    if (current && current.equals(fs.readFileSync(from))) continue;
    fs.copyFileSync(from, to);
    changed = true;
  }
  return changed;
}

/** Retire l'extension (ses fichiers connus et le dossier s'il est vide) ; jamais un autre fichier. */
export function uninstallExtension(folder: string): void {
  for (const file of [...EXTENSION_FILES, 'config.json', 'config.json.tmp']) fs.rmSync(path.join(folder, file), { force: true });
  try {
    fs.rmdirSync(folder);
  } catch {
    // contient autre chose : on le laisse
  }
}

export function extensionStatus(folder: string, bridge: BrowserBridge): BrowserExtensionStatus {
  return { installed: isExtensionInstalled(folder), running: bridge.running, folder, lastSeen: bridge.lastSeen };
}
