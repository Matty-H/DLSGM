// Ajoute des traductions aux fichiers de locales/, au format exact de
// `npm run i18n:template` (mêmes sections, clés triées) et avec les fins de
// ligne du fichier. Messages en anglais, comme i18n-template.mjs.
//
//   node scripts/i18n-add.mjs <translations.json | '{…}'> [--prune] [--locales <dir>]
//
// JSON : {"clé française": {"en": "…", "ja": "…"}}. La section (ui / main) est
// celle du code qui utilise la clé. `--prune` supprime les clés que le code
// n'utilise plus (sinon elles sont rangées dans « obsolete »).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectAllKeys, placeholders } from './i18n-keys.mjs';
import { LANGUAGE_CODE, updateLocale } from './i18n-template.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function run(args) {
  const localesIndex = args.indexOf('--locales');
  const localesDir = localesIndex >= 0 ? path.resolve(args[localesIndex + 1] ?? '') : path.join(ROOT, 'locales');
  const prune = args.includes('--prune');
  const input = args.filter((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--locales')[0];
  if (!input) throw new Error("Usage: node scripts/i18n-add.mjs <translations.json | '{…}'> [--prune] [--locales <dir>]");
  const translations = JSON.parse(input.trimStart().startsWith('{') ? input : fs.readFileSync(input, 'utf8').replace(/^﻿/, ''));

  const all = collectAllKeys(ROOT);
  const used = Object.fromEntries(Object.entries(all).map(([section, found]) => [section, [...found.keys.keys()]]));
  const codes = new Set(Object.values(translations).flatMap(Object.keys));
  // Sans traduction à ajouter (nettoyage) : toutes les langues présentes.
  if (codes.size === 0) for (const name of fs.readdirSync(localesDir)) if (name.endsWith('.json')) codes.add(name.slice(0, -5));

  // Tout est vérifié et préparé avant la première écriture.
  const writes = [...codes].map(code => {
    if (!LANGUAGE_CODE.test(code) || code === 'fr') throw new Error(`Invalid language code: ${code}`);
    const file = path.join(localesDir, `${code}.json`);
    const text = fs.readFileSync(file, 'utf8');
    const existing = JSON.parse(text);
    for (const [key, byLanguage] of Object.entries(translations)) {
      const value = byLanguage[code];
      if (value === undefined) continue;
      const sections = Object.keys(used).filter(section => used[section].includes(key));
      if (sections.length === 0) throw new Error(`Key not used by the code: ${key}`);
      if (typeof value !== 'string' || !value || placeholders(key).join() !== placeholders(value).join()) {
        throw new Error(`Empty translation or different {placeholders} (${code}): ${key}`);
      }
      for (const section of sections) existing[section] = { ...existing[section], [key]: value };
    }
    const { data } = updateLocale(existing, code, used);
    if (prune) delete data.obsolete;
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    return [file, `${JSON.stringify(data, null, 2)}\n`.replace(/\n/g, eol)];
  });
  for (const [file, content] of writes) {
    fs.writeFileSync(`${file}.tmp`, content);
    fs.renameSync(`${file}.tmp`, file);
    console.log(`Updated ${path.relative(process.cwd(), file)}`);
  }
}

try {
  run(process.argv.slice(2));
} catch (error) {
  console.error(`Nothing was changed: ${error.message}`);
  process.exitCode = 1;
}
