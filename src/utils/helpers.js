// src/utils/helpers.js
const crypto = require('crypto');
const jwt    = require('jsonwebtoken');
const { getDb } = require('../config/db');

// ── RESPONSE HELPERS ──────────────────────────────────────────────
const ok  = (res, data, status = 200) => res.status(status).json(data);
const err = (res, message, status = 400) => res.status(status).json({ error: message });

// ── JWT ───────────────────────────────────────────────────────────
function signToken(userId) {
  return jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
}
function signRefreshToken(userId) {
  return jwt.sign({ id: userId, type: 'refresh' }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
  });
}

// ── AMOUNTS ───────────────────────────────────────────────────────
const paise   = (rupees) => Math.round(rupees * 100);
const rupees  = (p)      => p / 100;
const fmtRs   = (p)      => `₹${(p / 100).toLocaleString('en-IN')}`;

// ── ORDER NUMBERS ─────────────────────────────────────────────────
function nextOrderNumber() {
  const db = getDb();
  const prefix = (db.prepare("SELECT value FROM settings WHERE key='order_prefix'").get()?.value) || 'VP';
  const last = db.prepare("SELECT order_number FROM orders ORDER BY rowid DESC LIMIT 1").get();
  let seq = 1;
  if (last) {
    const parts = last.order_number.split('-');
    seq = (parseInt(parts[parts.length - 1]) || 0) + 1;
  }
  const year = new Date().getFullYear();
  return `${prefix}-${year}${String(seq).padStart(4, '0')}`;
}

// ── PAGINATION ────────────────────────────────────────────────────
function paginate(req) {
  const page  = Math.max(1, parseInt(req.query.page)  || 1);
  const limit = Math.min(100, parseInt(req.query.limit) || 20);
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}
function paginatedResponse(data, total, page, limit) {
  return {
    data,
    pagination: {
      total,
      page,
      limit,
      pages: Math.ceil(total / limit),
      hasNext: page * limit < total,
      hasPrev: page > 1,
    },
  };
}

// ── OTP ───────────────────────────────────────────────────────────
function generateOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

// ── RANDOM TOKEN ──────────────────────────────────────────────────
function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

// ── SLUG ─────────────────────────────────────────────────────────
function toSlug(str) {
  return str.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

// ── GST CALCULATION ───────────────────────────────────────────────
function calcGst(amountPaise, gstPercent = 18) {
  // Inclusive GST breakdown
  const gst = Math.round(amountPaise - (amountPaise / (1 + gstPercent / 100)));
  const base = amountPaise - gst;
  return { base, cgst: Math.round(gst / 2), sgst: Math.round(gst / 2), total: gst };
}

// ── SHIPPING COST ─────────────────────────────────────────────────
function calcShipping(subtotalPaise, express = false) {
  const db = getDb();
  const getVal = (key) => parseInt(db.prepare("SELECT value FROM settings WHERE key=?").get(key)?.value || '0');
  const threshold = getVal('free_shipping_threshold'); // default 99900
  if (!express && subtotalPaise >= threshold) return 0;
  return express ? getVal('express_shipping_charge') : getVal('standard_shipping_charge');
}

// ── UNIX TIMESTAMP ────────────────────────────────────────────────
const now = () => Math.floor(Date.now() / 1000);
const fromUnix = (ts) => ts ? new Date(ts * 1000).toISOString() : null;

module.exports = {
  ok, err,
  signToken, signRefreshToken,
  paise, rupees, fmtRs,
  nextOrderNumber,
  paginate, paginatedResponse,
  generateOtp, randomToken, toSlug,
  calcGst, calcShipping,
  now, fromUnix,
};
