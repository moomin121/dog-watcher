(() => {
  'use strict';

  const { items, targetCount } = window.ChristmasOriginalGifts;
  const { blessings } = window.ChristmasRewardCatalog;
  const byId = id => document.getElementById(id);
  const grid = byId('galleryGrid');
  const dialog = byId('galleryLetter');
  const backdrop = byId('galleryBackdrop');

  byId('galleryCount').textContent = `已收录 ${items.length} / ${targetCount} 件`;
  backdrop.addEventListener('click', () => {
    const dark = document.body.classList.toggle('on-night');
    backdrop.setAttribute('aria-pressed', String(dark));
    backdrop.textContent = dark ? '信纸色预览' : '深色底预览';
  });

  function openLetter(item) {
    const art = byId('galleryGiftArt');
    art.src = item.art;
    art.alt = item.name;
    byId('galleryGiftName').textContent = item.name;
    byId('galleryGiftNote').textContent = item.note;
    byId('galleryBlessing').textContent = blessings[Math.floor(Math.random() * blessings.length)];
    dialog.showModal();
  }

  for (const item of items) {
    const entry = document.createElement('li');
    const button = document.createElement('button');
    const art = document.createElement('img');
    const title = document.createElement('span');
    const label = document.createElement('span');
    button.type = 'button';
    button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', () => openLetter(item));
    art.src = item.art;
    art.alt = '';
    art.loading = 'lazy';
    art.width = 320;
    art.height = 320;
    label.className = 'gallery-card-number';
    label.textContent = item.number;
    title.className = 'gallery-card-name';
    title.textContent = item.name;
    button.append(art, label, title);
    entry.append(button);
    grid.append(entry);
  }

  byId('galleryClose').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
})();
