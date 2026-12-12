(async () => {
  await App.init('story');
  const $ = (id) => document.getElementById(id);
  let data = await App.api('/api/story');

  const byDate = (a, b) => a.date.localeCompare(b.date);
  const delBtn = (kind, id) => `<button class="del" data-del="${kind}:${id}" title="Delete">✕</button>`;
  const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  function render() {
    const events = [...data.events].sort(byDate);
    $('together').textContent = events.length ? (() => {
      const [y, m, d] = events[0].date.split('-').map(Number);
      const days = Math.floor((Date.now() - new Date(y, m - 1, d)) / 864e5);
      return days >= 0 ? `${days.toLocaleString()} days since our story began ♥` : '';
    })() : '';

    $('timeline').innerHTML = events.length ? events.map((e) => `
      <div class="t-item"><div class="t-card">${e.image ? `<img src="${e.image}" alt="" loading="lazy">` : ''}
        <div class="in">${delBtn('events', e.id)}<div class="t-date">${App.formatDate(e.date)}</div>
        <h3>${App.esc(e.title)}</h3>${e.text ? `<p>${App.esc(e.text)}</p>` : ''}</div></div></div>`).join('')
      : '<div class="empty">Start your timeline with the day you met ♥</div>';

    const notes = [...data.notes].sort((a, b) => byDate(b, a));
    $('notes').innerHTML = notes.length ? notes.map((n) => `
      <div class="note ${n.kind}" data-open="${n.id}">${delBtn('notes', n.id)}
        <div class="t-date">${App.formatDate(n.date)}</div>
        ${n.title ? `<h3>${App.esc(n.title)}</h3>` : ''}<p>${App.esc(n.text)}</p><div class="from">— ${App.esc(n.author)}</div></div>`).join('')
      : '<div class="empty" style="grid-column:1/-1">No notes yet. Write the first one.</div>';

    renderGallery();
  }

  function renderGallery(list = shuffle(data.photos)) {
    $('gallery').innerHTML = list.length ? list.map((p) => `
      <figure class="photo" data-photo="${p.id}"><img src="${p.image}" alt="" loading="lazy">${delBtn('photos', p.id)}
        <figcaption class="cap">${App.esc(p.caption)}<small>${App.formatDate(p.date)}</small></figcaption></figure>`).join('')
      : '<div class="empty">Add photos of the two of you.</div>';
  }

  const open = (html) => { $('box').innerHTML = html; $('modal').classList.add('show'); };
  const close = () => $('modal').classList.remove('show');
  $('modal').onclick = (e) => { if (e.target === $('modal')) close(); };

  const forms = {
    events: { title: 'Add a moment', html: `
      <div class="field"><label>Title *</label><input id="f-title" required placeholder="Our first date"></div>
      <div class="field"><label>Date *</label><input id="f-date" type="date" required></div>
      <div class="field"><label>Story</label><textarea id="f-text"></textarea></div>
      <div class="field"><label>Photo (optional)</label><input id="f-file" type="file" accept="image/*"></div>` },
    notes: { title: 'Write a note or letter', html: `
      <div class="row"><div class="field"><label>Type</label><select id="f-kind"><option value="note">Love note</option><option value="letter">Letter</option></select></div>
      <div class="field"><label>Date *</label><input id="f-date" type="date" required></div></div>
      <div class="field"><label>Title (optional)</label><input id="f-title"></div>
      <div class="field"><label>Message *</label><textarea id="f-text" style="min-height:200px" required></textarea></div>` },
    photos: { title: 'Add a photo', html: `
      <div class="field"><label>Photo *</label><input id="f-file" type="file" accept="image/*" required></div>
      <div class="field"><label>Caption</label><input id="f-caption"></div>
      <div class="field"><label>Date *</label><input id="f-date" type="date" required></div>` },
  };

  function openForm(kind) {
    open(`<h2>${forms[kind].title}</h2><form id="f">${forms[kind].html}
      <div class="actions"><button type="button" class="btn ghost" id="f-cancel">Cancel</button><button class="btn">Save</button></div></form>`);
    $('f-date').value = App.today();
    $('f-cancel').onclick = close;
    $('f').onsubmit = async (e) => {
      e.preventDefault();
      const v = (id) => ($(id) ? $(id).value : undefined);
      const body = { date: v('f-date'), title: v('f-title'), text: v('f-text'), kind: v('f-kind'), caption: v('f-caption') };
      try {
        const file = $('f-file') && $('f-file').files[0];
        if (file) body.image = await App.resizeImage(file);
        const item = await App.api(`/api/story/${kind}`, 'POST', body);
        data[kind].push(item);
        close();
        render();
        App.toast('Saved ♥');
      } catch (err) { App.toast(err.message); }
    };
  }

  document.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => openForm(b.dataset.add)));
  $('shuffle').onclick = (e) => { e.preventDefault(); renderGallery(); };

  document.querySelector('main').addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del]');
    if (del) {
      e.stopPropagation();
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
    if (note) {
      const n = data.notes.find((x) => x.id === note.dataset.open);
      open(`<div class="paper" style="padding:24px;border-radius:8px"><div class="t-date" style="color:#a0522d">${App.formatDate(n.date)}</div>
        <h2>${App.esc(n.title || (n.kind === 'letter' ? 'A letter' : 'A note'))}</h2><p>${App.esc(n.text)}</p>
        <p style="text-align:right;font-style:italic">— ${App.esc(n.author)}</p></div>
        <div class="actions"><button class="btn ghost" id="x">Close</button></div>`);
      $('x').onclick = close;
      return;
    }
    const photo = e.target.closest('[data-photo]');
    if (photo) {
      const p = data.photos.find((x) => x.id === photo.dataset.photo);
      open(`<div class="lightbox"><img src="${p.image}" alt=""><p style="text-align:center;margin-top:10px">${App.esc(p.caption)}</p></div>
        <div class="actions"><button class="btn ghost" id="x">Close</button></div>`);
      $('x').onclick = close;
    }
  });

  render();
})();
