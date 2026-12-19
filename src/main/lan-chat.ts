import * as crypto from 'crypto';
import * as dgram from 'dgram';
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import { tm } from './i18n';
import { broadcastAddresses } from './lan-share';
import type { ChatEvent, ChatMessage, ChatPeer, ChatStatus } from '../shared/ipc-types';

/**
 * Discussion en réseau local. Chaque DLSGM ouvert sert son propre salon (HTTP
 * sur `CHAT_PORT`, sans code, indépendant de la réception de jeux) et répond à
 * la découverte UDP : les autres PC le trouvent tout seuls et s'y connectent
 * d'un clic. Les membres reçoivent les messages par un flux SSE (HTTP, sans
 * dépendance) et en envoient par POST. Le salon numérote les messages (`n`),
 * seule source de vérité : un membre ne montre un message que lorsque le salon
 * le lui renvoie. Rien n'est chiffré ni authentifié : réseau de confiance
 * seulement, et le salon se coupe d'un interrupteur.
 *
 * Une API locale facultative (127.0.0.1, jeton, mode développeur) laisse une
 * session Claude Code lire et écrire dans la discussion, à la place du relais
 * du skill lan-peer.
 */

// Hors de 47823–47832, la plage que le pont de l'extension Chrome (browser-extension.ts) prend en premier libre.
export const CHAT_API_PORT = 47833;
export const CHAT_PORT = 47834;
export const CHAT_DISCOVERY_PORT = 47835;
const CHAT_DISCOVERY_MAGIC = 'DLSGM_CHAT_DISCOVER_1';
const DISCOVERY_WINDOW_MS = 1000;
const SEARCH_MS = 5000;
const MAX_FAILURES = 3;
export const MAX_TEXT = 4000;
const MAX_NAME = 40;
const MAX_HISTORY = 500;
const MAX_SUBSCRIBERS = 16;
const MAX_BODY = 16 * 1024;
const HEARTBEAT_MS = 20_000;
const CLIENT_SILENCE_MS = 60_000;
const RECONNECT_MS = 3000;
const MAX_WAIT_S = 60;

/** Texte d'un message : sans caractères de contrôle (sauf retour à la ligne), borné. */
export function sanitizeText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '').trim();
  return text ? text.slice(0, MAX_TEXT) : null;
}

/** Nom affiché d'un participant : une ligne, borné ; `fallback` s'il est vide. */
export function sanitizeName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  // eslint-disable-next-line no-control-regex
  const name = value.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  return name || fallback;
}

/** Extrait les objets JSON des blocs `data:` complets d'un flux SSE ; renvoie aussi le reste non terminé. */
export function parseSse(buffer: string): { events: unknown[]; rest: string } {
  const events: unknown[] = [];
  let rest = buffer;
  for (;;) {
    const end = rest.indexOf('\n\n');
    if (end === -1) break;
    const block = rest.slice(0, end);
    rest = rest.slice(end + 2);
    const data = block.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
    if (!data) continue;
    try {
      events.push(JSON.parse(data));
    } catch {
      // bloc illisible : ignoré
    }
  }
  return { events, rest };
}

function isMessage(value: unknown): value is ChatMessage {
  const m = value as ChatMessage;
  return !!m && Number.isInteger(m.n) && typeof m.ts === 'number' && typeof m.from === 'string' && typeof m.text === 'string';
}

function readBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('invalid json'));
      }
    });
    req.on('error', reject);
  });
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(data) });
  res.end(data);
}

export interface LanChatDeps {
  /** Fichier d'état (historique du salon, jeton de l'API locale). */
  dataFile: string;
  /** Fichier lu par les scripts de l'IA : port et jeton de l'API locale (présent seulement quand elle est activée). */
  apiInfoFile: string;
  deviceName: () => string;
  emit: (event: ChatEvent) => void;
  apiPort?: number;
  /** Ports du salon et de sa découverte (tests : ports libres). */
  chatPort?: number;
  discoveryPort?: number;
  /** Tests : adresses (hôte + port UDP) interrogées en plus du broadcast, pour des instances sur une même machine. */
  discoveryTargets?: { host: string; port: number }[];
  /** Délais (tests : courts). */
  reconnectMs?: number;
  searchMs?: number;
}

interface Client {
  host: string;
  port: number;
  label: string;
  req: http.ClientRequest | null;
  timer: NodeJS.Timeout | null;
  lastN: number;
  stopped: boolean;
  /** Échecs de connexion d'affilée : au-delà de MAX_FAILURES, le salon est considéré perdu et ce PC en reprend l'hébergement. */
  failures: number;
  /** Messages écrits dans le salon que ce PC hébergeait avant de rejoindre celui-ci : à y reposter, sinon ils seraient perdus. */
  carry: ChatMessage[];
  forwarding?: boolean;
  /** Identité du salon (exécution de l'hôte) dont viennent `lastN` et le journal : un hôte relancé renumérote. */
  room?: string;
}

/** Entre deux salons, celui qui a le plus de membres garde l'hébergement ; à égalité, le plus petit identifiant (même réponse sur tous les PC). */
export function outranks(a: { id: string; members: number }, b: { id: string; members: number }): boolean {
  return a.members !== b.members ? a.members > b.members : a.id < b.id;
}

export class LanChat {
  private hostLog: ChatMessage[] = [];
  private nextN = 1;
  private memberLog: ChatMessage[] = [];
  private subscribers = new Map<http.ServerResponse, string>();
  private client: Client | null = null;
  private connected = false;
  private error: string | undefined;
  private api = { enabled: false, token: '' };
  private apiServer: http.Server | null = null;
  private epoch = crypto.randomUUID();
  private waiters = new Set<() => void>();
  private saveTimer: NodeJS.Timeout | null = null;
  private apiPort: number;
  private chatPort: number;
  private discoveryPort: number;
  /** Ce PC sert son salon et répond à la découverte (par défaut oui ; interrupteur de l'onglet). */
  private enabled = true;
  private server: http.Server | null = null;
  private responder: dgram.Socket | null = null;
  private serverError: string | undefined;
  /** Identité de cette exécution : départage deux salons et évite de se trouver soi-même. */
  private readonly instanceId = crypto.randomUUID();
  private searchTimer: NodeJS.Timeout | null = null;
  private searching = false;
  /** Le salon rejoint a déjà répondu : son journal vaut la peine d'être repris si on en prend la suite. */
  private connectedOnce = false;
  private reconnectMs: number;
  /** Premier numéro écrit dans le salon que ce PC héberge en ce moment (l'historique d'avant est déjà connu des autres ou ancien). */
  private hostedFrom = 1;

  constructor(private deps: LanChatDeps) {
    this.apiPort = deps.apiPort ?? CHAT_API_PORT;
    this.chatPort = deps.chatPort ?? CHAT_PORT;
    this.discoveryPort = deps.discoveryPort ?? CHAT_DISCOVERY_PORT;
    this.reconnectMs = deps.reconnectMs ?? RECONNECT_MS;
    this.load();
    this.hostedFrom = this.nextN;
  }

  // ---------------------------------------------------------------------
  // État
  // ---------------------------------------------------------------------

  private load(): void {
    try {
      const raw = JSON.parse(fs.readFileSync(this.deps.dataFile, 'utf8')) as { nextN?: number; log?: unknown[]; enabled?: boolean; api?: { enabled?: boolean; token?: string } };
      this.enabled = raw.enabled !== false;
      this.hostLog = (raw.log ?? []).filter(isMessage).slice(-MAX_HISTORY);
      const last = this.hostLog.length ? this.hostLog[this.hostLog.length - 1].n : 0;
      this.nextN = Math.max(Number.isInteger(raw.nextN) ? (raw.nextN as number) : 1, last + 1);
      if (typeof raw.api?.token === 'string' && raw.api.token.length >= 16) this.api.token = raw.api.token;
      this.api.enabled = raw.api?.enabled === true && !!this.api.token;
    } catch {
      // premier lancement ou fichier illisible : on repart de zéro
    }
  }

  private save(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, 500);
  }

  private saveNow(): void {
    try {
      fs.mkdirSync(path.dirname(this.deps.dataFile), { recursive: true });
      const tmp = this.deps.dataFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ nextN: this.nextN, log: this.hostLog, enabled: this.enabled, api: this.api }));
      fs.renameSync(tmp, this.deps.dataFile);
    } catch (error) {
      console.warn('Historique de la discussion LAN non écrit:', (error as Error).message);
    }
  }

  private role(): ChatStatus['role'] {
    if (this.client) return 'member';
    return this.server ? 'host' : 'off';
  }

  private log(): ChatMessage[] {
    return this.client ? this.memberLog : this.hostLog;
  }

  status(): ChatStatus {
    const role = this.role();
    return {
      role,
      connected: role === 'member' ? this.connected : role === 'host',
      peerLabel: this.client?.label,
      members: [...this.subscribers.values()],
      deviceName: this.deps.deviceName(),
      apiEnabled: this.api.enabled,
      apiPort: this.apiPort,
      enabled: this.enabled,
      ...(this.error || this.serverError ? { error: this.error ?? this.serverError } : {})
    };
  }

  messages(): ChatMessage[] {
    return [...this.log()];
  }

  /** À rappeler quand quelque chose qui change `status()` s'est produit (réception ouverte/fermée...). */
  refreshStatus(): void {
    this.emit({ type: 'status', status: this.status() });
  }

  /** Prévient l'interface. Un échec (fenêtre détruite...) ne doit jamais empêcher un message d'être enregistré et diffusé. */
  private emit(event: ChatEvent): void {
    try {
      this.deps.emit(event);
    } catch (error) {
      console.warn('Discussion LAN, interface non prévenue:', (error as Error).message);
    }
  }

  private wake(): void {
    for (const waiter of [...this.waiters]) waiter();
  }

  private pushMessage(list: ChatMessage[], message: ChatMessage): void {
    list.push(message);
    if (list.length > MAX_HISTORY) list.splice(0, list.length - MAX_HISTORY);
    this.emit({ type: 'message', message });
    this.wake();
  }

  // ---------------------------------------------------------------------
  // Salon (ce PC a ouvert la réception)
  // ---------------------------------------------------------------------

  private hostAppend(from: string, text: string): ChatMessage {
    const message: ChatMessage = { n: this.nextN++, ts: Date.now(), from, text };
    this.pushMessage(this.hostLog, message);
    const frame = `data: ${JSON.stringify(message)}\n\n`;
    for (const res of this.subscribers.keys()) res.write(frame);
    // Écrit tout de suite : un DLSGM tué juste après perdrait le message et, relancé, en réutiliserait le numéro.
    this.saveNow();
    return message;
  }

  /** Ouvre le salon de ce PC (si l'interrupteur est sur « visible ») : serveur HTTP + réponse à la découverte. */
  async start(): Promise<void> {
    if (!this.enabled || this.server) return;
    this.serverError = undefined;
    const server = http.createServer((req, res) => {
      this.handleRequest(req, res, new URL(req.url ?? '/', 'http://localhost')).catch(() => {
        if (!res.headersSent) json(res, 500, { error: tm('Erreur interne du receveur.') });
      });
    });
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', (error: NodeJS.ErrnoException) => reject(new Error(error.code === 'EADDRINUSE' ? tm('Le port {port} est déjà utilisé.', { port: this.chatPort }) : error.message)));
        server.listen(this.chatPort, '0.0.0.0', () => resolve());
      });
    } catch (error) {
      this.serverError = (error as Error).message;
      this.refreshStatus();
      return;
    }
    server.on('error', error => console.warn('Salon de discussion LAN:', error.message));
    this.server = server;
    this.startResponder();
    // Un seul salon par réseau : on cherche en continu les autres DLSGM pour se ranger sous le même hôte.
    const every = this.deps.searchMs ?? SEARCH_MS;
    this.searchTimer = setInterval(() => void this.search(), every);
    setTimeout(() => void this.search(), Math.min(every, 1000)).unref();
    this.refreshStatus();
  }

  /** Ferme le salon : les membres sont déconnectés et ce PC n'est plus découvrable. */
  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (this.searchTimer) clearInterval(this.searchTimer);
    this.searchTimer = null;
    if (this.client) {
      this.stopClient();
      this.memberLog = [];
      this.emit({ type: 'reset' });
    }
    this.responder?.close();
    this.responder = null;
    for (const res of [...this.subscribers.keys()]) res.end();
    this.subscribers.clear();
    if (server) {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
    this.refreshStatus();
  }

  async setEnabled(enabled: boolean): Promise<ChatStatus> {
    this.enabled = enabled;
    if (enabled) await this.start();
    else {
      this.serverError = undefined;
      await this.stop();
    }
    this.saveNow();
    return this.status();
  }

  private startResponder(): void {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    socket.on('message', (message, remote) => {
      if (message.toString('utf8') !== CHAT_DISCOVERY_MAGIC || !this.server) return;
      // `role` et `members` servent aux autres PC à savoir qui garde l'hébergement (voir `outranks`).
      const reply = { app: 'DLSGM-CHAT', name: this.deps.deviceName(), port: this.chatPort, id: this.instanceId, role: this.role(), members: this.subscribers.size };
      socket.send(JSON.stringify(reply), remote.port, remote.address);
    });
    socket.on('error', error => {
      console.warn('Découverte de la discussion LAN indisponible:', error.message);
      socket.close();
      if (this.responder === socket) this.responder = null;
    });
    socket.bind(this.discoveryPort);
    this.responder = socket;
  }

  /** Cherche les salons des autres DLSGM du réseau (broadcast UDP). */
  discoverPeers(): Promise<ChatPeer[]> {
    return new Promise(resolve => {
      const peers = new Map<string, ChatPeer>();
      const socket = dgram.createSocket('udp4');
      const finish = () => {
        try {
          socket.close();
        } catch {
          // déjà fermée
        }
        resolve([...peers.values()]);
      };
      socket.on('message', (message, remote) => {
        try {
          const reply = JSON.parse(message.toString('utf8')) as Record<string, unknown>;
          if (reply.app !== 'DLSGM-CHAT' || typeof reply.port !== 'number' || typeof reply.id !== 'string' || reply.id === this.instanceId) return;
          const name = typeof reply.name === 'string' ? sanitizeName(reply.name, remote.address) : remote.address;
          const members = Number.isInteger(reply.members) ? (reply.members as number) : 0;
          peers.set(`${remote.address}:${reply.port}`, { name, host: remote.address, port: reply.port, id: reply.id.slice(0, 64), role: reply.role === 'host' ? 'host' : 'member', members });
        } catch {
          // réponse étrangère : ignorée
        }
      });
      socket.on('error', error => {
        console.warn('Découverte de la discussion LAN:', error.message);
        finish();
      });
      socket.bind(0, () => {
        socket.setBroadcast(true);
        for (const address of broadcastAddresses()) {
          socket.send(CHAT_DISCOVERY_MAGIC, this.discoveryPort, address, error => {
            if (error) console.warn(`Broadcast vers ${address}:`, error.message);
          });
        }
        for (const target of this.deps.discoveryTargets ?? []) socket.send(CHAT_DISCOVERY_MAGIC, target.port, target.host);
        setTimeout(finish, DISCOVERY_WINDOW_MS);
      });
    });
  }

  /**
   * Un seul salon par réseau. Tant que ce PC héberge, il cherche les autres :
   * s'il en trouve un qui a priorité (`outranks`), il le rejoint. Les membres
   * ne cherchent pas : si leur hôte disparaît, `fail` leur rend l'hébergement
   * et c'est cette recherche qui les regroupe de nouveau sous un seul hôte.
   */
  private async search(): Promise<void> {
    if (this.searching || this.client || !this.server) return;
    this.searching = true;
    try {
      const peers = await this.discoverPeers();
      if (this.client || !this.server) return;
      const me = { id: this.instanceId, members: this.subscribers.size };
      let best: ChatPeer | null = null;
      for (const peer of peers) if (peer.role === 'host' && outranks(peer, best ?? me)) best = peer;
      if (best) this.join(best.host, best.port, best.name);
    } catch (error) {
      console.warn('Recherche du salon LAN:', (error as Error).message);
    } finally {
      this.searching = false;
    }
  }

  /** Ce PC reprend l'hébergement (le salon rejoint a disparu) en gardant ce qu'il en avait lu. */
  private becomeHost(): void {
    const adopted = this.connectedOnce ? this.memberLog.slice(-MAX_HISTORY) : [];
    this.stopClient();
    if (adopted.length > 0) {
      this.hostLog = adopted;
      this.nextN = adopted[adopted.length - 1].n + 1;
      this.hostedFrom = this.nextN;
      this.save();
    }
    this.memberLog = [];
    this.error = undefined;
    this.epoch = crypto.randomUUID();
    this.emit({ type: 'reset' });
    this.refreshStatus();
  }

  /** Routes `/dlsgm/chat/*` du salon de ce PC. */
  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> {
    if (!url.pathname.startsWith('/dlsgm/chat/')) {
      json(res, 404, { error: tm('Route inconnue.') });
      return true;
    }
    const name = sanitizeName(safeDecode(req.headers['x-dlsgm-name']), 'PC');

    // Membre du salon d'un autre PC : ce PC n'en tient plus (ceux qui s'y connectent vont chez le vrai hôte).
    if (this.client) {
      json(res, 503, { error: tm("Ce PC n'héberge pas le salon.") });
      return true;
    }

    if (req.method === 'GET' && url.pathname === '/dlsgm/chat/stream') {
      if (this.subscribers.size >= MAX_SUBSCRIBERS) {
        json(res, 503, { error: tm('Trop de participants.') });
        return true;
      }
      // Un membre qui revient d'un autre salon (ou d'une exécution précédente de celui-ci) repart de zéro :
      // les numéros ne se comparent qu'à l'intérieur d'un même salon.
      const since = url.searchParams.get('room') === this.instanceId ? Number(url.searchParams.get('since')) || 0 : 0;
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-dlsgm-room': this.instanceId });
      for (const message of this.hostLog) if (message.n > since) res.write(`data: ${JSON.stringify(message)}\n\n`);
      res.write(': ok\n\n');
      this.subscribers.set(res, name);
      const beat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
      res.on('close', () => {
        clearInterval(beat);
        if (this.subscribers.delete(res)) this.refreshStatus();
      });
      this.refreshStatus();
      return true;
    }

    if (req.method === 'POST' && url.pathname === '/dlsgm/chat/message') {
      let body: unknown;
      try {
        body = await readBody(req);
      } catch {
        json(res, 400, { error: tm('Message invalide.') });
        return true;
      }
      const text = sanitizeText((body as { text?: unknown })?.text);
      if (!text) {
        json(res, 400, { error: tm('Message invalide.') });
        return true;
      }
      json(res, 200, { n: this.hostAppend(name, text).n });
      return true;
    }

    json(res, 404, { error: tm('Route inconnue.') });
    return true;
  }

  // ---------------------------------------------------------------------
  // Membre (ce PC rejoint le salon d'un autre)
  // ---------------------------------------------------------------------

  join(host: string, port: number, label?: string): ChatStatus {
    if (typeof host !== 'string' || !/^[a-zA-Z0-9.\-]{1,253}$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error(tm('Adresse invalide.'));
    // Ce que ce PC a reçu en hébergeant n'existe que chez lui : il le repostera chez le nouvel hôte.
    const carry = this.client ? [] : this.hostLog.filter(message => message.n >= this.hostedFrom);
    this.stopClient();
    // Ceux qui étaient dans le salon de ce PC le quittent : leur recherche les mènera au nouvel hôte.
    for (const res of [...this.subscribers.keys()]) res.end();
    this.subscribers.clear();
    this.error = undefined;
    this.memberLog = [];
    this.connectedOnce = false;
    this.epoch = crypto.randomUUID();
    this.client = { host, port, label: label ? sanitizeName(label, host) : `${host}:${port}`, req: null, timer: null, lastN: 0, stopped: false, failures: 0, carry };
    this.emit({ type: 'reset' });
    this.connect(this.client);
    this.refreshStatus();
    return this.status();
  }

  private stopClient(): void {
    const client = this.client;
    this.client = null;
    this.connected = false;
    if (!client) return;
    client.stopped = true;
    if (client.timer) clearTimeout(client.timer);
    client.req?.destroy();
  }

  private connect(client: Client): void {
    if (client.stopped) return;
    const req = http.request(
      {
        host: client.host,
        port: client.port,
        path: `/dlsgm/chat/stream?since=${client.lastN}${client.room ? `&room=${encodeURIComponent(client.room)}` : ''}`,
        method: 'GET',
        headers: { 'x-dlsgm-name': encodeURIComponent(this.deps.deviceName()), accept: 'text/event-stream' }
      },
      res => {
        if (res.statusCode !== 200) {
          res.resume();
          this.fail(client, tm('Le salon a refusé la connexion.'), true);
          return;
        }
        const room = res.headers['x-dlsgm-room'];
        if (typeof room === 'string' && room !== client.room) {
          // Autre salon à la même adresse (hôte relancé) : il rejoue tout son historique, qui remplace le nôtre.
          if (client.room !== undefined) {
            this.memberLog = [];
            this.emit({ type: 'reset' });
          }
          client.room = room;
          client.lastN = 0;
        }
        this.connected = true;
        this.connectedOnce = true;
        client.failures = 0;
        this.error = undefined;
        this.refreshStatus();
        if (client.carry.length > 0) void this.forwardCarry(client);
        let buffer = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          req.setTimeout(CLIENT_SILENCE_MS);
          const parsed = parseSse((buffer + chunk).replace(/\r\n/g, '\n'));
          buffer = parsed.rest;
          for (const event of parsed.events) {
            if (!isMessage(event) || event.n <= client.lastN) continue;
            const message: ChatMessage = { n: event.n, ts: event.ts, from: sanitizeName(event.from, 'PC'), text: event.text.slice(0, MAX_TEXT) };
            client.lastN = message.n;
            this.pushMessage(this.memberLog, message);
          }
        });
        res.on('close', () => this.fail(client, tm('Connexion au salon perdue.'), true));
      }
    );
    client.req = req;
    req.setTimeout(CLIENT_SILENCE_MS, () => req.destroy());
    req.on('error', error => this.fail(client, error.message, true));
    req.end();
  }

  private fail(client: Client, reason: string, retry: boolean): void {
    // Une réessai est déjà programmé : cet échec est le même (erreur puis fermeture), à ne compter qu'une fois.
    if (client.stopped || this.client !== client || client.timer) return;
    client.req?.destroy();
    client.req = null;
    this.connected = false;
    this.error = reason;
    client.failures++;
    if (retry && client.failures < MAX_FAILURES) {
      client.timer = setTimeout(() => {
        client.timer = null;
        this.connect(client);
      }, this.reconnectMs);
    } else {
      // Salon perdu : on en prend la suite ; la recherche regroupera ensuite tout le monde sous un seul hôte.
      this.becomeHost();
      return;
    }
    this.refreshStatus();
  }

  /** Reposte, dans l'ordre et sous leur nom d'origine, les messages du salon que ce PC hébergeait ; ce qui échoue sera retenté à la reconnexion. */
  private async forwardCarry(client: Client): Promise<void> {
    if (client.forwarding) return;
    client.forwarding = true;
    try {
      await this.forwardCarryNow(client);
    } finally {
      client.forwarding = false;
    }
  }

  private async forwardCarryNow(client: Client): Promise<void> {
    while (client.carry.length > 0 && this.client === client && this.connected) {
      const message = client.carry[0];
      try {
        await this.postToHost(client, message.text, message.from);
      } catch {
        return;
      }
      client.carry.shift();
    }
    if (this.client === client && client.carry.length === 0) this.hostedFrom = this.nextN;
  }

  private postToHost(client: Client, text: string, from: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const data = JSON.stringify({ text });
      const req = http.request(
        {
          host: client.host,
          port: client.port,
          path: '/dlsgm/chat/message',
          method: 'POST',
          headers: { 'x-dlsgm-name': encodeURIComponent(from), 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) },
          timeout: 10_000
        },
        res => {
          res.resume();
          res.on('end', () => (res.statusCode === 200 ? resolve() : reject(new Error(tm("Le salon n'a pas accepté le message.")))));
        }
      );
      req.on('timeout', () => req.destroy(new Error(tm('Le salon ne répond pas.'))));
      req.on('error', reject);
      req.end(data);
    });
  }

  // ---------------------------------------------------------------------
  // Envoi (interface et API locale)
  // ---------------------------------------------------------------------

  async send(rawText: unknown, from?: string): Promise<void> {
    const text = sanitizeText(rawText);
    if (!text) throw new Error(tm('Message vide.'));
    const name = sanitizeName(from, this.deps.deviceName());
    if (this.client) {
      if (!this.connected) throw new Error(tm('Pas connecté au salon.'));
      await this.postToHost(this.client, text, name);
      return;
    }
    if (!this.server) throw new Error(tm('Rends ce PC visible sur le réseau ou rejoins le salon d\'un autre PC pour discuter.'));
    this.hostAppend(name, text);
  }

  // ---------------------------------------------------------------------
  // API locale pour l'IA
  // ---------------------------------------------------------------------

  async setApiEnabled(enabled: boolean): Promise<ChatStatus> {
    if (enabled) {
      if (!this.api.token) this.api.token = crypto.randomBytes(24).toString('hex');
      await this.startApi();
      this.api.enabled = true;
      fs.mkdirSync(path.dirname(this.deps.apiInfoFile), { recursive: true });
      fs.writeFileSync(this.deps.apiInfoFile, JSON.stringify({ port: this.apiPort, token: this.api.token }));
    } else {
      this.api.enabled = false;
      await this.stopApi();
      // Le jeton ne sert plus : un nouveau sera tiré à la prochaine activation.
      this.api.token = '';
      fs.rmSync(this.deps.apiInfoFile, { force: true });
    }
    this.saveNow();
    this.refreshStatus();
    return this.status();
  }

  /** Relance l'API si elle était activée à la dernière fermeture. */
  async resumeApi(): Promise<void> {
    if (!this.api.enabled) return;
    try {
      await this.startApi();
      fs.mkdirSync(path.dirname(this.deps.apiInfoFile), { recursive: true });
      fs.writeFileSync(this.deps.apiInfoFile, JSON.stringify({ port: this.apiPort, token: this.api.token }));
    } catch (error) {
      this.api.enabled = false;
      console.warn('API locale de la discussion non relancée:', (error as Error).message);
    }
  }

  /** Une seule ouverture à la fois : deux demandes simultanées (reprise au lancement + clic) partagent la même. */
  private apiStarting: Promise<void> | null = null;

  private startApi(): Promise<void> {
    if (this.apiServer) return Promise.resolve();
    this.apiStarting ??= this.openApiServer().finally(() => {
      this.apiStarting = null;
    });
    return this.apiStarting;
  }

  private async openApiServer(): Promise<void> {
    const server = http.createServer((req, res) => {
      this.handleApi(req, res).catch(() => json(res, 500, { error: 'internal' }));
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', (error: NodeJS.ErrnoException) => reject(new Error(error.code === 'EADDRINUSE' ? tm('Le port {port} est déjà utilisé.', { port: this.apiPort }) : error.message)));
      server.listen(this.apiPort, '127.0.0.1', () => resolve());
    });
    server.on('error', error => console.warn('API locale de la discussion:', error.message));
    this.apiServer = server;
  }

  private async stopApi(): Promise<void> {
    const server = this.apiServer;
    this.apiServer = null;
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    this.wake();
  }

  private apiAuthorized(req: http.IncomingMessage): boolean {
    const given = Buffer.from(String(req.headers.authorization ?? ''));
    const expected = Buffer.from(`Bearer ${this.api.token}`);
    return this.api.token !== '' && given.length === expected.length && crypto.timingSafeEqual(given, expected);
  }

  private async handleApi(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    // Un navigateur ne doit pas pouvoir piloter l'API depuis une page web (Host/Origin inattendus).
    if (req.headers.origin) return json(res, 403, { error: 'forbidden' });
    if (!this.apiAuthorized(req)) return json(res, 401, { error: 'unauthorized' });
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/status') return json(res, 200, { ...this.status(), epoch: this.epoch });

    if (req.method === 'GET' && url.pathname === '/messages') {
      const after = Number(url.searchParams.get('after')) || 0;
      const wait = Math.min(Math.max(Number(url.searchParams.get('wait')) || 0, 0), MAX_WAIT_S);
      const pick = () => this.log().filter(m => m.n > after);
      if (pick().length === 0 && wait > 0) {
        await new Promise<void>(resolve => {
          const done = () => {
            clearTimeout(timer);
            this.waiters.delete(done);
            resolve();
          };
          const timer = setTimeout(done, wait * 1000);
          this.waiters.add(done);
          req.on('close', done);
        });
      }
      return json(res, 200, { epoch: this.epoch, messages: pick() });
    }

    if (req.method === 'POST' && url.pathname === '/messages') {
      let body: { text?: unknown; name?: unknown };
      try {
        body = (await readBody(req)) as typeof body;
      } catch {
        return json(res, 400, { error: 'invalid body' });
      }
      const from = sanitizeName(body?.name, `Claude (${this.deps.deviceName()})`);
      try {
        await this.send(body?.text, from);
      } catch (error) {
        return json(res, 409, { error: (error as Error).message });
      }
      return json(res, 200, { ok: true });
    }

    json(res, 404, { error: 'not found' });
  }

  async shutdown(): Promise<void> {
    this.stopClient();
    await this.stop();
    await this.stopApi();
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.saveNow();
  }
}

function safeDecode(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return '';
  }
}
