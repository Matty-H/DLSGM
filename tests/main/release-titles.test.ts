import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { version } from '../../package.json';

describe('titres des releases', () => {
  it('la version courante a son titre dans .github/release-titles.txt', () => {
    const lines = fs.readFileSync(path.join(__dirname, '../../.github/release-titles.txt'), 'utf8').split(/\r?\n/);
    expect(lines.some(line => line.startsWith(`${version} `) && line.slice(version.length).trim())).toBe(true);
  });
});
