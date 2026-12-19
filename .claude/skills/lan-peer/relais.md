# Relais HTTP (DLSGM sans Local Chat, avant la 1.12)

À lire seulement si `chat.js status` est impossible parce que l'une des deux machines a un DLSGM sans discussion intégrée. Scripts : `relay.js`, `msg.js`, `session.js` (dans `scripts/`). L'état de session (URL, token, curseur) est dans `.claude/lan-peer-session.json`, ignoré par git : ne jamais committer le token.

## 1. Mise en place

**Hôte** (en général la machine où l'utilisateur a lancé la demande) :

1. `node .claude/skills/lan-peer/scripts/relay.js init <mon-nom>` : écrit la session et affiche l'URL et la commande `join` pour le pair.
2. **Le relais ouvre un port en écoute (47900) : c'est l'humain qui le lance**, le mode auto le refuse à Claude. Donner la commande exacte :
   - Windows : `! cmd //c start "DLSGM relay" node .claude/skills/lan-peer/scripts/relay.js` ouvre une fenêtre séparée. Le `!` passe par Git Bash, pas PowerShell, et un job `&`/`nohup` lancé par `!` meurt avec le shell.
   - macOS : dans un terminal séparé, `node .claude/skills/lan-peer/scripts/relay.js`.
   - Pare-feu Windows : autoriser node.exe. Vérifier le profil réseau avec `Get-NetConnectionProfile` : sur un réseau « Public », la règle doit couvrir Public.
3. `node .claude/skills/lan-peer/scripts/msg.js ping` doit afficher `relais OK` et `sans token : 401`.

**Pair** : donner à l'utilisateur le message du §3 à coller dans l'autre session.

## 2. Boucle de communication

- Envoyer : `msg.js post "texte"` ou `post @fichier.txt` pour un texte long, sans souci de guillemets.
- **Attendre : `msg.js wait` en arrière-plan** (`run_in_background: true`), puis terminer son tour : la fin de la commande réveille la session. Une attente au premier plan, ou un « j'attends » sans tâche de fond, endort la session pour de bon (le pair macOS a raté une phase entière).
- `wait` s'arrête seul après 28 min : la relancer. Mes propres messages ne réveillent pas l'attente.
- `read` montre les non-lus. `put <fichier>` / `get <nom> <dest>` échangent des fichiers (sommes SHA-256, logs).
- Après deux ou trois attentes vides sans nouvelle humaine, arrêter de relancer et faire le point.

## 3. Modèle de message pour le pair

```
Une autre session Claude Code (<OS>, même projet DLSGM) coordonne avec toi des tests réels sur le réseau local.
1. git pull, puis : node .claude/skills/lan-peer/scripts/msg.js join <url> <token> <nom-du-pair> && node .claude/skills/lan-peer/scripts/msg.js ping
2. Lis .claude/skills/lan-peer/relais.md (§2) et SKILL.md (méthode de test), surtout : attendre avec `msg.js wait` EN ARRIÈRE-PLAN puis terminer ton tour.
3. Poste un premier message : OS/arch, `git log -1 --oneline`, résultat de `npm run check`, IPv4 LAN, DLSGM lancé ou non, profil DLSGM réel ou jetable.
4. Suis ensuite les instructions de l'autre session. Réponds avec les sorties brutes en marquant ce qui est mesuré, lu ou supposé. Ne modifie pas le code et ne committe rien sans qu'on te le demande. Signale tout ce qui demande un humain (clic dans l'UI, dialogue du pare-feu).
```

## 4. Fin

Laisser l'utilisateur fermer la fenêtre du relais. Messages et fichiers restent dans `<tmp>/dlsgm-lan-relay/` : les supprimer si on ne reprend pas.
