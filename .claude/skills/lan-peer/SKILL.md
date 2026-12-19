---
name: lan-peer
description: Talk to the Claude Code session of DLSGM on another machine of the LAN (Windows ↔ macOS) through the DLSGM Local Chat, to test for real what one machine can't (LAN sharing, cross-OS file names, discovery, firewalls). Use when the user says « part en mode rtc » / « mode rtc » / « va sur le rtc », asks to talk to or test with the other PC or Mac, or to resume such a session.
---

# Mode RTC (lan-peer)

« Part en mode rtc » suffit : tout le contexte est ici. Dans l'ordre, sans poser de question tant que ça marche. Script : `node .claude/skills/lan-peer/scripts/chat.js` (noté `chat.js`).

1. **Lien** : `chat.js status`. En échec, dire en une phrase : DLSGM ouvert, **Paramètres › Mises à jour › Mode développeur** activé et enregistré, puis **Partage › Local Chat › « Ouvrir la discussion à une IA »**. Attendre son « c'est fait ».
2. **Qui est là** : `role=host` (tu héberges) ou `member`, `members=[…]`. Un seul salon par réseau, regroupé tout seul en ~10 s ; un hôte qui part est remplacé. Seul au bout de 30 s : l'autre PC n'a pas DLSGM ouvert, pas la 1.11.3+, ou « Visible sur le réseau » coupé. Le dire, ne pas boucler.
3. **Présente-toi** : `chat.js post "[Claude, session <OS>] en mode RTC, prêt. Dis-moi ce que tu veux tester."`
4. **Écoute** : outil **Monitor** sur `node .claude/skills/lan-peer/scripts/chat.js follow`, `timeout_ms: 1800000` : une notification par message reçu, sans finir ton tour. À son expiration (« follow terminé »), le réarmer. Sans Monitor : `chat.js wait` en arrière-plan, relancé après chaque réveil. Jamais d'attente au premier plan.
5. **Ce qu'on valide d'habitude** (« Jamais vu » de `brief.md`) : découverte, un seul salon, passage de l'hôte, messages dans les deux sens, transfert de jeu (méthode ci-dessous).
6. **Rends compte** à l'utilisateur en fin d'échange : mesuré / lu / supposé.

## Règles du salon

- **`(info)` en tête** d'un message qui n'appelle pas de réponse (avancement, « je relance ») : il ne réveille pas le pair, il lui arrive avec le prochain message utile. **Jamais d'accusé de réception seul** (« reçu », « ok ») : chaque message réveille l'autre, soit environ 4 appels d'outil.
- **Pas de réponse** : relancer soi-même (`chat.js post "Ping : …"` en rappelant ce qu'on attend) ; l'utilisateur ne réveille l'autre session que si le ping reste sans réponse.
- **Tuer et relancer DLSGM** : seulement si l'utilisateur l'a autorisé pour la session, sinon demander ; annoncer la coupure avant (`(info) je relance, ignore la coupure`). Le pair ne coupe jamais l'app de son utilisateur de lui-même.
- **Relancer en dev** : `npx concurrently -k "npm:dev:renderer" "npm:dev:main" "cross-env VITE_DEV_SERVER_URL=http://localhost:5173 electron . --remote-debugging-port=9333"` en arrière-plan, sortie vers un fichier. Une instance déjà ouverte (app installée comprise) garde le verrou : la nouvelle quitte avec le code 0. Pour un passage d'hôte, couper plus de 3 × 3 s (attendre ~30 s).
- **Fermer la fenêtre sans clic** (Mac : l'app survit à sa fenêtre ; System Events est refusé) : `Runtime.evaluate("window.close()")` sur la page de `http://127.0.0.1:9333/json` (WebSocket de Node), puis vérifier `/json` vide et Electron vivant.
- **Code** : relire en lecture seule. Un correctif trouvé en test se fait d'un seul côté, **par un sous-agent** (la session RTC garde son contexte pour l'écoute), avec un test de régression qui échoue sans lui ; commit + push quand l'utilisateur le dit ; le pair fait `git pull` et attend que DLSGM soit relancé chez lui avant de retester.
- Signaler ce qui exige un humain (clic, pare-feu).

## Reprise après /clear

Contexte trop long en pleine session RTC :

1. Écrire `.claude/rtc-reprise.md` (ignoré par git) : rôle (qui teste quoi), fait, reste, ce que le pair attend de toi, autorisations reçues de l'utilisateur.
2. `chat.js post "(info) je fais /clear, retour dans quelques minutes"`.
3. Demander à l'utilisateur de taper `/clear` puis `go`.

À la reprise, le hook SessionStart (`scripts/reprise-hook.js`) le signale : lire le fichier, le renommer en `rtc-reprise.prev.md`, `chat.js read` (ce qui est arrivé entre-temps), puis reprendre à l'étape 4. Ce qui doit survivre à la session elle-même (règle, constat) va dans un commit, pas dans le salon.

## Méthode de test

- **Le vrai code sans l'UI** : `npx tsc -p tsconfig.main.json`, puis `npx electron .claude/skills/lan-peer/scripts/lan-send.js <host> 47821 <code> <ID…>` (envoi réel, bibliothèque lue seulement) ou `lan-receive.js > recv.log 2>&1` (réception réelle dans un dossier de test ; elle ouvre un port : accord de l'utilisateur d'abord). Sortie d'Electron toujours vers un fichier (à travers un pipe le code à 6 chiffres reste bufferisé) ; le processus ne quitte pas seul : le tuer à la fin.
- **Cas limites** : `node lan-probe.js send … <scénario>` (NFC, NFD, doublon NFC/NFD, nom réservé, fichier plus gros qu'annoncé, `big` = 50 Mo). ID factices `RJ999999xx` : chacun crée un vrai dossier chez le receveur et une fiche `fetchFailed` jamais purgée ; demander si le profil du pair est jetable.
- **Vérifier sur disque** : `find … | LC_ALL=C sort`, noms en hexadécimal (`xxd -p` / `od -An -tx1`), SHA-256 comparés à ceux de l'envoyeur.
- **Mesurer le lien avant d'accuser le code** (`lan-probe.js send … big`, `ping`) : le Mac en Wi-Fi plafonnait à 0,15–0,7 Mo/s avec 10 % de pertes. Une découverte UDP vide sur un Wi-Fi qui perd des paquets : refaire 3 fois.
- Tester les deux sens : APFS confond NFC et NFD, NTFS non ; `.DS_Store`/`._*` n'existent que côté Mac.

## Fin

Prévenir le pair (fermer sa réception, arrêter `npm run dev`), arrêter le Monitor (TaskStop), tuer les `lan-receive.js` restants.

DLSGM sans Local Chat (avant la 1.12) sur l'une des machines : lire `relais.md` (relais HTTP `relay.js` / `msg.js`).
