const crypto = require('crypto');

const sessions = new Map(); // token -> username
const COOKIE = 'mn_session';

function users() {
  return [
    { name: process.env.USER1_NAME, pass: process.env.USER1_PASS },
    { name: process.env.USER2_NAME, pass: process.env.USER2_PASS },
  ].filter((u) => u.name && u.pass);
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function readToken(req) {
  const raw = req.headers.cookie || '';
  const match = raw.split(';').map((s) => s.trim()).find((s) => s.startsWith(COOKIE + '='));
  return match ? decodeURIComponent(match.slice(COOKIE.length + 1)) : null;
}

function login(res, name, pass) {
  const user = users().find((u) => u.name.toLowerCase() === String(name).trim().toLowerCase());
  if (!user || !safeEqual(user.pass, pass)) return null;
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, user.name);
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 60 * 24 * 30}`);
  return user.name;
}

function logout(req, res) {
  sessions.delete(readToken(req));
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; Path=/; Max-Age=0`);
}

function currentUser(req) {
  return sessions.get(readToken(req)) || null;
}

function requireAuth(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in.' });
  req.user = user;
  next();
}

module.exports = { users, login, logout, currentUser, requireAuth };
