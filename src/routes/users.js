// src/routes/users.js
const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');
const { getDb } = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { ok, err, now } = require('../utils/helpers');

router.use(authenticate);

// ── PROFILE ───────────────────────────────────────────────────────
router.get('/profile', (req, res) => {
  const db   = getDb();
  const user = db.prepare('SELECT id,name,email,phone,avatar_url,created_at FROM users WHERE id=?').get(req.user.id);
  return ok(res, { user });
});

router.put('/profile', async (req, res) => {
  const { name, phone } = req.body;
  const db = getDb();
  db.prepare('UPDATE users SET name=COALESCE(?,name), phone=COALESCE(?,phone), updated_at=? WHERE id=?')
    .run(name||null, phone||null, now(), req.user.id);
  return ok(res, { user: db.prepare('SELECT id,name,email,phone,avatar_url FROM users WHERE id=?').get(req.user.id) });
});

router.put('/change-password', async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) return err(res, 'Both passwords required');
  if (newPassword.length < 8) return err(res, 'New password must be at least 8 characters');

  const db   = getDb();
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  const valid = await bcrypt.compare(currentPassword, user.password);
  if (!valid) return err(res, 'Current password is incorrect', 401);

  const hashed = await bcrypt.hash(newPassword, 12);
  db.prepare('UPDATE users SET password=?, updated_at=? WHERE id=?').run(hashed, now(), req.user.id);
  return ok(res, { message: 'Password changed successfully' });
});

// ── ADDRESSES ─────────────────────────────────────────────────────
router.get('/addresses', (req, res) => {
  const db   = getDb();
  const list = db.prepare('SELECT * FROM addresses WHERE user_id=? ORDER BY is_default DESC, created_at DESC').all(req.user.id);
  return ok(res, { addresses: list });
});

router.post('/addresses', (req, res) => {
  const { label, name, phone, line1, line2, city, state, pincode, is_default } = req.body;
  if (!name || !phone || !line1 || !city || !state || !pincode) return err(res, 'name, phone, line1, city, state, pincode are required');

  const db = getDb();
  if (is_default) db.prepare('UPDATE addresses SET is_default=0 WHERE user_id=?').run(req.user.id);

  const id = uuidv4();
  db.prepare('INSERT INTO addresses (id,user_id,label,name,phone,line1,line2,city,state,pincode,is_default,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, req.user.id, label||'Home', name, phone, line1, line2||null, city, state, pincode, is_default?1:0, now());
  return ok(res, { address: db.prepare('SELECT * FROM addresses WHERE id=?').get(id) }, 201);
});

router.put('/addresses/:id', (req, res) => {
  const db      = getDb();
  const address = db.prepare('SELECT * FROM addresses WHERE id=? AND user_id=?').get(req.params.id, req.user.id);
  if (!address) return err(res, 'Address not found', 404);

  const { label, name, phone, line1, line2, city, state, pincode, is_default } = req.body;
  if (is_default) db.prepare('UPDATE addresses SET is_default=0 WHERE user_id=?').run(req.user.id);

  db.prepare(`UPDATE addresses SET
    label=COALESCE(?,label), name=COALESCE(?,name), phone=COALESCE(?,phone),
    line1=COALESCE(?,line1), line2=COALESCE(?,line2), city=COALESCE(?,city),
    state=COALESCE(?,state), pincode=COALESCE(?,pincode),
    is_default=COALESCE(?,is_default)
    WHERE id=?`)
    .run(label||null, name||null, phone||null, line1||null, line2||null, city||null, state||null, pincode||null, is_default??null, req.params.id);
  return ok(res, { address: db.prepare('SELECT * FROM addresses WHERE id=?').get(req.params.id) });
});

router.delete('/addresses/:id', (req, res) => {
  const db = getDb();
  const r  = db.prepare('DELETE FROM addresses WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  if (!r.changes) return err(res, 'Address not found', 404);
  return ok(res, { message: 'Address deleted' });
});

// ── ORDER HISTORY ─────────────────────────────────────────────────
router.get('/orders', (req, res) => {
  const db     = getDb();
  const orders = db.prepare(`
    SELECT id, order_number, status, total, payment_status, tracking_number,
           courier_name, created_at, delivered_at
    FROM orders WHERE user_id=? ORDER BY created_at DESC
  `).all(req.user.id);

  return ok(res, {
    orders: orders.map(o => ({
      ...o,
      total: o.total / 100,
      items: db.prepare('SELECT product_name, quantity, unit_price, image_url FROM order_items WHERE order_id=?').all(o.id)
        .map(i => ({ ...i, unit_price: i.unit_price / 100 }))
    }))
  });
});

module.exports = router;
