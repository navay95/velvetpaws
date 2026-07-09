// src/routes/search.js
const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../config/db');
const { optionalAuth } = require('../middleware/auth');
const { ok, paginate, paginatedResponse, now } = require('../utils/helpers');

router.use(optionalAuth);

// GET /api/search?q=shampoo&page=1&limit=12
router.get('/', (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) return ok(res, paginatedResponse([], 0, 1, 20));

  const db = getDb();
  const { page, limit, offset } = paginate(req);
  const like = `%${q}%`;

  const total = db.prepare(`
    SELECT COUNT(*) as n FROM products
    WHERE is_active=1 AND (name LIKE ? OR description LIKE ? OR short_desc LIKE ? OR tags LIKE ?)
  `).get(like, like, like, like).n;

  const rows = db.prepare(`
    SELECT p.id, p.name, p.slug, p.price, p.compare_price, p.short_desc,
           p.is_bestseller, p.is_new,
           c.name as category_name,
           pi.url as image_url
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary=1
    WHERE p.is_active=1 AND (p.name LIKE ? OR p.description LIKE ? OR p.short_desc LIKE ? OR p.tags LIKE ?)
    ORDER BY
      CASE WHEN p.name LIKE ? THEN 0 ELSE 1 END,
      p.is_bestseller DESC, p.created_at DESC
    LIMIT ? OFFSET ?
  `).all(like, like, like, like, like, limit, offset);

  // Log search
  try {
    db.prepare('INSERT INTO search_log (id,query,results,user_id,created_at) VALUES (?,?,?,?,?)')
      .run(uuidv4(), q, total, req.user?.id||null, now());
  } catch(_) {}

  return ok(res, paginatedResponse(
    rows.map(p => ({ ...p, price: p.price/100, compare_price: p.compare_price ? p.compare_price/100 : null })),
    total, page, limit
  ));
});

// GET /api/search/suggest?q=sha — for autocomplete
router.get('/suggest', (req, res) => {
  const q = (req.query.q || '').trim();
  if (q.length < 2) return ok(res, { suggestions: [] });

  const db   = getDb();
  const like = `%${q}%`;

  const products = db.prepare(`
    SELECT name, slug, price FROM products
    WHERE is_active=1 AND name LIKE ?
    ORDER BY is_bestseller DESC, name LIMIT 6
  `).all(like);

  return ok(res, {
    suggestions: products.map(p => ({ name: p.name, slug: p.slug, price: p.price/100 }))
  });
});

// GET /api/search/trending
router.get('/trending', (req, res) => {
  const db = getDb();
  const trending = db.prepare(`
    SELECT query, COUNT(*) as count
    FROM search_log
    WHERE created_at > ?
    GROUP BY query
    ORDER BY count DESC
    LIMIT 8
  `).all(now() - 604800); // last 7 days
  return ok(res, { trending: trending.map(t => t.query) });
});

module.exports = router;
