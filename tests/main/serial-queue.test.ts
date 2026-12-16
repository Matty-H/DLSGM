import { describe, expect, it } from 'vitest';
import { createSerialQueue } from '../../src/shared/serial-queue';

describe('file d’attente', () => {
  it('exécute un travail à la fois, dans l’ordre, même après un échec', async () => {
    const queue = createSerialQueue();
    const steps: string[] = [];
    let release!: () => void;
    const first = queue(async () => {
      steps.push('début 1');
      await new Promise<void>(resolve => (release = resolve));
      steps.push('fin 1');
      throw new Error('échec');
    });
    const second = queue(async () => {
      steps.push('2');
      return 'ok';
    });
    await Promise.resolve();
    expect(steps).toEqual(['début 1']);
    release();
    await expect(first).rejects.toThrow('échec');
    await expect(second).resolves.toBe('ok');
    expect(steps).toEqual(['début 1', 'fin 1', '2']);
  });
});
