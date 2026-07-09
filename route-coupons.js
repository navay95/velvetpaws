// src/routes/coupons.js
const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../config/db');
const { optionalAuth, authenticate, requireAdmin } = require('../middleware/auth');
const { ok, err, now } = require('../utils/helpers');

// POST /api/coupons/validate — validate a coupon code
router.post('/validate', optionalAuth, (req, res) => {
  const { code, subtotal } = req.body;   // subtotal in rupees
  if (!code) return err(res, 'Coupon code required');

  const db     = getDb();
  const coupon = db.prepare('SELECT * FROM coupons WHERE code=? AND is_active=1').get(code.toUpperCase());

  if (!coupon)                   return err(res, 'Invalid coupon code');
  if (coupon.expires_at && now() > coupon.expires_at) return err(res, 'Coupon expired');
  if (coupon.uses_total > 0 && coupon.uses_count >= coupon.uses_total) return err(res, 'Coupon usage limit reached');

  const subtotalPaise = Math.round((subtotal || 0) * 100);
  if (subtotalPaise < coupon.min_order) {
    return err(res, `Minimum order ₹${coupon.min_order / 100} required for this coupon`);
  }

  // Per-user limit check
  if (req.user && coupon.uses_per_user > 0) {
    const userOrders = db.prepare("SELECT COUNT(*) as n FROM orders WHERE user_id=? AND coupon_code=?").get(req.user.id, code.toUpperCase()).n;
    if (userOrders >= coupon.uses_per_user) return err(res, 'You have already used this coupon');
  }

  // Calculate discount
  let discountPaise = 0;
  if (coupon.type === 'percent') {
    discountPaise = Math.round(subtotalPaise * coupon.value / 100);
    if (coupon.max_discount) discountPaise = Math.min(discountPaise, coupon.max_discount);
  } else if (coupon.type === 'flat') {
    discountPaise = Math.min(coupon.value, subtotalPaise);
  } else if (coupon.type === 'free_shipping') {
    discountPaise = 0; // handled at order level
  }

  return ok(res, {
    valid: true,
    code: coupon.code,
    type: coupon.type,
    discount: discountPaise / 100,
    message: coupon.type === 'free_shipping'
      ? 'Free shipping applied!'
      : `₹${discountPaise / 100} discount applied!`,
  });
});

// ADMIN CRUD
router.get('/', authenticate, requireAdmin, (req, res) => {
  const db = getDb();
  return ok(res, { coupons: db.prepare('SELECT * FROM coupons ORDER BY created_at DESC').all() });
});

router.post('/', authenticate, requireAdmin, (req, res) => {
  const { code, type, value, min_order, max_discount, uses_total, uses_per_user, expires_at } = req.body;
  if (!code || !type || value === undefined) return err(res, 'code, type and value are required');
  const db = getDb();
  const id = uuidv4();
  db.prepare(`INSERT INTO coupons (id,code,type,value,min_order,max_discount,uses_total,uses_per_user,expires_at,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(id, code.toUpperCase(), type, value, min_order||0, max_discount||null, uses_total||0, uses_per_user||1, expires_at||null, now());
  return ok(res, { coupon: db.prepare('SELECT * FROM coupons WHERE id=?').get(id) }, 201);
});

router.patch('/:id/toggle', authenticate, requireAdmin, (req, res) => {
  const db     = getDb();
  const coupon = db.prepare('SELECT * FROM coupons WHERE id=?').get(req.params.id);
  if (!coupon) return err(res, 'Coupon not found', 404);
  db.prepare('UPDATE coupons SET is_active=? WHERE id=?').run(coupon.is_active ? 0 : 1, req.params.id);
  return ok(res, { message: `Coupon ${coupon.is_active ? 'deactivated' : 'activated'}` });
});

router.delete('/:id', authenticate, requireAdmin, (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM coupons WHERE id=?').run(req.params.id);
  return ok(res, { message: 'Coupon deleted' });
});

module.exports = router;
