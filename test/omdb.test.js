const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const express = require('express');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'better-together-omdb-'));
process.env.DATA_DIR = dataDir;
process.env.OMDB_API_KEY = 'test-key';
process.env.USER1_NAME = 'TestUser';
process.env.USER1_PASS = 'test-password';
const auth = require('../middleware/auth');
const app = express();
app.use('/api/movies', require('../routes/movies'));
const server = app.listen(0, '127.0.0.1');
const originalFetch = global.fetch;
let cookie;
auth.login({ setHeader: (name, value) => { cookie = value.split(';')[0]; } }, 'TestUser', 'test-password');

after(async () => {
  global.fetch = originalFetch;
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function request(pathname) {
  if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path: pathname, headers: { cookie } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
    }).on('error', reject);
  });
}

test('search sends the title and year and maps movies and series', async () => {
  let url;
  global.fetch = async (input) => {
    url = new URL(input);
    return { ok: true, json: async () => ({ Response: 'True', Search: [
      { imdbID: 'tt1234567', Title: 'Example Movie', Type: 'movie', Year: '2022', Poster: 'https://example.com/poster.jpg' },
      { imdbID: 'tt12345678', Title: 'Example Show', Type: 'series', Year: '2022–2024', Poster: 'N/A' },
      { imdbID: 'tt7654321', Title: 'An episode', Type: 'episode', Year: '2022', Poster: 'N/A' },
    ] }) };
  };
  const result = await request('/api/movies/omdb/search?q=example&year=2022');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.map(({ id, type, year, poster }) => ({ id, type, year, poster })), [
    { id: 'tt1234567', type: 'movie', year: '2022', poster: 'https://example.com/poster.jpg' },
    { id: 'tt12345678', type: 'show', year: '2022', poster: '' },
  ]);
  assert.equal(url.origin, 'https://www.omdbapi.com');
  assert.equal(url.searchParams.get('s'), 'example');
  assert.equal(url.searchParams.get('y'), '2022');
  assert.equal(url.searchParams.get('apikey'), 'test-key');
});

test('details map series fields and unavailable values; invalid IDs are rejected', async () => {
  let called = false;
  global.fetch = async (input) => {
    called = true;
    const url = new URL(input);
    assert.equal(url.searchParams.get('i'), 'tt12345678');
    assert.equal(url.searchParams.get('plot'), 'full');
    return { ok: true, json: async () => ({
      Response: 'True', imdbID: 'tt12345678', Title: 'Example Show', Type: 'series',
      Year: '2020–2023', Poster: 'N/A', Plot: 'N/A', Genre: 'Drama, Comedy',
    }) };
  };
  const invalid = await request('/api/movies/omdb/details/not-an-id');
  assert.equal(invalid.status, 400);
  assert.equal(called, false);
  const result = await request('/api/movies/omdb/details/tt12345678');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    id: 'tt12345678', title: 'Example Show', type: 'show', year: '2020',
    poster: '', overview: '', genre: 'Drama, Comedy',
  });
});

test('no matches are empty, but invalid years and OMDb errors are surfaced', async () => {
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return { ok: true, json: async () => ({ Response: 'False', Error: 'Movie not found!' }) };
  };
  const invalid = await request('/api/movies/omdb/search?q=example&year=20');
  assert.equal(invalid.status, 400);
  assert.equal(calls, 0);
  const empty = await request('/api/movies/omdb/search?q=example');
  assert.deepEqual(empty.body, []);
  global.fetch = async () => ({ ok: true, json: async () => ({ Response: 'False', Error: 'Invalid API key!' }) });
  const error = await request('/api/movies/omdb/search?q=example');
  assert.equal(error.status, 502);
  assert.match(error.body.error, /rejected the API key/i);
});

test('lookup without a configured key reports that it is unavailable', async () => {
  const key = process.env.OMDB_API_KEY;
  delete process.env.OMDB_API_KEY;
  try {
    const status = await request('/api/movies/omdb/status');
    assert.deepEqual(status.body, { enabled: false });
    const result = await request('/api/movies/omdb/search?q=example');
    assert.equal(result.status, 400);
    assert.match(result.body.error, /OMDB_API_KEY/);
  } finally {
    process.env.OMDB_API_KEY = key;
  }
});
