import { execFile, spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTempDir, makeZip, removeTempDir, writeTree } from '../helpers';

const electron = vi.hoisted(() => ({
  app: { isPackaged: true, getPath: (_name: string) => '' }
}));
const net = vi.hoisted(() => ({ appFetch: vi.fn() }));

vi.mock('electron', () => electron);
vi.mock('electron-log', () => ({ default: { warn: vi.fn(), error: vi.fn() } }));
vi.mock('../../src/main/dlsite-net', () => net);

import {
  INSTALL_SCRIPT,
  STAGING_NAME,
  bundlePath,
  parseMacUpdateInfo,
  pickMacZip,
  replaceableBundle,
  stageMacUpdate
} from '../../src/main/mac-update';

// latest-mac.yml de la release 1.10.5, tel que publié.
const LATEST_MAC = `version: 1.10.5
files:
  - url: DLSGM-1.10.5-macOS-arm64-maj-auto.zip
    sha512: TLqC9E5hN/RyD26Qpp6MLCllGm78tnjHOAwn+R4QNURpsBZRaPtOutMuDCzpTrdi0vo6nQazxC1ps9Ji4+1tKg==
    size: 127747659
path: DLSGM-1.10.5-macOS-arm64-maj-auto.zip
sha512: TLqC9E5hN/RyD26Qpp6MLCllGm78tnjHOAwn+R4QNURpsBZRaPtOutMuDCzpTrdi0vo6nQazxC1ps9Ji4+1tKg==
releaseDate: '2026-12-19T11:17:41.865Z'
`;

let dir: string;
beforeEach(() => {
  vi.clearAllMocks();
  dir = makeTempDir();
});
afterEach(() => removeTempDir(dir));

describe('parseMacUpdateInfo / pickMacZip', () => {
  it('lit la liste des fichiers de latest-mac.yml', () => {
    expect(parseMacUpdateInfo(LATEST_MAC)).toEqual([
      {
        url: 'DLSGM-1.10.5-macOS-arm64-maj-auto.zip',
        sha512: 'TLqC9E5hN/RyD26Qpp6MLCllGm78tnjHOAwn+R4QNURpsBZRaPtOutMuDCzpTrdi0vo6nQazxC1ps9Ji4+1tKg==',
        size: 127747659
      }
    ]);
  });

  it("choisit le zip de l'architecture du Mac, rien sinon", () => {
    const files = parseMacUpdateInfo(LATEST_MAC.replace('files:\n', 'files:\n  - url: DLSGM-1.10.5-macOS-x64-maj-auto.zip\n    sha512: abc\n    size: 3\n'));
    expect(pickMacZip(files, 'x64')?.sha512).toBe('abc');
    expect(pickMacZip(files, 'arm64')?.size).toBe(127747659);
    expect(pickMacZip(parseMacUpdateInfo(LATEST_MAC), 'x64')).toBeNull();
  });
});

describe('replaceableBundle', () => {
  const exe = '/Applications/DLSGM.app/Contents/MacOS/DLSGM';

  it("remonte de l'exécutable au bundle .app", () => {
    expect(bundlePath(exe)).toBe('/Applications/DLSGM.app');
    expect(bundlePath('/usr/local/bin/electron')).toBeNull();
  });

  it('accepte un bundle dans un dossier modifiable', () => {
    expect(replaceableBundle(exe, () => undefined)).toBe('/Applications/DLSGM.app');
  });

  it('refuse le dmg (lecture seule) et une copie translocalisée par Gatekeeper', () => {
    const readOnly = () => {
      throw Object.assign(new Error('EROFS'), { code: 'EROFS' });
    };
    expect(replaceableBundle('/Volumes/DLSGM 1.10.5/DLSGM.app/Contents/MacOS/DLSGM', readOnly)).toBeNull();
    expect(replaceableBundle('/private/var/folders/x/T/AppTranslocation/ABC/d/DLSGM.app/Contents/MacOS/DLSGM', () => undefined)).toBeNull();
  });
});

// Le vrai script, sur de faux bundles : pas sous Windows (pas de /bin/sh).
describe.skipIf(process.platform === 'win32')("script d'installation", () => {
  const runScript = (pid: number, relaunch = '0') =>
    new Promise<{ code: number | null; out: string }>(resolve => {
      const script = path.join(dir, 'install.sh');
      fs.writeFileSync(script, INSTALL_SCRIPT, { mode: 0o755 });
      const child = spawn('/bin/sh', [script, String(pid), app, staging, relaunch]);
      let out = '';
      child.stdout.on('data', chunk => (out += chunk));
      child.on('close', code => resolve({ code, out }));
    });
  let app: string;
  let staging: string;
  beforeEach(() => {
    app = path.join(dir, 'Applications', 'DLSGM.app');
    staging = path.join(dir, 'Applications', STAGING_NAME);
    writeTree(path.join(dir, 'Applications'), {
      'DLSGM.app/Contents/version': 'ancienne',
      [`${STAGING_NAME}/new/DLSGM.app/Contents/version`]: 'nouvelle'
    });
  });
  const installed = () => fs.readFileSync(path.join(app, 'Contents', 'version'), 'utf8');
  const exitedPid = () =>
    new Promise<number>(resolve => {
      const child = spawn('/bin/sh', ['-c', 'exit 0']);
      child.on('exit', () => resolve(child.pid!));
    });

  it('remplace le bundle et supprime le dossier de travail', async () => {
    const result = await runScript(await exitedPid());
    expect(result.code).toBe(0);
    expect(installed()).toBe('nouvelle');
    expect(fs.existsSync(staging)).toBe(false);
  });

  it("attend la fin du processus DLSGM avant de toucher à l'app", async () => {
    const running = spawn('/bin/sh', ['-c', 'sleep 1']);
    const started = Date.now();
    const pending = runScript(running.pid!);
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(installed()).toBe('ancienne');
    await pending;
    expect(Date.now() - started).toBeGreaterThanOrEqual(900);
    expect(installed()).toBe('nouvelle');
  });

  it("remet l'ancienne version si la nouvelle ne peut pas être mise en place", async () => {
    // Dossier source en lecture seule : le second mv échoue, après que l'ancienne a été déplacée.
    fs.chmodSync(path.join(staging, 'new'), 0o555);
    try {
      const result = await runScript(await exitedPid());
      expect(result.out).toContain('ancienne version remise');
      expect(installed()).toBe('ancienne');
    } finally {
      fs.chmodSync(path.join(staging, 'new'), 0o755);
    }
  });

  it("laisse l'ancienne version en place si la nouvelle manque", async () => {
    fs.rmSync(path.join(staging, 'new'), { recursive: true });
    const result = await runScript(await exitedPid());
    expect(result.code).toBe(1);
    expect(installed()).toBe('ancienne');
  });
});

describe('stageMacUpdate', () => {
  const bundle = () => path.join(dir, 'DLSGM.app');
  const serve = (zip: Buffer, sha512: string, version = '1.2.0') => {
    const yml = `version: ${version}\nfiles:\n  - url: DLSGM-${version}-macOS-${process.arch}-maj-auto.zip\n    sha512: ${sha512}\n    size: ${zip.length}\n`;
    net.appFetch.mockImplementation(async (url: string) =>
      url.endsWith('latest-mac.yml') ? new Response(yml) : new Response(new Uint8Array(zip))
    );
  };
  const sha = (data: Buffer) => crypto.createHash('sha512').update(data).digest('base64');

  it("refuse un fichier dont l'empreinte diffère de celle publiée, sans rien extraire", async () => {
    const zip = makeZip([{ name: 'DLSGM.app/Contents/Info.plist', data: 'x' }]);
    serve(zip, sha(Buffer.from('autre chose')));
    await expect(stageMacUpdate(bundle(), '1.2.0', () => undefined)).rejects.toThrow('corrompu');
    expect(fs.existsSync(path.join(dir, STAGING_NAME, 'new'))).toBe(false);
    expect(net.appFetch).toHaveBeenCalledWith('https://github.com/Matty-H/DLSGM/releases/download/v1.2.0/latest-mac.yml');
  });

  // ditto et plutil n'existent que sur macOS.
  it.skipIf(process.platform !== 'darwin')('télécharge, vérifie, extrait et contrôle la version (avancement jusqu’à 100 %)', async () => {
    const plist = (version: string) =>
      `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`;
    const zip = makeZip([{ name: 'DLSGM.app/Contents/Info.plist', data: plist('1.2.0') }]);
    serve(zip, sha(zip));
    const progress: number[] = [];
    await stageMacUpdate(bundle(), '1.2.0', percent => progress.push(percent));
    const extracted = path.join(dir, STAGING_NAME, 'new', 'DLSGM.app', 'Contents', 'Info.plist');
    expect(fs.readFileSync(extracted, 'utf8')).toContain('1.2.0');
    expect(fs.existsSync(path.join(dir, STAGING_NAME, 'update.zip'))).toBe(false);
    expect(progress.at(-1)).toBe(100);
    const xattrs = await new Promise<string>(resolve => execFile('xattr', ['-lr', path.join(dir, STAGING_NAME)], (_e, out) => resolve(String(out))));
    expect(xattrs).not.toContain('com.apple.quarantine');

    // Un zip d'une autre version que celle annoncée est refusé.
    const wrong = makeZip([{ name: 'DLSGM.app/Contents/Info.plist', data: plist('1.1.0') }]);
    serve(wrong, sha(wrong));
    await expect(stageMacUpdate(bundle(), '1.2.0', () => undefined)).rejects.toThrow('inattendue');
  });
});
