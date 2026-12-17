const crypto = require('crypto');
const router = require('express').Router();
const { requireAuth, users } = require('../middleware/auth');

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

function fullness(count) {
  if (count === 0) return { label: 'empty', level: 0 };
  if (count < 10) return { label: `${count} ${count === 1 ? 'note' : 'notes'}`, level: 1 };
  if (count < 19) return { label: 'a small handful', level: 1 };
  if (count < 38) return { label: 'about a quarter full', level: 2 };
  if (count < 63) return { label: 'about halfway full', level: 3 };
  if (count < 88) return { label: 'about three-quarters full', level: 4 };
  if (count <= 125) return { label: 'full', level: 5 };
  if (count <= 200) return { label: 'very full', level: 5 };
  return { label: 'stuffed and overflowing', level: 6 };
}

router.get('/', async (req, res) => {
  const data = await getStorage().getStory();
  const groups = new Set(data.photoGroups.map((group) => group.id));
  const photos = new Set(data.photos.map((photo) => photo.id));
  data.photos = data.photos.map((photo) => ({
    ...photo, groupIds: (photo.groupIds || []).filter((id) => groups.has(id)),
  }));
  data.events = data.events.map((event) => ({
    ...event, photoIds: (event.photoIds || []).filter((id) => photos.has(id)),
  }));
  const pulled = data.notes.filter((note) => note.pulledAt);
  res.json({
    ...data,
    notes: pulled.filter((note) => !note.deleted),
    pulledTotal: pulled.length,
    pulledBy: users().map(({ name }) => ({ name, count: pulled.filter((note) => note.pulledBy === name).length })),
  });
});

router.get('/jar', async (req, res) => {
  const { notes } = await getStorage().getStory();
  const remaining = notes.filter((note) => !note.pulledAt);
  res.json({
    overall: fullness(remaining.length),
    people: users().map(({ name }) => ({
      name, ...fullness(remaining.filter((note) => note.author !== name).length),
    })),
  });
});

router.post('/notes/draw', async (req, res) => {
  const note = await getStorage().drawNote(req.user);
  if (!note) return res.status(404).json({ error: 'There are no notes for you in the jar yet.' });
  res.json(note);
});

function groupName(name) {
  return typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 80 ? name.trim() : null;
}

async function validGroupIds(groupIds) {
  if (!Array.isArray(groupIds) || groupIds.some((id) => typeof id !== 'string')) return false;
  const { photoGroups } = await getStorage().getStory();
  const ids = new Set(photoGroups.map((group) => group.id));
  return new Set(groupIds).size === groupIds.length && groupIds.every((id) => ids.has(id));
}

async function validPhotoIds(photoIds) {
  if (!Array.isArray(photoIds) || photoIds.some((id) => typeof id !== 'string')) return false;
  const { photos } = await getStorage().getStory();
  const ids = new Set(photos.map((photo) => photo.id));
  return new Set(photoIds).size === photoIds.length && photoIds.every((id) => ids.has(id));
}

router.post('/photo-groups', async (req, res) => {
  const name = groupName(req.body && req.body.name);
  if (!name) return res.status(400).json({ error: 'Enter a group name of 1 to 80 characters.' });
  const group = { id: crypto.randomUUID(), name };
  await getStorage().addStory('photoGroups', group);
  res.status(201).json(group);
});

router.put('/photo-groups/:id', async (req, res) => {
  const name = groupName(req.body && req.body.name);
  if (!name) return res.status(400).json({ error: 'Enter a group name of 1 to 80 characters.' });
  const group = await getStorage().updatePhotoGroup(req.params.id, name);
  if (!group) return res.status(404).json({ error: 'Group not found.' });
  res.json(group);
});

router.delete('/photo-groups/:id', async (req, res) => {
  if (!await getStorage().deleteStory('photoGroups', req.params.id)) return res.status(404).json({ error: 'Group not found.' });
  res.json({ ok: true });
});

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
    if (b.photoIds !== undefined && !await validPhotoIds(b.photoIds)) return res.status(400).json({ error: 'Choose valid photos.' });
    item.photoIds = b.photoIds || [];
    image = parseImage(b.image);
    item.image = image ? `/uploads/${image.name}` : '';
  } else if (kind === 'notes') {
    item.kind = b.kind === 'letter' ? 'letter' : 'note';
    item.title = String(b.title || '').trim();
    item.text = String(b.text || '').trim();
    if (!item.title) return res.status(400).json({ error: 'Title is required.' });
    if (!item.text) return res.status(400).json({ error: 'Write something first.' });
  } else {
    item.caption = String(b.caption || '').trim();
    if (b.groupIds !== undefined && !await validGroupIds(b.groupIds)) return res.status(400).json({ error: 'Choose valid photo groups.' });
    item.groupIds = b.groupIds || [];
    image = parseImage(b.image);
    if (!image) return res.status(400).json({ error: 'A valid image is required.' });
    item.image = `/uploads/${image.name}`;
  }

  await getStorage().addStory(kind, item, image);
  res.status(201).json(item);
});

router.put('/events/:id', async (req, res) => {
  const b = req.body || {};
  const changes = {};
  if (b.date !== undefined) {
    if (!isDate(b.date)) return res.status(400).json({ error: 'A valid date is required.' });
    changes.date = b.date;
  }
  if (b.title !== undefined) {
    if (typeof b.title !== 'string' || !b.title.trim()) return res.status(400).json({ error: 'Title is required.' });
    changes.title = b.title.trim();
  }
  if (b.text !== undefined) {
    if (typeof b.text !== 'string') return res.status(400).json({ error: 'Story must be text.' });
    changes.text = b.text.trim();
  }
  if (b.photoIds !== undefined) {
    if (!await validPhotoIds(b.photoIds)) return res.status(400).json({ error: 'Choose valid photos.' });
    changes.photoIds = b.photoIds;
  }
  if (b.showLegacyImage !== undefined) {
    if (typeof b.showLegacyImage !== 'boolean') return res.status(400).json({ error: 'Invalid original photo selection.' });
    changes.showLegacyImage = b.showLegacyImage;
  }
  if (!Object.keys(changes).length) return res.status(400).json({ error: 'Provide a moment change.' });
  const event = await getStorage().updateEvent(req.params.id, changes);
  if (!event) return res.status(404).json({ error: 'Moment not found.' });
  res.json(event);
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
  if (b.groupIds !== undefined) {
    if (!await validGroupIds(b.groupIds)) return res.status(400).json({ error: 'Choose valid photo groups.' });
    changes.groupIds = b.groupIds;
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
