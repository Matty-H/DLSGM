#!/usr/bin/env node
// Hook SessionStart (.claude/settings.json) : si une session RTC a préparé sa reprise
// (.claude/rtc-reprise.md, ignoré par git) avant un /clear, le dit à la nouvelle session.
// La sortie standard d'un hook SessionStart est ajoutée au contexte. Aucun effet sinon.
'use strict';
const fs = require('fs');
const path = require('path');

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const file = path.join(root, '.claude', 'rtc-reprise.md');
try {
  const age = (Date.now() - fs.statSync(file).mtimeMs) / 3_600_000;
  if (age < 24) {
    console.log('Reprise RTC en attente (.claude/rtc-reprise.md, écrit il y a ' + Math.round(age * 60) + ' min). ' +
      'Au prochain message de l\'utilisateur, même un simple « go » : invoque le skill lan-peer, suis sa section « Reprise après /clear », ' +
      'sans poser de question.');
  }
} catch { /* pas de reprise */ }
