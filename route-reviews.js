// src/routes/reviews.js  — FIXED
const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../config/db');
const { optionalAuth, authenticate, requireAdmin } = require('../middleware/auth');
const { ok, err, paginate, paginatedResponse, now } = require('../utils/helpers');

// ── GET REVIEWS FOR PRODUCT ───────────────────────────────────────
router.get('/:productId', (req, res) => {
  const db = getDb();
  const { page, limit, offset } = paginate(req);

  const total = db.prepare(
    'SELECT COUNT(*) as n FROM reviews WHERE product_id=? AND is_approved=1'
  ).get(req.params.productId).n;

  const rows = db.prepare(`
    SELECT id, name, dog_name, dog_breed, rating, title, body,
           is_verified, helpful, images, created_at
    FROM reviews
    WHERE product_id=? AND is_approved=1
    ORDER BY is_verified DESC, helpful DESC, created_at DESC
    LIMIT ? OFFSET ?
  `).all(req.params.productId, limit, offset);

  const summary = db.prepare(`
    SELECT
      COUNT(*) as total, ROUND(AVG(rating),1) as average,
      SUM(CASE WHEN rating=5 THEN 1 ELSE 0 END) as five,
      SUM(CASE WHEN rating=4 THEN 1 ELSE 0 END) as four,
      SUM(CASE WHEN rating=3 THEN 1 ELSE 0 END) as three,
      SUM(CASE WHEN rating=2 THEN 1 ELSE 0 END) as two,
      SUM(CASE WHEN rating=1 THEN 1 ELSE 0 END) as one
    FROM reviews WHERE product_id=? AND is_approved=1
  `).get(req.params.productId);

  // FIX: api.js reads r.reviewer_name and r.comment — add aliases
  const formatted = rows.map(r => ({
    ...r,
    reviewer_name: r.name,    // FIX alias
    comment:       r.body,    // FIX alias
  }));

  return ok(res, {
    ...paginatedResponse(formatted, total, page, limit),
    summary,
  });
});

// ── SUBMIT REVIEW ─────────────────────────────────────────────────
router.post('/:productId', optionalAuth, (req, res) => {
  const { name, email, dog_name, dog_breed, rating, title, body } = req.body;
  if (!name || !rating || !body) return err(res, 'name, rating and body are required');
  if (rating < 1 || rating > 5) return err(res, 'Rating must be between 1 and 5');

  const db      = getDb();
  const product = db.prepare('SELECT id FROM products WHERE id=? AND is_active=1').get(req.params.productId);
  if (!product) return err(res, 'Product not found', 404);

  let isVerified = 0, orderId = null;
  if (req.user) {
    const purchase = db.prepare(`
      SELECT oi.id FROM order_items oi
      JOIN orders o ON oi.order_id = o.id
      WHERE o.user_id=? AND oi.product_id=? AND o.status='delivered'
    `).get(req.user.id, req.params.productId);
    if (purchase) { isVerified = 1; orderId = purchase.id; }
  }

  const id = uuidv4();
  db.prepare(`
    INSERT INTO reviews
    (id,product_id,user_id,order_id,name,email,dog_name,dog_breed,rating,title,body,is_verified,is_approved,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,?)
  `).run(id, req.params.productId, req.user?.id||null, orderId,
         name, email||null, dog_name||null, dog_breed||null,
         rating, title||null, body, isVerified, now());

  return ok(res, { message: 'Review submitted and pending approval. Thank you! 🐾' }, 201);
});

// ── HELPFUL VOTE ──────────────────────────────────────────────────
router.post('/:reviewId/helpful', (req, res) => {
  const db = getDb();
  db.prepare('UPDATE reviews SET helpful = helpful + 1 WHERE id=?').run(req.params.reviewId);
  return ok(res, { message: 'Marked as helpful' });
});

// ── ADMIN: APPROVE ────────────────────────────────────────────────
router.patch('/:reviewId/approve', authenticate, requireAdmin, (req, res) => {
  const db = getDb();
  db.prepare('UPDATE reviews SET is_approved=1 WHERE id=?').run(req.params.reviewId);
  return ok(res, { message: 'Review approved' });
});

// ── ADMIN: DELETE ─────────────────────────────────────────────────
router.delete('/:reviewId', authenticate, requireAdmin, (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM reviews WHERE id=?').run(req.params.reviewId);
  return ok(res, { message: 'Review deleted' });
});

module.exports = router;