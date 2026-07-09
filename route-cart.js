// src/routes/cart.js  — FIXED
const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../config/db');
const { optionalAuth } = require('../middleware/auth');
const { ok, err, now } = require('../utils/helpers');

router.use(optionalAuth);

function getOrCreateCart(db, userId, sessionId) {
  let cart;
  if (userId) {
    cart = db.prepare('SELECT * FROM carts WHERE user_id=?').get(userId);
    if (!cart) {
      const id = uuidv4();
      db.prepare('INSERT INTO carts (id,user_id,created_at,updated_at) VALUES (?,?,?,?)').run(id, userId, now(), now());
      cart = db.prepare('SELECT * FROM carts WHERE id=?').get(id);
    }
  } else {
    if (!sessionId) return null;
    cart = db.prepare('SELECT * FROM carts WHERE session_id=?').get(sessionId);
    if (!cart) {
      const id = uuidv4();
      db.prepare('INSERT INTO carts (id,session_id,created_at,updated_at) VALUES (?,?,?,?)').run(id, sessionId, now(), now());
      cart = db.prepare('SELECT * FROM carts WHERE id=?').get(id);
    }
  }
  return cart;
}

function buildCartResponse(db, cartId) {
  const rows = db.prepare(`
    SELECT ci.id, ci.cart_id, ci.product_id, ci.variant_id, ci.quantity,
           ci.price as price_paise,
           p.name  as product_name, p.slug as product_slug, p.stock as product_stock,
           pv.name as variant_name,
           pi.url  as image_url
    FROM cart_items ci
    JOIN products p  ON ci.product_id = p.id
    LEFT JOIN product_variants pv ON ci.variant_id = pv.id
    LEFT JOIN product_images   pi ON pi.product_id = p.id AND pi.is_primary = 1
    WHERE ci.cart_id = ?
  `).all(cartId);

  const items = rows.map(i => ({
    id:           i.id,
    cart_id:      i.cart_id,
    product_id:   i.product_id,
    variant_id:   i.variant_id,
    quantity:     i.quantity,
    product_name: i.product_name,
    product_slug: i.product_slug,
    variant_name: i.variant_name,
    image_url:    i.image_url,
    // FIX: api.js reads item.total_price — expose both line_total AND total_price
    price:        i.price_paise / 100,
    line_total:   (i.price_paise * i.quantity) / 100,
    total_price:  (i.price_paise * i.quantity) / 100,  // FIX: alias api.js expects
  }));

  const subtotal = items.reduce((s, i) => s + i.total_price, 0);
  const count    = items.reduce((s, i) => s + i.quantity,    0);

  return { cartId, items, subtotal, count };
}

// ── GET CART ──────────────────────────────────────────────────────
router.get('/', (req, res) => {
  const db        = getDb();
  const sessionId = req.headers['x-session-id'] || req.query.session_id;
  const cart      = getOrCreateCart(db, req.user?.id, sessionId);
  if (!cart) return ok(res, { cartId: null, items: [], subtotal: 0, count: 0 });
  return ok(res, buildCartResponse(db, cart.id));
});

// ── ADD TO CART ───────────────────────────────────────────────────
router.post('/add', (req, res) => {
  const { productId, variantId, quantity = 1 } = req.body;
  if (!productId) return err(res, 'productId is required');

  const db        = getDb();
  const sessionId = req.headers['x-session-id'] || req.body.sessionId;
  const cart      = getOrCreateCart(db, req.user?.id, sessionId);
  if (!cart) return err(res, 'Session ID required for guest cart');

  const product = db.prepare('SELECT price, stock FROM products WHERE id=? AND is_active=1').get(productId);
  if (!product)       return err(res, 'Product not found', 404);
  if (product.stock < 1) return err(res, 'Out of stock');

  let price = product.price;
  if (variantId) {
    const variant = db.prepare('SELECT price, stock FROM product_variants WHERE id=? AND product_id=?').get(variantId, productId);
    if (!variant) return err(res, 'Variant not found', 404);
    if (variant.stock < quantity) return err(res, 'Not enough stock for this variant');
    if (variant.price) price = variant.price;
  }

  const existing = db.prepare(
    'SELECT * FROM cart_items WHERE cart_id=? AND product_id=? AND (variant_id=? OR (variant_id IS NULL AND ? IS NULL))'
  ).get(cart.id, productId, variantId||null, variantId||null);

  if (existing) {
    db.prepare('UPDATE cart_items SET quantity=? WHERE id=?').run(existing.quantity + quantity, existing.id);
  } else {
    db.prepare('INSERT INTO cart_items (id,cart_id,product_id,variant_id,quantity,price,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(uuidv4(), cart.id, productId, variantId||null, quantity, price, now());
  }
  db.prepare('UPDATE carts SET updated_at=? WHERE id=?').run(now(), cart.id);

  return ok(res, buildCartResponse(db, cart.id));
});

// ── UPDATE QUANTITY ───────────────────────────────────────────────
router.put('/item/:itemId', (req, res) => {
  const quantity = parseInt(req.body.quantity);
  if (isNaN(quantity) || quantity < 0) return err(res, 'Valid quantity required');

  const db   = getDb();
  const item = db.prepare('SELECT * FROM cart_items WHERE id=?').get(req.params.itemId);
  if (!item) return err(res, 'Cart item not found', 404);

  if (quantity === 0) {
    db.prepare('DELETE FROM cart_items WHERE id=?').run(req.params.itemId);
  } else {
    db.prepare('UPDATE cart_items SET quantity=? WHERE id=?').run(quantity, req.params.itemId);
  }
  return ok(res, buildCartResponse(db, item.cart_id));
});

// ── REMOVE ITEM ───────────────────────────────────────────────────
router.delete('/item/:itemId', (req, res) => {
  const db   = getDb();
  const item = db.prepare('SELECT * FROM cart_items WHERE id=?').get(req.params.itemId);
  if (!item) return err(res, 'Cart item not found', 404);
  db.prepare('DELETE FROM cart_items WHERE id=?').run(req.params.itemId);
  return ok(res, buildCartResponse(db, item.cart_id));
});

// ── CLEAR CART ────────────────────────────────────────────────────
router.delete('/clear', (req, res) => {
  const db        = getDb();
  const sessionId = req.headers['x-session-id'];
  const cart      = req.user?.id
    ? db.prepare('SELECT id FROM carts WHERE user_id=?').get(req.user.id)
    : db.prepare('SELECT id FROM carts WHERE session_id=?').get(sessionId);
  if (!cart) return ok(res, { message: 'Cart already empty' });
  db.prepare('DELETE FROM cart_items WHERE cart_id=?').run(cart.id);
  return ok(res, { cartId: cart.id, items: [], subtotal: 0, count: 0 });
});

// ── MERGE GUEST CART ──────────────────────────────────────────────
router.post('/merge', (req, res) => {
  const { sessionId } = req.body;
  if (!req.user)    return err(res, 'Authentication required', 401);
  if (!sessionId)   return err(res, 'sessionId required');

  const db        = getDb();
  const guestCart = db.prepare('SELECT * FROM carts WHERE session_id=?').get(sessionId);
  if (!guestCart) return ok(res, { message: 'No guest cart to merge' });

  let userCart = db.prepare('SELECT * FROM carts WHERE user_id=?').get(req.user.id);
  if (!userCart) {
    db.prepare('UPDATE carts SET user_id=?, session_id=NULL, updated_at=? WHERE id=?')
      .run(req.user.id, now(), guestCart.id);
    return ok(res, buildCartResponse(db, guestCart.id));
  }

  const guestItems = db.prepare('SELECT * FROM cart_items WHERE cart_id=?').all(guestCart.id);
  guestItems.forEach(gi => {
    const ex = db.prepare(
      'SELECT * FROM cart_items WHERE cart_id=? AND product_id=? AND (variant_id=? OR (variant_id IS NULL AND ? IS NULL))'
    ).get(userCart.id, gi.product_id, gi.variant_id, gi.variant_id);
    if (ex) {
      db.prepare('UPDATE cart_items SET quantity=? WHERE id=?').run(ex.quantity + gi.quantity, ex.id);
    } else {
      db.prepare('INSERT INTO cart_items (id,cart_id,product_id,variant_id,quantity,price,created_at) VALUES (?,?,?,?,?,?,?)')
        .run(uuidv4(), userCart.id, gi.product_id, gi.variant_id, gi.quantity, gi.price, now());
    }
  });
  db.prepare('DELETE FROM carts WHERE id=?').run(guestCart.id);
  return ok(res, buildCartResponse(db, userCart.id));
});

module.exports = router;