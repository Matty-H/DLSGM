---
paths:
  - "extension/**"
  - "src/main/browser-extension.ts"
  - "tests/main/browser-extension*.test.ts"
---

# Extension Chrome (DLsite → DLSGM)

- `extension/` (MV3, content script sur `https://www.dlsite.com/*`) ajoute un badge discret « Ajouter à DLSGM » (liste de souhaits) sur les pages et les listes DLsite, avec l'état de chaque œuvre (souhaits, bibliothèque). Pas de Chrome Web Store : `src/main/browser-extension.ts` (`installExtension` / `uninstallExtension`) copie `extension/` dans le dossier de données de DLSGM ; Chrome ne charge à la main qu'une extension non publiée (mode développeur › « Charger l'extension non empaquetée »). `package.json` embarque `extension/*`.
- **Changer `version` dans `extension/manifest.json` à chaque modification des fichiers de l'extension.** `syncExtension` recopie les fichiers au démarrage de DLSGM (jeton conservé) mais Chrome ne surveille pas le dossier : l'extension se recharge seule uniquement quand son `/ping` voit une `extensionVersion` différente de la sienne. Sans bump, la copie est à jour et Chrome continue d'exécuter l'ancienne. Aucun test ne le vérifie.
- **Serveur local** (ouvert seulement tant que l'extension est installée) : `127.0.0.1` uniquement, premier port libre de `BRIDGE_PORTS` (47823-47832), jeton secret généré à l'installation (écrit dans le `config.json` de la copie, comparé en temps constant ; une réinstallation invalide l'ancienne copie), origine `chrome-extension://` exigée, `Host` vérifié (pas de DNS rebinding), **aucun en-tête CORS** (une page web ne lit jamais une réponse). Routes : `/ping`, `/state`, `/wishlist` — rien d'autre ; toute nouvelle route passe par le même contrôle.- Les textes de `content.js` sont en dur (français et anglais, **pas de japonais**) : l'extension n'a pas accès au `t()` de DLSGM. Un texte ajouté doit avoir au moins ces deux langues.
- Apparence (corrections de l'utilisateur) : boutons en **badges discrets** (pas de gros bouton), coche verte sans survol pour « déjà dans la liste ».
