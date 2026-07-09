// src/routes/wishlist.js  — FIXED
const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { ok, err, now } = require('../utils/helpers');

router.use(authenticate);

// ── GET WISHLIST ──────────────────────────────────────────────────
router.get('/', (req, res) => {
  const db    = getDb();
  const items = db.prepare(`
    SELECT w.id, w.created_at,
           p.id as product_id,
           p.name,                            -- FIX: api.js reads .name not .product_name
           p.slug,                            -- FIX: api.js reads .slug not .product_slug
           p.price, p.compare_price, p.is_active,
           p.short_desc, p.is_bestseller, p.is_new,
           p.category_id,
           c.slug as category_slug,
           pi.url as image_url,
           pv.name as default_variant,
           COALESCE(rr.avg, 0)   as rating_avg,    -- FIX: api.js reads rating_avg
           COALESCE(rr.cnt, 0)   as rating_count   -- FIX: api.js reads rating_count
    FROM wishlists w
    JOIN products p ON w.product_id = p.id
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = 1
    LEFT JOIN product_variants pv ON pv.product_id = p.id AND pv.is_default = 1
    LEFT JOIN (
      SELECT product_id, ROUND(AVG(rating),1) as avg, COUNT(*) as cnt
      FROM reviews WHERE is_approved=1
      GROUP BY product_id
    ) rr ON rr.product_id = p.id
    WHERE w.user_id = ?
    ORDER BY w.created_at DESC
  `).all(req.user.id);

  return ok(res, {
    wishlist: items.map(i => ({
      ...i,
      price:         i.price / 100,
      compare_price: i.compare_price ? i.compare_price / 100 : null,
    })),
  });
});

// ── TOGGLE WISHLIST (add if missing, remove if present) ───────────
// FIX: api.js does POST to add and DELETE to remove separately
// We keep POST as toggle AND also keep DELETE for explicit remove

router.post('/:productId', (req, res) => {
  const db = getDb();

  // FIX: check if already exists first to toggle
  const existing = db.prepare('SELECT id FROM wishlists WHERE user_id=? AND product_id=?')
    .get(req.user.id, req.params.productId);

  if (existing) {
    // Already wishlisted → remove it
    db.prepare('DELETE FROM wishlists WHERE user_id=? AND product_id=?')
      .run(req.user.id, req.params.productId);
    return ok(res, { action: 'removed', message: 'Removed from wishlist' });  // FIX: action field
  }

  // Not wishlisted → add it
  const product = db.prepare('SELECT id FROM products WHERE id=? AND is_active=1').get(req.params.productId);
  if (!product) return err(res, 'Product not found', 404);

  db.prepare('INSERT INTO wishlists (id,user_id,product_id,created_at) VALUES (?,?,?,?)')
    .run(uuidv4(), req.user.id, req.params.productId, now());
  return ok(res, { action: 'added', message: 'Added to wishlist' });  // FIX: action field
});

// ── EXPLICIT REMOVE ───────────────────────────────────────────────
router.delete('/:productId', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM wishlists WHERE user_id=? AND product_id=?').run(req.user.id, req.params.productId);
  return ok(res, { action: 'removed', message: 'Removed from wishlist' });
});

// ── CHECK IF IN WISHLIST ──────────────────────────────────────────
router.get('/check/:productId', (req, res) => {
  const db   = getDb();
  const item = db.prepare('SELECT id FROM wishlists WHERE user_id=? AND product_id=?')
    .get(req.user.id, req.params.productId);
  return ok(res, { inWishlist: !!item });
});

module.exports = router;