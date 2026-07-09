// src/routes/admin.js
const router = require('express').Router();
const { getDb } = require('../config/db');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { ok, err, now, paginate, paginatedResponse } = require('../utils/helpers');

router.use(authenticate, requireAdmin);

// ── DASHBOARD STATS ───────────────────────────────────────────────
router.get('/dashboard', (req, res) => {
  const db  = getDb();
  const t   = now();
  const d7  = t - 7  * 86400;
  const d30 = t - 30 * 86400;
  const d1  = t - 86400;

  // Revenue
  const rev30 = db.prepare("SELECT COALESCE(SUM(total),0) as r FROM orders WHERE payment_status='paid' AND created_at >= ?").get(d30).r;
  const rev7  = db.prepare("SELECT COALESCE(SUM(total),0) as r FROM orders WHERE payment_status='paid' AND created_at >= ?").get(d7).r;

  // Orders
  const orders30     = db.prepare("SELECT COUNT(*) as n FROM orders WHERE created_at >= ?").get(d30).n;
  const ordersPending = db.prepare("SELECT COUNT(*) as n FROM orders WHERE status='pending'").get().n;
  const ordersToday  = db.prepare("SELECT COUNT(*) as n FROM orders WHERE created_at >= ?").get(d1).n;

  // Customers
  const customers    = db.prepare("SELECT COUNT(*) as n FROM users WHERE role='customer'").get().n;
  const newCustomers = db.prepare("SELECT COUNT(*) as n FROM users WHERE role='customer' AND created_at >= ?").get(d30).n;

  // Products
  const totalProducts = db.prepare("SELECT COUNT(*) as n FROM products WHERE is_active=1").get().n;
  const lowStock      = db.prepare("SELECT COUNT(*) as n FROM products WHERE is_active=1 AND stock <= low_stock_alert AND stock > 0").get().n;
  const outOfStock    = db.prepare("SELECT COUNT(*) as n FROM products WHERE is_active=1 AND stock=0").get().n;

  // Recent orders
  const recentOrders = db.prepare(`
    SELECT id, order_number, status, total, payment_status, created_at,
           shipping_name as customer_name
    FROM orders ORDER BY created_at DESC LIMIT 10
  `).all().map(o => ({ ...o, total: o.total/100 }));

  // Revenue by day (last 7 days)
  const dailyRevenue = [];
  for (let i = 6; i >= 0; i--) {
    const dayStart = t - i*86400 - (t % 86400);
    const dayEnd   = dayStart + 86400;
    const r = db.prepare("SELECT COALESCE(SUM(total),0) as r, COUNT(*) as n FROM orders WHERE payment_status='paid' AND created_at >= ? AND created_at < ?").get(dayStart, dayEnd);
    const date = new Date(dayStart * 1000);
    dailyRevenue.push({
      date: date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }),
      revenue: r.r / 100,
      orders: r.n,
    });
  }

  // Top products
  const topProducts = db.prepare(`
    SELECT p.name, p.slug, SUM(oi.quantity) as sold, SUM(oi.total_price) as revenue
    FROM order_items oi
    JOIN products p ON oi.product_id = p.id
    JOIN orders o ON oi.order_id = o.id
    WHERE o.payment_status='paid' AND o.created_at >= ?
    GROUP BY p.id ORDER BY sold DESC LIMIT 5
  `).all(d30).map(p => ({ ...p, revenue: p.revenue/100 }));

  return ok(res, {
    revenue:   { last30Days: rev30/100, last7Days: rev7/100 },
    orders:    { last30Days: orders30, pending: ordersPending, today: ordersToday },
    customers: { total: customers, newLast30Days: newCustomers },
    products:  { total: totalProducts, lowStock, outOfStock },
    recentOrders,
    dailyRevenue,
    topProducts,
  });
});

// ── INVENTORY ─────────────────────────────────────────────────────
router.get('/inventory', (req, res) => {
  const db   = getDb();
  const { page, limit, offset } = paginate(req);
  const filter = req.query.filter; // low_stock | out_of_stock

  let where = 'p.is_active=1';
  if (filter === 'low_stock')   where += ' AND p.stock <= p.low_stock_alert AND p.stock > 0';
  if (filter === 'out_of_stock') where += ' AND p.stock = 0';

  const total = db.prepare(`SELECT COUNT(*) as n FROM products p WHERE ${where}`).get().n;
  const rows  = db.prepare(`
    SELECT p.id, p.name, p.slug, p.sku, p.stock, p.low_stock_alert, p.price,
           c.name as category
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    WHERE ${where}
    ORDER BY p.stock ASC LIMIT ? OFFSET ?
  `).all(limit, offset);

  return ok(res, paginatedResponse(rows.map(p => ({ ...p, price: p.price/100 })), total, page, limit));
});

// ── CUSTOMERS LIST ────────────────────────────────────────────────
router.get('/customers', (req, res) => {
  const db = getDb();
  const { page, limit, offset } = paginate(req);
  const q  = req.query.q;

  const where  = q ? "WHERE role='customer' AND (name LIKE ? OR email LIKE ?)" : "WHERE role='customer'";
  const params = q ? [`%${q}%`, `%${q}%`] : [];

  const total = db.prepare(`SELECT COUNT(*) as n FROM users ${where}`).get(...params).n;
  const rows  = db.prepare(`
    SELECT u.id, u.name, u.email, u.phone, u.created_at,
           COUNT(o.id) as order_count,
           COALESCE(SUM(o.total),0) as lifetime_value
    FROM users u
    LEFT JOIN orders o ON o.user_id = u.id AND o.payment_status='paid'
    ${where}
    GROUP BY u.id
    ORDER BY u.created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  return ok(res, paginatedResponse(rows.map(r => ({ ...r, lifetime_value: r.lifetime_value/100 })), total, page, limit));
});

// ── REVIEWS QUEUE ─────────────────────────────────────────────────
router.get('/reviews', (req, res) => {
  const db = getDb();
  const pending = db.prepare(`
    SELECT r.*, p.name as product_name
    FROM reviews r
    JOIN products p ON r.product_id = p.id
    WHERE r.is_approved = 0
    ORDER BY r.created_at ASC
  `).all();
  return ok(res, { reviews: pending, total: pending.length });
});

// ── SEARCH ANALYTICS ──────────────────────────────────────────────
router.get('/analytics/search', (req, res) => {
  const db = getDb();
  const top = db.prepare(`
    SELECT query, COUNT(*) as searches, ROUND(AVG(results),0) as avg_results
    FROM search_log
    WHERE created_at > ?
    GROUP BY query ORDER BY searches DESC LIMIT 20
  `).all(now() - 2592000); // 30 days
  return ok(res, { topSearches: top });
});

// ── SETTINGS ──────────────────────────────────────────────────────
router.get('/settings', (req, res) => {
  const db       = getDb();
  const settings = db.prepare('SELECT key, value FROM settings').all();
  const obj      = Object.fromEntries(settings.map(s => [s.key, s.value]));
  return ok(res, { settings: obj });
});

router.put('/settings', (req, res) => {
  const db     = getDb();
  const update = db.prepare('INSERT OR REPLACE INTO settings (key,value,updated_at) VALUES (?,?,?)');
  const upsert = db.transaction((entries) => {
    entries.forEach(([k, v]) => update.run(k, String(v), now()));
  });
  upsert(Object.entries(req.body));
  return ok(res, { message: 'Settings updated' });
});

// ── NEWSLETTER STATS ──────────────────────────────────────────────
router.get('/newsletter', (req, res) => {
  const db    = getDb();
  const total = db.prepare("SELECT COUNT(*) as n FROM newsletter WHERE is_active=1").get().n;
  const bySource = db.prepare("SELECT source, COUNT(*) as n FROM newsletter WHERE is_active=1 GROUP BY source").all();
  return ok(res, { total, bySource });
});

module.exports = router;
