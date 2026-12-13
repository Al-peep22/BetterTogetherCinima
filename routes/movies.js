const fs = require('fs');
const crypto = require('crypto');
const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');

const { moviesFile: FILE } = require('../storage');
const load = () => (fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : []);
const save = (list) => fs.writeFileSync(FILE, JSON.stringify(list, null, 2));

router.use(requireAuth);

// --- OMDb lookup (optional, needs OMDB_API_KEY) ---
function omdbKey() {
  const configured = (process.env.OMDB_API_KEY || '').trim();
  if (!/^https?:\/\//i.test(configured)) return configured;
  try {
    const url = new URL(configured);
    const key = url.searchParams.get('apikey');
    if (['www.omdbapi.com', 'omdbapi.com'].includes(url.hostname.toLowerCase()) && key && key.trim()) return key.trim();
  } catch {
    // Report a configuration error without exposing the supplied value.
  }
  const error = new Error('OMDB_API_KEY must be an API key or an OMDb URL containing an apikey parameter.');
  error.status = 400;
  throw error;
}

router.get('/omdb/status', (req, res) => {
  try {
    res.json({ enabled: !!omdbKey() });
  } catch (err) {
    res.json({ enabled: false, error: err.message });
  }
});

async function omdbRequest(params) {
  const url = new URL('https://www.omdbapi.com/');
  url.searchParams.set('apikey', omdbKey());
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url);
  if (!response.ok) {
    const error = new Error(response.status === 401
      ? 'OMDb rejected the API key. Check OMDB_API_KEY.'
      : `OMDb returned an error (${response.status}).`);
    error.status = 502;
    throw error;
  }
  const data = await response.json();
  if (data.Response === 'False' && data.Error !== 'Movie not found!') {
    let message = 'OMDb could not complete the request. Please try again.';
    if (/invalid api key|no api key|not activated/i.test(data.Error || '')) message = 'OMDb rejected the API key. Check OMDB_API_KEY.';
    else if (/request limit/i.test(data.Error || '')) message = 'The OMDb request limit was reached. Please try again later.';
    else if (/too many results/i.test(data.Error || '')) message = 'Too many results. Try a more specific title or year.';
    const error = new Error(message);
    error.status = 502;
    throw error;
  }
  if (data.Response !== 'True' && data.Response !== 'False') throw new Error('Invalid OMDb response.');
  return data;
}

function omdbItem(item) {
  const value = (text) => typeof text === 'string' && text !== 'N/A' ? text : '';
  return {
    id: item.imdbID,
    title: value(item.Title),
    type: item.Type === 'series' ? 'show' : 'movie',
    year: (value(item.Year).match(/^\d{4}/) || [''])[0],
    poster: value(item.Poster),
    overview: value(item.Plot),
    genre: value(item.Genre),
  };
}

router.get('/omdb/search', async (req, res) => {
  if (!process.env.OMDB_API_KEY || !process.env.OMDB_API_KEY.trim()) return res.status(400).json({ error: 'OMDB_API_KEY is not set.' });
  const q = String(req.query.q || '').trim();
  const year = String(req.query.year || '').trim();
  if (year && !/^\d{4}$/.test(year)) return res.status(400).json({ error: 'Year must be four digits.' });
  if (!q) return res.json([]);
  try {
    const data = await omdbRequest({ s: q, ...(year ? { y: year } : {}) });
    if (data.Response === 'False') return res.json([]);
    if (!Array.isArray(data.Search)) throw new Error('Invalid OMDb search response.');
    const results = data.Search
      .filter((item) => ['movie', 'series'].includes(item.Type) && /^tt\d{7,}$/.test(item.imdbID || ''))
      .map(omdbItem)
      .filter((item) => item.title);
    res.json(results);
  } catch (err) {
    console.error('OMDb search failed:', err.status ? err.message : 'Network or invalid response.');
    res.status(err.status || 502).json({ error: err.status ? err.message : 'Could not get results from OMDb. Please try again.' });
  }
});

router.get('/omdb/details/:id', async (req, res) => {
  if (!process.env.OMDB_API_KEY || !process.env.OMDB_API_KEY.trim()) return res.status(400).json({ error: 'OMDB_API_KEY is not set.' });
  const { id } = req.params;
  if (!/^tt\d{7,}$/.test(id)) return res.status(400).json({ error: 'Invalid IMDb ID.' });
  try {
    const item = await omdbRequest({ i: id, plot: 'full' });
    if (item.Response === 'False') return res.status(404).json({ error: 'Title not found in OMDb.' });
    if (!['movie', 'series'].includes(item.Type) || !item.Title || item.Title === 'N/A') throw new Error('Invalid OMDb details response.');
    const result = omdbItem(item);
    res.json(result);
  } catch (err) {
    console.error('OMDb details failed:', err.status ? err.message : 'Network or invalid response.');
    res.status(err.status || 502).json({ error: err.status ? err.message : 'Could not get details from OMDb. Please try again.' });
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
