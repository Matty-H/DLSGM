/**
 * Dossiers de bibliothèque factices pour les essais (app-drive.cjs) : créés
 * dans la copie du profil, et mis dans ses réglages AVANT que l'app ne les
 * lise — les vraies bibliothèques et le vrai dossier de travaux ne sont alors
 * jamais parcourus. Supprimés avec la copie.
 *
 * spec = {
 *   libraries: [ { 'RJ123456/Game.exe': 'contenu', 'jeu.zip': { zip: { 'Game.exe': 'x' } } }, {…} ],
 *   cache: { RJ123456: { work_name: 'Faux jeu', … } }   // fiches posées d'avance : aucun fetch
 * }
 * La première bibliothèque est le dossier principal, les autres les dossiers ajoutés.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

/** Zip sans compression. */
function zipBuffer(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [fileName, content] of Object.entries(files)) {
    const name = Buffer.from(fileName, 'utf8');
    const data = Buffer.from(content);
    const header = Buffer.alloc(26); // champs communs aux en-têtes local et central
    header.writeUInt16LE(20, 0);
    header.writeUInt16LE(0x800, 2); // noms en UTF-8
    header.writeUInt32LE(zlib.crc32(data), 10);
    header.writeUInt32LE(data.length, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), header, name, data]);
    const central = Buffer.alloc(46);
    central.write('PK\x01\x02', 0, 'latin1');
    central.writeUInt16LE(20, 4);
    header.copy(central, 6);
    central.writeUInt32LE(offset, 42);
    locals.push(local);
    centrals.push(central, name);
    offset += local.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(centrals.length / 2, 8);
  end.writeUInt16LE(centrals.length / 2, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/** Ajoute des documents à un fichier NeDB pas encore ouvert (la dernière ligne d'un `_id` l'emporte). */
function appendDocs(file, values) {
  const lines = Object.entries(values).map(([_id, value]) => JSON.stringify({ _id, value }));
  if (lines.length > 0) fs.appendFileSync(file, `\n${lines.join('\n')}\n`);
}

/** Crée les dossiers et règle la copie de profil ; rend les chemins à vérifier. */
function createFakeLibraries(profile, spec) {
  const base = path.join(profile, 'fake');
  const roots = spec.libraries.map((files, index) => {
    const root = path.join(base, index === 0 ? 'library' : `library${index + 1}`);
    fs.mkdirSync(root, { recursive: true });
    for (const [rel, content] of Object.entries(files)) {
      const target = path.join(root, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, typeof content === 'string' ? content : zipBuffer(content.zip));
    }
    return root;
  });
  const workspace = path.join(base, 'work');
  fs.mkdirSync(workspace, { recursive: true });
  const settings = { destinationFolder: roots[0], extraLibraryFolders: roots.slice(1), workspaceFolder: workspace, onboardingPending: false };
  appendDocs(path.join(profile, 'settings.db'), settings);
  appendDocs(path.join(profile, 'cache.db'), spec.cache ?? {});
  return { base, roots, workspace };
}

/** Lève si l'app ne pointe pas uniquement vers les dossiers factices. */
function assertOnlyFake(settings, fake) {
  const used = [settings.destinationFolder, ...(settings.extraLibraryFolders ?? []), settings.workspaceFolder];
  const real = used.filter(folder => !folder || path.relative(fake.base, folder).startsWith('..') || path.isAbsolute(path.relative(fake.base, folder)));
  if (real.length > 0 || used.length !== fake.roots.length + 1) throw new Error(`Dossiers hors des factices : ${JSON.stringify(used)}`);
}

module.exports = { createFakeLibraries, assertOnlyFake, zipBuffer };
