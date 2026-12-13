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

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);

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

router.delete('/:kind/:id', async (req, res) => {
  const kind = req.params.kind;
  if (!KINDS.includes(kind)) return res.status(404).json({ error: 'Unknown section.' });
  if (!await getStorage().deleteStory(kind, req.params.id)) return res.status(404).json({ error: 'Not found.' });
  res.json({ ok: true });
});

module.exports = router;
