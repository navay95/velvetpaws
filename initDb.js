// src/config/initDb.js
// Complete database schema for Velvet Paws
// Run: node src/config/initDb.js

const Database = require('better-sqlite3');
const path = require('path');
require('dotenv').config();

const DB_PATH = process.env.DB_PATH || './velvetpaws.db';

function initDb() {
  const db = new Database(DB_PATH);

  // Enable WAL mode for better performance
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  console.log('🐾 Initializing Velvet Paws database...\n');

  db.exec(`
    -- ═══════════════════════════════════════════
    -- USERS
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS users (
      id           TEXT PRIMARY KEY,
      name         TEXT NOT NULL,
      email        TEXT UNIQUE NOT NULL,
      phone        TEXT,
      password     TEXT NOT NULL,
      role         TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('customer','admin')),
      is_verified  INTEGER NOT NULL DEFAULT 0,
      otp          TEXT,
      otp_expires  INTEGER,
      reset_token  TEXT,
      reset_expires INTEGER,
      avatar_url   TEXT,
      created_at   INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

    -- ═══════════════════════════════════════════
    -- ADDRESSES
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS addresses (
      id           TEXT PRIMARY KEY,
      user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label        TEXT DEFAULT 'Home',
      name         TEXT NOT NULL,
      phone        TEXT NOT NULL,
      line1        TEXT NOT NULL,
      line2        TEXT,
      city         TEXT NOT NULL,
      state        TEXT NOT NULL,
      pincode      TEXT NOT NULL,
      is_default   INTEGER NOT NULL DEFAULT 0,
      created_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE INDEX IF NOT EXISTS idx_addresses_user ON addresses(user_id);

    -- ═══════════════════════════════════════════
    -- CATEGORIES
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS categories (
      id           TEXT PRIMARY KEY,
      name         TEXT NOT NULL,
      slug         TEXT UNIQUE NOT NULL,
      description  TEXT,
      image_url    TEXT,
      parent_id    TEXT REFERENCES categories(id),
      sort_order   INTEGER DEFAULT 0,
      is_active    INTEGER NOT NULL DEFAULT 1,
      created_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );

    -- ═══════════════════════════════════════════
    -- PRODUCTS
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS products (
      id              TEXT PRIMARY KEY,
      name            TEXT NOT NULL,
      slug            TEXT UNIQUE NOT NULL,
      description     TEXT,
      short_desc      TEXT,
      category_id     TEXT REFERENCES categories(id),
      brand           TEXT DEFAULT 'Velvet Paws',
      sku             TEXT UNIQUE,
      price           INTEGER NOT NULL,          -- in paise (₹1 = 100 paise)
      compare_price   INTEGER,                   -- original/crossed price
      cost_price      INTEGER,                   -- for margin tracking
      gst_percent     INTEGER NOT NULL DEFAULT 18,
      stock           INTEGER NOT NULL DEFAULT 0,
      low_stock_alert INTEGER DEFAULT 10,
      weight_grams    INTEGER,
      is_active       INTEGER NOT NULL DEFAULT 1,
      is_featured     INTEGER NOT NULL DEFAULT 0,
      is_bestseller   INTEGER NOT NULL DEFAULT 0,
      is_new          INTEGER NOT NULL DEFAULT 0,
      tags            TEXT,                      -- JSON array
      meta_title      TEXT,
      meta_desc       TEXT,
      created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at      INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE INDEX IF NOT EXISTS idx_products_slug     ON products(slug);
    CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
    CREATE INDEX IF NOT EXISTS idx_products_active   ON products(is_active);

    -- ═══════════════════════════════════════════
    -- PRODUCT VARIANTS (size, scent, etc.)
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS product_variants (
      id           TEXT PRIMARY KEY,
      product_id   TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      name         TEXT NOT NULL,          -- e.g. "250ml · Floral Bloom"
      option1      TEXT,                   -- e.g. "250ml"
      option2      TEXT,                   -- e.g. "Floral Bloom"
      option3      TEXT,
      price        INTEGER,                -- override product price if different
      sku          TEXT,
      stock        INTEGER NOT NULL DEFAULT 0,
      is_default   INTEGER NOT NULL DEFAULT 0,
      created_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants(product_id);

    -- ═══════════════════════════════════════════
    -- PRODUCT IMAGES
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS product_images (
      id           TEXT PRIMARY KEY,
      product_id   TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      url          TEXT NOT NULL,
      alt          TEXT,
      sort_order   INTEGER DEFAULT 0,
      is_primary   INTEGER DEFAULT 0,
      created_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );

    -- ═══════════════════════════════════════════
    -- CARTS (guest + logged in)
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS carts (
      id           TEXT PRIMARY KEY,
      user_id      TEXT REFERENCES users(id) ON DELETE CASCADE,
      session_id   TEXT,                   -- for guest carts
      created_at   INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE INDEX IF NOT EXISTS idx_carts_user    ON carts(user_id);
    CREATE INDEX IF NOT EXISTS idx_carts_session ON carts(session_id);

    CREATE TABLE IF NOT EXISTS cart_items (
      id           TEXT PRIMARY KEY,
      cart_id      TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
      product_id   TEXT NOT NULL REFERENCES products(id),
      variant_id   TEXT REFERENCES product_variants(id),
      quantity     INTEGER NOT NULL DEFAULT 1,
      price        INTEGER NOT NULL,       -- price at time of adding
      created_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );

    -- ═══════════════════════════════════════════
    -- WISHLISTS
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS wishlists (
      id           TEXT PRIMARY KEY,
      user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id   TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      created_at   INTEGER NOT NULL DEFAULT (unixepoch()),
      UNIQUE(user_id, product_id)
    );

    -- ═══════════════════════════════════════════
    -- COUPON CODES
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS coupons (
      id              TEXT PRIMARY KEY,
      code            TEXT UNIQUE NOT NULL,
      type            TEXT NOT NULL CHECK(type IN ('percent','flat','free_shipping')),
      value           INTEGER NOT NULL,     -- percent or paise
      min_order       INTEGER DEFAULT 0,    -- min order value in paise
      max_discount    INTEGER,              -- cap for percent discounts
      uses_total      INTEGER DEFAULT 0,
      uses_per_user   INTEGER DEFAULT 1,
      uses_count      INTEGER DEFAULT 0,
      is_active       INTEGER DEFAULT 1,
      expires_at      INTEGER,
      created_at      INTEGER NOT NULL DEFAULT (unixepoch())
    );

    -- ═══════════════════════════════════════════
    -- ORDERS
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS orders (
      id                TEXT PRIMARY KEY,
      order_number      TEXT UNIQUE NOT NULL,  -- VP-20260001
      user_id           TEXT REFERENCES users(id),
      guest_email       TEXT,
      guest_phone       TEXT,
      status            TEXT NOT NULL DEFAULT 'pending'
                          CHECK(status IN ('pending','confirmed','processing',
                            'shipped','out_for_delivery','delivered',
                            'cancelled','return_requested','returned','refunded')),
      -- Amounts (all in paise)
      subtotal          INTEGER NOT NULL,
      discount          INTEGER DEFAULT 0,
      shipping_charge   INTEGER DEFAULT 0,
      gst_amount        INTEGER DEFAULT 0,
      total             INTEGER NOT NULL,
      -- Address snapshot
      shipping_name     TEXT NOT NULL,
      shipping_phone    TEXT NOT NULL,
      shipping_line1    TEXT NOT NULL,
      shipping_line2    TEXT,
      shipping_city     TEXT NOT NULL,
      shipping_state    TEXT NOT NULL,
      shipping_pincode  TEXT NOT NULL,
      -- Coupon
      coupon_code       TEXT,
      coupon_discount   INTEGER DEFAULT 0,
      -- Payment
      payment_method    TEXT DEFAULT 'razorpay',
      payment_status    TEXT DEFAULT 'pending'
                          CHECK(payment_status IN ('pending','paid','failed','refunded')),
      razorpay_order_id TEXT,
      razorpay_payment_id TEXT,
      -- Shipping
      shiprocket_order_id TEXT,
      tracking_number   TEXT,
      courier_name      TEXT,
      shipped_at        INTEGER,
      delivered_at      INTEGER,
      -- Notes
      customer_note     TEXT,
      admin_note        TEXT,
      invoice_number    TEXT,
      created_at        INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at        INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE INDEX IF NOT EXISTS idx_orders_user    ON orders(user_id);
    CREATE INDEX IF NOT EXISTS idx_orders_status  ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_orders_number  ON orders(order_number);

    CREATE TABLE IF NOT EXISTS order_items (
      id           TEXT PRIMARY KEY,
      order_id     TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id   TEXT NOT NULL,
      variant_id   TEXT,
      product_name TEXT NOT NULL,           -- snapshot
      variant_name TEXT,
      sku          TEXT,
      quantity     INTEGER NOT NULL,
      unit_price   INTEGER NOT NULL,        -- in paise
      total_price  INTEGER NOT NULL,
      gst_percent  INTEGER DEFAULT 18,
      image_url    TEXT
    );

    CREATE TABLE IF NOT EXISTS order_status_history (
      id           TEXT PRIMARY KEY,
      order_id     TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      status       TEXT NOT NULL,
      note         TEXT,
      created_by   TEXT,
      created_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );

    -- ═══════════════════════════════════════════
    -- REVIEWS
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS reviews (
      id           TEXT PRIMARY KEY,
      product_id   TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      user_id      TEXT REFERENCES users(id),
      order_id     TEXT REFERENCES orders(id),
      name         TEXT NOT NULL,
      email        TEXT,
      dog_name     TEXT,
      dog_breed    TEXT,
      rating       INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      title        TEXT,
      body         TEXT NOT NULL,
      is_verified  INTEGER DEFAULT 0,      -- purchased verified
      is_approved  INTEGER DEFAULT 0,
      helpful      INTEGER DEFAULT 0,
      images       TEXT,                   -- JSON array of image URLs
      created_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id);
    CREATE INDEX IF NOT EXISTS idx_reviews_approved ON reviews(is_approved);

    -- ═══════════════════════════════════════════
    -- NEWSLETTER
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS newsletter (
      id           TEXT PRIMARY KEY,
      email        TEXT UNIQUE NOT NULL,
      name         TEXT,
      is_active    INTEGER DEFAULT 1,
      source       TEXT DEFAULT 'website',  -- website, quiz, checkout
      created_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );

    -- ═══════════════════════════════════════════
    -- BANNERS / HOMEPAGE CONTENT
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS banners (
      id           TEXT PRIMARY KEY,
      title        TEXT NOT NULL,
      subtitle     TEXT,
      cta_text     TEXT,
      cta_url      TEXT,
      image_url    TEXT,
      position     TEXT DEFAULT 'hero',
      sort_order   INTEGER DEFAULT 0,
      is_active    INTEGER DEFAULT 1,
      created_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );

    -- ═══════════════════════════════════════════
    -- QUIZ RESULTS (analytics)
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS quiz_results (
      id           TEXT PRIMARY KEY,
      session_id   TEXT,
      user_id      TEXT REFERENCES users(id),
      answers      TEXT NOT NULL,           -- JSON
      routine      TEXT NOT NULL,
      converted    INTEGER DEFAULT 0,       -- did they purchase after quiz
      created_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );

    -- ═══════════════════════════════════════════
    -- SEARCH LOG (for analytics)
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS search_log (
      id           TEXT PRIMARY KEY,
      query        TEXT NOT NULL,
      results      INTEGER DEFAULT 0,
      user_id      TEXT REFERENCES users(id),
      created_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );

    -- ═══════════════════════════════════════════
    -- SETTINGS (key-value store)
    -- ═══════════════════════════════════════════
    CREATE TABLE IF NOT EXISTS settings (
      key          TEXT PRIMARY KEY,
      value        TEXT NOT NULL,
      updated_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );
  `);

  // Default settings
  const insertSetting = db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`
  );
  const defaults = [
    ['free_shipping_threshold', '99900'],   // ₹999 in paise
    ['standard_shipping_charge', '7900'],   // ₹79
    ['express_shipping_charge', '14900'],   // ₹149
    ['gst_percent', '18'],
    ['currency', 'INR'],
    ['currency_symbol', '₹'],
    ['store_name', 'Velvet Paws'],
    ['store_email', 'hello@velvetpaws.in'],
    ['store_phone', '+91 80 4567 8900'],
    ['order_prefix', 'VP'],
    ['maintenance_mode', '0'],
  ];
  defaults.forEach(([k, v]) => insertSetting.run(k, v));

  console.log('✅ Tables created');
  console.log('✅ Default settings inserted');
  console.log('\n🎉 Database initialized at:', DB_PATH);
  console.log('\nNext step: node src/config/seedDb.js\n');

  db.close();
}

initDb();
