const fs = require('fs');
const path = require('path');

const sourceDataDir = path.join(__dirname, 'data');
const dataDir = path.resolve(process.env.DATA_DIR || sourceDataDir);
const uploadsDir = process.env.DATA_DIR
  ? path.join(dataDir, 'uploads')
  : path.join(__dirname, 'public', 'uploads');
const moviesFile = path.join(dataDir, 'movies.json');
const storyFile = path.join(dataDir, 'story.json');
const sourceMoviesFile = path.join(sourceDataDir, 'movies.json');

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(uploadsDir, { recursive: true });

if (moviesFile !== sourceMoviesFile && !fs.existsSync(moviesFile) && fs.existsSync(sourceMoviesFile)) {
  fs.copyFileSync(sourceMoviesFile, moviesFile);
}

module.exports = { moviesFile, storyFile, uploadsDir };
