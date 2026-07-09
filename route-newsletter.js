// src/routes/newsletter.js
const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../config/db');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { ok, err, now } = require('../utils/helpers');

router.post('/subscribe', (req, res) => {
  const { email, name, source } = req.body;
  if (!email || !/\S+@\S+\.\S+/.test(email)) return err(res, 'Valid email required');
  const db = getDb();
  try {
    db.prepare('INSERT INTO newsletter (id,email,name,source,created_at) VALUES (?,?,?,?,?)')
      .run(uuidv4(), email.toLowerCase().trim(), name||null, source||'website', now());
    return ok(res, { message: 'Subscribed! Welcome to the Velvet Paws family 🐾' }, 201);
  } catch {
    // already subscribed — reactivate
    db.prepare('UPDATE newsletter SET is_active=1 WHERE email=?').run(email.toLowerCase().trim());
    return ok(res, { message: 'You\'re already subscribed!' });
  }
});

router.post('/unsubscribe', (req, res) => {
  const { email } = req.body;
  if (!email) return err(res, 'Email required');
  const db = getDb();
  db.prepare('UPDATE newsletter SET is_active=0 WHERE email=?').run(email.toLowerCase().trim());
  return ok(res, { message: 'Unsubscribed successfully.' });
});

router.get('/list', authenticate, requireAdmin, (req, res) => {
  const db = getDb();
  const list = db.prepare('SELECT * FROM newsletter WHERE is_active=1 ORDER BY created_at DESC').all();
  return ok(res, { subscribers: list, total: list.length });
});

module.exports = router;
