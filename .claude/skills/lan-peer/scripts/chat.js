#!/usr/bin/env node
// Parle dans la discussion réseau local de DLSGM par son API locale (127.0.0.1),
// à la place du relais relay.js. Node seul, mêmes commandes sous Windows et macOS.
//
//   node chat.js status                   état du salon, sur une ligne
//   node chat.js read                     messages non lus (le curseur avance)
//   node chat.js follow [minutes]         À LANCER PAR L'OUTIL Monitor : une ligne par message reçu (défaut 29 min)
//   node chat.js wait [secondes]          attend un message puis quitte (repli sans Monitor, en arrière-plan)
//   node chat.js post "texte" | @fichier  envoie un message (nom : « Claude (nom du PC) »)
//
// Mes propres messages ne sont jamais affichés. Un message qui commence par « (info) » ne réveille
// personne : il est gardé (dans le curseur) et sort avec le prochain message qui réveille, ou au `read`.
// Un message sur plusieurs lignes est affiché sur une seule (sauts de ligne → « ⏎ »).
//
// Il faut que, dans DLSGM, le mode développeur (Paramètres › Mises à jour) soit activé, puis Partage › Local Chat › « Ouvrir la discussion à une IA » : DLSGM écrit alors
// `lan-chat-api.json` (port + jeton) dans son dossier de données. Le curseur de lecture est dans
// `.claude/lan-chat-cursor.json` (ignoré par git, comme le jeton).
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const APP_DIR = process.env.DLSGM_USER_DATA ||
  (process.platform === 'win32' ? path.join(process.env.APPDATA || '', 'dlsgm')
    : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'dlsgm')
      : path.join(os.homedir(), '.config', 'dlsgm'));
const API_FILE = path.join(APP_DIR, 'lan-chat-api.json');
const CURSOR = process.env.DLSGM_CHAT_CURSOR || path.join(__dirname, '..', '..', '..', 'lan-chat-cursor.json');
const CLOSED = 'API de discussion désactivée ou DLSGM fermé : active le mode développeur puis Partage › Local Chat (fichier attendu : ' + API_FILE + ').';
const SEEN_MAX = 600; // le salon garde 500 messages

class ApiClosed extends Error {}

function info() {
  try {
    return JSON.parse(fs.readFileSync(API_FILE, 'utf8'));
  } catch {
    throw new ApiClosed(CLOSED);
  }
}

function call(method, route, body, timeoutMs = 15000) {
  const { port, token } = info();
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request(
      { host: '127.0.0.1', port, path: route, method, timeout: timeoutMs, headers: { authorization: `Bearer ${token}`, ...(payload ? { 'content-length': payload.length } : {}) } },
      res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          let data = {};
          try { data = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { /* corps vide */ }
          if (res.statusCode >= 400) reject(new Error(`HTTP ${res.statusCode} : ${data.error || ''}`));
          else resolve(data);
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('délai dépassé')));
    // Refusée (DLSGM fermé) ou coupée net pendant une attente (DLSGM tué) : même cause, une seule ligne.
    req.on('error', error => reject(['ECONNREFUSED', 'ECONNRESET'].includes(error.code) ? new ApiClosed(CLOSED) : error));
    req.end(payload);
  });
}

function loadCursor() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CURSOR, 'utf8')); } catch { /* premier lancement */ }
  return { epoch: c.epoch || '', after: c.after || 0, seen: c.seen || [], held: c.held || [] };
}

function saveCursor(cursor) {
  cursor.seen = cursor.seen.slice(-SEEN_MAX);
  fs.writeFileSync(CURSOR, JSON.stringify(cursor));
}

// Un message rejoué après un changement d'hôte garde son auteur et son texte, pas son numéro ni son heure.
const keyOf = m => crypto.createHash('sha1').update(`${m.from}\u0000${m.text}`).digest('hex').slice(0, 12);
const isInfo = m => /^\s*(\[[^\]]*\]\s*)?\(info\)/i.test(m.text);

function line(m) {
  const time = new Date(m.ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return `[${m.n}] ${time} ${m.from} : ${String(m.text).replace(/\r?\n/g, ' ⏎ ')}`;
}

let selfName = null;
async function self() {
  if (selfName === null) selfName = `Claude (${(await call('GET', '/status')).deviceName})`;
  return selfName;
}

// Nouveaux messages des autres, jamais vus. Le salon change (rejoint, quitté, hôte relancé) :
// la numérotation repart de zéro et l'historique est rejoué ; on n'en garde que ce qui n'a pas été vu.
async function fetchNew(waitSeconds) {
  const me = await self();
  const cursor = loadCursor();
  let data = await call('GET', `/messages?after=${cursor.after}&wait=${waitSeconds}`, undefined, (waitSeconds + 10) * 1000);
  if (data.epoch !== cursor.epoch) {
    cursor.epoch = data.epoch;
    cursor.after = 0;
    data = await call('GET', '/messages?after=0', undefined);
  }
  const seen = new Set(cursor.seen);
  const fresh = [];
  for (const m of data.messages) {
    cursor.after = Math.max(cursor.after, m.n);
    const key = keyOf(m);
    if (seen.has(key)) continue;
    seen.add(key);
    cursor.seen.push(key);
    if (m.from !== me) fresh.push(m);
  }
  saveCursor(cursor);
  return fresh;
}

// Rend les messages qui réveillent (avec les « (info) » gardés avant eux), ou [] en gardant les « (info) ».
function release(messages, force) {
  const cursor = loadCursor();
  const all = cursor.held.concat(messages);
  if (all.length === 0 || (!force && all.every(isInfo))) {
    cursor.held = all;
    saveCursor(cursor);
    return [];
  }
  cursor.held = [];
  saveCursor(cursor);
  return all;
}

function statusLine(s) {
  const members = s.members && s.members.length ? s.members.join(', ') : '-';
  return `role=${s.role} connected=${s.connected} members=[${members}] device=${s.deviceName} api=${s.apiEnabled ? s.apiPort : 'off'} visible=${s.enabled} epoch=${String(s.epoch).slice(0, 8)}`;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function follow(minutes) {
  const end = Date.now() + minutes * 60_000;
  let down = null; // dernière erreur signalée, pour ne l'écrire qu'une fois
  while (Date.now() < end) {
    try {
      // Au retour d'une coupure, le salon a pu changer (nouvelle numérotation) : un premier appel sans attente
      // le constate tout de suite, au lieu d'attendre 55 s un numéro qui n'arrivera peut-être pas.
      const waitSeconds = down ? 0 : Math.min(55, Math.max(1, Math.ceil((end - Date.now()) / 1000)));
      const out = release(await fetchNew(waitSeconds), false);
      if (down) { console.log('(API de nouveau joignable)'); down = null; }
      if (out.length) console.log(out.map(line).join('\n'));
    } catch (error) {
      const text = error instanceof ApiClosed ? 'DLSGM fermé ou API coupée' : `Erreur : ${error.message}`;
      if (text !== down) { console.log(text); down = text; }
      selfName = null;
      await sleep(5000);
    }
  }
  console.log(`(follow terminé après ${minutes} min : le relancer)`);
}

(async () => {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'status') {
    console.log(statusLine({ ...(await call('GET', '/status')) }));
  } else if (cmd === 'read') {
    const out = release(await fetchNew(0), true);
    console.log(out.length ? out.map(line).join('\n') : '(rien de nouveau)');
  } else if (cmd === 'follow') {
    await follow(Math.min(Number(rest[0]) || 29, 29));
  } else if (cmd === 'wait') {
    const end = Date.now() + Math.min(Number(rest[0]) || 1500, 1500) * 1000;
    let out = [];
    while (out.length === 0 && Date.now() < end) {
      out = release(await fetchNew(Math.min(55, Math.max(1, Math.ceil((end - Date.now()) / 1000)))), false);
    }
    console.log(out.length ? out.map(line).join('\n') : '(délai écoulé, rien de nouveau)');
  } else if (cmd === 'post') {
    const arg = rest.join(' ');
    const text = arg.startsWith('@') ? fs.readFileSync(arg.slice(1), 'utf8') : arg;
    await call('POST', '/messages', { text });
    console.log('envoyé');
  } else {
    console.error('Usage : chat.js status | read | follow [min] | wait [s] | post "texte"|@fichier');
    process.exit(1);
  }
})().catch(error => {
  console.error(error instanceof ApiClosed ? error.message : 'Erreur : ' + error.message);
  process.exit(error instanceof ApiClosed ? 2 : 1);
});
