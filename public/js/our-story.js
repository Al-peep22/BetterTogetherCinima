(async () => {
  await App.init('story');
  const $ = (id) => document.getElementById(id);
  let data = await App.api('/api/story');
  let jarVisible = false;
  let activeGroup = '';
  let galleryOrder = null;
  const expandedMoments = new Set();

  const byDate = (a, b) => a.date.localeCompare(b.date);
  const delBtn = (kind, id) => `<button type="button" class="del" data-del="${kind}:${App.esc(id)}" aria-label="Delete ${kind === 'photos' ? 'photo' : kind === 'notes' ? 'note' : 'moment'}" title="Delete">✕</button>`;
  const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  function framing(p) {
    const value = (n, min, max, fallback) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max ? n : fallback;
    return { positionX: value(p.positionX, 0, 100, 50), positionY: value(p.positionY, 0, 100, 50), zoom: value(p.zoom, 1, 3, 1) };
  }

  function photoStyle({ positionX, positionY, zoom }) {
    return `width:${zoom * 100}%;height:${zoom * 100}%;left:${(1 - zoom) * positionX}%;top:${(1 - zoom) * positionY}%;object-position:${positionX}% ${positionY}%`;
  }

  function photoCard(p, canDelete = false) {
    const action = activeGroup
      ? `<button type="button" class="del" data-remove-group-photo="${App.esc(p.id)}" aria-label="Remove photo from group" title="Remove from group">✕</button>`
      : delBtn('photos', p.id);
    return `<figure class="polaroid">${canDelete ? action : ''}
      <button type="button" class="photo-trigger" data-photo="${App.esc(p.id)}" aria-label="Open photo ${App.esc(p.caption || App.formatDate(p.date))}">
      <span class="photo-frame"><img src="${App.esc(p.image)}" alt="${App.esc(p.caption || 'A shared memory')}" style="${photoStyle(framing(p))}" loading="lazy"></span></button>
      <figcaption>${App.esc(p.caption || 'A little memory')}<small>${App.formatDate(p.date)}</small></figcaption></figure>`;
  }

  function momentPhotos(event) {
    const legacy = event.image && event.showLegacyImage !== false ? [{ image: event.image, caption: event.title }] : [];
    return legacy.concat((event.photoIds || []).map((id) => data.photos.find((photo) => photo.id === id)).filter(Boolean));
  }

  function render() {
    const events = [...data.events].sort(byDate);
    $('together').textContent = events.length ? (() => {
      const [y, m, d] = events[0].date.split('-').map(Number);
      const days = Math.floor((Date.now() - new Date(y, m - 1, d)) / 864e5);
      return days >= 0 ? `${days.toLocaleString()} days since our story began` : '';
    })() : '';

    $('timeline').innerHTML = events.length ? events.map((e) => {
      const cover = momentPhotos(e)[0];
      const cardId = `moment-card-${encodeURIComponent(e.id)}`;
      const expanded = expandedMoments.has(e.id);
      return `<div class="t-item"><div class="t-marker"><span class="t-marker-date">${App.formatDate(e.date)}</span>
        <button type="button" class="t-dot" data-moment-toggle="${App.esc(e.id)}" aria-label="Memory: ${App.esc(e.title)}, ${App.esc(App.formatDate(e.date))}" aria-controls="${App.esc(cardId)}" aria-expanded="${expanded}"></button></div>
        <div class="t-card" id="${App.esc(cardId)}" ${expanded ? '' : 'hidden'}>${delBtn('events', e.id)}
        <button type="button" class="moment-trigger" data-moment="${App.esc(e.id)}">
        ${cover ? `<img src="${App.esc(cover.image)}" alt="" loading="lazy">` : ''}
        <span class="in"><span class="t-date">${App.formatDate(e.date)}</span>
        <span class="moment-title">${App.esc(e.title)}</span>${e.text ? `<span class="moment-preview">${App.esc(e.text)}</span>` : ''}</span></button></div></div>`;
    }).join('')
      : '<div class="empty">Start your timeline with a moment you never want to forget.</div>';
    $('open-all-moments').disabled = $('hide-all-moments').disabled = !events.length;

    const notes = [...data.notes].sort((a, b) => b.pulledAt.localeCompare(a.pulledAt));
    const breakdown = data.pulledBy.map(({ name, count }) => `${App.esc(name)}: ${count}`).join('<br>');
    $('jar-pulled').innerHTML = `<span class="pulled-details" tabindex="0">${data.pulledTotal} ${data.pulledTotal === 1 ? 'note' : 'notes'} pulled in total
      <span class="pulled-breakdown">${breakdown}</span></span>`;
    $('notes').innerHTML = notes.length ? notes.map((n) => `
      <article class="note">${delBtn('notes', n.id)}<button type="button" class="note-open" data-open="${App.esc(n.id)}">
        <div class="t-date">Written ${App.formatDate(n.date)}<br>Pulled ${App.formatDate(n.pulledAt.slice(0, 10))}</div>
        <h3>${App.esc(n.title || (n.kind === 'letter' ? 'A letter for you' : 'A note for you'))}</h3><p>${App.esc(n.text)}</p><div class="from">— ${App.esc(n.author)}</div></button></article>`).join('')
      : '<div class="empty" style="grid-column:1/-1">Pulled notes and letters will become keepsakes here.</div>';

    const featured = shuffle(data.photos).slice(0, 6);
    for (let i = 0; i < 6; i++) {
      $(`scrap-${i}`).innerHTML = featured[i] ? photoCard(featured[i]) : `
        <figure class="polaroid"><button type="button" class="photo-placeholder" data-add="photos" aria-label="Add a photo">+</button>
        <figcaption>your memory here<small>add a photo &amp; date</small></figcaption></figure>`;
    }
    renderGallery();
  }

  function renderGallery() {
    const active = data.photoGroups.find((group) => group.id === activeGroup);
    if (activeGroup && !active) activeGroup = '';
    $('photo-tabs').innerHTML = `<button type="button" class="photo-tab" data-group="" aria-pressed="${!activeGroup}">All</button>` +
      data.photoGroups.map((group) => `<button type="button" class="photo-tab" data-group="${App.esc(group.id)}" aria-pressed="${group.id === activeGroup}">${App.esc(group.name)}</button>`).join('') +
      '<button type="button" class="photo-tab photo-tab-new" id="new-group">+ New Group</button>';
    $('photo-group-actions').innerHTML = activeGroup
      ? '<button type="button" class="text-btn" id="manage-group">Add or remove photos</button><button type="button" class="text-btn" id="rename-group">Rename group</button><button type="button" class="text-btn" id="delete-group">Delete group</button>'
      : '';
    const photos = activeGroup ? data.photos.filter((photo) => (photo.groupIds || []).includes(activeGroup)) : data.photos;
    const positions = galleryOrder && new Map(galleryOrder.map((id, index) => [id, index]));
    const list = galleryOrder
      ? [...photos].sort((a, b) => (positions.get(a.id) ?? galleryOrder.length) - (positions.get(b.id) ?? galleryOrder.length))
      : photos;
    $('gallery').innerHTML = list.length ? list.map((p) => photoCard(p, true)).join('')
      : `<div class="empty" style="grid-column:1/-1">${activeGroup ? 'This group is empty. Add photos to get started.' : 'Your photos will find a home here.'}</div>`;
  }

  function currentGroupIds(photo) {
    return (photo.groupIds || []).filter((id) => data.photoGroups.some((group) => group.id === id));
  }

  function groupChoices(selected = []) {
    if (!data.photoGroups.length) return '<p class="meta">Create a photo group to organize your photos.</p>';
    return `<fieldset class="group-choices"><legend>Photo groups (also always in All)</legend>${data.photoGroups.map((group) => `
      <label class="group-choice"><input type="checkbox" data-group-choice value="${App.esc(group.id)}" ${selected.includes(group.id) ? 'checked' : ''}>${App.esc(group.name)}</label>`).join('')}</fieldset>`;
  }

  function selectedGroups() {
    return [...$('box').querySelectorAll('[data-group-choice]:checked')].map((input) => input.value);
  }

  async function refreshJar() {
    const jar = await App.api('/api/story/jar');
    $('jar-count').innerHTML = `<p>Jar: ${App.esc(jar.overall.label)}</p>` +
      jar.people.map(({ name, label }) => `<p>For ${App.esc(name)}: ${App.esc(label)}</p>`).join('');
    $('jar-papers').style.setProperty('--jar-fill', `${[0, 12, 25, 50, 75, 96, 100][jar.overall.level]}%`);
  }

  async function updateVisibleJar() {
    if (!jarVisible) return;
    try { await refreshJar(); } catch (err) {
      $('jar-count').textContent = 'Could not refresh the jar fullness.';
      $('jar-papers').style.setProperty('--jar-fill', '0%');
      App.toast(err.message);
    }
  }

  let previousFocus;
  let photoSaving = false;
  const open = (html) => {
    if (!$('modal').classList.contains('show')) previousFocus = document.activeElement;
    $('box').innerHTML = html;
    $('modal').classList.add('show');
    const focusTarget = $('box').querySelector('button, input, select, textarea');
    if (focusTarget) focusTarget.focus();
  };
  const close = () => {
    if (photoSaving) return;
    $('modal').classList.remove('show');
    if (previousFocus && previousFocus.isConnected) previousFocus.focus();
  };
  $('modal').onclick = (e) => { if (e.target === $('modal')) close(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('modal').classList.contains('show')) close(); });

  const forms = {
    notes: { title: 'Leave a little love', html: `
      <div class="row"><div class="field"><label for="f-kind">Type</label><select id="f-kind"><option value="note">Love note</option><option value="letter">Letter</option></select></div>
      <div class="field"><label for="f-date">Date written *</label><input id="f-date" type="date" required></div></div>
      <div class="field"><label for="f-title">Title *</label><input id="f-title" required></div>
      <div class="field"><label for="f-text">Message *</label><textarea id="f-text" style="min-height:180px" required></textarea></div>` },
    photos: { title: 'Add a photo', html: `
      <div class="field"><label for="f-file">Photo *</label><input id="f-file" type="file" accept="image/*" required></div>
      <div class="field"><label for="f-caption">Caption</label><input id="f-caption"></div>
      <div class="field"><label for="f-date">Date *</label><input id="f-date" type="date" required></div>` },
  };

  function openForm(kind) {
    if (kind === 'events') { momentForm(); return; }
    open(`<h2>${forms[kind].title}</h2><form id="f">${forms[kind].html}${kind === 'photos' ? groupChoices(activeGroup ? [activeGroup] : []) : ''}
      <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Save</button></div></form>`);
    $('f-date').value = App.today();
    $('f').onsubmit = async (e) => {
      e.preventDefault();
      const v = (id) => ($(id) ? $(id).value : undefined);
      const body = { date: v('f-date'), title: v('f-title'), text: v('f-text'), kind: v('f-kind'), caption: v('f-caption') };
      if (kind === 'photos') body.groupIds = selectedGroups();
      const submit = $('f').querySelector('button[type="submit"], button:not([type])');
      if (submit) submit.disabled = true;
      try {
        const file = $('f-file') && $('f-file').files[0];
        if (file) body.image = await App.resizeImage(file);
        const item = await App.api(`/api/story/${kind}`, 'POST', body);
        if (kind !== 'notes') {
          data[kind].push(item);
          render();
        }
        close();
        App.toast('Saved');
        if (kind === 'notes') await updateVisibleJar();
      } catch (err) {
        if (submit) submit.disabled = false;
        App.toast(err.message);
      }
    };
  }

  function showMoment(event) {
    const photos = momentPhotos(event);
    open(`<div class="moment-detail"><div class="t-date">${App.formatDate(event.date)}</div>
      <h2>${App.esc(event.title)}</h2>${event.text ? `<p class="moment-story">${App.esc(event.text)}</p>` : ''}
      ${photos.length ? `<div class="moment-photo"><img id="moment-image" alt=""><p id="moment-photo-caption"></p>
        ${photos.length > 1 ? `<div class="moment-photo-nav"><button type="button" class="btn ghost small" id="moment-prev">Previous</button>
        <span id="moment-photo-count" aria-live="polite"></span><button type="button" class="btn ghost small" id="moment-next">Next</button></div>` : ''}</div>` : ''}
      </div><div class="actions"><button type="button" class="btn ghost" data-close>Close</button><button type="button" class="btn" id="moment-edit">Edit moment</button></div>`);
    if (photos.length) {
      let index = 0;
      const update = () => {
        $('moment-image').src = photos[index].image;
        $('moment-image').alt = photos[index].caption || 'A shared memory';
        $('moment-photo-caption').textContent = photos[index].caption || '';
        if (photos.length > 1) {
          $('moment-photo-count').textContent = `${index + 1} of ${photos.length}`;
          $('moment-prev').disabled = index === 0;
          $('moment-next').disabled = index === photos.length - 1;
        }
      };
      if (photos.length > 1) {
        $('moment-prev').onclick = () => { index--; update(); };
        $('moment-next').onclick = () => { index++; update(); };
      }
      update();
    }
    $('moment-edit').onclick = () => momentForm(event);
  }

  function momentForm(event) {
    const selected = new Set(event ? (event.photoIds || []).filter((id) => data.photos.some((photo) => photo.id === id)) : []);
    const uploaded = [];
    let pendingFiles = [];
    open(`<h2>${event ? 'Edit moment' : 'Add a moment'}</h2><form id="moment-form">
      <div class="field"><label for="moment-title">Title *</label><input id="moment-title" required placeholder="Our first date" value="${App.esc(event ? event.title : '')}"></div>
      <div class="field"><label for="moment-date">Date *</label><input id="moment-date" type="date" required value="${App.esc(event ? event.date : App.today())}"></div>
      <div class="field"><label for="moment-text">Story</label><textarea id="moment-text">${App.esc(event ? event.text : '')}</textarea></div>
      ${event && event.image ? `<label class="group-choice"><input type="checkbox" id="moment-legacy" ${event.showLegacyImage !== false ? 'checked' : ''}>Include original timeline photo</label>` : ''}
      <div class="field"><label for="moment-files">Upload new photos</label><input id="moment-files" type="file" accept="image/*" multiple>
        <p class="meta">New photos are also added to All with this moment's title and date.</p>
        <p class="meta" id="moment-pending" aria-live="polite"></p><button type="button" class="text-btn" id="moment-clear-files" hidden>Clear selected uploads</button></div>
      <fieldset class="group-choices"><legend>Choose photos already in All</legend><div class="group-photo-list" id="moment-photo-list"></div></fieldset>
      <p class="meta" id="moment-save-status" role="status"></p>
      <div class="actions"><button type="button" class="btn ghost" id="moment-cancel">Cancel</button><button type="submit" class="btn">Save moment</button></div></form>`);

    const refreshChoices = () => {
      $('moment-photo-list').innerHTML = data.photos.length ? data.photos.map((photo) => `
        <label class="group-photo-choice"><img src="${App.esc(photo.image)}" alt="" loading="lazy">
        <span><input type="checkbox" data-moment-photo value="${App.esc(photo.id)}" ${selected.has(photo.id) ? 'checked' : ''}>
        ${App.esc(photo.caption || App.formatDate(photo.date) || 'Photo')}</span></label>`).join('')
        : '<p class="meta">No photos in the collection yet.</p>';
    };
    const refreshPending = () => {
      $('moment-pending').textContent = pendingFiles.length ? `${pendingFiles.length} ${pendingFiles.length === 1 ? 'photo' : 'photos'} ready to upload` : '';
      $('moment-clear-files').hidden = !pendingFiles.length;
    };
    refreshChoices();
    $('moment-photo-list').onchange = (e) => {
      if (!e.target.matches('[data-moment-photo]')) return;
      if (e.target.checked) selected.add(e.target.value);
      else selected.delete(e.target.value);
    };
    $('moment-files').onchange = (e) => {
      pendingFiles.push(...e.target.files);
      e.target.value = '';
      refreshPending();
    };
    $('moment-clear-files').onclick = () => { pendingFiles = []; refreshPending(); };
    $('moment-cancel').onclick = () => { if (event) showMoment(event); else close(); };
    $('moment-form').onsubmit = async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const title = $('moment-title').value.trim();
      const date = $('moment-date').value;
      if (!title) { $('moment-title').setCustomValidity('Title is required.'); $('moment-title').reportValidity(); return; }
      const body = { title, date, text: $('moment-text').value, photoIds: [] };
      if ($('moment-legacy')) body.showLegacyImage = $('moment-legacy').checked;
      photoSaving = true;
      form.querySelectorAll('button, input, textarea').forEach((el) => { el.disabled = true; });
      try {
        while (pendingFiles.length) {
          $('moment-save-status').textContent = `Uploading photos (${pendingFiles.length} remaining)...`;
          const image = await App.resizeImage(pendingFiles[0]);
          const photo = await App.api('/api/story/photos', 'POST', { date, caption: title, image });
          data.photos.push(photo);
          uploaded.push(photo.id);
          selected.add(photo.id);
          pendingFiles.shift();
          refreshPending();
        }
        for (const id of uploaded) {
          const photo = data.photos.find((item) => item.id === id);
          if (photo.date !== date || photo.caption !== title) {
            const updated = await App.api(`/api/story/photos/${encodeURIComponent(id)}`, 'PUT', { date, caption: title });
            data.photos = data.photos.map((item) => item.id === id ? updated : item);
          }
        }
        body.photoIds = [...selected];
        $('moment-save-status').textContent = 'Saving moment...';
        const saved = await App.api(event ? `/api/story/events/${encodeURIComponent(event.id)}` : '/api/story/events', event ? 'PUT' : 'POST', body);
        if (event) data.events = data.events.map((item) => item.id === saved.id ? saved : item);
        else data.events.push(saved);
        photoSaving = false;
        render();
        const selector = expandedMoments.has(saved.id) ? '[data-moment]' : '[data-moment-toggle]';
        const key = expandedMoments.has(saved.id) ? 'moment' : 'momentToggle';
        previousFocus = $('timeline').hidden ? $('toggle-timeline')
          : [...$('timeline').querySelectorAll(selector)].find((button) => button.dataset[key] === saved.id) || $('toggle-timeline');
        showMoment(saved);
        App.toast(event ? 'Moment updated' : 'Moment saved');
      } catch (err) {
        photoSaving = false;
        form.querySelectorAll('button, input, textarea').forEach((el) => { el.disabled = false; });
        refreshChoices();
        render();
        $('moment-save-status').textContent = `${err.message}${uploaded.length ? ' Uploaded photos remain in All and are selected here for retry.' : ''}`;
        App.toast('Could not save the moment. Please check the form.');
      }
    };
    $('moment-title').oninput = (e) => e.target.setCustomValidity('');
  }

  function showNote(n, drawn = false) {
    open(`<div class="paper"><div class="t-date">Written ${App.formatDate(n.date)}<br>Pulled ${App.formatDate(n.pulledAt.slice(0, 10))}</div>
      <h2>${App.esc(n.title || (n.kind === 'letter' ? 'A letter for you' : 'A note for you'))}</h2><p>${App.esc(n.text)}</p>
      <p class="from">— ${App.esc(n.author)}</p></div>
      <div class="actions"><button type="button" class="btn ghost" data-close>Close</button>${drawn ? '<button type="button" class="btn" data-add="notes">Add a note in return</button>' : ''}</div>`);
  }

  function showPhoto(p) {
    open(`<div class="lightbox"><img src="${App.esc(p.image)}" alt="${App.esc(p.caption || 'A shared memory')}">
      <p>${App.esc(p.caption)}<br><small>${App.formatDate(p.date)}</small></p></div>
      <div class="actions photo-actions"><button type="button" class="btn ghost" data-close>Close</button>
        <button type="button" class="btn ghost" id="photo-download">Download photo</button>
        <button type="button" class="btn" id="photo-edit">Edit photo</button></div>`);
    $('photo-edit').onclick = () => editPhoto(p);
    $('photo-download').onclick = async (e) => {
      const button = e.currentTarget;
      button.disabled = true;
      try {
        const response = await fetch(p.image);
        if (!response.ok) throw new Error('Download failed');
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = App.photoFilename(p.caption, p.date, blob.type);
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) {
        App.toast('Could not download the photo. Please try again.');
      } finally {
        button.disabled = false;
      }
    };
  }

  function editPhoto(p) {
    const position = framing(p);
    open(`<h2>Edit photo</h2><form id="photo-edit-form">
      <div class="photo-edit-preview"><div class="photo-frame photo-crop" id="photo-crop">
        <img id="photo-crop-image" src="${App.esc(p.image)}" alt="" draggable="false" style="${photoStyle(position)}">
      </div></div>
      <p class="meta">Drag the photo to reposition it, or use the controls below. Zoom in to move a square photo.</p>
      <p class="meta" id="photo-preview-status" role="status"></p>
      <div class="photo-edit-controls">
        <div class="field"><label for="photo-position-x">Horizontal position</label><input id="photo-position-x" type="range" min="0" max="100" step="1" value="${position.positionX}"></div>
        <div class="field"><label for="photo-position-y">Vertical position</label><input id="photo-position-y" type="range" min="0" max="100" step="1" value="${position.positionY}"></div>
        <div class="field"><label for="photo-zoom">Zoom</label><input id="photo-zoom" type="range" min="1" max="3" step="0.1" value="${position.zoom}"></div>
      </div>
      <div class="field"><label for="photo-caption">Caption</label><input id="photo-caption" value="${App.esc(p.caption || '')}"></div>
      <div class="field"><label for="photo-date">Date *</label><input id="photo-date" type="date" value="${App.esc(p.date)}" required></div>
      ${groupChoices(currentGroupIds(p))}
      <div class="actions photo-actions"><button type="button" class="btn ghost" id="photo-cancel">Cancel</button>
        <button type="submit" class="btn">Save changes</button></div></form>`);
    const crop = $('photo-crop');
    const image = $('photo-crop-image');
    const x = $('photo-position-x');
    const y = $('photo-position-y');
    const zoom = $('photo-zoom');
    const previewStatus = $('photo-preview-status');
    const refresh = () => {
      image.style.cssText = photoStyle(position);
      x.value = position.positionX;
      y.value = position.positionY;
      zoom.value = position.zoom;
    };
    image.onerror = () => { previewStatus.textContent = 'The photo could not be loaded for framing.'; };
    x.oninput = () => { position.positionX = Number(x.value); refresh(); };
    y.oninput = () => { position.positionY = Number(y.value); refresh(); };
    zoom.oninput = () => { position.zoom = Number(zoom.value); refresh(); };
    let drag;
    crop.onpointerdown = (e) => {
      if (e.button !== 0 || !image.naturalWidth || !image.naturalHeight) return;
      const rect = crop.getBoundingClientRect();
      const scale = Math.max(rect.width / image.naturalWidth, rect.height / image.naturalHeight) * position.zoom;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, positionX: position.positionX, positionY: position.positionY,
        overflowX: image.naturalWidth * scale - rect.width, overflowY: image.naturalHeight * scale - rect.height };
      crop.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    crop.onpointermove = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const clamp = (n) => Math.round(Math.max(0, Math.min(100, n)));
      if (drag.overflowX > 0.01) position.positionX = clamp(drag.positionX - (e.clientX - drag.x) * 100 / drag.overflowX);
      if (drag.overflowY > 0.01) position.positionY = clamp(drag.positionY - (e.clientY - drag.y) * 100 / drag.overflowY);
      refresh();
    };
    crop.onpointerup = crop.onpointercancel = () => { drag = null; };
    $('photo-cancel').onclick = () => showPhoto(p);
    $('photo-edit-form').onsubmit = async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const body = { caption: $('photo-caption').value, date: $('photo-date').value, groupIds: selectedGroups(), ...position };
      photoSaving = true;
      form.querySelectorAll('button, input').forEach((el) => { el.disabled = true; });
      try {
        const updated = await App.api(`/api/story/photos/${encodeURIComponent(p.id)}`, 'PUT', body);
        data.photos = data.photos.map((item) => item.id === updated.id ? updated : item);
        photoSaving = false;
        render();
        if (previousFocus && !previousFocus.isConnected) {
          previousFocus = [...document.querySelectorAll('[data-photo]')].find((button) => button.dataset.photo === p.id) || $('add-memory');
        }
        showPhoto(updated);
        App.toast('Photo updated');
      } catch (error) {
        photoSaving = false;
        form.querySelectorAll('button, input').forEach((el) => { el.disabled = false; });
        App.toast(error.message);
      }
    };
  }

  function groupForm(group) {
    open(`<h2>${group ? 'Rename group' : 'New photo group'}</h2><form id="group-form">
      <div class="field"><label for="group-name">Group name *</label><input id="group-name" maxlength="80" required value="${App.esc(group ? group.name : '')}"></div>
      <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Save</button></div></form>`);
    $('group-form').onsubmit = async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const submit = form.querySelector('button:not([type])');
      submit.disabled = true;
      try {
        const saved = await App.api(group ? `/api/story/photo-groups/${encodeURIComponent(group.id)}` : '/api/story/photo-groups',
          group ? 'PUT' : 'POST', { name: $('group-name').value });
        if (group) data.photoGroups = data.photoGroups.map((entry) => entry.id === saved.id ? saved : entry);
        else data.photoGroups.push(saved);
        activeGroup = saved.id;
        renderGallery();
        close();
        $('photo-tabs').querySelector('[aria-pressed="true"]').focus();
        App.toast(group ? 'Group renamed' : 'Group created');
      } catch (err) {
        submit.disabled = false;
        App.toast(err.message);
      }
    };
  }

  function manageGroup(group) {
    open(`<h2>Photos in ${App.esc(group.name)}</h2>
      <p class="meta">Select photos for this group. All photos stay in All.</p>
      <form id="group-photos-form"><div class="group-photo-list">${data.photos.length ? data.photos.map((photo) => `
        <label class="group-photo-choice"><img src="${App.esc(photo.image)}" alt="" loading="lazy">
        <span><input type="checkbox" data-group-photo value="${App.esc(photo.id)}" ${currentGroupIds(photo).includes(group.id) ? 'checked' : ''}>
        ${App.esc(photo.caption || App.formatDate(photo.date) || 'Photo')}</span></label>`).join('') : '<p class="meta">Add photos to the collection first.</p>'}</div>
      <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Save changes</button></div></form>`);
    $('group-photos-form').onsubmit = async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const choices = [...form.querySelectorAll('[data-group-photo]')];
      photoSaving = true;
      form.querySelectorAll('button, input').forEach((el) => { el.disabled = true; });
      try {
        for (const choice of choices) {
          const photo = data.photos.find((item) => item.id === choice.value);
          const ids = currentGroupIds(photo);
          if (choice.checked === ids.includes(group.id)) continue;
          const groupIds = choice.checked ? [...ids, group.id] : ids.filter((id) => id !== group.id);
          const updated = await App.api(`/api/story/photos/${encodeURIComponent(photo.id)}`, 'PUT', { groupIds });
          data.photos = data.photos.map((item) => item.id === updated.id ? updated : item);
        }
        photoSaving = false;
        renderGallery();
        close();
        $('manage-group').focus();
        App.toast('Group photos updated');
      } catch (err) {
        photoSaving = false;
        form.querySelectorAll('button, input').forEach((el) => { el.disabled = false; });
        renderGallery();
        App.toast(`Some changes may have been saved. ${err.message}`);
      }
    };
  }

  function setMomentExpanded(button, expanded) {
    const id = button.dataset.momentToggle;
    if (expanded) expandedMoments.add(id);
    else expandedMoments.delete(id);
    button.setAttribute('aria-expanded', String(expanded));
    button.closest('.t-item').querySelector('.t-card').hidden = !expanded;
  }

  $('toggle-timeline').onclick = () => {
    const visible = $('timeline').hidden;
    $('timeline').hidden = !visible;
    $('open-all-moments').hidden = !visible;
    $('hide-all-moments').hidden = !visible;
    $('toggle-timeline').setAttribute('aria-expanded', String(visible));
    $('toggle-timeline').textContent = visible ? 'Close timeline' : 'Show timeline';
  };
  $('open-all-moments').onclick = () => {
    $('timeline').querySelectorAll('[data-moment-toggle]').forEach((button) => setMomentExpanded(button, true));
  };
  $('hide-all-moments').onclick = () => {
    $('timeline').querySelectorAll('[data-moment-toggle]').forEach((button) => setMomentExpanded(button, false));
  };

  $('add-memory').onclick = () => open(`<h2>Add a little memory</h2><p class="sub">What would you like to keep in our story?</p>
    <div class="memory-choices"><button type="button" class="btn ghost" data-add="events">A moment for our timeline</button>
    <button type="button" class="btn ghost" data-add="notes">A note or letter</button>
    <button type="button" class="btn ghost" data-add="photos">A photo</button></div>
    <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button></div>`);
  $('show-jar').onclick = async () => {
    if (jarVisible) {
      jarVisible = false;
      $('jar-count').hidden = true;
      $('jar-papers').style.setProperty('--jar-fill', '0%');
      $('show-jar').textContent = 'Show jar fullness';
      $('show-jar').setAttribute('aria-expanded', 'false');
      return;
    }
    try {
      await refreshJar();
      jarVisible = true;
      $('jar-count').hidden = false;
      $('show-jar').textContent = 'Hide jar fullness';
      $('show-jar').setAttribute('aria-expanded', 'true');
    } catch (err) { App.toast(err.message); }
  };
  $('draw-note').onclick = async () => {
    const button = $('draw-note');
    button.disabled = true;
    try {
      const note = await App.api('/api/story/notes/draw', 'POST');
      data.notes.push(note);
      data.pulledTotal++;
      const person = data.pulledBy.find((entry) => entry.name === note.pulledBy);
      if (person) person.count++;
      render();
      showNote(note, true);
      await updateVisibleJar();
    } catch (err) {
      App.toast(err.message);
    } finally {
      button.disabled = false;
    }
  };
  $('shuffle').onclick = () => {
    galleryOrder = shuffle(data.photos).map((photo) => photo.id);
    renderGallery();
  };

  document.addEventListener('click', async (e) => {
    const marker = e.target.closest('[data-moment-toggle]');
    if (marker) { setMomentExpanded(marker, marker.getAttribute('aria-expanded') !== 'true'); return; }
    const tab = e.target.closest('[data-group]');
    if (tab) {
      activeGroup = tab.dataset.group;
      renderGallery();
      [...$('photo-tabs').querySelectorAll('[data-group]')].find((button) => button.dataset.group === activeGroup).focus();
      return;
    }
    if (e.target.closest('#new-group')) { groupForm(); return; }
    if (e.target.closest('#rename-group')) { groupForm(data.photoGroups.find((group) => group.id === activeGroup)); return; }
    if (e.target.closest('#manage-group')) { manageGroup(data.photoGroups.find((group) => group.id === activeGroup)); return; }
    if (e.target.closest('#delete-group')) {
      const group = data.photoGroups.find((entry) => entry.id === activeGroup);
      if (!confirm(`Delete the group "${group.name}"? Its photos will remain in All.`)) return;
      try {
        await App.api(`/api/story/photo-groups/${encodeURIComponent(group.id)}`, 'DELETE');
        data.photoGroups = data.photoGroups.filter((entry) => entry.id !== group.id);
        activeGroup = '';
        renderGallery();
        $('photo-tabs').querySelector('[data-group=""]').focus();
        App.toast('Group deleted; photos remain in All');
      } catch (err) { App.toast(err.message); }
      return;
    }
    const removePhoto = e.target.closest('[data-remove-group-photo]');
    if (removePhoto) {
      const photo = data.photos.find((entry) => entry.id === removePhoto.dataset.removeGroupPhoto);
      removePhoto.disabled = true;
      try {
        const updated = await App.api(`/api/story/photos/${encodeURIComponent(photo.id)}`, 'PUT',
          { groupIds: currentGroupIds(photo).filter((id) => id !== activeGroup) });
        data.photos = data.photos.map((entry) => entry.id === updated.id ? updated : entry);
        renderGallery();
        $('manage-group').focus();
        App.toast('Removed from group; photo remains in All');
      } catch (err) { removePhoto.disabled = false; App.toast(err.message); }
      return;
    }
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
        if (kind === 'events') expandedMoments.delete(id);
        render();
        if (kind === 'events') $('toggle-timeline').focus();
        if (kind === 'notes') await updateVisibleJar();
      } catch (err) { App.toast(err.message); }
      return;
    }
    const note = e.target.closest('[data-open]');
    if (note) { showNote(data.notes.find((x) => x.id === note.dataset.open)); return; }
    const moment = e.target.closest('[data-moment]');
    if (moment) { showMoment(data.events.find((x) => x.id === moment.dataset.moment)); return; }
    const photo = e.target.closest('[data-photo]');
    if (photo) {
      const p = data.photos.find((x) => x.id === photo.dataset.photo);
      showPhoto(p);
    }
  });

  render();
})();
