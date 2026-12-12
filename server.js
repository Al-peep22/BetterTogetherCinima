require('dotenv').config();
const path = require('path');
const express = require('express');
const auth = require('./middleware/auth');
const { uploadsDir } = require('./storage');

const app = express();
app.use(express.json({ limit: '12mb' }));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/movies', require('./routes/movies'));
app.use('/api/story', require('./routes/memories'));

// Uploaded photos are private: only signed-in users can fetch them.
app.use('/uploads', auth.requireAuth, express.static(uploadsDir));

// Only the login page and its assets are public; everything else needs a session.
const PUBLIC = new Set(['/login.html', '/css/style.css', '/js/main.js']);
app.use((req, res, next) => {
  if (req.path.startsWith('/api/') || PUBLIC.has(req.path) || auth.currentUser(req)) return next();
  if (req.path.endsWith('.html') || req.path === '/') return res.redirect('/login.html');
  res.status(401).end();
});
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html', redirect: false }));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.status === 413 ? 'That file is too large.' : 'Something went wrong.' });
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Our Movie Nights running at http://localhost:${port}`));
