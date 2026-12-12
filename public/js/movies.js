(async () => {
  await App.init('movies');
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  let movies = await App.api('/api/movies');
  let status = ['watched', 'watchlist', 'all'].includes(params.get('status')) ? params.get('status') : 'watched';
  $('q').value = params.get('q') || '';
  const partner = App.users.find((u) => u !== App.user) || 'Partner';

  const genresOf = (m) => m.genre.split(/[,/]/).map((g) => g.trim()).filter(Boolean);

  function fillGenres() {
    const current = $('genre').value;
    const all = [...new Set(movies.flatMap(genresOf))].sort();
    $('genre').innerHTML = '<option value="">All genres</option>' + all.map((g) => `<option>${App.esc(g)}</option>`).join('');
    $('genre').value = all.includes(current) ? current : '';
  }

  function filtered() {
    const q = $('q').value.trim().toLowerCase();
    const minR = Number($('minRating').value);
    let list = movies.filter((m) => {
      if (status !== 'all' && m.status !== status) return false;
      if ($('type').value && m.type !== $('type').value) return false;
      if ($('genre').value && !genresOf(m).includes($('genre').value)) return false;
      const avg = App.average(m);
      if (minR && (avg === null || avg < minR)) return false;
      const r = $('rated').value;
      if (r === 'mine-no' && m.ratings[App.user]) return false;
      if (r === 'theirs-no' && m.ratings[partner]) return false;
      if (r === 'both' && Object.keys(m.ratings).length < 2) return false;
      if (q) {
        const hay = [m.title, m.genre, m.year, m.overview, ...Object.values(m.reviews)].join(' ').toLowerCase();
        if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
      }
      return true;
    });
    const avg = (m) => App.average(m);
    const sorts = {
      recent: () => 0,
      watched: (a, b) => (b.watchedDate || '').localeCompare(a.watchedDate || ''),
      rating: (a, b) => (avg(b) ?? -1) - (avg(a) ?? -1),
      lowest: (a, b) => (avg(a) ?? 99) - (avg(b) ?? 99),
      title: (a, b) => a.title.localeCompare(b.title),
      year: (a, b) => Number(b.year || 0) - Number(a.year || 0),
    };
    return list.sort(sorts[$('sort').value]);
  }

  function pill(name, m) {
    const v = m.ratings[name];
    return `<div class="rate-pill ${name === App.user ? 'mine' : ''}">${App.esc(name === App.user ? 'You' : name)}<b>${v ? v : '–'}</b></div>`;
  }

  function card(m) {
    const avg = App.average(m);
    const reviews = Object.entries(m.reviews).map(([n, t]) => `<div class="review"><small>${App.esc(n === App.user ? 'You' : n)}</small>${App.esc(t)}</div>`).join('');
    return `<article class="card" data-id="${m.id}">
      <div class="poster" data-act="rate">${App.posterHtml(m)}<span class="badge chip rose">${m.type === 'show' ? 'Show' : 'Movie'}</span></div>
      <div class="card-body">
        <h3>${App.esc(m.title)}</h3>
        <div class="meta">${[m.year, m.genre].filter(Boolean).map(App.esc).join(' · ')}${m.status === 'watched' && m.watchedDate ? `<br>Watched ${App.formatDate(m.watchedDate)}` : ''}</div>
        ${m.status === 'watched' ? `<div class="ratings">${App.users.map((u) => pill(u, m)).join('')}</div>
          ${avg !== null ? `<div class="avg">★ ${avg.toFixed(1)} average</div>` : ''}${reviews}` : '<span class="chip">On watchlist</span>'}
        <div class="card-actions">
          ${m.status === 'watched'
            ? `<button class="btn small" data-act="rate">${m.ratings[App.user] ? 'Edit my rating' : 'Rate it'}</button>`
            : `<button class="btn small" data-act="watched">We watched it</button>`}
          <button class="btn small ghost" data-act="delete" title="Remove">🗑</button>
        </div>
      </div></article>`;
  }

  function render() {
    const list = filtered();
    $('count').textContent = `${list.length} ${list.length === 1 ? 'title' : 'titles'}`;
    $('grid').innerHTML = list.length ? list.map(card).join('') : '<div class="empty" style="grid-column:1/-1">Nothing matches. Try clearing a filter, or <a href="/add.html" style="color:var(--rose2)">add something new</a>.</div>';
    document.querySelectorAll('#tabs .tab').forEach((t) => t.classList.toggle('active', t.dataset.status === status));
  }

  function openRate(m) {
    const mine = m.ratings[App.user] || 0;
    $('rateBox').innerHTML = `<h2>${App.esc(m.title)}</h2>
      <label>Your rating (0 clears it)</label>
      <div class="score-big" id="scoreVal">${mine || '–'}</div>
      <input type="range" id="score" min="0" max="10" step="0.5" value="${mine}">
      <div class="field" style="margin-top:16px"><label>Your thoughts (optional)</label><textarea id="review">${App.esc(m.reviews[App.user] || '')}</textarea></div>
      <div class="actions"><button class="btn ghost" id="cancel">Cancel</button><button class="btn" id="save">Save</button></div>`;
    $('rateModal').classList.add('show');
    $('score').oninput = () => { $('scoreVal').textContent = Number($('score').value) || '–'; };
    $('cancel').onclick = () => $('rateModal').classList.remove('show');
    $('save').onclick = async () => {
      try {
        const updated = await App.api(`/api/movies/${m.id}/rating`, 'PUT', { score: Number($('score').value), review: $('review').value });
        movies = movies.map((x) => (x.id === m.id ? updated : x));
        $('rateModal').classList.remove('show');
        render();
        App.toast('Saved ♥');
      } catch (e) { App.toast(e.message); }
    };
  }
  $('rateModal').onclick = (e) => { if (e.target === $('rateModal')) $('rateModal').classList.remove('show'); };

  $('grid').onclick = async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('.card').dataset.id;
    const m = movies.find((x) => x.id === id);
    try {
      if (btn.dataset.act === 'rate') {
        if (m.status === 'watched') openRate(m);
      } else if (btn.dataset.act === 'watched') {
        const updated = await App.api(`/api/movies/${id}`, 'PUT', { status: 'watched', watchedDate: App.today() });
        movies = movies.map((x) => (x.id === id ? updated : x));
        render();
        App.toast('Moved to watched');
        openRate(updated);
      } else if (btn.dataset.act === 'delete') {
        if (!confirm(`Remove "${m.title}" from your list?`)) return;
        await App.api(`/api/movies/${id}`, 'DELETE');
        movies = movies.filter((x) => x.id !== id);
        fillGenres();
        render();
      }
    } catch (err) { App.toast(err.message); }
  };

  $('tabs').onclick = (e) => { if (e.target.dataset.status) { status = e.target.dataset.status; render(); } };
  ['q', 'type', 'genre', 'minRating', 'rated', 'sort'].forEach((id) => $(id).addEventListener(id === 'q' ? 'input' : 'change', render));

  $('clear').onclick = () => {
    $('q').value = '';
    ['type', 'genre', 'rated'].forEach((id) => ($(id).value = ''));
    $('minRating').value = '0';
    $('sort').value = 'recent';
    render();
  };

  fillGenres();
  render();
})();
