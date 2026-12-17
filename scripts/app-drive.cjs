/**
 * Pilote de l'app sur une COPIE du profil, pour les essais de bout en bout.
 *
 *   npm run build:main && npm run build:renderer
 *   npx electron -r ./scripts/app-drive.cjs . --drive=C:/…/scenario.cjs [--out=C:/…] [--allow=canal,canal]
 *
 * scenario.cjs : module.exports = async ({ click, js, until, shot, wait, window, profile, fake }) => { … };
 *   click('button[aria-label="Settings"]') ou click({ text: 'Launch' }) ; js('code dans la page') ;
 *   until('condition JS') ; shot('nom') → PNG dans --out (par défaut : le dossier du scénario).
 *
 * L'app est en anglais, R18 floutée, manette ignorée (readme-capture.cjs).
 * Sans bibliothèque factice, les dossiers de jeux et de travaux restent les
 * vrais : les canaux IPC qui les modifient ou lancent un programme sont bloqués
 * (`--allow` pour en rouvrir un).
 *
 * Bibliothèque factice (à utiliser dès qu'un essai déplace, importe ou met à la
 * corbeille) : le scénario la déclare, et `run` reçoit ses chemins dans `fake`.
 *   module.exports.fakeLibrary = {
 *     libraries: [{ 'jeu.zip': { zip: { 'Game.exe': 'x' } } }, { 'RJ123456/Game.exe': 'y' }],
 *     cache: { RJ123456: { work_name: 'Faux jeu', age_category: 'ALL_AGES', imagesComplete: true } }
 *   };
 * La copie de profil ne pointe alors que vers ces dossiers (réglés avant le
 * démarrage de l'app, vérifiés avant `run`, voir fake-library.cjs). Les canaux
 * restent bloqués : les rouvrir par `--allow`.
 * Lancer un jeu : couper d'abord le son de ses processus, jamais le volume du PC
 * (CLAUDE.md, « Real tests that launch a game ») — ce pilote ne le fait pas.
 */
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { wait, useProfileCopy, saveAndReload, assertSafe, prepareWindow, captureMain } = require('./readme-capture.cjs');
const { createFakeLibraries, assertOnlyFake } = require('./fake-library.cjs');

const BLOCKED = [
  // Programmes et réseau local.
  'launch-game', 'open-game-cheat-engine', 'open-cheat-table', 'set-cheat-autorun', 'open-external', 'start-lan-receiver', 'send-games-over-lan',
  // Dossiers de jeux, de travaux et sandbox.
  'trash-game-folder', 'move-game-to-folder', 'move-library', 'rename-misnamed-folders', 'identify-folder',
  'import-game-archives', 'import-dropped-archives', 'retry-archive-import', 'trash-imported-archives',
  'apply-user-patch', 'uninstall-last-patch', 'install-auto-translator', 'set-renpy-debug', 'clear-game-sandbox',
  'restore-save-backup', 'delete-save-backup', 'write-rpgmaker-save', 'extract-rpgmaker-assets',
  'import-cheat-tables', 'delete-cheat-table', 'delete-capture',
  // Dossiers en vrac.
  'import-loose-item', 'replace-with-loose-item', 'trash-loose-item', 'trash-loose-folder'
];

// Réglages de la copie qui agiraient d'eux-mêmes hors du profil.
const QUIET_SETTINGS = { autoBackupSaves: false, closeToTray: false, checkUpdatesOnStartup: false, followLibraryCircles: false };

const option = name => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

/**
 * Exécuté dans la page : ne clique que si l'élément visé est unique, visible,
 * actif, et n'est pas un bouton « Jouer » (la page d'un jeu s'ouvre focus dessus).
 */
function clickInPage(target) {
  const found = typeof target === 'string'
    ? [...document.querySelectorAll(target)]
    : [...document.querySelectorAll('button, a, [role="tab"], [role="option"]')].filter(element => element.textContent.trim() === target.text);
  const usable = found.filter(element => element.getClientRects().length > 0 && !element.disabled && !element.closest('[inert]'));
  if (usable.length !== 1) return { error: `${usable.length} éléments utilisables (${found.length} trouvés)` };
  const element = usable[0];
  if (element.closest('.btn-play') || element.querySelector('.btn-play')) return { error: 'bouton « Jouer » : refusé' };
  const description = `<${element.tagName.toLowerCase()}> ${(element.getAttribute('aria-label') || element.textContent).trim().slice(0, 80)}`;
  element.click();
  return { description };
}

const scenario = option('drive');
if (!scenario) {
  console.error('Usage : npx electron -r ./scripts/app-drive.cjs . --drive=<scenario.cjs> [--out=<dossier>] [--allow=<canal,…>]');
  process.exit(1);
}
const run = require(path.resolve(scenario));
const out = path.resolve(option('out') ?? path.dirname(scenario));

// Posé avant que l'app n'enregistre ses canaux.
const allowed = new Set((option('allow') ?? '').split(','));
const register = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) =>
  register(channel, BLOCKED.includes(channel) && !allowed.has(channel)
    ? () => { throw new Error(`app-drive : canal bloqué (${channel})`); }
    : listener);

const profile = useProfileCopy();
// Synchrone, avant que l'app n'ouvre ses bases.
const fake = run.fakeLibrary ? createFakeLibraries(profile, run.fakeLibrary) : null;
captureMain(profile, async window => {
  await prepareWindow(window);
  await saveAndReload(window, QUIET_SETTINGS);
  window.webContents.on('console-message', event => {
    if (event.level === 'error') console.log('CONSOLE', event.message);
  });

  const js = code => window.webContents.executeJavaScript(code);
  const click = async target => {
    const result = await js(`(${clickInPage})(${JSON.stringify(target)})`);
    if (result.error) throw new Error(`Clic refusé sur ${JSON.stringify(target)} : ${result.error}`);
    console.log('clic', result.description);
    await wait(500);
  };
  const until = async (condition, timeoutMs = 60_000) => {
    const end = Date.now() + timeoutMs;
    while (!(await js(condition))) {
      if (Date.now() > end) throw new Error(`Délai dépassé : ${condition}`);
      await wait(500);
    }
  };
  const shot = async name => {
    await wait(700);
    await assertSafe(window);
    fs.mkdirSync(out, { recursive: true });
    const file = path.join(out, `${name}.png`);
    fs.writeFileSync(file, (await window.webContents.capturePage()).resize({ width: 1280 }).toPNG());
    console.log('capture', file);
  };

  if (fake) {
    assertOnlyFake(await js('window.electronAPI.getSettings()'), fake);
    console.log('Bibliothèques factices seules :', fake.roots.join(' | '));
  }
  await run({ window, js, click, until, shot, wait, profile, fake });
});
