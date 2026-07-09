// src/routes/wishlist.js
const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { ok, err, now } = require('../utils/helpers');

router.use(authenticate);

router.get('/', (req, res) => {
  const db    = getDb();
  const items = db.prepare(`
    SELECT w.id, w.created_at, p.id as product_id, p.name, p.slug, p.price,
           p.compare_price, p.is_active,
           pi.url as image_url,
           pv.name as default_variant
    FROM wishlists w
    JOIN products p ON w.product_id = p.id
    LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary=1
    LEFT JOIN product_variants pv ON pv.product_id = p.id AND pv.is_default=1
    WHERE w.user_id = ?
    ORDER BY w.created_at DESC
  `).all(req.user.id);
  return ok(res, { wishlist: items.map(i => ({ ...i, price: i.price/100, compare_price: i.compare_price ? i.compare_price/100 : null })) });
});

router.post('/:productId', (req, res) => {
  const db = getDb();
  const product = db.prepare('SELECT id FROM products WHERE id=? AND is_active=1').get(req.params.productId);
  if (!product) return err(res, 'Product not found', 404);
  try {
    db.prepare('INSERT INTO wishlists (id,user_id,product_id,created_at) VALUES (?,?,?,?)').run(uuidv4(), req.user.id, req.params.productId, now());
    return ok(res, { message: 'Added to wishlist' });
  } catch { return err(res, 'Already in wishlist', 409); }
});

router.delete('/:productId', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM wishlists WHERE user_id=? AND product_id=?').run(req.user.id, req.params.productId);
  return ok(res, { message: 'Removed from wishlist' });
});

router.get('/check/:productId', (req, res) => {
  const db = getDb();
  const item = db.prepare('SELECT id FROM wishlists WHERE user_id=? AND product_id=?').get(req.user.id, req.params.productId);
  return ok(res, { inWishlist: !!item });
});

module.exports = router;
