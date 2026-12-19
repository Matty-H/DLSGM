import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '' } }));

import { LanChat } from '../../src/main/lan-chat';
import { makeTempDir, removeTempDir } from '../helpers';

let dir: string;
const made: LanChat[] = [];

function make(apiPort: number) {
  const chat = new LanChat({
    dataFile: path.join(dir, 'lan-chat.json'),
    apiInfoFile: path.join(dir, 'lan-chat-api.json'),
    deviceName: () => 'PC',
    emit: () => undefined,
    apiPort,
    chatPort: apiPort + 1000,
    discoveryPort: apiPort + 2000
  });
  made.push(chat);
  return chat;
}

beforeEach(() => {
  dir = makeTempDir();
});
afterEach(async () => {
  await Promise.all(made.splice(0).map(c => c.shutdown()));
  removeTempDir(dir);
});

describe("activation de l'API IA", () => {
  it('activer deux fois, ou couper puis réactiver aussitôt, ne dit jamais « port déjà utilisé »', async () => {
    const chat = make(38123);
    await chat.setApiEnabled(true);
    await chat.setApiEnabled(true);
    await chat.setApiEnabled(false);
    await chat.setApiEnabled(true);
    expect(chat.status().apiEnabled).toBe(true);
  });

  it('deux demandes simultanées ne se disputent pas le port', async () => {
    const chat = make(38124);
    const results = await Promise.allSettled([chat.setApiEnabled(true), chat.setApiEnabled(true)]);
    expect(results.map(r => r.status)).toEqual(['fulfilled', 'fulfilled']);
  });

  it("le démarrage de l'API reprise au lancement et une activation simultanée ne se disputent pas le port", async () => {
    const first = make(38125);
    await first.setApiEnabled(true);
    await first.shutdown();
    const again = make(38125);
    const results = await Promise.allSettled([again.resumeApi(), again.setApiEnabled(true)]);
    expect(results.map(r => r.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(again.status().apiEnabled).toBe(true);
  });
});
