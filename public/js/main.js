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
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  },

  today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  },

  average(movie) {
    const v = Object.values(movie.ratings || {});
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  },

  posterHtml(m) {
    return m.poster
      ? `<img src="${App.esc(m.poster)}" alt="" loading="lazy" onerror="this.replaceWith(document.createTextNode('${m.type === 'show' ? '📺' : '🎬'}'))">`
      : (m.type === 'show' ? '📺' : '🎬');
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
    const links = [['index', '/index.html', '🏠', 'Home'], ['movies', '/movies.html', '🎬', 'Our List'], ['add', '/add.html', '➕', 'Add More'], ['story', '/our-story.html', '💞', 'Our Story']];
    const main = document.querySelector('main');
    if (main) main.id = 'main';
    document.body.insertAdjacentHTML('afterbegin', '<a class="skip-link" href="#main">Skip to content</a>');
    document.body.insertAdjacentHTML('beforeend', `<button class="to-top" id="toTop" aria-label="Back to top" title="Back to top">↑</button><footer class="footer">♥ Made for two</footer>`);
    document.getElementById('toTop').onclick = () => window.scrollTo({ top: 0 });
    addEventListener('scroll', () => document.getElementById('toTop').classList.toggle('show', scrollY > 500), { passive: true });
    document.getElementById('nav').outerHTML = `
      <nav class="nav" id="nav" aria-label="Main"><div class="nav-inner">
        <a class="brand" href="/index.html">♥ Our Movie Nights</a>
        <button class="nav-toggle" aria-label="Menu">☰</button>
        <div class="nav-links">${links.map(([k, h, i, l]) => `<a href="${h}" class="${k === page ? 'active' : ''}" ${k === page ? 'aria-current="page"' : ''}><span class="ico" aria-hidden="true">${i}</span>${l}</a>`).join('')}</div>
        <div class="nav-user"><span>${App.esc(App.user)}</span><button class="btn ghost small" id="logout">Sign out</button></div>
      </div></nav>`;
    const nav = document.getElementById('nav');
    nav.querySelector('.nav-toggle').onclick = () => nav.classList.toggle('open');
    document.getElementById('logout').onclick = async () => { await App.api('/api/auth/logout', 'POST'); location.href = '/login.html'; };
  },
};
