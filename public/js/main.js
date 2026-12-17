const App = {
  user: null,
  users: [],

  async api(url, method = 'GET', body) {
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && !location.pathname.endsWith('login.html')) location.href = '/login.html';
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  },

  esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },

  toast(msg) {
    let t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._h);
    t._h = setTimeout(() => t.classList.remove('show'), 2600);
  },

  formatDate(iso) {
    if (!iso) return '';
    if (!/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(iso)) return '';
    const parts = iso.split('-').map(Number);
    if (parts.length === 1) return String(iso);
    const date = new Date(2000, parts[1] - 1, parts[2] || 1);
    date.setFullYear(parts[0]);
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', ...(parts.length === 3 ? { day: 'numeric' } : {}) });
  },

  watchDate(movie) {
    return movie.type === 'show' ? (movie.finishedDate || movie.startedDate || '') : (movie.watchedDate || '');
  },

  watchSummary(movie) {
    if (movie.type !== 'show') return App.formatDate(movie.watchedDate);
    return [
      movie.startedDate ? `Started ${App.formatDate(movie.startedDate)}` : '',
      movie.finishedDate ? `Finished ${App.formatDate(movie.finishedDate)}` : 'Ongoing',
    ].filter(Boolean).join(' · ');
  },

  partialDateField(id, label, value = '') {
    return `<div class="field"><label for="${App.esc(id)}">${App.esc(label)}</label>
      <input id="${App.esc(id)}" value="${App.esc(value)}" placeholder="YYYY, YYYY-MM, or YYYY-MM-DD"
        pattern="[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?" maxlength="10" title="Use YYYY, YYYY-MM, or YYYY-MM-DD"></div>`;
  },

  today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  },

  photoFilename(caption, date, contentType) {
    const name = String(caption || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim()
      .replace(/\s+/g, '-').replace(/[. -]+$/g, '') || 'photo';
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
    const formattedDate = parts ? `${parts[2]}-${parts[3]}-${parts[1]}` : 'undated';
    const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
    const extension = extensions[contentType];
    return `${name}_${formattedDate}${extension ? `.${extension}` : ''}`;
  },

  filterPhotos(photos, { query = '', date = '', groupId = '' } = {}) {
    const search = query.trim().toLocaleLowerCase();
    return photos.filter((photo) =>
      (!search || (photo.caption || '').toLocaleLowerCase().includes(search)) &&
      (!date || photo.date === date) &&
      (!groupId || (photo.groupIds || []).includes(groupId)));
  },

  timelineGroups(events, photos, includePhotos) {
    const entries = events.map((event) => ({ kind: 'event', item: event, date: event.date }));
    if (includePhotos) {
      const linkedIds = new Set(events.flatMap((event) => event.photoIds || []));
      const legacyImages = new Set(events.filter((event) => event.image && event.showLegacyImage !== false).map((event) => event.image));
      photos.filter((photo) => !linkedIds.has(photo.id) && !legacyImages.has(photo.image))
        .forEach((photo) => entries.push({ kind: 'photo', item: photo, date: photo.date }));
    }
    entries.sort((a, b) => a.date.localeCompare(b.date));
    const groups = new Map();
    entries.forEach((entry) => {
      if (!groups.has(entry.date)) groups.set(entry.date, []);
      groups.get(entry.date).push(entry);
    });
    return [...groups.entries()];
  },

  average(movie) {
    const v = Object.values(movie.ratings || {});
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  },

  cardRatingsId(movie) {
    return `ratings-${encodeURIComponent(movie.id)}`;
  },

  cardRatings(movie) {
    const partner = App.users.find((name) => name !== App.user);
    const people = [[App.user, 'You'], [partner, partner || 'Partner']];
    const ratings = people.map(([name, label]) => {
      const score = name ? (movie.ratings || {})[name] : null;
      return `<span class="card-rating"><span>${App.esc(label)}</span><span class="card-rating-score">${typeof score === 'number' && score > 0 ? `★ ${score}/10` : 'Not rated'}</span></span>`;
    }).join('');
    return `<span class="card-ratings" id="${App.esc(App.cardRatingsId(movie))}">${ratings}</span>`;
  },

  posterHtml(m) {
    return m.poster
      ? `<img src="${App.esc(m.poster)}" alt="" loading="lazy" onerror="this.replaceWith(document.createTextNode('No poster'))">`
      : 'No poster';
  },

  // Shrinks a chosen photo in the browser so uploads stay small.
  resizeImage(file, max = 1400) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('Could not read that image.'));
      img.src = URL.createObjectURL(file);
    });
  },

  async init(page) {
    const me = await App.api('/api/auth/me');
    App.user = me.user;
    App.users = me.users;
    const links = [['index', '/index.html', 'Home'], ['movies', '/movies.html', 'Our List'], ['add', '/add.html', 'Add More'], ['story', '/our-story.html', 'Our Story']];
    const main = document.querySelector('main');
    if (main) main.id = 'main';
    document.body.insertAdjacentHTML('afterbegin', '<a class="skip-link" href="#main">Skip to content</a>');
    document.body.insertAdjacentHTML('beforeend', `<button class="to-top" id="toTop" aria-label="Back to top" title="Back to top">↑</button><footer class="footer">Made for two</footer>`);
    document.getElementById('toTop').onclick = () => window.scrollTo({ top: 0 });
    addEventListener('scroll', () => document.getElementById('toTop').classList.toggle('show', scrollY > 500), { passive: true });
    document.getElementById('nav').outerHTML = `
      <nav class="nav" id="nav" aria-label="Main"><div class="nav-inner">
        <a class="brand" href="/index.html">Better Together</a>
        <button class="nav-toggle" aria-label="Menu">☰</button>
        <div class="nav-links">${links.map(([k, h, l]) => `<a href="${h}" class="${k === page ? 'active' : ''}" ${k === page ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</div>
        <div class="nav-user"><span>${App.esc(App.user)}</span><button class="btn ghost small" id="logout">Sign out</button></div>
      </div></nav>`;
    const nav = document.getElementById('nav');
    nav.querySelector('.nav-toggle').onclick = () => nav.classList.toggle('open');
    document.getElementById('logout').onclick = async () => { await App.api('/api/auth/logout', 'POST'); location.href = '/login.html'; };
  },
};
