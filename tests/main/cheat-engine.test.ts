import fs from 'fs';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  EMPTY_CHEAT_TABLE,
  SESSION_BEGIN,
  SESSION_END,
  autorunScript,
  autorunState,
  autorunPath,
  elevatedAutorunCommand,
  setAutorun,
  TABLE_BACKUPS_DIR,
  backupCheatTable,
  buildSessionTable,
  cheatTablePath,
  defaultCheatTable,
  findCheatEngine,
  freeTableName,
  hasEncodedLuaScript,
  importCheatTables,
  isCheatTableName,
  isCompleteTable,
  listCheatTables,
  MAX_PARSE_DEPTH,
  MAX_SHOWN_ENTRIES,
  parseCheatTable,
  parseGameProcesses,
  pickGameProcess,
  prepareCheatSession,
  readCheatTable,
  resolveCheatEngine,
  sessionScript,
  stripSessionScript,
  addSessionMarker,
  writeSessionRequest
} from '../../src/main/cheat-engine';
import { makeTempDir, removeTempDir, writeTree } from '../helpers';

let root: string;
beforeEach(() => {
  root = makeTempDir();
});
afterEach(() => removeTempDir(root));

describe('isCheatTableName', () => {
  it('accepte un simple nom en .CT, japonais compris', () => {
    expect(isCheatTableName('Game.CT')).toBe(true);
    expect(isCheatTableName('ゲーム v1.2.ct')).toBe(true);
  });

  it('refuse chemins, autres extensions et noms réservés', () => {
    for (const name of ['../evil.CT', '..\\evil.CT', 'C:\\x.CT', 'sub/x.CT', 'x.exe', 'x.CT.exe', 'CON.CT', '.CT', 'x.CT ', '', 42, null]) {
      expect(isCheatTableName(name)).toBe(false);
    }
  });
});

describe('findCheatEngine', () => {
  it('préfère le lanceur, sinon un binaire de Cheat Engine', () => {
    writeTree(root, { 'cheatengine-x86_64.exe': '' });
    expect(findCheatEngine(root)).toBe(path.join(root, 'cheatengine-x86_64.exe'));
    writeTree(root, { 'Cheat Engine.exe': '' });
    expect(findCheatEngine(root)).toBe(path.join(root, 'Cheat Engine.exe'));
  });

  it('rien pour un dossier vide, relatif ou non configuré', () => {
    expect(findCheatEngine(root)).toBeNull();
    expect(findCheatEngine('')).toBeNull();
    expect(findCheatEngine('Cheat Engine')).toBeNull();
  });
});

describe('resolveCheatEngine', () => {
  it('sans dossier choisi, trouve l’installation habituelle, la version la plus récente d’abord', () => {
    const pf = path.join(root, 'Program Files');
    const pf86 = path.join(root, 'Program Files (x86)');
    writeTree(pf, { 'Cheat Engine 7.4/Cheat Engine.exe': '', 'Cheat Engine 7.10/Cheat Engine.exe': '', 'Other/Cheat Engine.exe': '' });
    writeTree(pf86, { 'Cheat Engine/cheatengine-i386.exe': '' });
    const env = { ProgramW6432: pf, ProgramFiles: pf, 'ProgramFiles(x86)': pf86 };
    expect(resolveCheatEngine('', env)).toBe(path.join(pf, 'Cheat Engine 7.10', 'Cheat Engine.exe'));
    expect(resolveCheatEngine('', { 'ProgramFiles(x86)': pf86 })).toBe(path.join(pf86, 'Cheat Engine', 'cheatengine-i386.exe'));
    expect(resolveCheatEngine('', {})).toBeNull();
  });

  it('un dossier choisi prime, sans repli s’il est vide', () => {
    const pf = path.join(root, 'pf');
    writeTree(pf, { 'Cheat Engine/Cheat Engine.exe': '' });
    expect(resolveCheatEngine(path.join(root, 'empty'), { ProgramFiles: pf })).toBeNull();
  });
});

describe('freeTableName', () => {
  it('ne réutilise jamais un nom pris, sans tenir compte de la casse', () => {
    expect(freeTableName(new Set(), 'a.CT')).toBe('a.CT');
    expect(freeTableName(new Set(['a.ct']), 'a.CT')).toBe('a (2).CT');
    expect(freeTableName(new Set(['a.ct', 'a (2).ct']), 'a.CT')).toBe('a (3).CT');
  });
});

describe('importCheatTables', () => {
  it('copie les tables sans écraser, ignore le reste', async () => {
    const src = path.join(root, 'src');
    const dir = path.join(root, 'work', 'RJ01234567', 'cheat-tables');
    writeTree(src, { 'Game.CT': '<CheatTable/>', 'other/Game.CT': '<CheatTable v2/>', 'trainer.exe': 'MZ' });
    writeTree(dir, { 'Game.CT': 'existing' });

    const result = await importCheatTables(dir, [path.join(src, 'Game.CT'), path.join(src, 'other', 'Game.CT'), path.join(src, 'trainer.exe'), path.join(src, 'missing.CT')]);

    expect(result.imported).toEqual(['Game (2).CT', 'Game (3).CT']);
    expect(result.skipped).toEqual(['trainer.exe', 'missing.CT']);
    expect(fs.readFileSync(path.join(dir, 'Game.CT'), 'utf8')).toBe('existing');
    expect(fs.readFileSync(path.join(dir, 'Game (3).CT'), 'utf8')).toBe('<CheatTable v2/>');
    expect(fs.readdirSync(dir).some(name => name.endsWith('.tmp'))).toBe(false);
  });
});

describe('listCheatTables / cheatTablePath', () => {
  it('liste seulement les tables, et ne résout jamais hors du dossier', async () => {
    const dir = path.join(root, 'cheat-tables');
    writeTree(root, { 'outside.CT': 'x' });
    writeTree(dir, { 'a.CT': 'a', 'notes.txt': 'n', 'sub/b.CT': 'b' });

    expect((await listCheatTables(dir)).map(table => table.name)).toEqual(['a.CT']);
    expect(await listCheatTables(path.join(root, 'absent'))).toEqual([]);
    expect(cheatTablePath(dir, 'a.CT')).toBe(path.join(dir, 'a.CT'));
    expect(cheatTablePath(dir, '../outside.CT')).toBeNull();
    expect(cheatTablePath(dir, 'missing.CT')).toBeNull();
    expect(cheatTablePath(dir, 'notes.txt')).toBeNull();
  });
});

describe('session Cheat Engine', () => {
  const TABLE = '<?xml version="1.0" encoding="utf-8"?>\n<CheatTable>\n  <CheatEntries/>\n</CheatTable>\n';
  const WITH_LUA = '<?xml version="1.0" encoding="utf-8"?>\n<CheatTable>\n  <CheatEntries/>\n  <LuaScript>print("auteur &lt; 2")\n</LuaScript>\n</CheatTable>\n';
  const options = { pid: 4242, processNames: ['Game.exe'], tablePath: 'D:\\Work\\RJ01234567\\cheat-tables\\ゲーム.CT' };

  it('le script porte le PID, les noms et le chemin, entre les marqueurs', () => {
    const lua = sessionScript(options);
    expect(lua.startsWith(SESSION_BEGIN)).toBe(true);
    expect(lua.trimEnd().endsWith(SESSION_END)).toBe(true);
    expect(lua).toContain('local pid = 4242');
    expect(lua).toContain('[==[Game.exe]==]');
    expect(lua).toContain('[==[D:\\Work\\RJ01234567\\cheat-tables\\ゲーム.CT]==]');
    // Les marqueurs n'apparaissent qu'aux deux bouts : le nettoyage coupe sur eux.
    expect(lua.split(SESSION_BEGIN).length).toBe(2);
    expect(lua.split(SESSION_END).length).toBe(2);
  });

  it('refuse une valeur qui fermerait la chaîne Lua', () => {
    expect(() => sessionScript({ ...options, tablePath: 'x]==] os.execute("calc") --[==[' })).toThrow();
    expect(() => sessionScript({ ...options, processNames: ['a\nb'] })).toThrow();
  });

  it('un PID invalide vaut 0 (attente du processus par son nom)', () => {
    expect(sessionScript({ ...options, pid: NaN })).toContain('local pid = 0');
    expect(sessionScript({ ...options, pid: -3 })).toContain('local pid = 0');
  });

  it('la table de session se nettoie en la table d’origine', () => {
    const lua = sessionScript(options);
    for (const table of [TABLE, WITH_LUA]) {
      const session = buildSessionTable(table, lua);
      expect(session).toContain(SESSION_BEGIN);
      expect(isCompleteTable(session)).toBe(true);
      expect(stripSessionScript(session)).toBe(table);
      // Reconstruire depuis une table déjà de session n'empile pas deux blocs.
      expect(buildSessionTable(session, lua)).toBe(session);
    }
  });

  it('le bloc passe avant le script de l’auteur, échappé pour XML', () => {
    const session = buildSessionTable(WITH_LUA, sessionScript(options));
    expect(session.indexOf(SESSION_BEGIN)).toBeLessThan(session.indexOf('print("auteur'));
    expect(session).toContain('last &gt; from');
    expect(session.match(/<LuaScript>/g)?.length).toBe(1);
  });

  it('isCompleteTable repère une table coupée', () => {
    expect(isCompleteTable(TABLE)).toBe(true);
    expect(isCompleteTable(TABLE.slice(0, -20))).toBe(false);
    expect(isCompleteTable('')).toBe(false);
  });

  it('prepareCheatSession : copie de secours, copie de session, table intacte', () => {
    const dir = path.join(root, 'cheat-tables');
    const sessions = path.join(root, 'sessions');
    writeTree(dir, { 'ゲーム.CT': '\uFEFF' + TABLE });

    const session = prepareCheatSession(dir, 'ゲーム.CT', sessions, { pid: 7, processNames: ['Game.exe'] });

    expect(session).toBe(path.join(sessions, 'ゲーム.CT'));
    const written = fs.readFileSync(session, 'utf8');
    expect(written).toContain(`[==[${path.join(dir, 'ゲーム.CT')}]==]`);
    expect(stripSessionScript(written)).toBe(TABLE);
    expect(fs.readFileSync(path.join(dir, 'ゲーム.CT'), 'utf8')).toBe('\uFEFF' + TABLE);
    expect(fs.readdirSync(path.join(dir, TABLE_BACKUPS_DIR)).length).toBe(1);
    // Les copies de secours ne sont pas des tables de la liste.
    expect(fs.readdirSync(dir).filter(name => isCheatTableName(name))).toEqual(['ゲーム.CT']);
  });

  it('une table coupée est remplacée par sa dernière copie de secours, l’abîmée gardée', () => {
    const dir = path.join(root, 'cheat-tables');
    writeTree(dir, { 'a.CT': TABLE });
    prepareCheatSession(dir, 'a.CT', path.join(root, 's'), { pid: 0, processNames: [] });
    fs.writeFileSync(path.join(dir, 'a.CT'), TABLE.slice(0, 30));

    prepareCheatSession(dir, 'a.CT', path.join(root, 's'), { pid: 0, processNames: [] });

    expect(fs.readFileSync(path.join(dir, 'a.CT'), 'utf8')).toBe(TABLE);
    expect(fs.readFileSync(path.join(dir, 'a.CT.broken'), 'utf8')).toBe(TABLE.slice(0, 30));
  });

  it('une table coupée sans copie de secours est refusée, sans y toucher', () => {
    const dir = path.join(root, 'cheat-tables');
    writeTree(dir, { 'a.CT': '<CheatTable><CheatEntr' });
    expect(() => prepareCheatSession(dir, 'a.CT', path.join(root, 's'), { pid: 0, processNames: [] })).toThrow();
    expect(fs.readFileSync(path.join(dir, 'a.CT'), 'utf8')).toBe('<CheatTable><CheatEntr');
  });

  it('backupCheatTable : rien si identique à la dernière, 5 copies au plus', () => {
    const dir = path.join(root, 'cheat-tables');
    fs.mkdirSync(dir, { recursive: true });
    const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n));
    backupCheatTable(dir, 'a.CT', 'v0', at(0));
    backupCheatTable(dir, 'a.CT', 'v0', at(1));
    expect(fs.readdirSync(path.join(dir, TABLE_BACKUPS_DIR)).length).toBe(1);
    for (let n = 1; n <= 7; n++) backupCheatTable(dir, 'a.CT', `v${n}`, at(n + 1));
    backupCheatTable(dir, 'b.CT', 'autre', at(20));
    const kept = fs.readdirSync(path.join(dir, TABLE_BACKUPS_DIR)).filter(name => name.startsWith('a.CT.')).sort();
    expect(kept.length).toBe(5);
    expect(kept.map(name => fs.readFileSync(path.join(dir, TABLE_BACKUPS_DIR, name), 'utf8'))).toEqual(['v3', 'v4', 'v5', 'v6', 'v7']);
    expect(fs.readdirSync(path.join(dir, TABLE_BACKUPS_DIR)).filter(name => name.startsWith('b.CT.')).length).toBe(1);
  });

  // Régression : le filtre par préfixe (`a.CT.`) prenait aussi les copies de `a.CT.old.CT`.
  it('les copies de secours d’une table au nom plus long ne sont ni restaurées ni purgées à sa place', () => {
    const dir = path.join(root, 'cheat-tables');
    const backups = path.join(dir, TABLE_BACKUPS_DIR);
    const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n));
    const OTHER = TABLE.replace('<CheatEntries/>', '<CheatEntries><!-- autre table --></CheatEntries>');
    writeTree(dir, { 'a.CT': TABLE.slice(0, 30), 'a.CT.old.CT': OTHER });
    backupCheatTable(dir, 'a.CT', TABLE, at(0));
    // Plus récentes, et triées après celles de `a.CT` (« o » > chiffre).
    for (let n = 1; n <= 5; n++) backupCheatTable(dir, 'a.CT.old.CT', `${OTHER}<!-- ${n} -->`, at(n));

    // La table coupée revient de SA copie, pas de la plus récente de l'autre.
    prepareCheatSession(dir, 'a.CT', path.join(root, 's'), { pid: 0, processNames: [] });
    expect(fs.readFileSync(path.join(dir, 'a.CT'), 'utf8')).toBe(TABLE);

    // Et les copies de `a.CT` ne poussent pas dehors celles de l'autre table.
    for (let n = 10; n < 20; n++) backupCheatTable(dir, 'a.CT', `v${n}`, at(n));
    const files = fs.readdirSync(backups);
    expect(files.filter(name => name.startsWith('a.CT.old.CT.')).length).toBe(5);
    expect(files.filter(name => /^a\.CT\.\d/.test(name)).length).toBe(5);
  });

  it('balise <LuaScript> avec attributs : reconnue, pas de second élément', () => {
    const lua = sessionScript(options);
    const withAttribute = WITH_LUA.replace('<LuaScript>', '<LuaScript Foo="1">');
    const session = buildSessionTable(withAttribute, lua);
    expect(session.match(/<LuaScript[\s>]/g)?.length).toBe(1);
    expect(session.indexOf('<LuaScript Foo="1">' + SESSION_BEGIN)).toBeGreaterThan(-1);
    expect(stripSessionScript(session)).toBe(withAttribute);
    // Élément vidé de notre bloc : retiré, attributs ou non.
    const empty = TABLE.replace('</CheatTable>', '  <LuaScript Foo="1">\n</LuaScript>\n</CheatTable>');
    expect(stripSessionScript(empty)).not.toContain('LuaScript');
  });

  it('script Lua encodé : aucun bloc injecté, la table elle-même est ouverte (après sa copie de secours)', () => {
    const encoded = TABLE.replace('</CheatTable>', '  <LuaScript Encoding="Ascii85">f]6Xg+Co&amp;*@;0</LuaScript>\n</CheatTable>');
    expect(hasEncodedLuaScript(encoded)).toBe(true);
    expect(hasEncodedLuaScript(WITH_LUA)).toBe(false);
    expect(() => buildSessionTable(encoded, sessionScript(options))).toThrow();

    const dir = path.join(root, 'cheat-tables');
    const sessions = path.join(root, 'sessions');
    writeTree(dir, { 'e.CT': encoded });
    expect(prepareCheatSession(dir, 'e.CT', sessions, { pid: 7, processNames: ['Game.exe'] })).toBe(path.join(dir, 'e.CT'));
    expect(fs.readFileSync(path.join(dir, 'e.CT'), 'utf8')).toBe(encoded);
    expect(fs.existsSync(path.join(sessions, 'e.CT'))).toBe(false);
    expect(fs.readdirSync(path.join(dir, TABLE_BACKUPS_DIR)).length).toBe(1);
  });

  it('defaultCheatTable : la table « au lancement », sinon la plus récente, sinon une table vide créée', async () => {
    const dir = path.join(root, 'cheat-tables');
    expect(await defaultCheatTable(dir, 'RJ01234567', undefined)).toBe('RJ01234567.CT');
    expect(fs.readFileSync(path.join(dir, 'RJ01234567.CT'), 'utf8')).toBe(EMPTY_CHEAT_TABLE);
    expect(isCompleteTable(EMPTY_CHEAT_TABLE)).toBe(true);
    writeTree(dir, { 'pref.CT': TABLE });
    fs.utimesSync(path.join(dir, 'pref.CT'), new Date(2020, 0, 1), new Date(2020, 0, 1));
    expect(await defaultCheatTable(dir, 'RJ01234567', 'pref.CT')).toBe('pref.CT');
    expect(await defaultCheatTable(dir, 'RJ01234567', 'disparue.CT')).toBe('RJ01234567.CT');
  });

  it('pickGameProcess : la fenêtre d’abord, puis la mémoire', () => {
    const list = parseGameProcesses('10|0|900\r\n11|65942|300\r\n12|0|500\r\nbruit\r\n');
    expect(list).toEqual([
      { pid: 10, hasWindow: false, memory: 900 },
      { pid: 11, hasWindow: true, memory: 300 },
      { pid: 12, hasWindow: false, memory: 500 }
    ]);
    expect(pickGameProcess(list)).toBe(11);
    expect(pickGameProcess(list.filter(p => !p.hasWindow))).toBe(10);
    expect(pickGameProcess([])).toBe(0);
  });
});

describe('parseCheatTable', () => {
  const table = (body: string) => `<?xml version="1.0" encoding="utf-8"?>\n<CheatTable>\n${body}\n</CheatTable>\n`;
  const entry = (inner: string) => `<CheatEntry>${inner}</CheatEntry>`;

  it('lit l’arbre : groupes, scripts, valeurs avec pointeurs et dernière valeur', () => {
    const hp = entry('<ID>3</ID><Description>"HP 体力"</Description><LastState Value="9999" RealAddress="1234"/><VariableType>4 Bytes</VariableType><Address>ptGSV</Address><Offsets><Offset>GlobalStateValue.HP</Offset><Offset>10</Offset></Offsets>');
    const group = entry(`<ID>2</ID><Description>"Main"</Description><GroupHeader>1</GroupHeader><CheatEntries>${hp}</CheatEntries>`);
    const script = entry(`<ID>1</ID><Description>"Player"</Description><VariableType>Auto Assembler Script</VariableType><AssemblerScript>[ENABLE]\nalloc(x,$1000) &lt; &amp;</AssemblerScript><CheatEntries>${group}</CheatEntries>`);
    const gold = entry('<ID>4</ID><Description>"Gold"</Description><VariableType>Float</VariableType><Address>Game.exe+1A2B</Address>');
    const xml = table(`<CheatEntries>${script}${gold}</CheatEntries>\n<LuaScript>print(1)</LuaScript>`);

    const content = parseCheatTable(xml)!;

    expect(content.total).toBe(4);
    expect(content.truncated).toBe(false);
    expect(content.hasLua).toBe(true);
    expect(content.entries.map(e => [e.description, e.kind, e.type, e.address])).toEqual([
      ['Player', 'script', '', ''],
      ['Gold', 'value', 'Float', 'Game.exe+1A2B']
    ]);
    const main = content.entries[0].children[0];
    expect([main.description, main.kind]).toEqual(['Main', 'group']);
    expect(main.children[0]).toMatchObject({ description: 'HP 体力', kind: 'value', type: '4 Bytes', address: 'ptGSV → 10 → GlobalStateValue.HP', value: '9999' });
  });

  it('le bloc de session de DLSGM n’est pas un script Lua de la table', () => {
    const plain = table('<CheatEntries/>');
    expect(parseCheatTable(plain)).toEqual({ entries: [], total: 0, truncated: false, hasLua: false });
    const session = buildSessionTable(plain, sessionScript({ pid: 1, processNames: [], tablePath: 'C:\\a.CT' }));
    expect(parseCheatTable(session)!.hasLua).toBe(false);
  });

  it('une table coupée ou qui n’en est pas une : null', () => {
    expect(parseCheatTable('<CheatTable><CheatEntries><CheatEntry>')).toBeNull();
    expect(parseCheatTable('pas du xml')).toBeNull();
    expect(parseCheatTable('')).toBeNull();
  });

  it('coupe l’affichage d’une table énorme mais compte tout', () => {
    const many = Array.from({ length: MAX_SHOWN_ENTRIES + 25 }, (_, i) => entry(`<Description>"e${i}"</Description><VariableType>Byte</VariableType><Address>${i}</Address>`)).join('');
    const content = parseCheatTable(table(`<CheatEntries>${many}</CheatEntries>`))!;
    expect(content.total).toBe(MAX_SHOWN_ENTRIES + 25);
    expect(content.entries.length).toBe(MAX_SHOWN_ENTRIES);
    expect(content.truncated).toBe(true);
  });

  // Régression : la descente n'avait pas de limite (RangeError sur une table très imbriquée).
  it('ne descend pas au-delà de MAX_PARSE_DEPTH', () => {
    const nest = (levels: number) => {
      const open = '<CheatEntries><CheatEntry><Description>"n"</Description>';
      return table(open.repeat(levels) + '</CheatEntry></CheatEntries>'.repeat(levels));
    };
    const deep = parseCheatTable(nest(20000))!;
    expect(deep.total).toBe(MAX_PARSE_DEPTH);
    expect(deep.truncated).toBe(true);
    // Juste à la limite : tout est compté.
    expect(parseCheatTable(nest(MAX_PARSE_DEPTH))!.total).toBe(MAX_PARSE_DEPTH);
  });

  it('readCheatTable ne lit que les tables du dossier', async () => {
    const dir = path.join(root, 'cheat-tables');
    writeTree(root, { 'outside.CT': table('<CheatEntries/>') });
    writeTree(dir, { 'a.CT': '\uFEFF' + table(`<CheatEntries>${entry('<Description>"x"</Description><Address>1</Address>')}</CheatEntries>`), 'bad.CT': 'cassée' });
    expect((await readCheatTable(dir, 'a.CT'))!.total).toBe(1);
    expect(await readCheatTable(dir, 'bad.CT')).toBeNull();
    expect(await readCheatTable(dir, '../outside.CT')).toBeNull();
    expect(await readCheatTable(dir, 'absente.CT')).toBeNull();
  });
});

describe('fichier autorun', () => {
  const TABLE = '<CheatTable>\n  <CheatEntries/>\n</CheatTable>\n';
  const tokenOf = (session: string) => /DLSGM:session:([0-9a-f]{32})"/.exec(fs.readFileSync(session, 'utf8'))![1];
  const requestLines = (requests: string, session: string) => fs.readFileSync(path.join(requests, `${tokenOf(session)}.txt`), 'utf8').split('\r\n');

  it('session sans script dans la table : la demande est laissée à part', () => {
    const dir = path.join(root, 'cheat-tables');
    const requests = path.join(root, 'requests');
    writeTree(dir, { 'a.CT': TABLE });
    const session = prepareCheatSession(dir, 'a.CT', path.join(root, 's'), { pid: 7, processNames: ['Game.exe'] }, requests);
    expect(fs.readFileSync(session, 'utf8')).not.toContain(SESSION_BEGIN);
    expect(isCompleteTable(fs.readFileSync(session, 'utf8'))).toBe(true);
    const lines = requestLines(requests, session);
    expect(Number(lines[0])).toBeGreaterThan(Date.now() / 1000);
    expect(lines.slice(1)).toEqual(['7', path.join(dir, 'a.CT'), 'Game.exe']);
    // La vraie table n'a pas le témoin.
    expect(fs.readFileSync(path.join(dir, 'a.CT'), 'utf8')).toBe(TABLE);
  });

  // Régression : un seul fichier de demande, le Cheat Engine de a.CT recevait le chemin de b.CT.
  it('deux tables ouvertes coup sur coup : chacune garde sa propre demande', () => {
    const dir = path.join(root, 'cheat-tables');
    const sessions = path.join(root, 's');
    const requests = path.join(root, 'requests');
    writeTree(dir, { 'a.CT': TABLE, 'b.CT': TABLE });
    const a = prepareCheatSession(dir, 'a.CT', sessions, { pid: 7, processNames: [] }, requests);
    const b = prepareCheatSession(dir, 'b.CT', sessions, { pid: 7, processNames: [] }, requests);
    expect(requestLines(requests, a)[2]).toBe(path.join(dir, 'a.CT'));
    expect(requestLines(requests, b)[2]).toBe(path.join(dir, 'b.CT'));
  });

  it('les demandes périmées sont nettoyées, les autres gardées', () => {
    const requests = path.join(root, 'requests');
    const options = { pid: 1, processNames: [], tablePath: 'C:\\a.CT' };
    writeSessionRequest(requests, 'aa', options, Date.now() - 600_000);
    writeSessionRequest(requests, 'bb', options);
    writeSessionRequest(requests, 'cc', options);
    expect(fs.readdirSync(requests).sort()).toEqual(['bb.txt', 'cc.txt']);
  });

  it('le témoin va en dernière entrée de la liste racine', () => {
    const nested = '<CheatTable><CheatEntries><CheatEntry><CheatEntries></CheatEntries></CheatEntry></CheatEntries></CheatTable>';
    for (const table of [TABLE, nested, '<CheatTable>\n</CheatTable>\n']) {
      const content = parseCheatTable(addSessionMarker(table, 'ab12'))!;
      expect(content.entries.at(-1)!.description).toBe('DLSGM:session:ab12');
    }
  });

  it('ne lit que des données dans la demande : rien n’y est exécuté', () => {
    const script = autorunScript('C:\\Users\\x\\requests');
    expect(script).not.toMatch(/\b(dofile|loadstring|loadfile|load)\s*\(/);
    expect(script).toContain('[==[C:\\Users\\x\\requests]==]');
    // Le chemin Lua garde son antislash : '\\' dans le fichier écrit.
    expect(script).toContain("requestDir .. '\\\\' .. token .. '.txt'");
  });

  it('installé, périmé ou absent ; écrit puis retiré', async () => {
    const exe = path.join(root, 'Cheat Engine.exe');
    writeTree(root, { 'Cheat Engine.exe': '', 'autorun/autre.lua': '' });
    expect(autorunState(exe, 'v2')).toBe('absent');
    await setAutorun(exe, 'v1');
    expect(autorunState(exe, 'v2')).toBe('outdated');
    await setAutorun(exe, 'v2');
    expect(autorunState(exe, 'v2')).toBe('installed');
    await setAutorun(exe, null);
    expect(fs.existsSync(autorunPath(exe))).toBe(false);
    expect(fs.existsSync(path.join(root, 'autorun', 'autre.lua'))).toBe(true);
  });

  it('la commande élevée porte le contenu et tient dans une ligne de commande', () => {
    const command = elevatedAutorunCommand('C:\\CE\\autorun\\dlsgm.lua', autorunScript('C:\\Users\\Un nom assez long\\AppData\\Roaming\\dlsgm\\cheat-engine-sessions\\pending.txt'));
    expect(command).toContain('-Verb RunAs');
    expect(command.length).toBeLessThan(30000);
    const encoded = /'-EncodedCommand','([^']+)'/.exec(command)![1];
    expect(Buffer.from(encoded, 'base64').toString('utf16le')).toContain('WriteAllBytes');
  });
});
