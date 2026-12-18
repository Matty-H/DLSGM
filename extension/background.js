// Passerelle vers DLSGM : le service worker parle au petit serveur local de
// l'application (127.0.0.1, ports 47823 à 47832) avec le jeton écrit dans
// config.json au moment de l'installation par DLSGM. La page DLsite ne voit
// jamais le jeton : elle passe par les messages de l'extension.
const PORTS = Array.from({ length: 10 }, (_, i) => 47823 + i);
let cached = null; // { port, token }

async function loadToken() {
  const response = await fetch(chrome.runtime.getURL('config.json'));
  return (await response.json()).token;
}

async function call(path, body, port, token) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-DLSGM-Token': token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

async function connect() {
  const token = await loadToken();
  if (cached) return cached;
  for (const port of PORTS) {
    try {
      const pong = await call('/ping', null, port, token);
      if (pong.app === 'DLSGM') {
        // DLSGM a remis à jour les fichiers de l'extension : on se recharge pour les prendre en compte.
        if (pong.extensionVersion && pong.extensionVersion !== chrome.runtime.getManifest().version) chrome.runtime.reload();
        return (cached = { port, token });
      }
    } catch {
      // port suivant
    }
  }
  throw new Error('offline');
}

async function request(path, body) {
  try {
    const { port, token } = await connect();
    return await call(path, body, port, token);
  } catch (error) {
    cached = null; // DLSGM relancé : autre port possible
    return { offline: true };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'state') request('/state', { ids: message.ids }).then(sendResponse);
  else if (message?.type === 'add') request('/wishlist', { id: message.id }).then(sendResponse);
  else return false;
  return true; // réponse asynchrone
});
