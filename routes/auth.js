const router = require('express').Router();
const auth = require('../middleware/auth');

router.post('/login', (req, res) => {
  const { name, password } = req.body || {};
  const user = auth.login(res, name || '', password || '');
  if (!user) return res.status(401).json({ error: 'Wrong name or password.' });
  res.json({ user, users: auth.users().map((u) => u.name) });
});

router.post('/logout', (req, res) => {
  auth.logout(req, res);
  res.json({ ok: true });
});

router.get('/me', auth.requireAuth, (req, res) => {
  res.json({ user: req.user, users: auth.users().map((u) => u.name) });
});

module.exports = router;
