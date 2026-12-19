import dgram from 'dgram';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '' } }));

import { LanChat, parseSse, sanitizeName, sanitizeText } from '../../src/main/lan-chat';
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
let host: LanChat;
let member: LanChat;
let chatPort: number;
let discoveryPort: number;
const instances: LanChat[] = [];

const randomPort = () => 20000 + Math.floor(Math.random() * 20000);

function make(name: string, sub: string, ports: Partial<ConstructorParameters<typeof LanChat>[0]> & { apiPort: number }, events: ChatEvent[] = []) {
  const chat = new LanChat({
    dataFile: path.join(dir, sub, 'lan-chat.json'),
    apiInfoFile: path.join(dir, sub, 'lan-chat-api.json'),
    deviceName: () => name,
    emit: e => events.push(e),
    ...ports
  });
  instances.push(chat);
  return chat;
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
  chatPort = randomPort();
  discoveryPort = randomPort();
  // Le membre sert aussi son salon (sur d'autres ports) : tout DLSGM le fait.
  host = make('PC-A', 'a', { apiPort: 47931, chatPort, discoveryPort });
  member = make('PC-B', 'b', { apiPort: 47932, chatPort: randomPort(), discoveryPort: randomPort() });
  await host.start();
  await member.start();
});

afterEach(async () => {
  await Promise.all(instances.splice(0).map(chat => chat.shutdown()));
  removeTempDir(dir);
});

describe('discussion entre deux instances', () => {
  it('un membre reçoit les messages du salon, sans code, et le salon ceux du membre', async () => {
    await host.send('bonjour du salon');
    member.join('127.0.0.1', chatPort);
    await until(() => member.status().connected);
    // L'historique d'avant la connexion est rejoué.
    await until(() => member.messages().length === 1);
    expect(member.messages()[0]).toMatchObject({ n: 1, from: 'PC-A', text: 'bonjour du salon' });
    expect(member.status().role).toBe('member');

    await member.send('salut');
    await until(() => host.messages().length === 2);
    expect(host.messages()[1]).toMatchObject({ n: 2, from: 'PC-B', text: 'salut' });
    // Le membre ne montre son message que lorsque le salon le lui renvoie.
    await until(() => member.messages().length === 2);
    expect(member.messages()[1]).toMatchObject({ n: 2, from: 'PC-B' });
    expect(host.status().members).toEqual(['PC-B']);
  });

  it('un salon fermé par son interrupteur déconnecte ses membres et ne reçoit plus personne', async () => {
    member.join('127.0.0.1', chatPort);
    await until(() => member.status().connected);
    await host.setEnabled(false);
    expect(host.status()).toMatchObject({ role: 'off', enabled: false });
    await until(() => !member.status().connected);
    await expect(host.send('seul')).rejects.toThrow();
    // Il reste fermé au lancement suivant.
    const again = make('PC-A', 'a', { apiPort: 47933, chatPort, discoveryPort });
    await again.start();
    expect(again.status()).toMatchObject({ role: 'off', enabled: false });
    await again.setEnabled(true);
    expect(again.status().role).toBe('host');
  });

  it('un membre ne peut pas se faire passer pour un autre PC par le corps du message', async () => {
    member.join('127.0.0.1', chatPort);
    await until(() => member.status().connected);
    const body = JSON.stringify({ text: 'x', from: 'PC-A' });
    await new Promise<void>(resolve => {
      const req = http.request({ host: '127.0.0.1', port: chatPort, path: '/dlsgm/chat/message', method: 'POST', headers: { 'x-dlsgm-name': 'Marc', 'content-length': Buffer.byteLength(body) } }, res => { res.resume(); res.on('end', () => resolve()); });
      req.end(body);
    });
    expect(host.messages()[0].from).toBe('Marc');
  });

  it("un hôte qui rejoint un autre salon y reposte ce qu'on lui a écrit en hébergeant, sous le nom d'origine", async () => {
    // L'historique d'un lancement précédent n'est pas reposté : seul ce qui a été écrit dans ce salon-ci l'est.
    await member.send('écrit chez B, seul');
    const third = make('PC-C', 'c', { apiPort: 47934, chatPort: randomPort(), discoveryPort: randomPort() });
    await third.start();
    third.join('127.0.0.1', (member as unknown as { chatPort: number }).chatPort);
    await until(() => third.status().connected);
    await third.send('de C chez B');
    await until(() => member.messages().length === 2);

    member.join('127.0.0.1', chatPort);
    await until(() => host.messages().length === 2);
    expect(host.messages()).toMatchObject([
      { n: 1, from: 'PC-B', text: 'écrit chez B, seul' },
      { n: 2, from: 'PC-C', text: 'de C chez B' }
    ]);
    // Une fois reposté, il ne l'est plus à la reconnexion suivante.
    member.join('127.0.0.1', chatPort);
    await until(() => member.status().connected && member.messages().length === 2);
    await new Promise(r => setTimeout(r, 200));
    expect(host.messages()).toHaveLength(2);
  });

  it("un hôte relancé qui renumérote (historique non écrit) : le membre qui se reconnecte voit quand même ses nouveaux messages", async () => {
    const watcher = make('PC-W', 'w', { apiPort: 47936, chatPort: randomPort(), discoveryPort: randomPort(), reconnectMs: 100 } as never);
    await watcher.start();
    await host.send('un');
    await host.send('deux');
    watcher.join('127.0.0.1', chatPort);
    await until(() => watcher.messages().length === 2);

    // L'hôte meurt sans avoir écrit son historique (processus tué) puis revient sur le même port.
    await host.shutdown();
    fs.rmSync(path.join(dir, 'a'), { recursive: true, force: true });
    const reborn = make('PC-A', 'a', { apiPort: 47937, chatPort, discoveryPort: randomPort() });
    await reborn.start();
    await reborn.send('après la relance');
    expect(reborn.messages()[0].n).toBe(1);

    await until(() => watcher.messages().some(m => m.text === 'après la relance'), 3000);
    expect(watcher.status().role).toBe('member');
    expect(watcher.messages().map(m => m.text)).toEqual(['après la relance']);
  });

  it("l'hôte écrit chaque message tout de suite sur le disque", async () => {
    await host.send('tout de suite');
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'a', 'lan-chat.json'), 'utf8'));
    expect(saved.log.map((m: { text: string }) => m.text)).toEqual(['tout de suite']);
  });

  it("une interface qui plante (fenêtre détruite) n'empêche ni l'enregistrement ni la diffusion d'un message", async () => {
    const broken = new LanChat({
      dataFile: path.join(dir, 'x', 'lan-chat.json'),
      apiInfoFile: path.join(dir, 'x', 'lan-chat-api.json'),
      deviceName: () => 'PC-X',
      emit: () => {
        throw new Error('Object has been destroyed');
      },
      apiPort: 47935,
      chatPort: randomPort(),
      discoveryPort: randomPort()
    });
    instances.push(broken);
    await broken.start();
    member.join('127.0.0.1', (broken as unknown as { chatPort: number }).chatPort);
    await until(() => member.status().connected);
    await broken.send('malgré tout');
    await until(() => member.messages().length === 1);
    expect(broken.messages()).toMatchObject([{ text: 'malgré tout' }]);
  });

  it("rejoindre un autre salon quitte le sien, et une adresse absurde est refusée", () => {
    expect(() => member.join('pas une adresse', chatPort)).toThrow();
    expect(() => member.join('127.0.0.1', 0)).toThrow();
  });

  it("conserve l'historique du salon d'un lancement à l'autre", async () => {
    await host.send('à garder');
    await host.shutdown();
    const again = make('PC-A', 'a', { apiPort: 47931, chatPort, discoveryPort });
    expect(again.messages()).toMatchObject([{ n: 1, text: 'à garder' }]);
    await again.start();
    await again.send('suite');
    expect(again.messages()[1].n).toBe(2);
  });

  it('répond à la découverte UDP avec son nom et son port, et ignore le reste', async () => {
    const ask = (payload: string) =>
      new Promise<string | null>(resolve => {
        const socket = dgram.createSocket('udp4');
        const done = (value: string | null) => {
          clearTimeout(timer);
          socket.close();
          resolve(value);
        };
        const timer = setTimeout(() => done(null), 500);
        socket.on('message', message => done(message.toString('utf8')));
        socket.send(payload, discoveryPort, '127.0.0.1');
      });
    const reply = await ask('DLSGM_CHAT_DISCOVER_1');
    expect(JSON.parse(reply!)).toMatchObject({ app: 'DLSGM-CHAT', name: 'PC-A', port: chatPort, role: 'host', members: 0 });
    expect(typeof JSON.parse(reply!).id).toBe('string');
    expect(await ask('autre chose')).toBeNull();
    // Invisible : plus de réponse.
    await host.setEnabled(false);
    expect(await ask('DLSGM_CHAT_DISCOVER_1')).toBeNull();
  });

  it("ne se trouve pas lui-même en cherchant d'autres PC", async () => {
    expect(await host.discoverPeers()).toEqual([]);
  });
});

describe('un seul salon par réseau', () => {
  // Instances sur une même machine : chacune interroge directement la découverte des autres.
  async function lan(names: string[]) {
    const ports = names.map(() => ({ chatPort: randomPort(), discoveryPort: randomPort() }));
    const chats = names.map((name, i) =>
      make(name, `lan-${name}`, {
        apiPort: 47940 + i,
        ...ports[i],
        discoveryTargets: ports.filter((_, j) => j !== i).map(p => ({ host: '127.0.0.1', port: p.discoveryPort })),
        reconnectMs: 60,
        searchMs: 150
      } as never)
    );
    for (const chat of chats) await chat.start();
    return { chats, ports };
  }
  const hosts = (chats: LanChat[]) => chats.filter(c => c.status().role === 'host');
  const settled = (chats: LanChat[]) => hosts(chats).length === 1 && chats.every(c => c.status().role === 'host' || c.status().connected);

  it('deux PC se retrouvent tout seuls dans un seul salon, et les messages passent', async () => {
    const { chats } = await lan(['PC-1', 'PC-2']);
    await until(() => settled(chats), 6000);
    const [boss] = hosts(chats);
    const other = chats.find(c => c !== boss)!;
    expect(other.status().role).toBe('member');
    await other.send('depuis le membre');
    await until(() => boss.messages().length === 1 && other.messages().length === 1);
    expect(boss.status().members).toHaveLength(1);
  });

  it("à trois, tout le monde finit dans le salon d'un même hôte", async () => {
    const { chats } = await lan(['PC-1', 'PC-2', 'PC-3']);
    await until(() => settled(chats), 8000);
    expect(hosts(chats)).toHaveLength(1);
    expect(hosts(chats)[0].status().members).toHaveLength(2);
  });

  it("quand l'hôte s'en va, un autre PC reprend l'hébergement avec l'historique, et les derniers le rejoignent", async () => {
    const { chats } = await lan(['PC-1', 'PC-2', 'PC-3']);
    await until(() => settled(chats), 8000);
    const [boss] = hosts(chats);
    await boss.send('avant le départ');
    const rest = chats.filter(c => c !== boss);
    await until(() => rest.every(c => c.messages().length === 1));

    await boss.shutdown();
    await until(() => settled(rest), 10000);
    const [next] = hosts(rest);
    expect(next.messages()).toMatchObject([{ n: 1, text: 'avant le départ' }]);
    // La numérotation continue après l'ancien hôte.
    await next.send('après');
    expect(next.messages()[1].n).toBe(2);
    const last = rest.find(c => c !== next)!;
    await until(() => last.messages().length === 2);
  });

  it("ce qui est écrit pendant l'absence de l'hôte survit à son retour, quel que soit celui qui garde le salon", async () => {
    const { chats, ports } = await lan(['PC-1', 'PC-2']);
    await until(() => settled(chats), 6000);
    const [boss] = hosts(chats);
    const other = chats.find(c => c !== boss)!;
    const bossIndex = chats.indexOf(boss);
    await boss.shutdown();
    await until(() => other.status().role === 'host', 6000);
    await other.send("pendant l'absence");

    const name = bossIndex === 0 ? 'PC-1' : 'PC-2';
    const back = make(name, `lan-${name}`, {
      apiPort: 47945,
      ...ports[bossIndex],
      discoveryTargets: [{ host: '127.0.0.1', port: ports[1 - bossIndex].discoveryPort }],
      reconnectMs: 60,
      searchMs: 150
    } as never);
    await back.start();
    const pair = [back, other];
    await until(() => settled(pair), 6000);
    const [final] = hosts(pair);
    await until(() => final.messages().some(m => m.text === "pendant l'absence"), 3000);
  });

  it('un salon plus peuplé garde son hôte, un arrivant seul le rejoint', async () => {
    const { chats } = await lan(['PC-1', 'PC-2']);
    await until(() => settled(chats), 6000);
    const [boss] = hosts(chats);
    const ports = { chatPort: randomPort(), discoveryPort: randomPort() };
    // Le nouveau PC cherche l'ancien hôte, qui n'a pas besoin de le chercher.
    const arriving = make('PC-9', 'lan-late', { apiPort: 47949, ...ports, discoveryTargets: [{ host: '127.0.0.1', port: (boss as unknown as { discoveryPort: number }).discoveryPort }], reconnectMs: 60, searchMs: 150 } as never);
    await arriving.start();
    // Le rôle passe à « member » dès la décision de rejoindre ; l'hôte ne le compte qu'une fois le flux ouvert.
    await until(() => arriving.status().role === 'member' && arriving.status().connected, 6000);
    await until(() => boss.status().members.length === 2);
    expect(boss.status().role).toBe('host');
  });
});

describe("API locale pour l'IA", () => {
  function api(method: string, route: string, token: string | null, body?: unknown): Promise<{ status: number; body: any }> {
    return new Promise((resolve, reject) => {
      const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
      const req = http.request(
        { agent: false, host: '127.0.0.1', port: 47931, path: route, method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(payload ? { 'content-length': payload.length } : {}) } },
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

  it("refuse les requêtes venues d'une page web et se coupe avec le jeton", async () => {
    await host.setApiEnabled(true);
    const { token } = JSON.parse(fs.readFileSync(path.join(dir, 'a', 'lan-chat-api.json'), 'utf8')) as { token: string };
    const status = await new Promise<number>(resolve => {
      http.get({ agent: false, host: '127.0.0.1', port: 47931, path: '/messages', headers: { authorization: `Bearer ${token}`, origin: 'https://evil.example' } }, res => { res.resume(); resolve(res.statusCode ?? 0); });
    });
    expect(status).toBe(403);

    await host.setApiEnabled(false);
    expect(fs.existsSync(path.join(dir, 'a', 'lan-chat-api.json'))).toBe(false);
    await expect(api('GET', '/messages', token)).rejects.toThrow();
  });
});
