import * as crypto from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import { tm } from './i18n';
import type { ChatEvent, ChatMessage, ChatStatus } from '../shared/ipc-types';

/**
 * Discussion en réseau local. Le PC dont la réception est ouverte (voir
 * lan-share.ts) est le salon : les autres s'y connectent avec le même code à
 * 6 chiffres, reçoivent les messages par un flux SSE (HTTP, sans dépendance)
 * et en envoient par POST. Le salon numérote les messages (`n`), seule source
 * de vérité : un membre ne montre un message que lorsque le salon le lui
 * renvoie.
 *
 * Une API locale facultative (127.0.0.1, jeton) laisse une session Claude
 * Code lire et écrire dans la discussion, à la place du relais du skill
 * lan-peer.
 */

export const CHAT_API_PORT = 47823;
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
  /** La réception réseau est ouverte : ce PC est le salon. */
  hostOpen: () => boolean;
  emit: (event: ChatEvent) => void;
  apiPort?: number;
}

interface Client {
  host: string;
  port: number;
  code: string;
  label: string;
  req: http.ClientRequest | null;
  timer: NodeJS.Timeout | null;
  lastN: number;
  stopped: boolean;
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

  constructor(private deps: LanChatDeps) {
    this.apiPort = deps.apiPort ?? CHAT_API_PORT;
    this.load();
  }

  // ---------------------------------------------------------------------
  // État
  // ---------------------------------------------------------------------

  private load(): void {
    try {
      const raw = JSON.parse(fs.readFileSync(this.deps.dataFile, 'utf8')) as { nextN?: number; log?: unknown[]; api?: { enabled?: boolean; token?: string } };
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
      fs.writeFileSync(tmp, JSON.stringify({ nextN: this.nextN, log: this.hostLog, api: this.api }));
      fs.renameSync(tmp, this.deps.dataFile);
    } catch (error) {
      console.warn('Historique de la discussion LAN non écrit:', (error as Error).message);
    }
  }

  private role(): ChatStatus['role'] {
    if (this.client) return 'member';
    return this.deps.hostOpen() ? 'host' : 'off';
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
      ...(this.error ? { error: this.error } : {})
    };
  }

  messages(): ChatMessage[] {
    return [...this.log()];
  }

  /** À rappeler quand quelque chose qui change `status()` s'est produit (réception ouverte/fermée...). */
  refreshStatus(): void {
    this.deps.emit({ type: 'status', status: this.status() });
  }

  private wake(): void {
    for (const waiter of [...this.waiters]) waiter();
  }

  private pushMessage(list: ChatMessage[], message: ChatMessage): void {
    list.push(message);
    if (list.length > MAX_HISTORY) list.splice(0, list.length - MAX_HISTORY);
    this.deps.emit({ type: 'message', message });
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
    this.save();
    return message;
  }

  /** Le salon se ferme : les membres sont déconnectés. */
  onHostStopped(): void {
    for (const res of [...this.subscribers.keys()]) res.end();
    this.subscribers.clear();
    this.refreshStatus();
  }

  /**
   * Routes `/dlsgm/chat/*` de la réception (le code a déjà été vérifié).
   * Renvoie faux si la route n'est pas de la discussion.
   */
  async handleRequest(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> {
    if (!url.pathname.startsWith('/dlsgm/chat/')) return false;
    const name = sanitizeName(safeDecode(req.headers['x-dlsgm-name']), 'PC');

    if (req.method === 'GET' && url.pathname === '/dlsgm/chat/stream') {
      if (this.subscribers.size >= MAX_SUBSCRIBERS) {
        json(res, 503, { error: tm('Trop de participants.') });
        return true;
      }
      const since = Number(url.searchParams.get('since')) || 0;
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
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

  join(host: string, port: number, code: string): ChatStatus {
    if (this.deps.hostOpen()) throw new Error(tm("Ferme d'abord ta réception réseau : ce PC est déjà un salon."));
    if (!/^\d{6}$/.test(code) || !host || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error(tm('Adresse ou code invalide.'));
    this.stopClient();
    this.error = undefined;
    this.memberLog = [];
    this.epoch = crypto.randomUUID();
    this.client = { host, port, code, label: `${host}:${port}`, req: null, timer: null, lastN: 0, stopped: false };
    this.deps.emit({ type: 'reset' });
    this.connect(this.client);
    this.refreshStatus();
    return this.status();
  }

  leave(): ChatStatus {
    this.stopClient();
    this.error = undefined;
    this.memberLog = [];
    this.epoch = crypto.randomUUID();
    this.deps.emit({ type: 'reset' });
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
        path: `/dlsgm/chat/stream?since=${client.lastN}`,
        method: 'GET',
        headers: { 'x-dlsgm-code': client.code, 'x-dlsgm-name': encodeURIComponent(this.deps.deviceName()), accept: 'text/event-stream' }
      },
      res => {
        if (res.statusCode !== 200) {
          res.resume();
          const refused = res.statusCode === 401;
          this.fail(client, refused ? tm('Code incorrect.') : tm('Le salon a refusé la connexion.'), !refused);
          return;
        }
        this.connected = true;
        this.error = undefined;
        this.refreshStatus();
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
    if (client.stopped || this.client !== client) return;
    client.req?.destroy();
    client.req = null;
    this.connected = false;
    this.error = reason;
    if (retry) {
      if (client.timer) clearTimeout(client.timer);
      client.timer = setTimeout(() => this.connect(client), RECONNECT_MS);
    } else {
      this.stopClient();
    }
    this.refreshStatus();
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
          headers: { 'x-dlsgm-code': client.code, 'x-dlsgm-name': encodeURIComponent(from), 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) },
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
    if (!this.deps.hostOpen()) throw new Error(tm('Ouvre la réception réseau ou rejoins le salon d\'un autre PC pour discuter.'));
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

  private async startApi(): Promise<void> {
    if (this.apiServer) return;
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
    this.onHostStopped();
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
