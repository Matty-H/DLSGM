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
motif = ".claude/skills/lan-peer/SKILL.md"
plafond = 6500
quand = "à l'invocation"
```

Dépassement connu et accepté : le total commun de `.claude/rules/*.md` (16 000 octets, pensé pour des règles toutes chargées par une même tâche) ; ici il y en a 12 pour 72 Ko et une tâche en charge une ou deux. À surveiller à la place : la colonne « règles chargées » des sessions.

## Bilans

| Date | Période | `CLAUDE.md` | Contexte initial | Tokens d'entrée | Sessions > 180 k |
|---|---|---|---|---|---|
| 2026-12-08 | début → `91e6698` + Steam non commité (4 conversations du 2026-11-16) | 95 407 → 33 344 octets (45 notes déplacées dans 12 règles, 71 825 octets au total) | 84 k avant ; à mesurer au prochain bilan | 45 M sur 5 sessions, 41 % de prompt fixe | 4 sur 5 (99 % des tokens) |
| 2026-12-16 | `91e6698` → `11ec455` (6 sessions depuis le 2026-12-08) | 33 668 octets | 54 k | 46 M, 25 % de prompt fixe | 2 sur 6 (88 % des tokens) |

## Registre des effets

| Date | Changement | Problème visé | Mesure | Verdict |
|---|---|---|---|---|
| 2026-12-08 | Notes par fonctionnalité déplacées de `CLAUDE.md` vers `.claude/rules/` (`paths:`) | 24 k tokens chargés à chaque appel | contexte initial des sessions (84 k avant) ; colonne « règles chargées » non vide quand une zone est touchée | 12-16 : efficace sur le coût (54 k), partiel sur le chargement (éditions par Bash) |
| 2026-12-08 | Notes de la mémoire de Claude recopiées dans `CLAUDE.md` › Working agreements, mémoire vidée | consignes invisibles pour l'utilisateur | aucune écriture dans la mémoire ; workflow de commit toujours suivi | 12-16 : efficace |
| 2026-12-08 | Avant un tag de version : lister ce qui n'a jamais été vu tourner dans l'app | 1.6.0 et 1.7.0 publiées sans essai à l'écran | la liste apparaît avant chaque bump | 12-16 : partiel (2 tags sur 3) |
| 2026-12-04 | « Une session = une tâche » (`~/.claude/CLAUDE.md`) | sessions de 200 à 340 k de contexte | part des tokens dans les sessions > 180 k (99 % avant) | 12-16 : insuffisant (88 %) |
| 2026-12-16 | Hook `~/.claude/hooks/pas_de_code_par_bash.py` (PreToolUse, Bash) | règle « Edit, pas Bash » écrite mais non suivie, règles de zone non chargées | colonne « règles chargées » ; contournements et faux refus dans les transcripts | |
| 2026-12-16 | `scripts/i18n-add.mjs` et `scripts/app-drive.cjs` | scripts jetables réécrits à chaque session | plus de script équivalent dans le scratchpad | |
| 2026-12-16 | Titre de release montré avant le tag | titres tagués sans aperçu, à refaire | aucune reprise de titre | |
