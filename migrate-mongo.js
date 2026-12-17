require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');
const { createMongoStorage, contentType, imageName, moviesFile, storyFile, uploadsDir } = require('./storage');

class ImportError extends Error {}

function readData(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function readImage(url) {
  if (!url || !url.startsWith('/uploads/')) return null;
  const name = url.slice('/uploads/'.length);
  if (!imageName.test(name)) throw new ImportError('A story entry has an invalid local image path.');
  const file = path.join(uploadsDir, name);
  if (!fs.existsSync(file)) throw new ImportError(`A referenced image is missing: ${name}`);
  return { file, contentType: contentType(name) };
}

async function main() {
  if (!process.env.MONGODB_URI) throw new ImportError('Set MONGODB_URI before importing.');
  const movies = readData(moviesFile, []);
  const story = readData(storyFile, {});
  if (!fs.existsSync(moviesFile) && !fs.existsSync(storyFile)) {
    throw new ImportError('No movie or story data file was found in DATA_DIR.');
  }
  const kinds = ['events', 'notes', 'photos', 'photoGroups'];
  if (!Array.isArray(movies) || kinds.some((kind) => story[kind] !== undefined && !Array.isArray(story[kind]))) {
    throw new ImportError('The source data files have an invalid format.');
  }
  const entries = kinds.flatMap((kind) => (story[kind] || []).map((item) => ({ kind, item, image: readImage(item.image) })));
  if ([...movies, ...entries.map((entry) => entry.item)].some((item) => !item || typeof item.id !== 'string' || !item.id)) {
    throw new ImportError('Every source entry must have an ID.');
  }
  console.log(`Source: ${movies.length} movies/shows and ${entries.length} story entries.`);
  const client = new MongoClient(process.env.MONGODB_URI, { promoteBuffers: true, serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    const storage = createMongoStorage(client.db(process.env.MONGODB_DB || 'better_together'));
    await storage.initialize();
    let importedMovies = 0;
    let importedEntries = 0;
    for (const movie of [...movies].reverse()) {
      if (await storage.importMovie(movie)) importedMovies++;
    }
    for (const { kind, item, image } of entries) {
      const photo = image ? { data: fs.readFileSync(image.file), contentType: image.contentType } : null;
      if (await storage.importStory(kind, item, photo)) importedEntries++;
    }
    console.log(`Imported ${importedMovies} movies/shows and ${importedEntries} story entries. Existing IDs were left unchanged.`);
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error(error instanceof ImportError
    ? `Import failed: ${error.message}`
    : `Import failed (${error.name}). Check the source files and MongoDB settings; no existing database entries were overwritten.`);
  process.exitCode = 1;
});
