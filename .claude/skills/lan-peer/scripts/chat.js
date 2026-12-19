#!/usr/bin/env node
// Parle dans la discussion réseau local de DLSGM par son API locale (127.0.0.1),
// à la place du relais relay.js. Node seul, mêmes commandes sous Windows et macOS.
//
//   node chat.js status                 état du salon et de l'API
//   node chat.js read                   messages non lus (le curseur avance)
//   node chat.js wait [secondes]        attend un nouveau message (défaut 1500 s) ; À LANCER EN ARRIÈRE-PLAN
//   node chat.js post "texte" | @fichier  envoie un message (nom : « Claude (nom du PC) »)
//
// Il faut que, dans DLSGM, le mode développeur (Paramètres › Mises à jour) soit activé, puis Partage › Local Chat › « Ouvrir la discussion à une IA » : DLSGM écrit alors
// `lan-chat-api.json` (port + jeton) dans son dossier de données. Le curseur de lecture est dans
// `.claude/lan-chat-cursor.json` (ignoré par git, comme le jeton).
'use strict';
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const APP_DIR = process.env.DLSGM_USER_DATA ||
  (process.platform === 'win32' ? path.join(process.env.APPDATA || '', 'dlsgm')
    : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'dlsgm')
      : path.join(os.homedir(), '.config', 'dlsgm'));
const CURSOR = path.join(__dirname, '..', '..', '..', 'lan-chat-cursor.json');

function info() {
  try {
    return JSON.parse(fs.readFileSync(path.join(APP_DIR, 'lan-chat-api.json'), 'utf8'));
  } catch {
    console.error('API de discussion désactivée ou DLSGM fermé : active le mode développeur puis Partage › Local Chat (fichier attendu : ' + path.join(APP_DIR, 'lan-chat-api.json') + ').');
    process.exit(2);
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
    req.on('error', reject);
    req.end(payload);
  });
}

function loadCursor() {
  try { return JSON.parse(fs.readFileSync(CURSOR, 'utf8')); } catch { return { epoch: '', after: 0 }; }
}

function show(messages) {
  for (const m of messages) {
    const time = new Date(m.ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    console.log(`[${m.n}] ${time} ${m.from} : ${m.text}`);
  }
}

// Le salon change (rejoint, quitté) : la numérotation repart de zéro, le curseur aussi.
async function fetchNew(waitSeconds) {
  let cursor = loadCursor();
  let data = await call('GET', `/messages?after=${cursor.after}&wait=${waitSeconds}`, undefined, (waitSeconds + 10) * 1000);
  if (data.epoch !== cursor.epoch) {
    cursor = { epoch: data.epoch, after: 0 };
    data = await call('GET', '/messages?after=0', undefined);
  }
  const last = data.messages.length ? data.messages[data.messages.length - 1].n : cursor.after;
  fs.writeFileSync(CURSOR, JSON.stringify({ epoch: data.epoch, after: last }));
  return data.messages;
}

(async () => {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'status') {
    console.log(JSON.stringify(await call('GET', '/status'), null, 2));
  } else if (cmd === 'read') {
    const messages = await fetchNew(0);
    if (messages.length === 0) console.log('(rien de nouveau)');
    show(messages);
  } else if (cmd === 'wait') {
    const seconds = Math.min(Number(rest[0]) || 1500, 1500);
    // L'API borne une attente à 60 s : on la répète jusqu'au délai voulu.
    // Mes propres messages (renvoyés par le salon) ne réveillent pas l'attente : le curseur avance quand même.
    const self = `Claude (${(await call('GET', '/status')).deviceName})`;
    const end = Date.now() + seconds * 1000;
    let messages = [];
    while (messages.length === 0 && Date.now() < end) {
      messages = (await fetchNew(Math.min(55, Math.max(1, Math.ceil((end - Date.now()) / 1000))))).filter(m => m.from !== self);
    }
    if (messages.length === 0) console.log('(délai écoulé, rien de nouveau)');
    show(messages);
  } else if (cmd === 'post') {
    const arg = rest.join(' ');
    const text = arg.startsWith('@') ? fs.readFileSync(arg.slice(1), 'utf8') : arg;
    await call('POST', '/messages', { text });
    console.log('envoyé');
  } else {
    console.error('Usage : chat.js status | read | wait [s] | post "texte"|@fichier');
    process.exit(1);
  }
})().catch(error => {
  console.error('Erreur :', error.message);
  process.exit(1);
});
