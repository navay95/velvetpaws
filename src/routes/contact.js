// src/routes/contact.js
const router = require('express').Router();
const { body, validationResult } = require('express-validator');
const { getDb } = require('../config/db');
const { ok, err, now } = require('../utils/helpers');
const { v4: uuidv4 } = require('uuid');

// POST /api/contact
router.post('/',
  body('email').isEmail().normalizeEmail(),
  body('message').notEmpty().withMessage('Message is required'),
  (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return err(res, errors.array()[0].msg, 400);

    const { firstName, lastName, email, phone, subject, dogName, message } = req.body;
    const db = getDb();

    // Store contact submission
    db.prepare(`
      CREATE TABLE IF NOT EXISTS contact_submissions (
        id TEXT PRIMARY KEY, first_name TEXT, last_name TEXT, email TEXT NOT NULL,
        phone TEXT, subject TEXT, dog_name TEXT, message TEXT NOT NULL, created_at TEXT
      )
    `).run();

    db.prepare(`
      INSERT INTO contact_submissions (id,first_name,last_name,email,phone,subject,dog_name,message,created_at)
      VALUES (?,?,?,?,?,?,?,?,?)
    `).run(uuidv4(), firstName || '', lastName || '', email, phone || '', subject || '', dogName || '', message, now());

    return ok(res, { message: 'Thank you for reaching out! We\'ll get back to you within 24 hours 🐾' });
  }
);

module.exports = router;
