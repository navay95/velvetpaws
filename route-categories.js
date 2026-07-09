// src/routes/categories.js
const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../config/db');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { ok, err, toSlug, now } = require('../utils/helpers');

router.get('/', (req, res) => {
  const db   = getDb();
  const cats = db.prepare('SELECT * FROM categories WHERE is_active=1 ORDER BY sort_order, name').all();
  // Attach product count
  const result = cats.map(c => ({
    ...c,
    product_count: db.prepare('SELECT COUNT(*) as n FROM products WHERE category_id=? AND is_active=1').get(c.id).n,
  }));
  return ok(res, { categories: result });
});

router.get('/:slug', (req, res) => {
  const db  = getDb();
  const cat = db.prepare('SELECT * FROM categories WHERE slug=? AND is_active=1').get(req.params.slug);
  if (!cat) return err(res, 'Category not found', 404);
  return ok(res, { category: cat });
});

router.post('/', authenticate, requireAdmin, (req, res) => {
  const { name, description, image_url, parent_id, sort_order } = req.body;
  if (!name) return err(res, 'name is required');
  const db = getDb();
  const id = uuidv4();
  db.prepare('INSERT INTO categories (id,name,slug,description,image_url,parent_id,sort_order,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, name, toSlug(name), description||null, image_url||null, parent_id||null, sort_order||0, now());
  return ok(res, { category: db.prepare('SELECT * FROM categories WHERE id=?').get(id) }, 201);
});

router.put('/:id', authenticate, requireAdmin, (req, res) => {
  const { name, description, image_url, sort_order, is_active } = req.body;
  const db = getDb();
  db.prepare('UPDATE categories SET name=COALESCE(?,name), description=COALESCE(?,description), image_url=COALESCE(?,image_url), sort_order=COALESCE(?,sort_order), is_active=COALESCE(?,is_active) WHERE id=?')
    .run(name||null, description||null, image_url||null, sort_order??null, is_active??null, req.params.id);
  return ok(res, { category: db.prepare('SELECT * FROM categories WHERE id=?').get(req.params.id) });
});

module.exports = router;
