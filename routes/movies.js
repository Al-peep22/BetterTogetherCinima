const fs = require('fs');
const crypto = require('crypto');
const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');

const { moviesFile: FILE } = require('../storage');
const load = () => (fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : []);
const save = (list) => fs.writeFileSync(FILE, JSON.stringify(list, null, 2));

router.use(requireAuth);

// --- TMDB lookup (optional, needs TMDB_API_KEY) ---
router.get('/tmdb/status', (req, res) => res.json({ enabled: !!process.env.TMDB_API_KEY }));

router.get('/tmdb/search', async (req, res) => {
  const key = process.env.TMDB_API_KEY;
  if (!key) return res.status(400).json({ error: 'TMDB_API_KEY is not set.' });
  const q = String(req.query.q || '').trim();
  if (!q) return res.json([]);
  try {
    const r = await fetch(`https://api.themoviedb.org/3/search/multi?api_key=${encodeURIComponent(key)}&query=${encodeURIComponent(q)}`);
    const data = await r.json();
    const results = (data.results || [])
      .filter((x) => x.media_type === 'movie' || x.media_type === 'tv')
      .slice(0, 12)
      .map((x) => ({
        title: x.title || x.name,
        type: x.media_type === 'tv' ? 'show' : 'movie',
        year: (x.release_date || x.first_air_date || '').slice(0, 4),
        poster: x.poster_path ? `https://image.tmdb.org/t/p/w342${x.poster_path}` : '',
        overview: x.overview || '',
      }));
    res.json(results);
  } catch {
    res.status(502).json({ error: 'Could not reach TMDB.' });
  }
});

// --- Our list ---
router.get('/', (req, res) => res.json(load()));

router.post('/', (req, res) => {
  const b = req.body || {};
  const title = String(b.title || '').trim();
  if (!title) return res.status(400).json({ error: 'Title is required.' });
  const watched = b.status === 'watched';
  const item = {
    id: crypto.randomUUID(),
    title,
    type: b.type === 'show' ? 'show' : 'movie',
    year: String(b.year || '').slice(0, 4),
    genre: String(b.genre || '').trim(),
    poster: String(b.poster || '').trim(),
    overview: String(b.overview || '').trim(),
    status: watched ? 'watched' : 'watchlist',
    watchedDate: watched ? String(b.watchedDate || new Date().toISOString().slice(0, 10)) : '',
    addedBy: req.user,
    ratings: {},
    reviews: {},
  };
  const list = load();
  list.unshift(item);
  save(list);
  res.status(201).json(item);
});

router.put('/:id', (req, res) => {
  const list = load();
  const item = list.find((m) => m.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Not found.' });
  const b = req.body || {};
  for (const k of ['title', 'year', 'genre', 'poster', 'overview']) {
    if (typeof b[k] === 'string') item[k] = b[k].trim();
  }
  if (b.type) item.type = b.type === 'show' ? 'show' : 'movie';
  if (b.status) {
    item.status = b.status === 'watched' ? 'watched' : 'watchlist';
    if (item.status === 'watched' && !item.watchedDate) item.watchedDate = new Date().toISOString().slice(0, 10);
  }
  if (typeof b.watchedDate === 'string') item.watchedDate = b.watchedDate;
  save(list);
  res.json(item);
});

// Each person can only set their own rating/review.
router.put('/:id/rating', (req, res) => {
  const list = load();
  const item = list.find((m) => m.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Not found.' });
  const score = Number(req.body.score);
  if (!(score >= 0 && score <= 10)) return res.status(400).json({ error: 'Score must be 0-10.' });
  if (score === 0) delete item.ratings[req.user];
  else item.ratings[req.user] = score;
  const review = String(req.body.review || '').trim();
  if (review) item.reviews[req.user] = review;
  else delete item.reviews[req.user];
  save(list);
  res.json(item);
});

router.delete('/:id', (req, res) => {
  const list = load();
  const next = list.filter((m) => m.id !== req.params.id);
  if (next.length === list.length) return res.status(404).json({ error: 'Not found.' });
  save(next);
  res.json({ ok: true });
});

module.exports = router;
