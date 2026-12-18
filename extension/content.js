// Bouton DLSGM sur les pages DLsite : ajoute l'œuvre à la liste de souhaits de
// DLSGM, ou indique qu'elle y est déjà / qu'elle est dans la bibliothèque.
(() => {
  const fr = (navigator.language || '').toLowerCase().startsWith('fr');
  const TEXT = fr
    ? { add: 'Ajouter à DLSGM', wish: 'Dans les souhaits DLSGM', library: 'Dans la bibliothèque DLSGM', offline: 'DLSGM fermé', adding: 'Ajout…', failed: 'Échec' }
    : { add: 'Add to DLSGM', wish: 'In DLSGM wishlist', library: 'In DLSGM library', offline: 'DLSGM is closed', adding: 'Adding…', failed: 'Failed' };

  const ask = message => new Promise(resolve => chrome.runtime.sendMessage(message, response => resolve(response ?? { offline: true })));

  const ICONS = { none: '+', adding: '…', wishlist: '♥', library: '✓', offline: '!', failed: '×' };

  function setContent(button, icon, label) {
    const iconEl = document.createElement('span');
    iconEl.className = 'dlsgm-icon';
    iconEl.textContent = icon;
    const labelEl = document.createElement('span');
    labelEl.className = 'dlsgm-label';
    labelEl.textContent = label;
    button.replaceChildren(iconEl, labelEl);
    button.title = label;
    button.setAttribute('aria-label', label);
  }

  function paint(button, state) {
    const key = state ?? 'none';
    button.dataset.state = key;
    button.disabled = key === 'wishlist' || key === 'library' || key === 'offline';
    const label = { wishlist: TEXT.wish, library: TEXT.library, offline: TEXT.offline, failed: TEXT.failed, adding: TEXT.adding }[key] ?? TEXT.add;
    setContent(button, ICONS[key] ?? '+', label);
  }

  function makeButton(id, className) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `dlsgm-button ${className}`;
    paint(button, 'none');
    button.addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();
      paint(button, 'adding');
      button.disabled = true;
      const result = await ask({ type: 'add', id });
      if (result.offline) paint(button, 'offline');
      else if (result.added?.length || result.alreadyListed?.length) paint(button, 'wishlist');
      else if (result.inLibrary?.length) paint(button, 'library');
      else {
        paint(button, 'failed');
        button.disabled = false;
      }
    });
    return button;
  }

  const idFromUrl = /\/product_id\/([A-Z]{2}\d{6,9})/i.exec(location.pathname)?.[1]?.toUpperCase();
  const buttons = new Map(); // ID → boutons à repeindre

  const register = (id, button) => {
    if (!buttons.has(id)) buttons.set(id, []);
    buttons.get(id).push(button);
  };

  // Page d'une œuvre : un bouton fixe en bas à droite.
  if (idFromUrl && /^\/[^/]+\/(work|announce)\//.test(location.pathname)) {
    const button = makeButton(idFromUrl, 'dlsgm-floating');
    document.body.appendChild(button);
    register(idFromUrl, button);
  }

  // Listes (recherche, cercle, classements) : un petit bouton sur chaque vignette.
  for (const item of document.querySelectorAll('[data-list_item_product_id]')) {
    const id = item.getAttribute('data-list_item_product_id')?.toUpperCase();
    if (!id || !/^[A-Z]{2}\d{6,9}$/.test(id)) continue;
    const button = makeButton(id, 'dlsgm-inline');
    item.style.position ||= 'relative';
    item.appendChild(button);
    register(id, button);
  }

  if (buttons.size === 0) return;
  ask({ type: 'state', ids: [...buttons.keys()] }).then(result => {
    for (const [id, list] of buttons) {
      for (const button of list) paint(button, result.offline ? 'offline' : result.states?.[id] ?? 'none');
    }
  });
})();
