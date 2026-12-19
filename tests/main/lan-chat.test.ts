import fs from 'fs';
import http from 'http';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '' } }));

import { LanChat, parseSse, sanitizeName, sanitizeText } from '../../src/main/lan-chat';
import { LanShare } from '../../src/main/lan-share';
import type { ChatEvent } from '../../src/shared/ipc-types';
import { makeTempDir, removeTempDir } from '../helpers';

describe('sanitize et SSE', () => {
  it('nettoie le texte et le nom', () => {
    expect(sanitizeText('  salut\u0000 \r\nça va  ')).toBe('salut \nça va');
    expect(sanitizeText('   ')).toBeNull();
    expect(sanitizeText(42)).toBeNull();
    expect(sanitizeText('x'.repeat(5000))!.length).toBe(4000);
    expect(sanitizeName('  A\nB  ', 'PC')).toBe('A B');
    expect(sanitizeName('', 'PC')).toBe('PC');
    expect(sanitizeName('n'.repeat(100), 'PC').length).toBe(40);
  });

  it('lit les blocs complets et garde le reste', () => {
    const { events, rest } = parseSse('data: {"n":1}\n\n: ping\n\ndata: {"n":2}\n\ndata: {"n":');
    expect(events).toEqual([{ n: 1 }, { n: 2 }]);
    expect(rest).toBe('data: {"n":');
  });
});

let dir: string;
let open: { host: boolean };
let hostEvents: ChatEvent[];
let memberEvents: ChatEvent[];
let host: LanChat;
let member: LanChat;
let share: LanShare;
let port: number;
let code: string;

function make(name: string, sub: string, hostOpen: () => boolean, events: ChatEvent[], apiPort: number) {
  return new LanChat({
    dataFile: path.join(dir, sub, 'lan-chat.json'),
    apiInfoFile: path.join(dir, sub, 'lan-chat-api.json'),
    deviceName: () => name,
    hostOpen,
    emit: e => events.push(e),
    apiPort
  });
}

async function until(check: () => boolean, ms = 3000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('délai dépassé');
    await new Promise(r => setTimeout(r, 20));
  }
}

beforeEach(async () => {
  dir = makeTempDir();
  open = { host: false };
  hostEvents = [];
  memberEvents = [];
  host = make('PC-A', 'a', () => open.host, hostEvents, 47931);
  member = make('PC-B', 'b', () => false, memberEvents, 47932);
  share = new LanShare({
    getDestinationFolder: async () => dir,
    getImgCacheDir: () => dir,
    getCacheEntry: async () => undefined,
    insertCacheEntry: async () => true,
    emitProgress: () => undefined,
    emitReceiverStatus: () => undefined,
    chat: {
      handleRequest: (req, res, url) => host.handleRequest(req, res, url),
      onHostStarted: () => { open.host = true; host.refreshStatus(); },
      onHostStopped: () => { open.host = false; host.onHostStopped(); }
    }
  });
  port = 20000 + Math.floor(Math.random() * 20000);
  const status = await share.startReceiver(port);
  code = status.code!;
});

afterEach(async () => {
  await member.shutdown();
  await host.shutdown();
  await share.stopReceiver();
  removeTempDir(dir);
});

describe('discussion entre deux instances', () => {
  it('un membre reçoit les messages du salon, et le salon ceux du membre', async () => {
    await host.send('bonjour du salon');
    member.join('127.0.0.1', port, code);
    await until(() => member.status().connected);
    // L'historique d'avant la connexion est rejoué.
    await until(() => member.messages().length === 1);
    expect(member.messages()[0]).toMatchObject({ n: 1, from: 'PC-A', text: 'bonjour du salon' });

    await member.send('salut');
    await until(() => host.messages().length === 2);
    expect(host.messages()[1]).toMatchObject({ n: 2, from: 'PC-B', text: 'salut' });
    // Le membre ne montre son message que lorsque le salon le lui renvoie.
    await until(() => member.messages().length === 2);
    expect(member.messages()[1]).toMatchObject({ n: 2, from: 'PC-B' });
    expect(host.status().members).toEqual(['PC-B']);
  });

  it('refuse un mauvais code sans réessayer', async () => {
    member.join('127.0.0.1', port, code === '000000' ? '111111' : '000000');
    await until(() => member.status().error === 'Code incorrect.');
    expect(member.status().connected).toBe(false);
    expect(member.status().role).toBe('off');
  });

  it("quand le salon se rouvre avec un nouveau code, le membre s'arrête au lieu de boucler", async () => {
    member.join('127.0.0.1', port, code);
    await until(() => member.status().connected);
    await host.send('un');
    await until(() => member.messages().length === 1);
    await share.stopReceiver();
    await until(() => !member.status().connected);
    // Rouverte sur le même port : nouveau code.
    code = (await share.startReceiver(port)).code!;
    await host.send('deux');
    // Le membre garde l'ancien code : refusé, il s'arrête proprement au lieu de boucler.
    await until(() => member.status().role === 'off', 8000);
    expect(member.status().error).toBeDefined();
  });

  it('un membre ne peut pas se faire passer pour un autre PC par le corps du message', async () => {
    member.join('127.0.0.1', port, code);
    await until(() => member.status().connected);
    const body = JSON.stringify({ text: 'x', from: 'PC-A' });
    await new Promise<void>(resolve => {
      const req = http.request({ host: '127.0.0.1', port, path: '/dlsgm/chat/message', method: 'POST', headers: { 'x-dlsgm-code': code, 'x-dlsgm-name': 'Marc', 'content-length': Buffer.byteLength(body) } }, res => { res.resume(); res.on('end', () => resolve()); });
      req.end(body);
    });
    expect(host.messages()[0].from).toBe('Marc');
  });

  it("n'envoie rien quand rien n'est ouvert", async () => {
    await share.stopReceiver();
    await expect(host.send('seul')).rejects.toThrow();
  });

  it("ne rejoint pas un salon quand ce PC en est un", () => {
    expect(() => make('PC-C', 'c', () => true, [], 47933).join('127.0.0.1', port, code)).toThrow();
  });

  it("conserve l'historique du salon d'un lancement à l'autre", async () => {
    await host.send('à garder');
    await host.shutdown();
    const again = make('PC-A', 'a', () => true, [], 47931);
    expect(again.messages()).toMatchObject([{ n: 1, text: 'à garder' }]);
    await again.send('suite');
    expect(again.messages()[1].n).toBe(2);
    await again.shutdown();
  });
});

describe('API locale pour l\'IA', () => {
  function api(method: string, route: string, token: string | null, body?: unknown): Promise<{ status: number; body: any }> {
    return new Promise((resolve, reject) => {
      const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
      const req = http.request(
        { host: '127.0.0.1', port: 47931, path: route, method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(payload ? { 'content-length': payload.length } : {}) } },
        res => {
          const chunks: Buffer[] = [];
          res.on('data', c => chunks.push(c));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') }));
        }
      );
      req.on('error', reject);
      req.end(payload);
    });
  }

  it('exige le jeton, écrit son fichier, lit et poste', async () => {
    await host.setApiEnabled(true);
    const info = JSON.parse(fs.readFileSync(path.join(dir, 'a', 'lan-chat-api.json'), 'utf8')) as { port: number; token: string };
    expect(info.port).toBe(47931);

    expect((await api('GET', '/messages', null)).status).toBe(401);
    expect((await api('GET', '/messages', 'mauvais')).status).toBe(401);

    expect((await api('POST', '/messages', info.token, { text: 'hello' })).status).toBe(200);
    const read = await api('GET', '/messages?after=0', info.token);
    expect(read.body.messages).toMatchObject([{ n: 1, from: 'Claude (PC-A)', text: 'hello' }]);

    // Attente longue : rendue dès qu'un message arrive.
    const waiting = api('GET', '/messages?after=1&wait=10', info.token);
    setTimeout(() => host.send('réponse'), 100);
    expect((await waiting).body.messages).toMatchObject([{ n: 2, text: 'réponse' }]);
  });

  it('refuse les requêtes venues d\'une page web et se coupe avec le jeton', async () => {
    await host.setApiEnabled(true);
    const { token } = JSON.parse(fs.readFileSync(path.join(dir, 'a', 'lan-chat-api.json'), 'utf8')) as { token: string };
    const status = await new Promise<number>(resolve => {
      http.get({ host: '127.0.0.1', port: 47931, path: '/messages', headers: { authorization: `Bearer ${token}`, origin: 'https://evil.example' } }, res => { res.resume(); resolve(res.statusCode ?? 0); });
    });
    expect(status).toBe(403);

    await host.setApiEnabled(false);
    expect(fs.existsSync(path.join(dir, 'a', 'lan-chat-api.json'))).toBe(false);
    await expect(api('GET', '/messages', token)).rejects.toThrow();
  });
});
