import { BrowserWindow } from 'electron';
import { tm } from './i18n';

/** Argument de la relance « témoin » lancée à la fermeture pour une mise à jour (voir updater.ts). */
export const UPDATE_WITNESS_ARG = '--update-witness';

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

/** Page de la fenêtre : titre, détail et barre de chargement sans fin (aucun script). */
export function updateNoticeHtml(title: string, detail: string): string {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
html,body{margin:0;height:100%;overflow:hidden;background:#14151a;color:#e8e8ee;font:14px 'Segoe UI',system-ui,sans-serif}
body{box-sizing:border-box;padding:26px 28px;border:1px solid #33354a;display:flex;flex-direction:column;justify-content:center;gap:8px;user-select:none}
h1{margin:0;font-size:16px;font-weight:600}
p{margin:0;color:#9a9cb0;font-size:12.5px}
.bar{margin-top:14px;height:6px;border-radius:3px;background:#2a2c3c;overflow:hidden;position:relative}
.bar i{position:absolute;top:0;bottom:0;width:35%;border-radius:3px;background:#7c8cff;animation:slide 1.3s ease-in-out infinite}
@keyframes slide{0%{left:-35%}100%{left:100%}}
</style></head><body>
<h1>${escapeHtml(title)}</h1><p>${escapeHtml(detail)}</p><div class="bar"><i></i></div>
</body></html>`;
}

/**
 * Petite fenêtre « Installation de la mise à jour… » avec une barre de
 * chargement, sans interface DLSGM derrière (aucun preload, aucun IPC).
 * Renvoie la fonction qui la ferme.
 */
export function showUpdateNotice(version: string): () => void {
  const window = new BrowserWindow({
    width: 420,
    height: 150,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    center: true,
    skipTaskbar: false,
    title: 'DLSGM',
    backgroundColor: '#14151a',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  const html = updateNoticeHtml(
    tm('Installation de la mise à jour {version}…', { version }),
    tm('DLSGM redémarrera tout seul une fois la mise à jour installée.')
  );
  void window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  return () => {
    if (!window.isDestroyed()) window.destroy();
  };
}
