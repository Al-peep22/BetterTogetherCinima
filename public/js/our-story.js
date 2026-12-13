(async () => {
  await App.init('story');
  const $ = (id) => document.getElementById(id);
  const data = await App.api('/api/story');

  const byDate = (a, b) => a.date.localeCompare(b.date);
  const delBtn = (kind, id) => `<button type="button" class="del" data-del="${kind}:${App.esc(id)}" aria-label="Delete ${kind === 'photos' ? 'photo' : kind === 'notes' ? 'note' : 'moment'}" title="Delete">✕</button>`;
  const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  function photoCard(p, canDelete = false) {
    return `<figure class="polaroid">${canDelete ? delBtn('photos', p.id) : ''}
      <button type="button" class="photo-trigger" data-photo="${App.esc(p.id)}" aria-label="Open photo ${App.esc(p.caption || App.formatDate(p.date))}">
      <img src="${App.esc(p.image)}" alt="${App.esc(p.caption || 'A shared memory')}" loading="lazy"></button>
      <figcaption>${App.esc(p.caption || 'A little memory')}<small>${App.formatDate(p.date)}</small></figcaption></figure>`;
  }

  function render() {
    const events = [...data.events].sort(byDate);
    $('together').textContent = events.length ? (() => {
      const [y, m, d] = events[0].date.split('-').map(Number);
      const days = Math.floor((Date.now() - new Date(y, m - 1, d)) / 864e5);
      return days >= 0 ? `${days.toLocaleString()} days since our story began ♥` : '';
    })() : '';

    $('timeline').innerHTML = events.length ? events.map((e) => `
      <div class="t-item"><div class="t-card">${e.image ? `<img src="${App.esc(e.image)}" alt="" loading="lazy">` : ''}
        <div class="in">${delBtn('events', e.id)}<div class="t-date">${App.formatDate(e.date)}</div>
        <h3>${App.esc(e.title)}</h3>${e.text ? `<p>${App.esc(e.text)}</p>` : ''}</div></div></div>`).join('')
      : '<div class="empty">Start your timeline with a moment you never want to forget.</div>';

    const notes = [...data.notes].sort((a, b) => byDate(b, a));
    $('jar-count').textContent = notes.length
      ? `${notes.length} ${notes.length === 1 ? 'note' : 'notes'} in the jar. Notes stay here to be enjoyed again.`
      : 'The jar is waiting for its first note.';
    $('notes').innerHTML = notes.length ? notes.map((n) => `
      <article class="note">${delBtn('notes', n.id)}<button type="button" class="note-open" data-open="${App.esc(n.id)}">
        <div class="t-date">${App.formatDate(n.date)}</div>
        ${n.title ? `<h3>${App.esc(n.title)}</h3>` : ''}<p>${App.esc(n.text)}</p><div class="from">— ${App.esc(n.author)}</div></button></article>`).join('')
      : '<div class="empty" style="grid-column:1/-1">No notes yet. Write the first one for the jar.</div>';

    const featured = data.photos.slice(-6).reverse();
    for (let i = 0; i < 6; i++) {
      $(`scrap-${i}`).innerHTML = featured[i] ? photoCard(featured[i]) : `
        <figure class="polaroid"><button type="button" class="photo-placeholder" data-add="photos" aria-label="Add a photo">+</button>
        <figcaption>your memory here<small>add a photo &amp; date</small></figcaption></figure>`;
    }
    renderGallery();
  }

  function renderGallery(list = shuffle(data.photos)) {
    $('gallery').innerHTML = list.length ? list.map((p) => photoCard(p, true)).join('')
      : '<div class="empty" style="grid-column:1/-1">Your photos will find a home here.</div>';
  }

  let previousFocus;
  const open = (html) => {
    if (!$('modal').classList.contains('show')) previousFocus = document.activeElement;
    $('box').innerHTML = html;
    $('modal').classList.add('show');
    const focusTarget = $('box').querySelector('button, input, select, textarea');
    if (focusTarget) focusTarget.focus();
  };
  const close = () => {
    $('modal').classList.remove('show');
    if (previousFocus && previousFocus.isConnected) previousFocus.focus();
  };
  $('modal').onclick = (e) => { if (e.target === $('modal')) close(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('modal').classList.contains('show')) close(); });

  const forms = {
    events: { title: 'Add a moment', html: `
      <div class="field"><label for="f-title">Title *</label><input id="f-title" required placeholder="Our first date"></div>
      <div class="field"><label for="f-date">Date *</label><input id="f-date" type="date" required></div>
      <div class="field"><label for="f-text">Story</label><textarea id="f-text"></textarea></div>
      <div class="field"><label for="f-file">Photo (optional)</label><input id="f-file" type="file" accept="image/*"></div>` },
    notes: { title: 'Leave a little love', html: `
      <div class="row"><div class="field"><label for="f-kind">Type</label><select id="f-kind"><option value="note">Love note</option><option value="letter">Letter</option></select></div>
      <div class="field"><label for="f-date">Date *</label><input id="f-date" type="date" required></div></div>
      <div class="field"><label for="f-title">Title (optional)</label><input id="f-title"></div>
      <div class="field"><label for="f-text">Message *</label><textarea id="f-text" style="min-height:180px" required></textarea></div>` },
    photos: { title: 'Add a photo', html: `
      <div class="field"><label for="f-file">Photo *</label><input id="f-file" type="file" accept="image/*" required></div>
      <div class="field"><label for="f-caption">Caption</label><input id="f-caption"></div>
      <div class="field"><label for="f-date">Date *</label><input id="f-date" type="date" required></div>` },
  };

  function openForm(kind) {
    open(`<h2>${forms[kind].title}</h2><form id="f">${forms[kind].html}
      <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Save</button></div></form>`);
    $('f-date').value = App.today();
    $('f').onsubmit = async (e) => {
      e.preventDefault();
      const v = (id) => ($(id) ? $(id).value : undefined);
      const body = { date: v('f-date'), title: v('f-title'), text: v('f-text'), kind: v('f-kind'), caption: v('f-caption') };
      const submit = $('f').querySelector('button[type="submit"], button:not([type])');
      if (submit) submit.disabled = true;
      try {
        const file = $('f-file') && $('f-file').files[0];
        if (file) body.image = await App.resizeImage(file);
        const item = await App.api(`/api/story/${kind}`, 'POST', body);
        data[kind].push(item);
        close();
        render();
        App.toast('Saved ♥');
      } catch (err) {
        if (submit) submit.disabled = false;
        App.toast(err.message);
      }
    };
  }

  function showNote(n, drawn = false) {
    open(`<div class="paper"><div class="t-date">${App.formatDate(n.date)}</div>
      <h2>${App.esc(n.title || (n.kind === 'letter' ? 'A letter for you' : 'A note for you'))}</h2><p>${App.esc(n.text)}</p>
      <p class="from">— ${App.esc(n.author)}</p></div>
      <div class="actions"><button type="button" class="btn ghost" data-close>Close</button>${drawn ? '<button type="button" class="btn" data-add="notes">Add a note in return</button>' : ''}</div>`);
  }

  $('add-memory').onclick = () => open(`<h2>Add a little memory</h2><p class="sub">What would you like to keep in our story?</p>
    <div class="memory-choices"><button type="button" class="btn ghost" data-add="events">A moment for our timeline</button>
    <button type="button" class="btn ghost" data-add="notes">A note or letter</button>
    <button type="button" class="btn ghost" data-add="photos">A photo</button></div>
    <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button></div>`);
  $('draw-note').onclick = () => {
    if (!data.notes.length) {
      open(`<h2>The jar is waiting</h2><p class="sub">Add the first note so there's a little love to discover.</p>
        <div class="actions"><button type="button" class="btn ghost" data-close>Close</button><button type="button" class="btn" data-add="notes">Add a note</button></div>`);
      return;
    }
    showNote(data.notes[Math.floor(Math.random() * data.notes.length)], true);
  };
  $('shuffle').onclick = () => renderGallery();

  document.addEventListener('click', async (e) => {
    const add = e.target.closest('[data-add]');
    if (add) { openForm(add.dataset.add); return; }
    if (e.target.closest('[data-close]')) { close(); return; }
    const del = e.target.closest('[data-del]');
    if (del) {
      const [kind, id] = del.dataset.del.split(':');
      if (!confirm('Delete this forever?')) return;
      try {
        await App.api(`/api/story/${kind}/${id}`, 'DELETE');
        data[kind] = data[kind].filter((x) => x.id !== id);
        render();
      } catch (err) { App.toast(err.message); }
      return;
    }
    const note = e.target.closest('[data-open]');
    if (note) { showNote(data.notes.find((x) => x.id === note.dataset.open)); return; }
    const photo = e.target.closest('[data-photo]');
    if (photo) {
      const p = data.photos.find((x) => x.id === photo.dataset.photo);
      open(`<div class="lightbox"><img src="${App.esc(p.image)}" alt="${App.esc(p.caption || 'A shared memory')}">
        <p>${App.esc(p.caption)}<br><small>${App.formatDate(p.date)}</small></p></div>
        <div class="actions"><button type="button" class="btn ghost" data-close>Close</button></div>`);
    }
  });

  render();
})();
