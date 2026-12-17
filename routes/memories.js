const crypto = require('crypto');
const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');

const { getStorage } = require('../storage');
const KINDS = ['events', 'notes', 'photos'];

function parseImage(dataUrl) {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/.exec(dataUrl || '');
  if (!m) return null;
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  return { name: `${crypto.randomUUID()}.${ext}`, data: Buffer.from(m[2], 'base64'), contentType: `image/${ext === 'jpg' ? 'jpeg' : ext}` };
}

const isDate = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s) || s.startsWith('0000-')) return false;
  const date = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === s;
};

router.use(requireAuth);

router.get('/', async (req, res) => res.json(await getStorage().getStory()));

router.post('/:kind', async (req, res) => {
  const kind = req.params.kind;
  if (!KINDS.includes(kind)) return res.status(404).json({ error: 'Unknown section.' });
  const b = req.body || {};
  const date = String(b.date || '');
  if (!isDate(date)) return res.status(400).json({ error: 'A valid date is required.' });

  const item = { id: crypto.randomUUID(), date, author: req.user };
  let image;
  if (kind === 'events') {
    item.title = String(b.title || '').trim();
    item.text = String(b.text || '').trim();
    if (!item.title) return res.status(400).json({ error: 'Title is required.' });
    image = parseImage(b.image);
    item.image = image ? `/uploads/${image.name}` : '';
  } else if (kind === 'notes') {
    item.kind = b.kind === 'letter' ? 'letter' : 'note';
    item.title = String(b.title || '').trim();
    item.text = String(b.text || '').trim();
    if (!item.text) return res.status(400).json({ error: 'Write something first.' });
  } else {
    item.caption = String(b.caption || '').trim();
    image = parseImage(b.image);
    if (!image) return res.status(400).json({ error: 'A valid image is required.' });
    item.image = `/uploads/${image.name}`;
  }

  await getStorage().addStory(kind, item, image);
  res.status(201).json(item);
});

router.put('/photos/:id', async (req, res) => {
  const b = req.body || {};
  const changes = {};
  if (b.date !== undefined) {
    if (!isDate(b.date)) return res.status(400).json({ error: 'A valid date is required.' });
    changes.date = b.date;
  }
  if (b.caption !== undefined) {
    if (typeof b.caption !== 'string') return res.status(400).json({ error: 'Caption must be text.' });
    changes.caption = b.caption.trim();
  }
  for (const [key, min, max] of [['positionX', 0, 100], ['positionY', 0, 100], ['zoom', 1, 3]]) {
    if (b[key] !== undefined) {
      if (typeof b[key] !== 'number' || !Number.isFinite(b[key]) || b[key] < min || b[key] > max) {
        return res.status(400).json({ error: `Invalid ${key}.` });
      }
      changes[key] = b[key];
    }
  }
  if (!Object.keys(changes).length) return res.status(400).json({ error: 'Provide a photo change.' });
  const photo = await getStorage().updatePhoto(req.params.id, changes);
  if (!photo) return res.status(404).json({ error: 'Photo not found.' });
  res.json(photo);
});

router.delete('/:kind/:id', async (req, res) => {
  const kind = req.params.kind;
  if (!KINDS.includes(kind)) return res.status(404).json({ error: 'Unknown section.' });
  if (!await getStorage().deleteStory(kind, req.params.id)) return res.status(404).json({ error: 'Not found.' });
  res.json({ ok: true });
});

module.exports = router;
