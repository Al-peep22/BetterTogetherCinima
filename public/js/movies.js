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
      watched: (a, b) => App.watchDate(b).localeCompare(App.watchDate(a)),
      rating: (a, b) => (avg(b) ?? -1) - (avg(a) ?? -1),
      lowest: (a, b) => (avg(a) ?? 99) - (avg(b) ?? 99),
      title: (a, b) => a.title.localeCompare(b.title),
      year: (a, b) => Number(b.year || 0) - Number(a.year || 0),
    };
    return list.sort(sorts[$('sort').value]);
  }

  function card(m) {
    return `<article class="card"><button type="button" class="movie-open" data-id="${App.esc(m.id)}" aria-label="View details for ${App.esc(m.title)}" aria-describedby="${App.esc(App.cardRatingsId(m))}">
      <span class="poster">${App.posterHtml(m)}</span>
      <span class="card-body"><strong>${App.esc(m.title)}</strong>
        ${App.cardRatings(m)}</span>
    </button></article>`;
  }

  function render() {
    const list = filtered();
    $('count').textContent = `${list.length} ${list.length === 1 ? 'title' : 'titles'}`;
    $('grid').innerHTML = list.length ? list.map(card).join('') : '<div class="empty" style="grid-column:1/-1">Nothing matches. Try clearing a filter, or <a href="/add.html" style="color:var(--rose2)">add something new</a>.</div>';
    document.querySelectorAll('#tabs .tab').forEach((t) => t.classList.toggle('active', t.dataset.status === status));
  }

  let selectedId = null;
  const modal = $('rateModal');
  const box = $('rateBox');
  const itemUrl = (m) => `/api/movies/${encodeURIComponent(m.id)}`;
  let busy = false;

  function setBusy(value) {
    busy = value;
    box.querySelectorAll('button, input, select, textarea').forEach((el) => { el.disabled = value; });
  }

  function showDialog(html) {
    box.innerHTML = html;
    modal.classList.add('show');
    box.scrollTop = 0;
    box.focus();
  }

  function closeDialog() {
    if (busy) return;
    modal.classList.remove('show');
    const trigger = [...$('grid').querySelectorAll('.movie-open')].find((button) => button.dataset.id === selectedId);
    if (trigger) trigger.focus();
    else document.querySelector('#tabs .active').focus();
    selectedId = null;
  }

  function updateMovie(updated) {
    movies = movies.map((m) => m.id === updated.id ? updated : m);
    fillGenres();
    render();
  }

  function stars(score) {
    const width = Math.max(0, Math.min(100, Number(score) * 10));
    return `<span class="stars-display" role="img" aria-label="${score} out of 10 stars" style="--star-fill:${width}%">★★★★★★★★★★</span>`;
  }

  function ratingPicker(score) {
    return Array.from({ length: 10 }, (_, index) => {
      const fill = Math.max(0, Math.min(100, (score - index) * 100));
      const half = index + 0.5;
      const full = index + 1;
      return `<span class="rating-star" style="--star-fill:${fill}%">
        <span class="star-shape" aria-hidden="true">★</span>
        <label class="star-choice half"><input type="radio" name="star-score" value="${half}" aria-label="${half} out of 10 stars" ${score === half ? 'checked' : ''}></label>
        <label class="star-choice full"><input type="radio" name="star-score" value="${full}" aria-label="${full} out of 10 stars" ${score === full ? 'checked' : ''}></label></span>`;
    }).join('');
  }

  function openDetails(m) {
    selectedId = m.id;
    const people = [...new Set([...App.users, ...Object.keys(m.ratings || {}), ...Object.keys(m.reviews || {})])];
    const opinions = people.map((name) => {
      const score = m.ratings[name];
      const review = m.reviews[name];
      return `<div class="opinion"><b>${App.esc(name === App.user ? 'You' : name)}</b>
        <div>${score ? `${stars(score)} <span class="meta">${score}/10</span>` : '<span class="meta">Not rated yet</span>'}</div>
        ${review ? `<p>${App.esc(review)}</p>` : ''}</div>`;
    }).join('');
    let score = Number(m.ratings[App.user]) || 0;
    showDialog(`<div class="movie-detail-heading"><h2 id="movie-dialog-title">${App.esc(m.title)}</h2>
      <button type="button" class="movie-close" id="detail-close" aria-label="Close details">✕</button></div>
      <div class="movie-detail"><div class="poster detail-poster">${App.posterHtml(m)}</div>
        <div><p class="movie-detail-meta">${m.type === 'show' ? 'Show' : 'Movie'}${m.year ? ` · ${App.esc(m.year)}` : ''}</p>
        <p><b>Status:</b> ${m.status === 'watched' ? 'Watched' : 'On watchlist'}</p>
        ${m.status === 'watched' && m.type === 'movie' && m.watchedDate ? `<p><b>Watched:</b> ${App.formatDate(m.watchedDate)}</p>` : ''}
        ${m.status === 'watched' && m.type === 'show' && m.startedDate ? `<p><b>Started:</b> ${App.formatDate(m.startedDate)}</p>` : ''}
        ${m.status === 'watched' && m.type === 'show' ? `<p><b>Finished:</b> ${m.finishedDate ? App.formatDate(m.finishedDate) : 'Ongoing'}</p>` : ''}
        ${m.genre ? `<p><b>Genre:</b> ${App.esc(m.genre)}</p>` : ''}
        ${m.addedBy ? `<p><b>Added by:</b> ${App.esc(m.addedBy)}</p>` : ''}</div></div>
      <section class="movie-section"><h3>About</h3><p class="movie-plot">${m.overview ? App.esc(m.overview) : 'No description added yet.'}</p></section>
      <section class="movie-section"><h3>Our thoughts</h3>${opinions || '<p class="meta">No ratings or reviews yet.</p>'}</section>
      ${m.status === 'watched' ? `<form id="rating-form" class="movie-section">
        <fieldset class="rating-field"><legend>Your rating</legend>
          <div class="star-picker" id="star-picker">${ratingPicker(score)}</div>
          <div class="rating-help"><span id="scoreVal" aria-live="polite">${score ? `${score} / 10 stars` : 'Not rated'}</span>
            <button type="button" class="clear-rating" id="clear-rating">Clear rating</button></div>
          <p class="meta">Choose a half or whole star. Your rating is out of 10.</p>
        </fieldset>
        <div class="field"><label for="review">Your thoughts (optional)</label><textarea id="review">${App.esc(m.reviews[App.user] || '')}</textarea></div>
        <button type="submit" class="btn small">Save rating &amp; thoughts</button></form>`
    : '<p class="meta movie-section">Mark this as watched to add your rating and thoughts.</p>'}
      <div class="actions movie-actions">
        ${m.status === 'watchlist' ? '<button type="button" class="btn small" id="mark-watched">We watched it</button>' : ''}
        <button type="button" class="btn ghost small" id="edit-movie">Edit</button>
        <button type="button" class="btn danger small" id="delete-movie">Delete</button>
        <button type="button" class="btn ghost small" id="detail-done">Close</button></div>`);

    $('detail-close').onclick = closeDialog;
    $('detail-done').onclick = closeDialog;
    $('edit-movie').onclick = () => openEdit(m);
    $('delete-movie').onclick = () => confirmDelete(m);
    if ($('mark-watched')) $('mark-watched').onclick = async () => {
      setBusy(true);
      try {
        const updated = await App.api(itemUrl(m), 'PUT', { status: 'watched' });
        setBusy(false);
        updateMovie(updated);
        openDetails(updated);
        App.toast('Moved to watched');
      } catch (err) { setBusy(false); App.toast(err.message); }
    };
    if ($('rating-form')) {
      const refreshStars = () => {
        $('star-picker').querySelectorAll('.rating-star').forEach((star, index) => {
          star.style.setProperty('--star-fill', `${Math.max(0, Math.min(100, (score - index) * 100))}%`);
        });
        $('scoreVal').textContent = score ? `${score} / 10 stars` : 'Not rated';
      };
      $('star-picker').onchange = (e) => { score = Number(e.target.value); refreshStars(); };
      $('clear-rating').onclick = () => {
        score = 0;
        const checked = $('star-picker').querySelector('input:checked');
        if (checked) checked.checked = false;
        refreshStars();
      };
      $('rating-form').onsubmit = async (e) => {
        e.preventDefault();
        const review = $('review').value;
        setBusy(true);
        try {
          const updated = await App.api(`${itemUrl(m)}/rating`, 'PUT', { score, review });
          setBusy(false);
          updateMovie(updated);
          openDetails(updated);
          App.toast('Rating and thoughts saved ♥');
        } catch (err) { setBusy(false); App.toast(err.message); }
      };
    }
  }

  function openEdit(m) {
    showDialog(`<h2 id="movie-dialog-title">Edit ${App.esc(m.title)}</h2><form id="edit-form">
      <div class="field"><label for="edit-title">Title *</label><input id="edit-title" value="${App.esc(m.title)}" required></div>
      <div class="row"><div class="field"><label for="edit-type">Type</label><select id="edit-type">
        <option value="movie" ${m.type === 'movie' ? 'selected' : ''}>Movie</option><option value="show" ${m.type === 'show' ? 'selected' : ''}>Show</option></select></div>
        <div class="field"><label for="edit-status">Status</label><select id="edit-status">
        <option value="watched" ${m.status === 'watched' ? 'selected' : ''}>Watched</option><option value="watchlist" ${m.status === 'watchlist' ? 'selected' : ''}>Want to watch</option></select></div></div>
      <div class="row"><div class="field"><label for="edit-year">Year</label><input id="edit-year" inputmode="numeric" maxlength="4" value="${App.esc(m.year)}"></div>
        <div class="field"><label for="edit-genre">Genre(s)</label><input id="edit-genre" value="${App.esc(m.genre)}"></div></div>
      <div id="edit-dates">
        <p class="meta">Dates are optional. Use YYYY, YYYY-MM, or YYYY-MM-DD.</p>
        <div class="row">
          <div id="edit-date-field">${App.partialDateField('edit-date', 'Date watched (optional)', m.watchedDate || '')}</div>
          <div id="edit-start-field">${App.partialDateField('edit-start', 'Started (optional)', m.startedDate || '')}</div>
          <div id="edit-finish-field">${App.partialDateField('edit-finish', 'Finished (optional)', m.finishedDate || '')}</div>
        </div><p class="meta" id="edit-ongoing-help">Leave the finish date blank if the show is ongoing.</p>
        ${m.watchedDate ? `<div id="legacy-show-date" class="field">
          <p class="meta">Previously saved date: ${App.formatDate(m.watchedDate)}. It has not been assigned to a show date.</p>
          <div class="actions"><button type="button" class="btn ghost small" id="legacy-to-start">Use as start</button>
            <button type="button" class="btn ghost small" id="legacy-to-finish">Use as finish</button></div></div>` : ''}
      </div>
      <div class="field"><label for="edit-poster">Poster image URL</label><input id="edit-poster" type="url" value="${App.esc(m.poster)}"></div>
      <div class="field"><label for="edit-overview">Notes / plot</label><textarea id="edit-overview">${App.esc(m.overview)}</textarea></div>
      <p class="meta">Press Enter to save; use Shift+Enter for a new line in the plot.</p>
      <div class="actions"><button type="button" class="btn ghost" id="edit-cancel">Cancel</button><button type="submit" class="btn">Save changes</button></div></form>`);
    let legacyDateUsed = false;
    const updateDate = () => {
      const watched = $('edit-status').value === 'watched';
      const show = $('edit-type').value === 'show';
      $('edit-dates').hidden = !watched;
      $('edit-date-field').hidden = show;
      $('edit-start-field').hidden = !show;
      $('edit-finish-field').hidden = !show;
      $('edit-ongoing-help').hidden = !show;
      if ($('legacy-show-date')) $('legacy-show-date').hidden = !show;
      $('edit-date').disabled = !watched || show;
      $('edit-start').disabled = !watched || !show;
      $('edit-finish').disabled = !watched || !show;
    };
    updateDate();
    $('edit-status').onchange = updateDate;
    $('edit-type').onchange = updateDate;
    if ($('legacy-to-start')) {
      $('legacy-to-start').onclick = () => { $('edit-start').value = m.watchedDate; legacyDateUsed = true; };
      $('legacy-to-finish').onclick = () => { $('edit-finish').value = m.watchedDate; legacyDateUsed = true; };
    }
    $('edit-cancel').onclick = () => openDetails(m);
    $('edit-form').onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.tagName !== 'BUTTON') {
        e.preventDefault();
        e.currentTarget.requestSubmit();
      }
    };
    $('edit-form').onsubmit = async (e) => {
      e.preventDefault();
      const title = $('edit-title').value.trim();
      if (!title) { App.toast('Title is required.'); $('edit-title').focus(); return; }
      const body = {
        title, type: $('edit-type').value, status: $('edit-status').value, year: $('edit-year').value,
        genre: $('edit-genre').value, poster: $('edit-poster').value, overview: $('edit-overview').value,
      };
      if (body.status === 'watched') {
        if (body.type === 'movie') body.watchedDate = $('edit-date').value;
        if (body.type === 'show') {
          body.startedDate = $('edit-start').value;
          body.finishedDate = $('edit-finish').value;
          if (legacyDateUsed && [body.startedDate, body.finishedDate].includes(m.watchedDate)) body.watchedDate = '';
        }
      }
      setBusy(true);
      try {
        const updated = await App.api(itemUrl(m), 'PUT', body);
        setBusy(false);
        updateMovie(updated);
        openDetails(updated);
        App.toast('Changes saved ♥');
      } catch (err) { setBusy(false); updateDate(); App.toast(err.message); }
    };
    $('edit-title').focus();
  }

  function confirmDelete(m) {
    const type = m.type === 'show' ? 'show' : 'movie';
    showDialog(`<h2 id="movie-dialog-title">Delete ${type}?</h2>
      <p>Are you sure you want to delete <b>${App.esc(m.title)}</b> and all its ratings, reviews, and details from the site? This cannot be undone.</p>
      <div class="actions"><button type="button" class="btn ghost" id="delete-cancel">Cancel</button>
      <button type="button" class="btn danger" id="delete-confirm">Delete ${type}</button></div>`);
    $('delete-cancel').onclick = () => openDetails(m);
    $('delete-cancel').focus();
    $('delete-confirm').onclick = async () => {
      setBusy(true);
      try {
        await App.api(itemUrl(m), 'DELETE');
        setBusy(false);
        movies = movies.filter((item) => item.id !== m.id);
        fillGenres();
        render();
        closeDialog();
        App.toast('Deleted');
      } catch (err) { setBusy(false); App.toast(err.message); }
    };
  }

  modal.onclick = (e) => { if (e.target === modal) closeDialog(); };
  document.addEventListener('keydown', (e) => {
    if (!modal.classList.contains('show')) return;
    if (e.key === 'Escape') { closeDialog(); return; }
    if (e.key !== 'Tab') return;
    const focusable = [...box.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')]
      .filter((element) => element.getClientRects().length);
    if (!focusable.length) { e.preventDefault(); return; }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === box)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  $('grid').onclick = (e) => {
    const trigger = e.target.closest('.movie-open');
    if (!trigger) return;
    const m = movies.find((item) => item.id === trigger.dataset.id);
    if (m) openDetails(m);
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
  if (params.has('id')) {
    const selected = movies.find((m) => m.id === params.get('id'));
    if (selected) {
      if (status !== 'all' && status !== selected.status) {
        status = selected.status;
        render();
      }
      openDetails(selected);
    } else {
      App.toast('Title not found.');
    }
  }
})();
