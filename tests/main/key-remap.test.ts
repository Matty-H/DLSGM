import { describe, expect, it } from 'vitest';
import { mapCommand } from '../../src/main/key-remap';
import { recordCommand } from '../../src/main/macro-recorder';
import { keyFromScan, remapArgument, sanitizeKeyRemap }from '../../src/shared/key-remap';

describe('profil de touches', () => {
  it('écarte les touches inconnues ou interdites et les touches sur elles-mêmes', () => {
    expect(
      sanitizeKeyRemap([
        { from: 'AltLeft', to: 'KeyA' },
        { from: 'KeyA', to: 'MetaLeft' },
        { from: 'toString', to: 'KeyA' },
        { from: 'KeyB', to: 'KeyB' },
        null,
        { from: 'Space', to: 'Enter' }
      ])
    ).toEqual([{ from: 'Space', to: 'Enter' }]);
    expect(sanitizeKeyRemap('KeyA')).toEqual([]);
  });

  it('garde la dernière cible choisie pour une touche', () => {
    expect(sanitizeKeyRemap([{ from: 'KeyA', to: 'Enter' }, { from: 'KeyA', to: 'Space' }])).toEqual([{ from: 'KeyA', to: 'Space' }]);
  });

  it('envoie au worker les codes de balayage, et le code virtuel des touches fixes', () => {
    expect(remapArgument([{ from: 'KeyQ', to: 'Enter' }, { from: 'Space', to: 'ArrowUp' }, { from: 'KeyW', to: 'KeyZ' }])).toBe(
      '16:0:28:0:13,57:0:72:1:38,17:0:44:0:0'
    );
    expect(remapArgument([])).toBe('-');
    expect(mapCommand([{ from: 'Space', to: 'Enter' }])).toBe('map 57:0:28:0:13 0');
  });

  it('retrouve la touche captée par le worker', () => {
    expect(keyFromScan(16, 0)).toBe('KeyQ');
    expect(keyFromScan(72, 1)).toBe('ArrowUp');
    expect(keyFromScan(72, 0)).toBe('Numpad8');
    // Maj droite : avec ou sans le drapeau étendu.
    expect(keyFromScan(54, 1)).toBe('ShiftRight');
    expect(keyFromScan(91, 1)).toBeNull();
  });

  it("est transmis à l'enregistreur de macros", () => {
    expect(recordCommand(1, [])).toBe('record 1 - 0');
    expect(recordCommand(2, [119], false, [{ from: 'Space', to: 'Enter' }])).toBe('record 2 119 0 57:0:28:0:13');
  });
});
