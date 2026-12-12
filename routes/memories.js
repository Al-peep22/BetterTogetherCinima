const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');

const { storyFile: FILE, uploadsDir: UPLOADS } = require('../storage');
const KINDS = ['events', 'notes', 'photos'];

const load = () => {
  const base = { events: [], notes: [], photos: [] };
  return fs.existsSync(FILE) ? { ...base, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) } : base;
};
const save = (d) => fs.writeFileSync(FILE, JSON.stringify(d, null, 2));

// Accepts a data URL from the browser (already resized client-side) and stores it on disk.
function saveImage(dataUrl) {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/.exec(dataUrl || '');
  if (!m) return '';
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const name = `${crypto.randomUUID()}.${ext}`;
  fs.mkdirSync(UPLOADS, { recursive: true });
  fs.writeFileSync(path.join(UPLOADS, name), Buffer.from(m[2], 'base64'));
  return `/uploads/${name}`;
}

function removeImage(url) {
  if (url && url.startsWith('/uploads/')) fs.rm(path.join(UPLOADS, path.basename(url)), () => {});
}

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);

router.use(requireAuth);

router.get('/', (req, res) => res.json(load()));

router.post('/:kind', (req, res) => {
  const kind = req.params.kind;
  if (!KINDS.includes(kind)) return res.status(404).json({ error: 'Unknown section.' });
  const b = req.body || {};
  const date = String(b.date || '');
  if (!isDate(date)) return res.status(400).json({ error: 'A valid date is required.' });

  const item = { id: crypto.randomUUID(), date, author: req.user };
  if (kind === 'events') {
    item.title = String(b.title || '').trim();
    item.text = String(b.text || '').trim();
    if (!item.title) return res.status(400).json({ error: 'Title is required.' });
    item.image = saveImage(b.image);
  } else if (kind === 'notes') {
    item.kind = b.kind === 'letter' ? 'letter' : 'note';
    item.title = String(b.title || '').trim();
    item.text = String(b.text || '').trim();
    if (!item.text) return res.status(400).json({ error: 'Write something first.' });
  } else {
    item.caption = String(b.caption || '').trim();
    item.image = saveImage(b.image);
    if (!item.image) return res.status(400).json({ error: 'A valid image is required.' });
  }

  const data = load();
  data[kind].push(item);
  save(data);
  res.status(201).json(item);
});

router.delete('/:kind/:id', (req, res) => {
  const kind = req.params.kind;
  if (!KINDS.includes(kind)) return res.status(404).json({ error: 'Unknown section.' });
  const data = load();
  const item = data[kind].find((x) => x.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Not found.' });
  data[kind] = data[kind].filter((x) => x.id !== req.params.id);
  save(data);
  removeImage(item.image);
  res.json({ ok: true });
});

module.exports = router;
