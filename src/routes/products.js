// src/routes/products.js
const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { getDb }  = require('../config/db');
const { authenticate, requireAdmin, optionalAuth } = require('../middleware/auth');
const { ok, err, paginate, paginatedResponse, toSlug, now, paise } = require('../utils/helpers');

// ── HELPER: format product row ────────────────────────────────────
function formatProduct(p, db) {
  const variants = db.prepare('SELECT * FROM product_variants WHERE product_id=? ORDER BY is_default DESC, id').all(p.id);
  const images   = db.prepare('SELECT * FROM product_images WHERE product_id=? ORDER BY sort_order, id').all(p.id);
  const ratingRow = db.prepare(`
    SELECT COUNT(*) as count, ROUND(AVG(rating),1) as avg
    FROM reviews WHERE product_id=? AND is_approved=1
  `).get(p.id);

  return {
    ...p,
    price:         p.price / 100,
    compare_price: p.compare_price ? p.compare_price / 100 : null,
    cost_price:    p.cost_price ? p.cost_price / 100 : null,
    tags:          JSON.tryParse ? JSON.tryParse(p.tags) : tryParseJson(p.tags),
    variants:      variants.map(v => ({ ...v, price: v.price ? v.price / 100 : null })),
    images,
    rating: { average: ratingRow.avg || 0, count: ratingRow.count || 0 },
  };
}

function tryParseJson(str) {
  try { return JSON.parse(str || '[]'); } catch { return []; }
}

// ── LIST PRODUCTS ─────────────────────────────────────────────────
// GET /api/products?category=bath-grooming&sort=price_asc&featured=1&page=1&limit=12
router.get('/', (req, res) => {
  const db = getDb();
  const { page, limit, offset } = paginate(req);
  const { category, sort, featured, bestseller, isNew, minPrice, maxPrice } = req.query;

  let where = ['p.is_active = 1'];
  let params = [];

  if (category) {
    where.push('c.slug = ?');
    params.push(category);
  }
  if (featured === '1') { where.push('p.is_featured = 1'); }
  if (bestseller === '1') { where.push('p.is_bestseller = 1'); }
  if (isNew === '1') { where.push('p.is_new = 1'); }
  if (minPrice) { where.push('p.price >= ?'); params.push(paise(parseFloat(minPrice))); }
  if (maxPrice) { where.push('p.price <= ?'); params.push(paise(parseFloat(maxPrice))); }

  const sortMap = {
    price_asc:    'p.price ASC',
    price_desc:   'p.price DESC',
    newest:       'p.created_at DESC',
    bestseller:   'p.is_bestseller DESC, p.created_at DESC',
    name_asc:     'p.name ASC',
  };
  const orderBy = sortMap[sort] || 'p.is_featured DESC, p.created_at DESC';

  const whereStr = where.join(' AND ');

  const total = db.prepare(`
    SELECT COUNT(*) as n FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    WHERE ${whereStr}
  `).get(...params).n;

  const rows = db.prepare(`
    SELECT p.*, c.name as category_name, c.slug as category_slug
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    WHERE ${whereStr}
    ORDER BY ${orderBy}
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  const products = rows.map(p => {
    const defaultVariant = db.prepare('SELECT * FROM product_variants WHERE product_id=? AND is_default=1').get(p.id);
    const primaryImage   = db.prepare('SELECT url FROM product_images WHERE product_id=? AND is_primary=1').get(p.id);
    const rating         = db.prepare('SELECT COUNT(*) as count, ROUND(AVG(rating),1) as avg FROM reviews WHERE product_id=? AND is_approved=1').get(p.id);
    return {
      id: p.id, name: p.name, slug: p.slug, short_desc: p.short_desc,
      price: p.price / 100, compare_price: p.compare_price ? p.compare_price / 100 : null,
      stock: p.stock, is_featured: p.is_featured, is_bestseller: p.is_bestseller, is_new: p.is_new,
      tags: tryParseJson(p.tags),
      category: { name: p.category_name, slug: p.category_slug },
      default_variant: defaultVariant ? { ...defaultVariant, price: defaultVariant.price ? defaultVariant.price / 100 : null } : null,
      image_url: primaryImage?.url || null,
      rating: { average: rating.avg || 0, count: rating.count || 0 },
    };
  });

  return ok(res, paginatedResponse(products, total, page, limit));
});

// ── GET SINGLE PRODUCT ────────────────────────────────────────────
// GET /api/products/:slug
router.get('/:slug', (req, res) => {
  const db = getDb();
  const row = db.prepare(`
    SELECT p.*, c.name as category_name, c.slug as category_slug
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    WHERE p.slug = ? AND p.is_active = 1
  `).get(req.params.slug);

  if (!row) return err(res, 'Product not found', 404);
  return ok(res, { product: formatProduct(row, db) });
});

// ── GET RELATED PRODUCTS ──────────────────────────────────────────
router.get('/:slug/related', (req, res) => {
  const db = getDb();
  const product = db.prepare('SELECT id, category_id FROM products WHERE slug=?').get(req.params.slug);
  if (!product) return err(res, 'Product not found', 404);

  const related = db.prepare(`
    SELECT id, name, slug, price, compare_price, is_bestseller
    FROM products
    WHERE category_id = ? AND id != ? AND is_active = 1
    ORDER BY is_bestseller DESC, RANDOM()
    LIMIT 4
  `).all(product.category_id, product.id);

  return ok(res, { products: related.map(p => ({ ...p, price: p.price/100, compare_price: p.compare_price ? p.compare_price/100 : null })) });
});

// ══════════════════════════════════════════════════════════════════
// ADMIN ROUTES
// ══════════════════════════════════════════════════════════════════

// ── CREATE PRODUCT ────────────────────────────────────────────────
router.post('/', authenticate, requireAdmin, (req, res) => {
  const db = getDb();
  const { name, description, short_desc, category_id, price, compare_price, cost_price,
          stock, gst_percent, weight_grams, tags, is_featured, is_bestseller, is_new,
          meta_title, meta_desc } = req.body;

  if (!name || !price) return err(res, 'name and price are required');

  const id   = uuidv4();
  const slug = toSlug(name);
  const t    = now();

  // Check slug uniqueness
  const exists = db.prepare('SELECT id FROM products WHERE slug=?').get(slug);
  if (exists) return err(res, 'Product with this name already exists', 409);

  db.prepare(`
    INSERT INTO products (id,name,slug,description,short_desc,category_id,price,compare_price,
    cost_price,stock,gst_percent,weight_grams,tags,is_featured,is_bestseller,is_new,
    meta_title,meta_desc,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `).run(id, name, slug, description||null, short_desc||null, category_id||null,
    paise(price), compare_price ? paise(compare_price) : null, cost_price ? paise(cost_price) : null,
    stock||0, gst_percent||18, weight_grams||null, JSON.stringify(tags||[]),
    is_featured?1:0, is_bestseller?1:0, is_new?1:0, meta_title||null, meta_desc||null, t, t);

  const product = db.prepare('SELECT * FROM products WHERE id=?').get(id);
  return ok(res, { product: formatProduct(product, db) }, 201);
});

// ── UPDATE PRODUCT ────────────────────────────────────────────────
router.put('/:id', authenticate, requireAdmin, (req, res) => {
  const db      = getDb();
  const product = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id);
  if (!product) return err(res, 'Product not found', 404);

  const fields  = ['name','description','short_desc','category_id','price','compare_price',
                   'cost_price','stock','gst_percent','weight_grams','tags','is_featured',
                   'is_bestseller','is_new','is_active','meta_title','meta_desc'];
  const updates = [];
  const values  = [];

  fields.forEach(f => {
    if (req.body[f] !== undefined) {
      if (['price','compare_price','cost_price'].includes(f)) {
        updates.push(`${f} = ?`);
        values.push(req.body[f] ? paise(req.body[f]) : null);
      } else if (f === 'tags') {
        updates.push(`${f} = ?`);
        values.push(JSON.stringify(req.body[f]));
      } else {
        updates.push(`${f} = ?`);
        values.push(req.body[f]);
      }
    }
  });
  updates.push('updated_at = ?'); values.push(now());
  values.push(req.params.id);

  db.prepare(`UPDATE products SET ${updates.join(', ')} WHERE id=?`).run(...values);
  return ok(res, { product: formatProduct(db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id), db) });
});

// ── UPDATE STOCK ──────────────────────────────────────────────────
router.patch('/:id/stock', authenticate, requireAdmin, (req, res) => {
  const { stock } = req.body;
  if (stock === undefined) return err(res, 'stock is required');
  const db = getDb();
  db.prepare('UPDATE products SET stock=?, updated_at=? WHERE id=?').run(stock, now(), req.params.id);
  return ok(res, { message: 'Stock updated', stock });
});

// ── DELETE PRODUCT ────────────────────────────────────────────────
router.delete('/:id', authenticate, requireAdmin, (req, res) => {
  const db = getDb();
  db.prepare('UPDATE products SET is_active=0, updated_at=? WHERE id=?').run(now(), req.params.id);
  return ok(res, { message: 'Product deactivated' });
});

module.exports = router;
