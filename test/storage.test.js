const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');
const { randomUUID } = require('crypto');
const vm = require('vm');
const { MongoClient } = require('mongodb');

const root = path.join(__dirname, '..');
const execFileAsync = promisify(execFile);
const mongoUri = process.env.TEST_MONGODB_URI;

async function port() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const result = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return result;
}

function environment(dataDir, uri = '', db = '') {
  return {
    ...process.env, DATA_DIR: dataDir, MONGODB_URI: uri, MONGODB_DB: db,
    USER1_NAME: 'First', USER1_PASS: 'first-password',
    USER2_NAME: 'Second', USER2_PASS: 'second-password',
  };
}

async function start(env) {
  const number = await port();
  const child = spawn(process.execPath, ['server.js'], { cwd: root, env: { ...env, PORT: String(number) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (data) => { output += data; });
  child.stderr.on('data', (data) => { output += data; });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Server did not start.')), 20000);
      child.once('exit', () => { clearTimeout(timer); reject(new Error(`Server exited before starting: ${output}`)); });
      child.stdout.on('data', () => {
        if (output.includes('Better Together running')) { clearTimeout(timer); resolve(); }
      });
    });
  } catch (error) {
    child.kill();
    throw error;
  }
  return { child, url: `http://127.0.0.1:${number}` };
}

async function stop(server) {
  if (!server || server.child.exitCode !== null || server.child.signalCode !== null) return;
  await new Promise((resolve) => { server.child.once('exit', resolve); server.child.kill(); });
}

async function request(server, route, { cookie, method = 'GET', body } = {}) {
  const response = await fetch(server.url + route, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const type = response.headers.get('content-type') || '';
  return {
    status: response.status,
    cookie: response.headers.get('set-cookie')?.split(';')[0],
    body: type.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer()),
  };
}

async function login(server, name, password) {
  const result = await request(server, '/api/auth/login', { method: 'POST', body: { name, password } });
  assert.equal(result.status, 200);
  return result.cookie;
}

async function populate(server) {
  const cookie = await login(server, 'First', 'first-password');
  const movie = await request(server, '/api/movies', { cookie, method: 'POST', body: { title: 'Test movie', status: 'watched' } });
  assert.equal(movie.status, 201);
  const rating = await request(server, `/api/movies/${movie.body.id}/rating`, { cookie, method: 'PUT', body: { score: 8.5, review: 'A favorite' } });
  assert.equal(rating.status, 200);
  const photo = await request(server, '/api/story/photos', { cookie, method: 'POST', body: {
    date: '2025-01-02', caption: 'Memory', image: 'data:image/png;base64,aGVsbG8=',
  } });
  assert.equal(photo.status, 201);
  const note = await request(server, '/api/story/notes', { cookie, method: 'POST', body: { date: '2025-01-03', title: 'Hello', text: 'Sweet note' } });
  assert.equal(note.status, 201);
  const event = await request(server, '/api/story/events', { cookie, method: 'POST', body: { date: '2025-01-04', title: 'Day out', image: 'data:image/jpeg;base64,d29ybGQ=' } });
  assert.equal(event.status, 201);
  return { cookie, movie: movie.body, photo: photo.body, note: note.body, event: event.body };
}

test('local file mode retains movies, story entries and private photos across restarts', { timeout: 30000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'better-together-files-'));
  let server;
  t.after(async () => { await stop(server); fs.rmSync(dir, { recursive: true, force: true }); });
  const env = environment(dir);
  server = await start(env);
  const original = await populate(server);
  assert.equal((await request(server, original.photo.image)).status, 401);
  const photoUrl = `/api/story/photos/${original.photo.id}`;
  const edited = await request(server, photoUrl, { cookie: original.cookie, method: 'PUT', body: {
    caption: '  Updated memory  ', date: '2024-02-29', positionX: 0, positionY: 100, zoom: 2.2,
  } });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.caption, 'Updated memory');
  assert.equal(edited.body.image, original.photo.image);
  assert.deepEqual([edited.body.positionX, edited.body.positionY, edited.body.zoom], [0, 100, 2.2]);
  for (const invalid of [{ date: '2023-02-29' }, { positionX: -1 }, { positionY: '50' }, { zoom: 3.1 }, { caption: 42 }, {}]) {
    assert.equal((await request(server, photoUrl, { cookie: original.cookie, method: 'PUT', body: invalid })).status, 400);
  }
  assert.equal((await request(server, `/api/story/photos/${original.note.id}`, { cookie: original.cookie, method: 'PUT', body: { caption: 'No' } })).status, 404);
  assert.equal((await request(server, photoUrl, { method: 'PUT', body: { caption: 'No' } })).status, 401);
  await stop(server);
  server = await start(env);
  const cookie = await login(server, 'First', 'first-password');
  const movies = await request(server, '/api/movies', { cookie });
  assert.equal(movies.body[0].reviews.First, 'A favorite');
  const story = await request(server, '/api/story', { cookie });
  assert.deepEqual(story.body.notes, []);
  assert.equal(story.body.events[0].title, 'Day out');
  assert.equal(story.body.photos[0].caption, 'Updated memory');
  assert.equal(story.body.photos[0].date, '2024-02-29');
  assert.deepEqual([story.body.photos[0].positionX, story.body.photos[0].positionY, story.body.photos[0].zoom], [0, 100, 2.2]);
  assert.deepEqual((await request(server, original.photo.image, { cookie })).body, Buffer.from('hello'));
  assert.equal((await request(server, `/api/story/photos/${original.photo.id}`, { cookie, method: 'DELETE' })).status, 200);
  assert.equal((await request(server, original.photo.image, { cookie })).status, 404);
});

test('timeline moments link photos, support edits and preserve shared photos', { timeout: 30000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'better-together-moments-'));
  let server;
  t.after(async () => { await stop(server); fs.rmSync(dir, { recursive: true, force: true }); });
  const env = environment(dir);
  server = await start(env);
  const original = await populate(server);
  const cookie = original.cookie;
  const photo = await request(server, '/api/story/photos', { cookie, method: 'POST', body: {
    date: '2024-06-07', caption: 'Our moment', image: 'data:image/png;base64,bmV3',
  } });
  const ids = [original.photo.id, photo.body.id];
  const post = (body) => request(server, '/api/story/events', { cookie, method: 'POST', body });
  const valid = { date: '2024-06-07', title: 'Our moment', text: 'A story', photoIds: ids };
  assert.equal((await post({ ...valid, photoIds: ['missing'] })).status, 400);
  assert.equal((await post({ ...valid, photoIds: [ids[0], ids[0]] })).status, 400);
  const created = await post(valid);
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.photoIds, ids);
  const url = `/api/story/events/${created.body.id}`;
  assert.equal((await request(server, url, { method: 'PUT', body: { title: 'No' } })).status, 401);
  for (const body of [{ title: ' ' }, { date: '2025-02-29' }, { text: 4 }, { photoIds: ['missing'] },
    { photoIds: 'wrong' }, { showLegacyImage: 'false' }, {}]) {
    assert.equal((await request(server, url, { cookie, method: 'PUT', body })).status, 400);
  }
  const updated = await request(server, url, { cookie, method: 'PUT', body: {
    title: '  A better title  ', date: '2024-02-29', text: 'Updated story', photoIds: [photo.body.id],
  } });
  assert.equal(updated.body.title, 'A better title');
  assert.deepEqual(updated.body.photoIds, [photo.body.id]);
  const legacyUrl = `/api/story/events/${original.event.id}`;
  const legacy = await request(server, legacyUrl, { cookie, method: 'PUT', body: { showLegacyImage: false, photoIds: ids } });
  assert.equal(legacy.body.image, original.event.image);
  assert.equal(legacy.body.showLegacyImage, false);
  assert.deepEqual((await request(server, original.event.image, { cookie })).body, Buffer.from('world'));
  await stop(server);
  server = await start(env);
  const restoredCookie = await login(server, 'First', 'first-password');
  let story = (await request(server, '/api/story', { cookie: restoredCookie })).body;
  assert.equal(story.events.find((event) => event.id === created.body.id).text, 'Updated story');
  assert.deepEqual(story.events.find((event) => event.id === original.event.id).photoIds, ids);
  assert.equal(story.events.find((event) => event.id === original.event.id).showLegacyImage, false);
  assert.equal((await request(server, `/api/story/photos/${photo.body.id}`, { cookie: restoredCookie, method: 'DELETE' })).status, 200);
  story = (await request(server, '/api/story', { cookie: restoredCookie })).body;
  assert.deepEqual(story.events.find((event) => event.id === created.body.id).photoIds, []);
  assert.deepEqual(story.events.find((event) => event.id === original.event.id).photoIds, [original.photo.id]);
  assert.equal((await request(server, legacyUrl, { cookie: restoredCookie, method: 'PUT', body: { showLegacyImage: true } })).body.showLegacyImage, true);
  assert.equal((await request(server, legacyUrl, { cookie: restoredCookie, method: 'DELETE' })).status, 200);
  assert.deepEqual((await request(server, original.photo.image, { cookie: restoredCookie })).body, Buffer.from('hello'));
});

test('photo groups organize existing and new photos without deleting them from All', { timeout: 30000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'better-together-groups-'));
  let server;
  t.after(async () => { await stop(server); fs.rmSync(dir, { recursive: true, force: true }); });
  const env = environment(dir);
  server = await start(env);
  const first = await login(server, 'First', 'first-password');
  const second = await login(server, 'Second', 'second-password');
  const call = (route, method, body, cookie = first) => request(server, route, { cookie, method, body });
  assert.equal((await request(server, '/api/story/photo-groups', { method: 'POST', body: { name: 'No' } })).status, 401);
  assert.equal((await call('/api/story/photo-groups', 'POST', { name: ' ' })).status, 400);
  assert.equal((await call('/api/story/photo-groups', 'POST', { name: 'a'.repeat(81) })).status, 400);
  const one = (await call('/api/story/photo-groups', 'POST', { name: '  Trips  ' })).body;
  const two = (await call('/api/story/photo-groups', 'POST', { name: 'Favorites' }, second)).body;
  assert.equal(one.name, 'Trips');
  let story = (await request(server, '/api/story', { cookie: second })).body;
  assert.deepEqual(story.photoGroups.map((group) => group.name), ['Trips', 'Favorites']);
  assert.deepEqual(story.photos, []);
  const photoBody = { date: '2025-01-02', caption: 'Beach', image: 'data:image/png;base64,aGVsbG8=' };
  assert.equal((await call('/api/story/photos', 'POST', { ...photoBody, groupIds: ['missing'] })).status, 400);
  const photo = (await call('/api/story/photos', 'POST', { ...photoBody, groupIds: [one.id, two.id] })).body;
  assert.deepEqual(photo.groupIds, [one.id, two.id]);
  const oldPhoto = (await call('/api/story/photos', 'POST', photoBody)).body;
  assert.deepEqual(oldPhoto.groupIds, []);
  const photoUrl = `/api/story/photos/${oldPhoto.id}`;
  assert.equal((await call(photoUrl, 'PUT', { groupIds: [one.id, one.id] })).status, 400);
  assert.equal((await call(photoUrl, 'PUT', { groupIds: 'wrong' })).status, 400);
  assert.deepEqual((await call(photoUrl, 'PUT', { groupIds: [one.id] })).body.groupIds, [one.id]);
  assert.deepEqual((await call(`/api/story/photos/${photo.id}`, 'PUT', { groupIds: [two.id] })).body.groupIds, [two.id]);
  assert.equal((await call(`/api/story/photo-groups/${one.id}`, 'PUT', { name: ' Adventures ' })).body.name, 'Adventures');
  await stop(server);
  server = await start(env);
  const cookie = await login(server, 'First', 'first-password');
  story = (await request(server, '/api/story', { cookie })).body;
  assert.deepEqual(story.photoGroups.map((group) => group.name), ['Adventures', 'Favorites']);
  assert.deepEqual(story.photos.find((entry) => entry.id === oldPhoto.id).groupIds, [one.id]);
  assert.equal((await call(`/api/story/photo-groups/${two.id}`, 'DELETE', undefined, cookie)).status, 200);
  story = (await request(server, '/api/story', { cookie })).body;
  assert.equal(story.photos.length, 2);
  assert.deepEqual(story.photos.find((entry) => entry.id === photo.id).groupIds, []);
  assert.deepEqual((await request(server, photo.image, { cookie })).body, Buffer.from('hello'));
  assert.equal((await call(`/api/story/photo-groups/${two.id}`, 'DELETE', undefined, cookie)).status, 404);
  assert.equal((await call(photoUrl, 'PUT', { groupIds: [two.id] }, cookie)).status, 400);
});

test('notes stay hidden until pulled by the other person and pulls survive deletion and restart', { timeout: 30000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'better-together-jar-'));
  let server;
  t.after(async () => { await stop(server); fs.rmSync(dir, { recursive: true, force: true }); });
  const env = environment(dir);
  fs.writeFileSync(path.join(dir, 'story.json'), JSON.stringify({ notes: [
    { id: 'legacy', author: 'First', date: '2020-01-02', text: 'Old secret', kind: 'letter' },
  ] }));
  server = await start(env);
  const first = await login(server, 'First', 'first-password');
  const second = await login(server, 'Second', 'second-password');
  const create = (cookie, body) => request(server, '/api/story/notes', { cookie, method: 'POST', body });
  assert.equal((await create(first, { date: '2025-01-01', text: 'Missing title' })).status, 400);
  const note = await create(second, { date: '2025-01-01', title: 'Secret title', text: 'Secret contents', kind: 'note' });
  assert.equal(note.status, 201);
  for (const cookie of [first, second]) {
    const story = await request(server, '/api/story', { cookie });
    assert.deepEqual(story.body.notes, []);
    assert.doesNotMatch(JSON.stringify(story.body), /Old secret|Secret title|Secret contents/);
  }
  const jar = (await request(server, '/api/story/jar', { cookie: first })).body;
  assert.equal(jar.overall.label, '2 notes');
  assert.deepEqual(jar.people.map((person) => person.label), ['1 note', '1 note']);
  const draw = (cookie) => request(server, '/api/story/notes/draw', { cookie, method: 'POST' });
  const results = await Promise.all([draw(first), draw(first)]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 404]);
  const pulled = results.find((result) => result.status === 200).body;
  assert.equal(pulled.id, note.body.id);
  assert.equal(pulled.pulledBy, 'First');
  assert.match(pulled.pulledAt, /^\d{4}-\d{2}-\d{2}T/);
  const legacy = await draw(second);
  assert.equal(legacy.body.id, 'legacy');
  let story = (await request(server, '/api/story', { cookie: first })).body;
  assert.equal(story.notes.length, 2);
  assert.equal(story.pulledTotal, 2);
  assert.deepEqual(story.pulledBy.map((person) => person.count), [1, 1]);
  assert.equal((await request(server, `/api/story/notes/${pulled.id}`, { cookie: first, method: 'DELETE' })).status, 200);
  assert.equal((await request(server, `/api/story/notes/${pulled.id}`, { cookie: first, method: 'DELETE' })).status, 404);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'story.json'), 'utf8'), /Secret contents|Secret title/);
  await stop(server);
  server = await start(env);
  const restoredCookie = await login(server, 'First', 'first-password');
  story = (await request(server, '/api/story', { cookie: restoredCookie })).body;
  assert.equal(story.notes.length, 1);
  assert.equal(story.pulledTotal, 2);
  assert.deepEqual(story.pulledBy.map((person) => person.count), [1, 1]);
});

test('jar fullness reveals exact counts only below ten and uses estimated milestones', { timeout: 30000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'better-together-fullness-'));
  let server;
  t.after(async () => { await stop(server); fs.rmSync(dir, { recursive: true, force: true }); });
  server = await start(environment(dir));
  const cookie = await login(server, 'First', 'first-password');
  for (const [count, label] of [[0, 'empty'], [1, '1 note'], [9, '9 notes'], [10, 'a small handful'],
    [25, 'about a quarter full'], [50, 'about halfway full'], [75, 'about three-quarters full'],
    [100, 'full'], [200, 'very full'], [201, 'stuffed and overflowing']]) {
    const notes = Array.from({ length: count }, (_, id) => ({ id: String(id), author: 'Second', text: 'hidden' }));
    fs.writeFileSync(path.join(dir, 'story.json'), JSON.stringify({ notes }));
    const jar = (await request(server, '/api/story/jar', { cookie })).body;
    assert.equal(jar.overall.label, label, `count ${count}`);
    assert.equal(jar.people[0].label, label, `recipient count ${count}`);
    assert.equal(jar.people[1].label, 'empty');
  }
});

test('invalid configured MongoDB does not silently fall back to local files', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'better-together-invalid-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await assert.rejects(execFileAsync(process.execPath, ['server.js'], {
    cwd: root, env: environment(dir, 'invalid-secret-value', 'test'),
  }), (error) => {
    assert.match(error.stderr, /Storage initialization failed/);
    assert.doesNotMatch(error.stderr, /invalid-secret-value/);
    return true;
  });
  assert.equal(fs.existsSync(path.join(dir, 'movies.json')), false);
});

test('optional movie and show dates support partial dates, edits and legacy data', { timeout: 30000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'better-together-dates-'));
  let server;
  t.after(async () => { await stop(server); fs.rmSync(dir, { recursive: true, force: true }); });
  server = await start(environment(dir));
  const cookie = await login(server, 'First', 'first-password');
  const post = (body) => request(server, '/api/movies', { cookie, method: 'POST', body });
  const undated = await post({ title: 'Undated movie', status: 'watched' });
  assert.equal(undated.body.watchedDate, '');
  const movie = await post({ title: 'Dated movie', status: 'watched', watchedDate: '2022-02' });
  assert.equal(movie.body.watchedDate, '2022-02');
  const show = await post({ title: 'Show', type: 'show', status: 'watched', startedDate: '2020', finishedDate: '' });
  assert.equal(show.body.startedDate, '2020');
  assert.equal(show.body.finishedDate, '');
  assert.equal((await post({ title: 'Wrong show date', type: 'show', watchedDate: '2020' })).status, 400);
  assert.equal((await post({ title: 'Wrong movie date', type: 'movie', startedDate: '2020' })).status, 400);
  const url = `/api/movies/${show.body.id}`;
  assert.equal((await request(server, url, { cookie, method: 'PUT', body: { watchedDate: '2020' } })).status, 400);
  assert.equal((await request(server, `/api/movies/${movie.body.id}`, {
    cookie, method: 'PUT', body: { title: 'Must not save', finishedDate: '2020' },
  })).status, 400);
  const updated = await request(server, url, { cookie, method: 'PUT', body: { finishedDate: '2024-02-29' } });
  assert.equal(updated.body.startedDate, '2020');
  assert.equal(updated.body.finishedDate, '2024-02-29');
  const cleared = await request(server, url, { cookie, method: 'PUT', body: { finishedDate: '' } });
  assert.equal(cleared.body.finishedDate, '');
  for (const invalid of ['2023-02-29', '2020-13', '2020-04-31', '0000', '2020-2', 'today']) {
    assert.equal((await post({ title: 'Invalid', status: 'watched', watchedDate: invalid })).status, 400);
    assert.equal((await request(server, url, { cookie, method: 'PUT', body: { startedDate: invalid } })).status, 400);
  }
  const watchlist = await post({ title: 'Later', type: 'show', status: 'watchlist' });
  const marked = await request(server, `/api/movies/${watchlist.body.id}`, { cookie, method: 'PUT', body: { status: 'watched' } });
  assert.equal(marked.body.watchedDate, '');
  assert.equal(marked.body.finishedDate, '');
  const file = path.join(dir, 'movies.json');
  const oldData = JSON.parse(fs.readFileSync(file, 'utf8'));
  oldData.push({ id: 'legacy-show', title: 'Legacy show', type: 'show', status: 'watched', watchedDate: '2021-08-03', ratings: {}, reviews: {} });
  fs.writeFileSync(file, JSON.stringify(oldData));
  const editedLegacy = await request(server, '/api/movies/legacy-show', { cookie, method: 'PUT', body: { startedDate: '2021' } });
  assert.equal(editedLegacy.body.watchedDate, '2021-08-03');
  const assignedLegacy = await request(server, '/api/movies/legacy-show', {
    cookie, method: 'PUT', body: { finishedDate: '2021-08-03', watchedDate: '' },
  });
  assert.equal(assignedLegacy.body.finishedDate, '2021-08-03');
  assert.equal(assignedLegacy.body.watchedDate, '');
  await stop(server);
  server = await start(environment(dir));
  const newCookie = await login(server, 'First', 'first-password');
  const restored = (await request(server, '/api/movies', { cookie: newCookie })).body;
  assert.equal(restored.find((item) => item.id === movie.body.id).watchedDate, '2022-02');
  assert.equal(restored.find((item) => item.id === movie.body.id).title, 'Dated movie');
  assert.equal(restored.find((item) => item.id === show.body.id).startedDate, '2020');
});

test('date formatting preserves year and month precision', () => {
  const source = fs.readFileSync(path.join(root, 'public', 'js', 'main.js'), 'utf8');
  const app = vm.runInNewContext(`${source}\nApp`);
  assert.equal(app.formatDate('2020'), '2020');
  assert.equal(app.formatDate('2020-02'), new Date(2020, 1, 1).toLocaleDateString(undefined, { year: 'numeric', month: 'long' }));
  assert.equal(app.formatDate('2020-02-29'), new Date(2020, 1, 29).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }));
  assert.equal(app.watchSummary({ type: 'show', startedDate: '2020', finishedDate: '' }), 'Started 2020 · Ongoing');
  assert.equal(app.watchSummary({ type: 'show', watchedDate: '2020-06', finishedDate: '' }), 'Ongoing');
});

test('downloaded photo names use a safe caption and month-day-year date', () => {
  const source = fs.readFileSync(path.join(root, 'public', 'js', 'main.js'), 'utf8');
  const app = vm.runInNewContext(`${source}\nApp`);
  assert.equal(app.photoFilename('The Caption', '2025-01-03', 'image/jpeg'), 'The-Caption_01-03-2025.jpg');
  assert.equal(app.photoFilename('  A / lovely: day?  ', '2024-12-31', 'image/png'), 'A-lovely-day_12-31-2024.png');
  assert.equal(app.photoFilename('', '2024-02-29', 'image/webp'), 'photo_02-29-2024.webp');
  assert.equal(app.photoFilename('...', '', 'image/gif'), 'photo_undated.gif');
});

test('photo search combines caption, date and group filters', () => {
  const source = fs.readFileSync(path.join(root, 'public', 'js', 'main.js'), 'utf8');
  const app = vm.runInNewContext(`${source}\nApp`);
  const photos = [
    { id: 'one', caption: 'Beach Day', date: '2024-06-01', groupIds: ['trips'] },
    { id: 'two', caption: 'Beach sunset', date: '2024-06-02', groupIds: ['trips', 'favorites'] },
    { id: 'three', caption: 'Dinner', date: '2024-06-01' },
  ];
  assert.deepEqual(Array.from(app.filterPhotos(photos, { query: ' BEACH ' }), (photo) => photo.id), ['one', 'two']);
  assert.deepEqual(Array.from(app.filterPhotos(photos, { date: '2024-06-01', groupId: 'trips' }), (photo) => photo.id), ['one']);
  assert.deepEqual(Array.from(app.filterPhotos(photos, { query: 'beach', groupId: 'favorites', date: '2024-06-02' }), (photo) => photo.id), ['two']);
  assert.equal(app.filterPhotos(photos, { query: 'missing' }).length, 0);
});

test('timeline groups standalone photos by date without duplicating linked images', () => {
  const source = fs.readFileSync(path.join(root, 'public', 'js', 'main.js'), 'utf8');
  const app = vm.runInNewContext(`${source}\nApp`);
  const photos = [
    { id: 'linked', date: '2024-01-02', image: '/linked' },
    { id: 'legacy', date: '2024-01-02', image: '/legacy' },
    { id: 'hidden-legacy', date: '2024-01-03', image: '/hidden' },
    { id: 'free', date: '2024-01-02', image: '/free' },
  ];
  const events = [
    { id: 'one', date: '2024-01-02', photoIds: ['linked'], image: '/legacy' },
    { id: 'two', date: '2024-01-02', image: '/hidden', showLegacyImage: false },
  ];
  const describe = (include) => Array.from(app.timelineGroups(events, photos, include), ([date, entries]) =>
    [date, Array.from(entries, (entry) => `${entry.kind}:${entry.item.id}`)]);
  assert.deepEqual(describe(false), [['2024-01-02', ['event:one', 'event:two']]]);
  assert.deepEqual(describe(true), [
    ['2024-01-02', ['event:one', 'event:two', 'photo:free']],
    ['2024-01-03', ['photo:hidden-legacy']],
  ]);
});

test('movie cards show each person’s rating without exposing reviews', () => {
  const source = fs.readFileSync(path.join(root, 'public', 'js', 'main.js'), 'utf8');
  const app = vm.runInNewContext(`${source}\nApp`);
  app.user = 'First';
  app.users = ['First', '<Partner>'];
  const ratings = app.cardRatings({ id: 'one', ratings: { First: 8.5, '<Partner>': 6 }, reviews: { First: 'Private thought' } });
  assert.match(ratings, /You/);
  assert.match(ratings, /8\.5\/10/);
  assert.match(ratings, /&lt;Partner&gt;/);
  assert.match(ratings, /6\/10/);
  assert.doesNotMatch(ratings, /Private thought/);
  const unrated = app.cardRatings({ id: 'two', ratings: { First: 7 } });
  assert.match(unrated, /7\/10/);
  assert.match(unrated, /Not rated/);
});

test('missing posters use a text fallback', () => {
  const source = fs.readFileSync(path.join(root, 'public', 'js', 'main.js'), 'utf8');
  const app = vm.runInNewContext(`${source}\nApp`);
  assert.equal(app.posterHtml({ type: 'show', poster: '' }), 'No poster');
  assert.match(app.posterHtml({ type: 'movie', poster: '/missing.png' }), /createTextNode\('No poster'\)/);
});

test('MongoDB imports, persists, edits and deletes all content and photos', { skip: !mongoUri, timeout: 60000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'better-together-mongo-'));
  const dbName = `better_together_test_${randomUUID().replace(/-/g, '')}`;
  const client = new MongoClient(mongoUri, { promoteBuffers: true });
  let server;
  t.after(async () => {
    await stop(server);
    if (client.topology) await client.db(dbName).dropDatabase();
    await client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const localEnv = environment(dir);
  server = await start(localEnv);
  const original = await populate(server);
  const group = (await request(server, '/api/story/photo-groups', { cookie: original.cookie, method: 'POST', body: { name: 'Trips' } })).body;
  assert.equal((await request(server, `/api/story/photos/${original.photo.id}`, {
    cookie: original.cookie, method: 'PUT', body: { groupIds: [group.id] },
  })).status, 200);
  await stop(server);
  const mongoEnv = environment(dir, mongoUri, dbName);
  await execFileAsync(process.execPath, ['migrate-mongo.js'], { cwd: root, env: mongoEnv });
  const again = await execFileAsync(process.execPath, ['migrate-mongo.js'], { cwd: root, env: mongoEnv });
  assert.match(again.stdout, /Imported 0 movies\/shows and 0 story entries/);
  await client.connect();
  const db = client.db(dbName);
  assert.equal(await db.collection('movies').countDocuments(), 1);
  assert.equal(await db.collection('story_entries').countDocuments(), 4);
  assert.deepEqual((await db.collection('story_entries').findOne({ id: original.photo.id })).imageData, Buffer.from('hello'));
  const photoFile = path.join(dir, 'uploads', path.basename(original.photo.image));
  fs.renameSync(photoFile, `${photoFile}.missing`);
  try {
    await assert.rejects(execFileAsync(process.execPath, ['migrate-mongo.js'], { cwd: root, env: mongoEnv }), /referenced image is missing/);
    assert.equal(await db.collection('story_entries').countDocuments(), 4);
  } finally {
    fs.renameSync(`${photoFile}.missing`, photoFile);
  }
  server = await start(mongoEnv);
  const first = await login(server, 'First', 'first-password');
  const second = await login(server, 'Second', 'second-password');
  const imported = (await request(server, '/api/story', { cookie: first })).body;
  assert.equal(imported.photoGroups[0].name, 'Trips');
  assert.deepEqual(imported.photos[0].groupIds, [group.id]);
  assert.equal((await request(server, `/api/story/photo-groups/${group.id}`, {
    cookie: first, method: 'PUT', body: { name: 'Adventures' },
  })).body.name, 'Adventures');
  assert.deepEqual((await request(server, '/api/story', { cookie: second })).body.notes, []);
  const drawn = await request(server, '/api/story/notes/draw', { cookie: second, method: 'POST' });
  assert.equal(drawn.body.id, original.note.id);
  assert.equal(drawn.body.pulledBy, 'Second');
  assert.equal((await request(server, original.photo.image)).status, 401);
  assert.deepEqual((await request(server, original.photo.image, { cookie: first })).body, Buffer.from('hello'));
  assert.deepEqual((await request(server, original.event.image, { cookie: first })).body, Buffer.from('world'));
  const eventEdit = await request(server, `/api/story/events/${original.event.id}`, {
    cookie: first, method: 'PUT', body: { title: 'Updated day', photoIds: [original.photo.id], showLegacyImage: false },
  });
  assert.equal(eventEdit.body.title, 'Updated day');
  assert.deepEqual(eventEdit.body.photoIds, [original.photo.id]);
  assert.deepEqual((await request(server, original.event.image, { cookie: first })).body, Buffer.from('world'));
  const photoEdit = await request(server, `/api/story/photos/${original.photo.id}`, {
    cookie: first, method: 'PUT', body: { date: '2024-02-29', caption: 'Mongo photo', positionX: 15, positionY: 80, zoom: 2 },
  });
  assert.equal(photoEdit.status, 200);
  assert.equal(photoEdit.body.caption, 'Mongo photo');
  assert.equal(photoEdit.body.imageData, undefined);
  assert.deepEqual((await db.collection('story_entries').findOne({ id: original.photo.id })).imageData, Buffer.from('hello'));
  const ratings = await Promise.all([
    request(server, `/api/movies/${original.movie.id}/rating`, { cookie: first, method: 'PUT', body: { score: 7, review: 'First view' } }),
    request(server, `/api/movies/${original.movie.id}/rating`, { cookie: second, method: 'PUT', body: { score: 9, review: 'Second view' } }),
  ]);
  assert.deepEqual(ratings.map((result) => result.status), [200, 200]);
  const movie = (await request(server, '/api/movies', { cookie: first })).body[0];
  assert.deepEqual(movie.ratings, { First: 7, Second: 9 });
  assert.deepEqual(movie.reviews, { First: 'First view', Second: 'Second view' });
  assert.equal((await request(server, `/api/movies/${original.movie.id}`, {
    cookie: first, method: 'PUT', body: { title: 'Edited movie' },
  })).status, 200);
  await execFileAsync(process.execPath, ['migrate-mongo.js'], { cwd: root, env: mongoEnv });
  assert.equal((await request(server, '/api/movies', { cookie: first })).body[0].title, 'Edited movie');
  const secondMovie = await request(server, '/api/movies', { cookie: first, method: 'POST', body: { title: 'New show', type: 'show' } });
  assert.equal(secondMovie.status, 201);
  const added = await request(server, '/api/story/photos', { cookie: first, method: 'POST', body: {
    date: '2025-02-01', image: 'data:image/png;base64,bmV3',
  } });
  assert.equal(added.status, 201);
  await stop(server);
  server = await start(mongoEnv);
  const cookie = await login(server, 'First', 'first-password');
  const restoredPhotos = (await request(server, '/api/story', { cookie })).body.photos;
  assert.equal(restoredPhotos.length, 2);
  const restoredPhoto = restoredPhotos.find((photo) => photo.id === original.photo.id);
  assert.deepEqual([restoredPhoto.caption, restoredPhoto.date, restoredPhoto.positionX, restoredPhoto.positionY, restoredPhoto.zoom], ['Mongo photo', '2024-02-29', 15, 80, 2]);
  assert.deepEqual((await request(server, original.photo.image, { cookie })).body, Buffer.from('hello'));
  assert.equal((await request(server, '/api/movies', { cookie })).body.find((item) => item.id === original.movie.id).reviews.Second, 'Second view');
  assert.deepEqual((await request(server, added.body.image, { cookie })).body, Buffer.from('new'));
  assert.equal((await request(server, `/api/story/photos/${added.body.id}`, { cookie, method: 'DELETE' })).status, 200);
  assert.equal((await request(server, added.body.image, { cookie })).status, 404);
  assert.equal(await db.collection('story_entries').countDocuments({ id: added.body.id }), 0);
  assert.equal((await request(server, `/api/movies/${original.movie.id}`, { cookie, method: 'DELETE' })).status, 200);
  assert.equal(await db.collection('movies').countDocuments({ id: original.movie.id }), 0);
  assert.equal((await request(server, `/api/story/events/${original.event.id}`, { cookie, method: 'DELETE' })).status, 200);
  assert.equal((await request(server, original.event.image, { cookie })).status, 404);
  assert.equal((await request(server, `/api/story/notes/${original.note.id}`, { cookie, method: 'DELETE' })).status, 200);
  const deletedNote = await db.collection('story_entries').findOne({ id: original.note.id });
  assert.equal(deletedNote.deleted, true);
  assert.equal(deletedNote.text, undefined);
  assert.equal((await request(server, '/api/story', { cookie })).body.pulledTotal, 1);
  assert.equal(await db.collection('story_entries').countDocuments({ id: original.event.id }), 0);
  assert.equal((await request(server, '/api/movies', { cookie })).body[0].title, 'New show');
});
