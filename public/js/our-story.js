(async () => {
  await App.init('story');
  const $ = (id) => document.getElementById(id);
  let data = await App.api('/api/story');
  let jarVisible = false;
  let activeGroup = '';
  let galleryOrder = null;
  let includeTimelinePhotos = false;
  const expandedMoments = new Set();
  const slides = new Map();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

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

  function slideState(id) {
    if (!slides.has(id)) slides.set(id, { index: 0, paused: reducedMotion.matches, lastChanged: Date.now() });
    return slides.get(id);
  }

  const timelineKey = (entry) => `${entry.kind}:${entry.item.id}`;

  function renderTimeline() {
    const groups = App.timelineGroups(data.events, data.photos, includeTimelinePhotos);
    const visibleKeys = new Set(groups.flatMap(([, entries]) => entries.map(timelineKey)));
    expandedMoments.forEach((key) => { if (!visibleKeys.has(key)) expandedMoments.delete(key); });
    $('timeline').innerHTML = groups.length ? groups.map(([date, entries]) => {
      let selected = false;
      entries.forEach((entry) => {
        const key = timelineKey(entry);
        if (expandedMoments.has(key)) {
          if (selected) expandedMoments.delete(key);
          else selected = true;
        }
      });
      const buttons = entries.map((entry) => {
        const key = timelineKey(entry);
        const title = entry.kind === 'event' ? entry.item.title : (entry.item.caption || 'A little memory');
        const cardId = `timeline-card-${encodeURIComponent(key)}`;
        return `<button type="button" class="t-dot" data-moment-toggle="${App.esc(key)}" aria-label="${entry.kind === 'event' ? 'Memory' : 'Photo'}: ${App.esc(title)}, ${App.esc(App.formatDate(date))}" aria-controls="${App.esc(cardId)}" aria-expanded="${expandedMoments.has(key)}"></button>`;
      }).join('');
      const cards = entries.map((entry) => {
        const e = entry.item;
        const key = timelineKey(entry);
        const cardId = `timeline-card-${encodeURIComponent(key)}`;
        const expanded = expandedMoments.has(key);
        if (entry.kind === 'photo') {
          const title = e.caption || 'A little memory';
          return `<div class="t-card" id="${App.esc(cardId)}" ${expanded ? '' : 'hidden'}>
            <div class="moment-cover"><button type="button" class="moment-cover-trigger" data-photo="${App.esc(e.id)}" aria-label="Open photo ${App.esc(title)}">
            <img class="moment-slide-layer is-active" src="${App.esc(e.image)}" alt="" loading="lazy"></button></div>
            <button type="button" class="moment-trigger" data-photo="${App.esc(e.id)}"><span class="in"><span class="t-date">${App.formatDate(e.date)}</span>
            <span class="moment-title">${App.esc(title)}</span></span></button></div>`;
        }
        const photos = momentPhotos(e);
        const slide = slideState(e.id);
        slide.index = photos.length ? slide.index % photos.length : 0;
        const cover = photos[slide.index];
        return `<div class="t-card" data-moment-card="${App.esc(e.id)}" id="${App.esc(cardId)}" ${expanded ? '' : 'hidden'}>${delBtn('events', e.id)}
          ${cover ? `<div class="moment-cover"><button type="button" class="moment-cover-trigger" data-moment="${App.esc(e.id)}" aria-label="Open ${App.esc(e.title)}">
            <img class="moment-slide-layer is-active" src="${App.esc(cover.image)}" alt="" loading="lazy">
            ${photos.length > 1 ? `<img class="moment-slide-layer" src="${App.esc(cover.image)}" alt="" loading="lazy">` : ''}</button>
            ${photos.length > 1 ? `<button type="button" class="moment-arrow moment-arrow-prev" data-slide-step="-1" aria-label="Previous photo for ${App.esc(e.title)}">‹</button>
            <button type="button" class="moment-arrow moment-arrow-next" data-slide-step="1" aria-label="Next photo for ${App.esc(e.title)}">›</button>
            <button type="button" class="moment-pause" data-slide-pause aria-label="${slide.paused ? 'Play' : 'Pause'} slideshow for ${App.esc(e.title)}" title="${slide.paused ? 'Play' : 'Pause'} slideshow">${slide.paused ? '▶' : 'Ⅱ'}</button>
            <span class="moment-slide-count" aria-hidden="true">${slide.index + 1} / ${photos.length}</span>` : ''}</div>` : ''}
          <button type="button" class="moment-trigger" data-moment="${App.esc(e.id)}">
          <span class="in"><span class="t-date">${App.formatDate(e.date)}</span>
          <span class="moment-title">${App.esc(e.title)}</span></span></button></div>`;
      }).join('');
      return `<div class="t-item"><div class="t-marker"><span class="t-marker-date">${App.formatDate(date)}</span><div class="t-dots">${buttons}</div></div>${cards}</div>`;
    }).join('')
      : '<div class="empty">Start your timeline with a moment you never want to forget.</div>';
    $('open-all-moments').disabled = $('hide-all-moments').disabled = !groups.length;
  }

  function render() {
    const events = [...data.events].sort(byDate);
    $('together').textContent = events.length ? (() => {
      const [y, m, d] = events[0].date.split('-').map(Number);
      const days = Math.floor((Date.now() - new Date(y, m - 1, d)) / 864e5);
      return days >= 0 ? `${days.toLocaleString()} days since our story began` : '';
    })() : '';
    renderTimeline();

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

  function advanceSlide(card, step) {
    const event = data.events.find((item) => item.id === card.dataset.momentCard);
    const photos = momentPhotos(event);
    if (photos.length < 2) return;
    const slide = slideState(event.id);
    slide.index = (slide.index + step + photos.length) % photos.length;
    slide.lastChanged = Date.now();
    const current = card.querySelector('.moment-slide-layer.is-active');
    const next = card.querySelector('.moment-slide-layer:not(.is-active)');
    next.src = photos[slide.index].image;
    next.classList.add('is-active');
    current.classList.remove('is-active');
    card.querySelector('.moment-slide-count').textContent = `${slide.index + 1} / ${photos.length}`;
  }

  setInterval(() => {
    if (document.hidden || $('timeline').hidden || $('modal').classList.contains('show')) return;
    $('timeline').querySelectorAll('.t-card:not([hidden])[data-moment-card]').forEach((card) => {
      if (!card.querySelector('[data-slide-step]')) return;
      const slide = slideState(card.dataset.momentCard);
      if (!slide.paused && Date.now() - slide.lastChanged >= 7000) advanceSlide(card, 1);
    });
  }, 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) slides.forEach((slide) => { slide.lastChanged = Date.now(); });
  });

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

  function photoPicker(prefix) {
    return `<div class="photo-filters">
      <div class="field"><label for="${prefix}-search">Search captions</label><input id="${prefix}-search" type="search" placeholder="Search photos"></div>
      <div class="field"><label for="${prefix}-date-filter">Photo date</label><input id="${prefix}-date-filter" type="date"></div>
      <div class="field"><label for="${prefix}-group-filter">Photo group</label><select id="${prefix}-group-filter"><option value="">All groups</option>
        ${data.photoGroups.map((group) => `<option value="${App.esc(group.id)}">${App.esc(group.name)}</option>`).join('')}</select></div>
      </div><p class="meta photo-picker-count" id="${prefix}-count" role="status"></p><div class="group-photo-list" id="${prefix}-photo-list"></div>`;
  }

  function setupPhotoPicker(prefix, selected) {
    const list = $(`${prefix}-photo-list`);
    const refresh = () => {
      const photos = App.filterPhotos(data.photos, {
        query: $(`${prefix}-search`).value, date: $(`${prefix}-date-filter`).value, groupId: $(`${prefix}-group-filter`).value,
      });
      $(`${prefix}-count`).textContent = `${photos.length} shown · ${selected.size} selected`;
      list.innerHTML = photos.length ? photos.map((photo) => `
        <label class="group-photo-choice"><img src="${App.esc(photo.image)}" alt="" loading="lazy">
        <span><input type="checkbox" data-picker-photo value="${App.esc(photo.id)}" ${selected.has(photo.id) ? 'checked' : ''}>
        ${App.esc(photo.caption || App.formatDate(photo.date) || 'Photo')}</span></label>`).join('')
        : `<p class="meta">${data.photos.length ? 'No photos match these filters.' : 'No photos in the collection yet.'}</p>`;
    };
    list.onchange = (e) => {
      if (!e.target.matches('[data-picker-photo]')) return;
      if (e.target.checked) selected.add(e.target.value);
      else selected.delete(e.target.value);
      $(`${prefix}-count`).textContent = `${list.querySelectorAll('[data-picker-photo]').length} shown · ${selected.size} selected`;
    };
    $(`${prefix}-search`).oninput = refresh;
    $(`${prefix}-date-filter`).oninput = refresh;
    $(`${prefix}-group-filter`).onchange = refresh;
    refresh();
    return refresh;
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
    slides.forEach((slide) => { slide.lastChanged = Date.now(); });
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
      <fieldset class="group-choices"><legend>Choose photos already in All</legend>${photoPicker('moment')}</fieldset>
      <p class="meta" id="moment-save-status" role="status"></p>
      <div class="actions"><button type="button" class="btn ghost" id="moment-cancel">Cancel</button><button type="submit" class="btn">Save moment</button></div></form>`);

    const refreshChoices = setupPhotoPicker('moment', selected);
    const refreshPending = () => {
      $('moment-pending').textContent = pendingFiles.length ? `${pendingFiles.length} ${pendingFiles.length === 1 ? 'photo' : 'photos'} ready to upload` : '';
      $('moment-clear-files').hidden = !pendingFiles.length;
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
      form.querySelectorAll('button, input, textarea, select').forEach((el) => { el.disabled = true; });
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
        const isExpanded = expandedMoments.has(`event:${saved.id}`);
        const selector = isExpanded ? '[data-moment]' : '[data-moment-toggle]';
        const key = isExpanded ? 'moment' : 'momentToggle';
        previousFocus = $('timeline').hidden ? $('toggle-timeline')
          : [...$('timeline').querySelectorAll(selector)].find((button) => button.dataset[key] === (isExpanded ? saved.id : `event:${saved.id}`)) || $('toggle-timeline');
        showMoment(saved);
        App.toast(event ? 'Moment updated' : 'Moment saved');
      } catch (err) {
        photoSaving = false;
        form.querySelectorAll('button, input, textarea, select').forEach((el) => { el.disabled = false; });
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
    const selected = new Set(data.photos.filter((photo) => currentGroupIds(photo).includes(group.id)).map((photo) => photo.id));
    open(`<h2>Photos in ${App.esc(group.name)}</h2>
      <p class="meta">Select photos for this group. All photos stay in All.</p>
      <form id="group-photos-form">${photoPicker('group')}
      <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Save changes</button></div></form>`);
    const refreshChoices = setupPhotoPicker('group', selected);
    $('group-photos-form').onsubmit = async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      photoSaving = true;
      form.querySelectorAll('button, input, select').forEach((el) => { el.disabled = true; });
      try {
        for (const photo of data.photos) {
          const ids = currentGroupIds(photo);
          if (selected.has(photo.id) === ids.includes(group.id)) continue;
          const groupIds = selected.has(photo.id) ? [...ids, group.id] : ids.filter((id) => id !== group.id);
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
        form.querySelectorAll('button, input, select').forEach((el) => { el.disabled = false; });
        refreshChoices();
        renderGallery();
        App.toast(`Some changes may have been saved. ${err.message}`);
      }
    };
  }

  function setMomentExpanded(button, expanded) {
    const id = button.dataset.momentToggle;
    if (expanded) {
      button.closest('.t-item').querySelectorAll('[data-moment-toggle][aria-expanded="true"]').forEach((other) => {
        if (other !== button) setMomentExpanded(other, false);
      });
    }
    if (expanded) expandedMoments.add(id);
    else expandedMoments.delete(id);
    const card = $(button.getAttribute('aria-controls'));
    if (expanded && card.dataset.momentCard) slideState(card.dataset.momentCard).lastChanged = Date.now();
    button.setAttribute('aria-expanded', String(expanded));
    card.hidden = !expanded;
  }

  $('toggle-timeline').onclick = () => {
    const visible = $('timeline').hidden;
    $('timeline').hidden = !visible;
    $('toggle-timeline-photos').hidden = !visible;
    $('open-all-moments').hidden = !visible;
    $('hide-all-moments').hidden = !visible;
    $('toggle-timeline').setAttribute('aria-expanded', String(visible));
    $('toggle-timeline').textContent = visible ? 'Close timeline' : 'Show timeline';
    if (visible) slides.forEach((slide) => { slide.lastChanged = Date.now(); });
  };
  $('toggle-timeline-photos').onclick = () => {
    includeTimelinePhotos = !includeTimelinePhotos;
    $('toggle-timeline-photos').setAttribute('aria-pressed', String(includeTimelinePhotos));
    $('toggle-timeline-photos').textContent = includeTimelinePhotos ? 'Exclude collection photos' : 'Include collection photos';
    renderTimeline();
  };
  $('open-all-moments').onclick = () => {
    $('timeline').querySelectorAll('.t-item').forEach((group) => {
      const button = group.querySelector('[data-moment-toggle][aria-expanded="true"]') || group.querySelector('[data-moment-toggle]');
      setMomentExpanded(button, true);
    });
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
    const slideButton = e.target.closest('[data-slide-step]');
    if (slideButton) { advanceSlide(slideButton.closest('[data-moment-card]'), Number(slideButton.dataset.slideStep)); return; }
    const pauseButton = e.target.closest('[data-slide-pause]');
    if (pauseButton) {
      const card = pauseButton.closest('[data-moment-card]');
      const event = data.events.find((item) => item.id === card.dataset.momentCard);
      const slide = slideState(event.id);
      slide.paused = !slide.paused;
      slide.lastChanged = Date.now();
      const action = slide.paused ? 'Play' : 'Pause';
      pauseButton.setAttribute('aria-label', `${action} slideshow for ${event.title}`);
      pauseButton.title = `${action} slideshow`;
      pauseButton.textContent = slide.paused ? '▶' : 'Ⅱ';
      return;
    }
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
        if (kind === 'events') { expandedMoments.delete(`event:${id}`); slides.delete(id); }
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
