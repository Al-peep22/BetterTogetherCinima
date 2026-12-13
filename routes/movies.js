const crypto = require('crypto');
const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');

const { getStorage } = require('../storage');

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
function validDate(value) {
  if (typeof value !== 'string') return false;
  if (!value) return true;
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = match[2] ? Number(match[2]) : 1;
  const day = match[3] ? Number(match[3]) : 1;
  if (!year || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

function datesValid(body) {
  return ['watchedDate', 'startedDate', 'finishedDate'].every((key) =>
    body[key] === undefined || validDate(body[key]));
}

function dateTypeError(body, type) {
  if (type === 'show' && body.watchedDate) return 'Shows use start and finish dates, not a watched date.';
  if (type === 'movie' && (body.startedDate || body.finishedDate)) return 'Movies use a watched date, not start or finish dates.';
  return '';
}

class DateTypeError extends Error {}

router.get('/', async (req, res) => res.json(await getStorage().getMovies()));

router.post('/', async (req, res) => {
  const b = req.body || {};
  const title = String(b.title || '').trim();
  if (!title) return res.status(400).json({ error: 'Title is required.' });
  if (!datesValid(b)) return res.status(400).json({ error: 'Dates must be valid and use YYYY, YYYY-MM, or YYYY-MM-DD.' });
  const type = b.type === 'show' ? 'show' : 'movie';
  const typeError = dateTypeError(b, type);
  if (typeError) return res.status(400).json({ error: typeError });
  const watched = b.status === 'watched';
  const item = {
    id: crypto.randomUUID(),
    title,
    type,
    year: String(b.year || '').slice(0, 4),
    genre: String(b.genre || '').trim(),
    poster: String(b.poster || '').trim(),
    overview: String(b.overview || '').trim(),
    status: watched ? 'watched' : 'watchlist',
    watchedDate: b.watchedDate || '',
    startedDate: b.startedDate || '',
    finishedDate: b.finishedDate || '',
    addedBy: req.user,
    ratings: {},
    reviews: {},
  };
  await getStorage().addMovie(item);
  res.status(201).json(item);
});

router.put('/:id', async (req, res) => {
  const b = req.body || {};
  if (!datesValid(b)) return res.status(400).json({ error: 'Dates must be valid and use YYYY, YYYY-MM, or YYYY-MM-DD.' });
  let item;
  try {
    item = await getStorage().updateMovie(req.params.id, (movie) => {
      const type = b.type ? (b.type === 'show' ? 'show' : 'movie') : movie.type;
      const typeError = dateTypeError(b, type);
      if (typeError) throw new DateTypeError(typeError);
      for (const k of ['title', 'year', 'genre', 'poster', 'overview']) {
        if (typeof b[k] === 'string') movie[k] = b[k].trim();
      }
      if (b.type) movie.type = type;
      if (b.status) {
        movie.status = b.status === 'watched' ? 'watched' : 'watchlist';
      }
      for (const key of ['watchedDate', 'startedDate', 'finishedDate']) {
        if (typeof b[key] === 'string') movie[key] = b[key];
      }
    });
  } catch (error) {
    if (error instanceof DateTypeError) return res.status(400).json({ error: error.message });
    throw error;
  }
  if (!item) return res.status(404).json({ error: 'Not found.' });
  res.json(item);
});

// Each person can only set their own rating/review.
router.put('/:id/rating', async (req, res) => {
  const score = Number(req.body.score);
  if (!(score >= 0 && score <= 10)) return res.status(400).json({ error: 'Score must be 0-10.' });
  const review = String(req.body.review || '').trim();
  const item = await getStorage().updateMovie(req.params.id, (movie) => {
    if (score === 0) delete movie.ratings[req.user];
    else movie.ratings[req.user] = score;
    if (review) movie.reviews[req.user] = review;
    else delete movie.reviews[req.user];
  });
  if (!item) return res.status(404).json({ error: 'Not found.' });
  res.json(item);
});

router.delete('/:id', async (req, res) => {
  if (!await getStorage().deleteMovie(req.params.id)) return res.status(404).json({ error: 'Not found.' });
  res.json({ ok: true });
});

module.exports = router;
