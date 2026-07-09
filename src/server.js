// src/server.js — Velvet Paws Backend v1.3
require('dotenv').config();
require('express-async-errors');

const express     = require('express');
const cors        = require('cors');
const helmet      = require('helmet');
const morgan      = require('morgan');
const compression = require('compression');
const rateLimit   = require('express-rate-limit');
const path        = require('path');
const fs          = require('fs');

// ── ROUTES ────────────────────────────────────────────────────────
const authRoutes       = require('./routes/auth');
const productRoutes    = require('./routes/products');
const categoryRoutes   = require('./routes/categories');
const cartRoutes       = require('./routes/cart');
const wishlistRoutes   = require('./routes/wishlist');
const orderRoutes      = require('./routes/orders');
const paymentRoutes    = require('./routes/payments');
const reviewRoutes     = require('./routes/reviews');
const userRoutes       = require('./routes/users');
const searchRoutes     = require('./routes/search');
const couponRoutes     = require('./routes/coupons');
const newsletterRoutes = require('./routes/newsletter');
const adminRoutes      = require('./routes/admin');
const uploadRoutes     = require('./routes/uploads');
const contactRoutes    = require('./routes/contact');

const { errorHandler } = require('./middleware/errorHandler');

const app  = express();
const PORT = process.env.PORT || 4000;

// __dirname = /paw/src  →  ROOT = /paw
const ROOT        = path.join(__dirname, '..');
const uploadDir   = path.join(ROOT, 'uploads');
const logDir      = path.join(ROOT, 'logs');
const frontendDir = path.join(ROOT, 'public');

[uploadDir, logDir].forEach(d => {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
});

// ── HELMET — relaxed CSP so our HTML pages work ───────────────────
// FIX: Default helmet blocks ALL inline scripts and Google Fonts.
// Our pages use inline <script> tags and onclick handlers everywhere,
// plus Google Fonts. We must explicitly allow these.
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      'default-src':     ["'self'"],
      'script-src':      ["'self'", "'unsafe-inline'"],    // allow inline JS
      'script-src-attr': ["'unsafe-inline'"],              // allow onclick=
      'style-src':       ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      'font-src':        ["'self'", "https://fonts.gstatic.com", "data:"],
      'img-src':         ["'self'", "data:", "https:", "blob:"],
      'connect-src':     ["'self'", "http://localhost:4000", "https://velvetpaws.in",
                          "https://api.razorpay.com", "https://wa.me"],
      'frame-src':       ["'self'", "https://api.razorpay.com"],
      'object-src':      ["'none'"],
      'base-uri':        ["'self'"],
    },
  },
}));

app.use(compression());

// ── CORS ──────────────────────────────────────────────────────────
const allowedOrigins = [
  process.env.FRONTEND_URL || 'http://localhost:3000',
  'http://localhost:5500',
  'http://127.0.0.1:5500',
  'http://localhost:4000',
  'http://127.0.0.1:4000',
  'https://velvetpaws.in',
  'https://www.velvetpaws.in',
];
app.use(cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.includes(origin)) cb(null, true);
    else cb(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));

// ── BODY PARSING ─────────────────────────────────────────────────
// Razorpay webhook needs raw body for signature verification
app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ── LOGGING ──────────────────────────────────────────────────────
const accessLog = fs.createWriteStream(path.join(logDir, 'access.log'), { flags: 'a' });
app.use(morgan('combined', { stream: accessLog }));
if (process.env.NODE_ENV !== 'production') app.use(morgan('dev'));

// ── STATIC FILES ─────────────────────────────────────────────────
app.use('/uploads', express.static(uploadDir));
if (fs.existsSync(frontendDir)) {
  app.use(express.static(frontendDir));
} else {
  console.warn('⚠️  /public folder not found at:', frontendDir);
}

// ── RATE LIMITING ────────────────────────────────────────────────
app.use('/api', rateLimit({
  windowMs: 15 * 60 * 1000, max: 300,
  standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
}));
app.use('/api/auth/login',    rateLimit({ windowMs: 60000, max: 10, message: { error: 'Too many auth attempts.' } }));
app.use('/api/auth/register', rateLimit({ windowMs: 60000, max: 10, message: { error: 'Too many auth attempts.' } }));

// ── HEALTH CHECK ─────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({
    status: 'ok', app: 'Velvet Paws API', version: '1.3.0',
    time: new Date().toISOString(), env: process.env.NODE_ENV,
    publicExists: fs.existsSync(frontendDir),
    indexExists:  fs.existsSync(path.join(frontendDir, 'index.html')),
  });
});

// ── API ROUTES ────────────────────────────────────────────────────
app.use('/api/auth',       authRoutes);
app.use('/api/search',     searchRoutes);
app.use('/api/products',   productRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/cart',       cartRoutes);
app.use('/api/wishlist',   wishlistRoutes);
app.use('/api/orders',     orderRoutes);
app.use('/api/payments',   paymentRoutes);
app.use('/api/reviews',    reviewRoutes);
app.use('/api/users',      userRoutes);
app.use('/api/coupons',    couponRoutes);
app.use('/api/newsletter', newsletterRoutes);
app.use('/api/contact',    contactRoutes);
app.use('/api/admin',      adminRoutes);
app.use('/api/uploads',    uploadRoutes);

// ── API 404 ───────────────────────────────────────────────────────
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API route not found', path: req.path });
});

// ── FALLBACK: serve index.html for all non-API routes ────────────
app.get('*', (req, res) => {
  const indexPath = path.join(frontendDir, 'index.html');
  if (fs.existsSync(indexPath)) return res.sendFile(indexPath);
  res.status(404).send(`
    <h2 style="font-family:sans-serif">Setup needed</h2>
    <p>HTML files must be in the <strong>/public</strong> folder.</p>
    <p>Checked: <code>${indexPath}</code></p>
  `);
});

// ── ERROR HANDLER — must be last ────────────────────────────────
app.use(errorHandler);

// ── START ────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log('\n╔══════════════════════════════════════════╗');
  console.log('║   🐾  Velvet Paws Backend v1.3           ║');
  console.log('╠══════════════════════════════════════════╣');
  console.log(`║   http://localhost:${PORT}                   ║`);
  console.log(`║   Public : ${fs.existsSync(frontendDir)                          ? '✅ found ' : '❌ MISSING'}                 ║`);
  console.log(`║   index  : ${fs.existsSync(path.join(frontendDir,'index.html'))  ? '✅ found ' : '❌ MISSING'}                 ║`);
  console.log('╚══════════════════════════════════════════╝\n');
});

module.exports = app;