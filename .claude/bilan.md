# Bilan : complément propre à DLSGM

Complète `~/.claude/skills/bilan/SKILL.md` et prime sur lui pour ce projet.

## Où sont les choses

- **Bilans et mesures** : ce fichier (sections « Bilans » et « Registre des effets »).
- **Plan** : `todo` (liste de l'utilisateur) et `FEATURES-PROPOSEES.md` (propositions notées par l'utilisateur), ignorés par git. Assez courts pour être lus sans sous-agent.
- **Documents pour Claude** : `CLAUDE.md` (ce qui vaut partout) et `.claude/rules/<zone>.md` (notes par fonctionnalité, chargées par zone ; index dans `CLAUDE.md`). Une note de fonctionnalité ajoutée à `CLAUDE.md` au lieu de sa règle est un constat du bilan.
- **Vérifications** : `npm run check` (types + tests, environ 12 s). Ne pas lancer l'app ni un jeu pour un bilan.
- **Code** : la revue du diff de la période se fait par un sous-agent (le diff d'une période dépasse 5 000 lignes) ; lui donner les règles de la zone plutôt que tout `CLAUDE.md`.

## Plafonds

En octets, relevés au niveau du 2026-12-08 : ce sont des garde-fous contre la croissance, pas des cibles. `CLAUDE.md` garde le manuel de travail (11 Ko, choix de l'utilisateur) ; le reste (22 Ko) est ce qui vaut pour toutes les zones. `outils-en-jeu.md` et `apparence.md` regroupent des fonctionnalités qui partagent leurs règles ; une règle qui dépasse se découpe en deux zones.

```toml
[[budget]]
motif = "CLAUDE.md"
plafond = 35000
quand = "toujours"

[[budget]]
motif = ".claude/rules/*.md"
plafond = 13000
quand = "par zone"

[[budget]]
motif = ".claude/bilan.md"
plafond = 6500
quand = "à l'invocation"

[[budget]]
motif = ".claude/skills/lan-peer/SKILL.md"
plafond = 6500
quand = "à l'invocation"
```

Dépassement connu et accepté : le total commun de `.claude/rules/*.md` (16 000 octets, pensé pour des règles toutes chargées par une même tâche) ; ici il y en a 12 pour 72 Ko et une tâche en charge une ou deux. À surveiller à la place : la colonne « règles chargées » des sessions.

## Bilans

| Date | Période | `CLAUDE.md` | Contexte initial | Tokens d'entrée | Sessions > 180 k |
|---|---|---|---|---|---|
| 2026-12-08 | début → `91e6698` | 95 407 → 33 344 o (12 règles) | 84 k | 45 M, 41 % fixe | 4/5 (99 %) |
| 2026-12-16 | → `11ec455` | 33 668 o | 54 k | 46 M, 25 % | 2/6 (88 %) |
| 2026-12-17 | → `b98f010` | 32 937 o (`import.md` découpé, `dlsite.md`) | 54 k | 43 M | 2/7 (88 %) |
| 2026-12-19 | → `0edbd9c` | 33 698 o ; règles `extension-navigateur.md`, `remappage-clavier.md` (découpée de `outils-en-jeu.md`) | 54 k | 79 M, 31 % | 4/14 (77 %) |

## Registre des effets

| Date | Changement | Problème visé | Mesure | Verdict |
|---|---|---|---|---|
| 2026-12-08 | Notes par fonctionnalité déplacées de `CLAUDE.md` vers `.claude/rules/` (`paths:`) | 24 k tokens chargés à chaque appel | contexte initial des sessions (84 k avant) ; colonne « règles chargées » non vide quand une zone est touchée | 12-17 : efficace (54 k) |
| 2026-12-08 | Notes de la mémoire de Claude recopiées dans `CLAUDE.md` › Working agreements, mémoire vidée | consignes invisibles pour l'utilisateur | aucune écriture dans la mémoire ; workflow de commit toujours suivi | 12-17 : efficace |
| 2026-12-08 | Avant un tag de version : lister ce qui n'a jamais été vu tourner dans l'app | 1.6.0 et 1.7.0 publiées sans essai à l'écran | la liste apparaît avant chaque bump | 12-17 : sans effet (liste après le tag et incomplète) |
| 2026-12-04 | « Une session = une tâche » (`~/.claude/CLAUDE.md`) | sessions de 200 à 340 k de contexte | part des tokens dans les sessions > 180 k (99 % avant) | 12-17 : sans effet (88 %), complété par une alerte |
| 2026-12-16 | Hook `~/.claude/hooks/pas_de_code_par_bash.py` (PreToolUse, Bash) | règle « Edit, pas Bash » écrite mais non suivie, règles de zone non chargées | colonne « règles chargées » ; contournements et faux refus dans les transcripts | 12-17 : partiel (7 refus dont 4 faux, 1 contournement par script) |
| 2026-12-16 | `scripts/i18n-add.mjs` et `scripts/app-drive.cjs` | scripts jetables réécrits à chaque session | plus de script équivalent dans le scratchpad | 12-17 : efficace |
| 2026-12-16 | Titre de release montré avant le tag | titres tagués sans aperçu, à refaire | aucune reprise de titre | 12-17 : efficace (un seul cas) |
| 2026-12-17 | Hook `alerte_contexte.py` (rappel à 180 k) | sessions trop longues | part des tokens > 180 k | 12-19 : sans effet (77 %, 3 sessions encore > 250 k) → renforcer |
| 2026-12-17 | Hook Bash : chemins relatifs admis après `cd` temporaire | 4 faux refus sur 7 | faux refus | 12-19 : partiel (un refus dans 5 sessions sur 13, faux refus non chiffrés) |
| 2026-12-17 | `brief.md` › « Jamais vu à l'écran », complété à chaque commit | liste incomplète au tag | liste au prochain tag | 12-19 : efficace (5 sur 5) |
| 2026-12-17 | Conventions d'interface et « refus sans alternative » écrites | recadrages, filtre refait | mêmes corrections | 12-19 : pas assez de données |
| 2026-12-19 | Hook `~/.claude/hooks/pas_de_trailer_claude.py` (PreToolUse, Bash) | `Co-Authored-By` ajouté par le rappel d'environnement malgré `CLAUDE.md` (752fa22b) | trailers dans `git log` ; refus du hook | |
| 2026-12-19 | Règle `extension-navigateur.md` (bump de `manifest.version`, serveur local) | extension sans aucune documentation | règle chargée quand `extension/` est touché | |
| 2026-12-19 | `remappage-clavier.md` découpée de `outils-en-jeu.md` | plafond 13 000 dépassé | `doc_budget.py` | |
| 2026-12-19 | Drapeau `absentFromDlsite` (fiche vide en direct et par le VPN) | re-fetchs automatiques inutiles à chaque scan | requêtes par scan pour ces fiches | |
| 2026-12-19 | Skill `lan-peer` : écoute par Monitor + `chat.js follow`, messages `(info)` qui ne réveillent pas, pas d'accusé de réception seul ; reprise après `/clear` (hook SessionStart) | chaque message du salon coûtait ~4 appels d'outil (`wait` en arrière-plan, lecture, relance) | appels d'outil par message reçu dans les transcripts RTC (≈4 avant) | |
