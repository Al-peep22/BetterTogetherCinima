const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const sourceDataDir = path.join(__dirname, 'data');
const dataDir = path.resolve(process.env.DATA_DIR || sourceDataDir);
const uploadsDir = process.env.DATA_DIR
  ? path.join(dataDir, 'uploads')
  : path.join(__dirname, 'public', 'uploads');
const moviesFile = path.join(dataDir, 'movies.json');
const storyFile = path.join(dataDir, 'story.json');
const kinds = ['events', 'notes', 'photos', 'photoGroups'];
const imageName = /^[a-f0-9-]+\.(?:png|jpg|webp|gif)$/i;

function readJson(file, fallback) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback;
}

function createFileStorage() {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(uploadsDir, { recursive: true });
  const sourceMoviesFile = path.join(sourceDataDir, 'movies.json');
  if (moviesFile !== sourceMoviesFile && !fs.existsSync(moviesFile) && fs.existsSync(sourceMoviesFile)) {
    fs.copyFileSync(sourceMoviesFile, moviesFile);
  }
  const movies = () => readJson(moviesFile, []);
  const story = () => ({ events: [], notes: [], photos: [], photoGroups: [], ...readJson(storyFile, {}) });
  const save = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2));
  return {
    async getMovies() { return movies(); },
    async addMovie(item) { const list = movies(); list.unshift(item); save(moviesFile, list); },
    async updateMovie(id, mutate) {
      const list = movies();
      const item = list.find((movie) => movie.id === id);
      if (!item) return null;
      mutate(item);
      save(moviesFile, list);
      return item;
    },
    async deleteMovie(id) {
      const list = movies();
      const next = list.filter((movie) => movie.id !== id);
      if (next.length === list.length) return false;
      save(moviesFile, next);
      return true;
    },
    async getStory() { return story(); },
    async addStory(kind, item, image) {
      const data = story();
      if (image) fs.writeFileSync(path.join(uploadsDir, path.basename(item.image)), image.data);
      data[kind].push(item);
      try {
        save(storyFile, data);
      } catch (error) {
        if (image) fs.rmSync(path.join(uploadsDir, path.basename(item.image)), { force: true });
        throw error;
      }
    },
    async updatePhoto(id, changes) {
      const data = story();
      const item = data.photos.find((photo) => photo.id === id);
      if (!item) return null;
      Object.assign(item, changes);
      save(storyFile, data);
      return item;
    },
    async updateEvent(id, changes) {
      const data = story();
      const item = data.events.find((event) => event.id === id);
      if (!item) return null;
      Object.assign(item, changes);
      save(storyFile, data);
      return item;
    },
    async updatePhotoGroup(id, name) {
      const data = story();
      const group = data.photoGroups.find((entry) => entry.id === id);
      if (!group) return null;
      group.name = name;
      save(storyFile, data);
      return group;
    },
    async drawNote(user) {
      const data = story();
      const available = data.notes.filter((note) => !note.pulledAt && note.author !== user);
      if (!available.length) return null;
      const note = available[Math.floor(Math.random() * available.length)];
      note.pulledAt = new Date().toISOString();
      note.pulledBy = user;
      save(storyFile, data);
      return note;
    },
    async deleteStory(kind, id) {
      const data = story();
      const item = data[kind].find((entry) => entry.id === id);
      if (!item || item.deleted) return false;
      if (kind === 'notes' && item.pulledAt) {
        data.notes = data.notes.map((entry) => entry.id === id
          ? { id: entry.id, pulledAt: entry.pulledAt, pulledBy: entry.pulledBy, deleted: true }
          : entry);
      } else {
        data[kind] = data[kind].filter((entry) => entry.id !== id);
      }
      save(storyFile, data);
      if (item.image && item.image.startsWith('/uploads/')) {
        fs.rmSync(path.join(uploadsDir, path.basename(item.image)), { force: true });
      }
      return true;
    },
    async getImage(name) {
      if (!imageName.test(name)) return null;
      const file = path.join(uploadsDir, name);
      if (!fs.existsSync(file)) return null;
      return { data: fs.readFileSync(file), contentType: contentType(name) };
    },
    async close() {},
  };
}

function contentType(name) {
  return { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[path.extname(name).slice(1).toLowerCase()];
}

function cleanMovie(doc) {
  const { _id, _revision, ...item } = doc;
  return item;
}

function cleanStory(doc) {
  const { _id, section, imageData, imageContentType, ...item } = doc;
  return item;
}

function createMongoStorage(db) {
  const movies = db.collection('movies');
  const story = db.collection('story_entries');
  return {
    async initialize() {
      await movies.createIndex({ id: 1 }, { unique: true });
      await story.createIndex({ id: 1 }, { unique: true });
      await story.createIndex({ image: 1 });
    },
    async getMovies() {
      return (await movies.find({}).sort({ _id: -1 }).toArray()).map(cleanMovie);
    },
    async addMovie(item) { await movies.insertOne({ ...item, _revision: 0 }); },
    async updateMovie(id, mutate) {
      for (let attempt = 0; attempt < 20; attempt++) {
        const doc = await movies.findOne({ id });
        if (!doc) return null;
        const item = cleanMovie(doc);
        mutate(item);
        const result = await movies.replaceOne(
          { _id: doc._id, _revision: doc._revision },
          { ...item, _id: doc._id, _revision: doc._revision + 1 },
        );
        if (result.modifiedCount) return item;
      }
      throw new Error('Movie changed too many times; please retry.');
    },
    async deleteMovie(id) { return (await movies.deleteOne({ id })).deletedCount === 1; },
    async getStory() {
      const result = { events: [], notes: [], photos: [], photoGroups: [] };
      const entries = await story.find({}, { projection: { imageData: 0 } }).sort({ _id: 1 }).toArray();
      for (const entry of entries) {
        if (!kinds.includes(entry.section)) throw new Error('Unknown story section in database.');
        result[entry.section].push(cleanStory(entry));
      }
      return result;
    },
    async addStory(kind, item, image) {
      await story.insertOne({ ...item, section: kind, ...(image ? { imageData: image.data, imageContentType: image.contentType } : {}) });
    },
    async updatePhoto(id, changes) {
      const doc = await story.findOneAndUpdate(
        { section: 'photos', id },
        { $set: changes },
        { returnDocument: 'after', projection: { imageData: 0 } },
      );
      return doc ? cleanStory(doc) : null;
    },
    async updateEvent(id, changes) {
      const doc = await story.findOneAndUpdate(
        { section: 'events', id },
        { $set: changes },
        { returnDocument: 'after', projection: { imageData: 0 } },
      );
      return doc ? cleanStory(doc) : null;
    },
    async updatePhotoGroup(id, name) {
      const doc = await story.findOneAndUpdate(
        { section: 'photoGroups', id },
        { $set: { name } },
        { returnDocument: 'after' },
      );
      return doc ? cleanStory(doc) : null;
    },
    async drawNote(user) {
      const filter = { section: 'notes', pulledAt: { $exists: false }, author: { $ne: user } };
      while (true) {
        const available = await story.find(filter, { projection: { _id: 1 } }).toArray();
        if (!available.length) return null;
        const selected = available[Math.floor(Math.random() * available.length)];
        const doc = await story.findOneAndUpdate(
          { ...filter, _id: selected._id },
          { $set: { pulledAt: new Date().toISOString(), pulledBy: user } },
          { returnDocument: 'after' },
        );
        if (doc) return cleanStory(doc);
      }
    },
    async deleteStory(kind, id) {
      if (kind === 'notes') {
        const result = await story.updateOne(
          { section: kind, id, pulledAt: { $exists: true }, deleted: { $ne: true } },
          { $set: { deleted: true }, $unset: { title: '', text: '', author: '', date: '', kind: '' } },
        );
        if (result.modifiedCount) return true;
        return (await story.deleteOne({ section: kind, id, pulledAt: { $exists: false } })).deletedCount === 1;
      }
      return (await story.deleteOne({ section: kind, id })).deletedCount === 1;
    },
    async getImage(name) {
      if (!imageName.test(name)) return null;
      const entry = await story.findOne({ image: `/uploads/${name}` }, { projection: { imageData: 1, imageContentType: 1 } });
      if (!entry || !entry.imageData) return null;
      return { data: entry.imageData, contentType: entry.imageContentType };
    },
    async importMovie(item) {
      const result = await movies.updateOne({ id: item.id }, { $setOnInsert: { ...item, _revision: 0 } }, { upsert: true });
      return result.upsertedCount === 1;
    },
    async importStory(kind, item, image) {
      const doc = { ...item, section: kind, ...(image ? { imageData: image.data, imageContentType: image.contentType } : {}) };
      const result = await story.updateOne({ id: item.id }, { $setOnInsert: doc }, { upsert: true });
      return result.upsertedCount === 1;
    },
  };
}

let storage;
let client;
async function initialize() {
  if (!process.env.MONGODB_URI) {
    storage = createFileStorage();
    console.log('Using local file storage.');
    return;
  }
  client = new MongoClient(process.env.MONGODB_URI, { promoteBuffers: true, serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    await client.db(process.env.MONGODB_DB || 'better_together').command({ ping: 1 });
    storage = createMongoStorage(client.db(process.env.MONGODB_DB || 'better_together'));
    await storage.initialize();
    console.log('Connected to MongoDB.');
  } catch (error) {
    await client.close();
    throw error;
  }
}

function getStorage() {
  if (!storage) throw new Error('Storage has not been initialized.');
  return storage;
}

async function close() {
  if (client) await client.close();
}

module.exports = { initialize, getStorage, close, createFileStorage, createMongoStorage, contentType, imageName, moviesFile, storyFile, uploadsDir };
