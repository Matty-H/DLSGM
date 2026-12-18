import fs from 'fs';
import http from 'http';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTempDir, removeTempDir } from '../helpers';
import {
  createBridgeHandler,
  installExtension,
  installedExtensionVersion,
  isExtensionInstalled,
  readExtensionToken,
  sameToken,
  syncExtension,
  uninstallExtension
} from '../../src/main/browser-extension';

const TOKEN = 'a'.repeat(64);

describe('serveur local de l\'extension', () => {
  let server: http.Server;
  let port = 0;
  const deps = {
    token: () => TOKEN,
    version: '1.0.0',
    extensionVersion: () => '1.1.0',
    states: vi.fn(async (ids: string[]) => Object.fromEntries(ids.map(id => [id, id === 'RJ000001' ? 'library' as const : null]))),
    addToWishlist: vi.fn(async (id: string) => ({ added: [id], alreadyListed: [], inLibrary: [] })),
    onSeen: vi.fn()
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    server = http.createServer(createBridgeHandler(deps, () => port));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as { port: number }).port;
  });
  afterEach(() => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }));

  const call = (route: string, { token = TOKEN, origin = 'chrome-extension://abc', host, body }: { token?: string | null; origin?: string | null; host?: string; body?: unknown } = {}) =>
    new Promise<{ status: number; json: Record<string, unknown> }>((resolve, reject) => {
      const headers: Record<string, string> = { Host: host ?? `127.0.0.1:${port}` };
      if (token) headers['X-DLSGM-Token'] = token;
      if (origin) headers.Origin = origin;
      const payload = body === undefined ? undefined : JSON.stringify(body);
      if (payload) headers['Content-Type'] = 'application/json';
      const request = http.request({ host: '127.0.0.1', port, path: route, method: payload ? 'POST' : 'GET', headers }, response => {
        let text = '';
        response.on('data', chunk => (text += chunk));
        response.on('end', () => resolve({ status: response.statusCode ?? 0, json: text ? JSON.parse(text) : {} }));
      });
      request.on('error', reject);
      request.end(payload);
    });

  it('répond au ping avec le bon jeton', async () => {
    expect(await call('/ping')).toEqual({ status: 200, json: { app: 'DLSGM', version: '1.0.0', extensionVersion: '1.1.0' } });
    expect(deps.onSeen).toHaveBeenCalled();
  });

  it('refuse sans jeton ou avec un mauvais jeton', async () => {
    expect((await call('/ping', { token: null })).status).toBe(401);
    expect((await call('/ping', { token: 'b'.repeat(64) })).status).toBe(401);
    expect(deps.onSeen).not.toHaveBeenCalled();
  });

  it("refuse une page web (origine autre) et un hôte autre que 127.0.0.1 (DNS rebinding)", async () => {
    expect((await call('/ping', { origin: 'https://www.dlsite.com' })).status).toBe(403);
    expect((await call('/ping', { host: `evil.example:${port}` })).status).toBe(403);
  });

  it("renvoie l'état des œuvres, en ignorant ce qui n'est pas un ID de jeu", async () => {
    const result = await call('/state', { body: { ids: ['RJ000001', 'RJ000002', 'RG12345', 'nimporte quoi', 42] } });
    expect(result.status).toBe(200);
    expect(deps.states).toHaveBeenCalledWith(['RJ000001', 'RJ000002']);
    expect(result.json).toEqual({ states: { RJ000001: 'library', RJ000002: null } });
  });

  it('ajoute une œuvre aux souhaits, refuse un ID invalide', async () => {
    expect((await call('/wishlist', { body: { id: 'RJ123456' } })).json).toEqual({ added: ['RJ123456'], alreadyListed: [], inLibrary: [] });
    expect((await call('/wishlist', { body: { id: 'RJ123456 RJ999999' } })).status).toBe(400);
    expect(deps.addToWishlist).toHaveBeenCalledTimes(1);
  });

  it("ne dévoile pas l'erreur interne", async () => {
    deps.addToWishlist.mockRejectedValueOnce(new Error('C:\\Users\\moi\\secret'));
    const result = await call('/wishlist', { body: { id: 'RJ123456' } });
    expect(result.status).toBe(500);
    expect(JSON.stringify(result.json)).not.toContain('secret');
  });
});

describe('sameToken', () => {
  it('compare en temps constant, sans planter sur des longueurs différentes', () => {
    expect(sameToken('abc', 'abc')).toBe(true);
    expect(sameToken('abc', 'abcd')).toBe(false);
  });
});

describe("installation de l'extension", () => {
  let source: string;
  let root: string;
  beforeEach(() => {
    root = makeTempDir();
    source = path.join(root, 'extension');
    fs.mkdirSync(source);
    for (const file of ['manifest.json', 'background.js', 'content.js', 'content.css', 'icon.png']) fs.writeFileSync(path.join(source, file), file);
  });
  afterEach(() => removeTempDir(root));

  it("copie les fichiers avec un jeton neuf à chaque installation, puis la retire sans toucher au reste", () => {
    const folder = path.join(root, 'userData', 'browser-extension');
    const first = installExtension(source, folder);
    expect(isExtensionInstalled(folder)).toBe(true);
    expect(readExtensionToken(folder)).toBe(first);
    expect(first).toHaveLength(64);
    expect(installExtension(source, folder)).not.toBe(first);

    fs.writeFileSync(path.join(folder, 'autre.txt'), 'à moi');
    uninstallExtension(folder);
    expect(isExtensionInstalled(folder)).toBe(false);
    expect(fs.readFileSync(path.join(folder, 'autre.txt'), 'utf8')).toBe('à moi');
  });

  it("met à jour les fichiers installés quand DLSGM en apporte de nouveaux, en gardant le jeton", () => {
    const folder = path.join(root, 'ext');
    expect(syncExtension(source, folder)).toBe(false); // pas installée : rien à faire
    const token = installExtension(source, folder);
    expect(syncExtension(source, folder)).toBe(false); // identique
    fs.writeFileSync(path.join(source, 'manifest.json'), JSON.stringify({ version: '2.0.0' }));
    expect(syncExtension(source, folder)).toBe(true);
    expect(installedExtensionVersion(folder)).toBe('2.0.0');
    expect(readExtensionToken(folder)).toBe(token);
    expect(syncExtension(source, folder)).toBe(false);
  });

  it('retire le dossier quand il ne reste rien', () => {
    const folder = path.join(root, 'ext');
    installExtension(source, folder);
    uninstallExtension(folder);
    expect(fs.existsSync(folder)).toBe(false);
  });
});

// Le dossier `extension/` du dépôt est celui qu'on copie : ses fichiers doivent exister.
describe('extension fournie', () => {
  it('contient les fichiers copiés à l\'installation et un manifest MV3', () => {
    const dir = path.join(__dirname, '..', '..', 'extension');
    for (const file of ['manifest.json', 'background.js', 'content.js', 'content.css', 'icon.png']) expect(fs.existsSync(path.join(dir, file))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).manifest_version).toBe(3);
    // Le logo de l'extension est celui de l'application (build/icon.png, thème par défaut).
    expect(fs.readFileSync(path.join(dir, 'icon.png')).equals(fs.readFileSync(path.join(dir, '..', 'build', 'icon.png')))).toBe(true);
  });
});
