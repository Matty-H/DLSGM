import { describe, expect, it } from 'vitest';
import { DEMOSAIC_DLLS, DEMOSAIC_IL2CPP_DLL } from '../../src/shared/demosaic';
import { availableDemosaicPlugins, DEMOSAIC_PLUGINS } from '../../src/renderer/src/lib/gameTools';
import { keyLabel } from '../../src/renderer/src/lib/keyLabels';
import type { GameToolsInfo } from '../../src/shared/ipc-types';

describe('keyLabel', () => {
  const layout = new Map([['KeyW', 'z'], ['Minus', ')']]);

  it('nom des touches sans caractère', () => {
    expect(keyLabel('Escape', layout)).toBe('Échap');
    expect(keyLabel('ArrowUp', layout)).toBe('Flèche haut');
  });

  it('caractère de la disposition, sinon le code sans « Key »', () => {
    expect(keyLabel('KeyW', layout)).toBe('Z');
    expect(keyLabel('KeyQ', layout)).toBe('Q');
    expect(keyLabel('F5', layout)).toBe('F5');
  });

  it('rangée des chiffres et pavé numérique', () => {
    expect(keyLabel('Digit7', layout)).toBe('7');
    expect(keyLabel('NumpadAdd', layout)).toBe('Pavé +');
    expect(keyLabel('Numpad3', layout)).toBe('Pavé 3');
    expect(keyLabel('NumpadEnter', layout)).toBe('Pavé Entrée');
  });
});

describe('plugins de démosaïque', () => {
  const info = (backend: 'mono' | 'il2cpp', installed: string[] = []) =>
    ({ engine: { engine: 'unity', unityBackend: backend }, patches: installed.length ? [{ kind: 'demosaic', added: installed.map(d => `BepInEx\\plugins\\${d}`) }] : [] }) as unknown as GameToolsInfo;

  it('une seule source : la liste partagée, dans le même ordre', () => {
    expect(DEMOSAIC_PLUGINS.map(p => p.dll)).toEqual([...DEMOSAIC_DLLS]);
  });

  it('Mono : tous, moins ceux déjà installés', () => {
    expect(availableDemosaicPlugins(info('mono')).length).toBe(DEMOSAIC_DLLS.length);
    expect(availableDemosaicPlugins(info('mono', [DEMOSAIC_DLLS[0]])).map(p => p.dll)).not.toContain(DEMOSAIC_DLLS[0]);
  });

  it('IL2CPP : le seul plugin dédié', () => {
    expect(availableDemosaicPlugins(info('il2cpp')).map(p => p.dll)).toEqual([DEMOSAIC_IL2CPP_DLL]);
  });
});
