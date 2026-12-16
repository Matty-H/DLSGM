import { beforeEach, describe, expect, it, vi } from 'vitest';

const sessions = new Map<string, { proxy: unknown; calls: string[] }>();
const fakeSession = (name: string) => {
  if (!sessions.has(name)) sessions.set(name, { proxy: null, calls: [] });
  const state = sessions.get(name)!;
  return {
    setProxy: async (config: unknown) => void (state.proxy = config),
    closeAllConnections: async () => undefined,
    fetch: async (url: string) => (state.calls.push(url), new Response('ok'))
  };
};

vi.mock('electron', () => ({
  net: { fetch: async (url: string) => fakeSession('default').fetch(url) },
  session: { get defaultSession() { return fakeSession('default'); }, fromPartition: (name: string) => fakeSession(name) },
  safeStorage: { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() }
}));

import { appFetch, applyNetwork, blockNetwork, throughConfiguredVpn, throughVpn,vpnOnFailure, withVpnFallback } from '../../src/main/dlsite-net';
import { resolveVpnMode } from '../../src/shared/vpn';

const PROXY = 'https://jp.example:443';
const rules = (name: string) => (sessions.get(name)!.proxy as { proxyRules?: string; mode?: string }).proxyRules ?? 'system';
const BLOCKED = 'socks5://127.0.0.1:9';

beforeEach(() => sessions.clear());

describe('mode effectif', () => {
  it('garde le comportement d’avant : un proxy déjà réglé servait à tout', () => {
    expect(resolveVpnMode(undefined, PROXY)).toBe('killswitch');
    expect(resolveVpnMode(undefined, '')).toBe('off');
    expect(resolveVpnMode('failure', PROXY)).toBe('failure');
    expect(resolveVpnMode('nope', '')).toBe('off');
  });
});

describe('applyNetwork', () => {
  it('désactivé : tout en direct, le VPN reste testable', async () => {
    await applyNetwork('off', PROXY);
    expect([rules('default'), rules('electron-updater'), rules('dlsgm-vpn')]).toEqual(['system', 'system', PROXY]);
    expect(vpnOnFailure()).toBe(false);
  });

  it('en cas d’échec : en direct, seules les reprises par le VPN', async () => {
    await applyNetwork('failure', PROXY);
    expect([rules('default'), rules('dlsgm-vpn')]).toEqual(['system', PROXY]);
    await appFetch('https://direct');
    await throughVpn(() => appFetch('https://vpn'));
    expect(sessions.get('default')!.calls).toEqual(['https://direct']);
    expect(sessions.get('dlsgm-vpn')!.calls).toEqual(['https://vpn']);
  });

  it('killswitch : tout par le VPN, mises à jour comprises', async () => {
    await applyNetwork('killswitch', PROXY);
    expect([rules('default'), rules('electron-updater'), rules('dlsgm-vpn')]).toEqual([PROXY, PROXY, PROXY]);
  });

  it.each(['', 'n’importe quoi'])('killswitch sans adresse utilisable (%s) : rien ne passe', async proxy => {
    await applyNetwork('killswitch', proxy);
    expect([rules('default'), rules('electron-updater')]).toEqual([BLOCKED, BLOCKED]);
  });

  it('bloque tout avant que les réglages soient connus', async () => {
    await blockNetwork();
    expect([rules('default'), rules('electron-updater'), rules('dlsgm-vpn')]).toEqual([BLOCKED, BLOCKED, BLOCKED]);
  });

  it.each(['off', 'failure', 'killswitch'] as const)('identifie un jeu par le VPN dès qu’un service est réglé (%s)', async mode => {
    await applyNetwork(mode, PROXY);
    await throughConfiguredVpn(() => appFetch('https://search'));
    expect(sessions.get('dlsgm-vpn')!.calls).toEqual(['https://search']);
  });

  it('identifie en direct sans service réglé', async () => {
    await applyNetwork('off', '');
    await throughConfiguredVpn(() => appFetch('https://search'));
    expect(sessions.get('default')!.calls).toEqual(['https://search']);
  });

  it('ne reprend par le VPN qu’en mode « échec »', async () => {
    const attempt = () => {
      let count = 0;
      return withVpnFallback(async () => {
        if (count++ === 0) throw new Error('direct');
        return 'vpn';
      });
    };
    await applyNetwork('failure', PROXY);
    await expect(attempt()).resolves.toBe('vpn');
    await applyNetwork('off', PROXY);
    await expect(attempt()).rejects.toThrow('direct');
  });
});
