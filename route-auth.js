// src/routes/auth.js
const router = require('express').Router();
const { body, validationResult } = require('express-validator');
const bcrypt    = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { getDb }  = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { ok, err, signToken, signRefreshToken, generateOtp, randomToken, now } = require('../utils/helpers');
const { sendOtp, sendWelcome, sendPasswordReset } = require('../utils/email');

// ── REGISTER ──────────────────────────────────────────────────────
router.post('/register',
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
  body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const { name, email, password, phone } = req.body;
    const db = getDb();

    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (exists) return err(res, 'Email already registered', 409);

    const hashed = await bcrypt.hash(password, 12);
    const otp    = generateOtp();
    const id     = uuidv4();

    db.prepare(`
      INSERT INTO users (id,name,email,phone,password,otp,otp_expires,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?)
    `).run(id, name, email, phone||null, hashed, otp, now() + 600, now(), now());

    await sendOtp(email, name, otp);

    return ok(res, {
      message: 'Account created! Check your email for a verification code.',
      userId: id,
    }, 201);
  }
);

// ── VERIFY OTP ────────────────────────────────────────────────────
router.post('/verify-otp', async (req, res) => {
  const { userId, otp } = req.body;
  if (!userId || !otp) return err(res, 'userId and otp are required');

  const db   = getDb();
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user)          return err(res, 'User not found', 404);
  if (user.is_verified) return err(res, 'Already verified');
  if (user.otp !== otp) return err(res, 'Invalid OTP');
  if (now() > user.otp_expires) return err(res, 'OTP expired. Request a new one.');

  db.prepare('UPDATE users SET is_verified=1, otp=NULL, otp_expires=NULL, updated_at=? WHERE id=?')
    .run(now(), userId);

  await sendWelcome(user.email, user.name);

  const token = signToken(userId);
  return ok(res, { message: 'Email verified!', token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

// ── RESEND OTP ────────────────────────────────────────────────────
router.post('/resend-otp', async (req, res) => {
  const { userId } = req.body;
  if (!userId) return err(res, 'userId is required');

  const db   = getDb();
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) return err(res, 'User not found', 404);
  if (user.is_verified) return err(res, 'Already verified');

  const otp = generateOtp();
  db.prepare('UPDATE users SET otp=?, otp_expires=?, updated_at=? WHERE id=?')
    .run(otp, now() + 600, now(), userId);

  await sendOtp(user.email, user.name, otp);
  return ok(res, { message: 'New OTP sent to your email.' });
});

// ── LOGIN ─────────────────────────────────────────────────────────
router.post('/login',
  body('email').isEmail().normalizeEmail(),
  body('password').notEmpty(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const { email, password } = req.body;
    const db   = getDb();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);

    if (!user) return err(res, 'Invalid email or password', 401);

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return err(res, 'Invalid email or password', 401);

    if (!user.is_verified) {
      const otp = generateOtp();
      db.prepare('UPDATE users SET otp=?, otp_expires=?, updated_at=? WHERE id=?')
        .run(otp, now() + 600, now(), user.id);
      await sendOtp(user.email, user.name, otp);
      return err(res, 'Email not verified. A new OTP has been sent.', 403);
    }

    const token        = signToken(user.id);
    const refreshToken = signRefreshToken(user.id);

    return ok(res, {
      token,
      refreshToken,
      user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role },
    });
  }
);

// ── FORGOT PASSWORD ───────────────────────────────────────────────
router.post('/forgot-password',
  body('email').isEmail().normalizeEmail(),
  async (req, res) => {
    const { email } = req.body;
    const db   = getDb();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);

    // Always return success to prevent email enumeration
    if (!user) return ok(res, { message: 'If that email exists, a reset link has been sent.' });

    const token = randomToken();
    db.prepare('UPDATE users SET reset_token=?, reset_expires=?, updated_at=? WHERE id=?')
      .run(token, now() + 3600, now(), user.id);

    await sendPasswordReset(user.email, user.name, token);
    return ok(res, { message: 'If that email exists, a reset link has been sent.' });
  }
);

// ── RESET PASSWORD ────────────────────────────────────────────────
router.post('/reset-password',
  body('token').notEmpty(),
  body('password').isLength({ min: 8 }),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const { token, password } = req.body;
    const db   = getDb();
    const user = db.prepare('SELECT * FROM users WHERE reset_token = ?').get(token);

    if (!user || now() > user.reset_expires) return err(res, 'Invalid or expired reset link');

    const hashed = await bcrypt.hash(password, 12);
    db.prepare('UPDATE users SET password=?, reset_token=NULL, reset_expires=NULL, updated_at=? WHERE id=?')
      .run(hashed, now(), user.id);

    return ok(res, { message: 'Password updated. You can now log in.' });
  }
);

// ── REFRESH TOKEN ─────────────────────────────────────────────────
router.post('/refresh', async (req, res) => {
  const { refreshToken } = req.body;
  if (!refreshToken) return err(res, 'Refresh token required');

  try {
    const jwt  = require('jsonwebtoken');
    const payload = jwt.verify(refreshToken, process.env.JWT_SECRET);
    if (payload.type !== 'refresh') return err(res, 'Invalid token type', 401);

    const db   = getDb();
    const user = db.prepare('SELECT id FROM users WHERE id = ?').get(payload.id);
    if (!user) return err(res, 'User not found', 401);

    const { signToken: sign } = require('../utils/helpers');
    return ok(res, { token: sign(user.id) });
  } catch {
    return err(res, 'Invalid or expired refresh token', 401);
  }
});

// ── ME ────────────────────────────────────────────────────────────
router.get('/me', authenticate, (req, res) => {
  const db   = getDb();
  const user = db.prepare('SELECT id,name,email,phone,role,is_verified,avatar_url,created_at FROM users WHERE id=?').get(req.user.id);
  return ok(res, { user });
});

module.exports = router;
