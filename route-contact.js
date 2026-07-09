// src/routes/contact.js  — NEW (was missing entirely)
const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../config/db');
const { ok, err, now } = require('../utils/helpers');

// POST /api/contact
router.post('/', async (req, res) => {
  const { firstName, lastName, email, phone, subject, dogName, message } = req.body;

  if (!email || !message) return err(res, 'email and message are required');

  const db = getDb();

  // Store the message
  try {
    db.prepare(`
      CREATE TABLE IF NOT EXISTS contact_messages (
        id TEXT PRIMARY KEY, name TEXT, email TEXT NOT NULL,
        phone TEXT, subject TEXT, dog_name TEXT,
        message TEXT NOT NULL, is_read INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
      )
    `).run();

    db.prepare(`
      INSERT INTO contact_messages (id,name,email,phone,subject,dog_name,message,created_at)
      VALUES (?,?,?,?,?,?,?,?)
    `).run(
      uuidv4(),
      `${firstName||''} ${lastName||''}`.trim() || null,
      email.toLowerCase().trim(),
      phone || null,
      subject || null,
      dogName || null,
      message,
      now()
    );
  } catch (e) {
    console.error('[Contact save error]', e.message);
  }

  // Send notification email to admin
  try {
    const { sendContactNotification } = require('../utils/email');
    if (sendContactNotification) {
      await sendContactNotification({ firstName, lastName, email, phone, subject, dogName, message });
    }
  } catch (_) {}

  return ok(res, { message: 'Message received! We\'ll get back to you within 24 hours. 🐾' });
});

// ADMIN: list contact messages
router.get('/', (req, res) => {
  const db = getDb();
  try {
    const msgs = db.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 100').all();
    return ok(res, { messages: msgs });
  } catch {
    return ok(res, { messages: [] });
  }
});

module.exports = router;
