---
paths:
  - "src/main/key-remap.ts"
  - "src/shared/key-remap.ts"
  - "src/renderer/src/components/KeyRemapEditor/**"
  - "tests/main/key-remap*.test.ts"
---

# Remappage des touches

Découpé de `outils-en-jeu.md` (2026-12-19) : le remappage partage son crochet clavier avec l'enregistreur de macros et le détecteur de rythme, donc lire aussi `outils-en-jeu.md` avant de toucher à l'un de ces deux.

- Key remapping (`src/main/key-remap.ts`, `src/shared/key-remap.ts`, `keyRemapEnabled` master switch, per-game `keyRemap` in the cache entry, game page tile « Touches », Windows only): keys are stored as **physical positions** (`KeyboardEvent.code` → scan code), so a profile doesn't depend on AZERTY/QWERTY; the virtual key of a character key is resolved at press time with the game window's layout. A PowerShell worker with a `WH_KEYBOARD_LL` hook swallows the source and sends the target (marked in `dwExtraInfo`; injected input is left alone, so swaps don't loop and macros / rhythm detector aren't remapped), only while the game is foreground and neither Alt nor Win is down; Alt and Win can't be remapped. The worker only exists while a game with a profile runs. The macro recorder is handed the same map (its hook, installed later, sees the physical key first): a macro stores what the game received. The profile is edited on the game page and in the overlay, with the same `KeyRemapEditor`; the overlay never gets the keyboard, so there the worker captures the next key pressed in the game (`capture` command: key, repeats and release are swallowed; canceled when the overlay hides; the worker is started for it even with an empty profile). Full in-app test: a compiled fake game in a fake library, `app-drive.cjs --allow=launch-game`, `KeyRemapper.prototype.capture` patched to accept injected input, Shift+Tab injected only while the fake game is foreground. A right Shift may come with or without the extended flag (matched on scan code alone). Real check without the app: feed the worker `map … 1` (accept injected) and inject keys into a test window.
