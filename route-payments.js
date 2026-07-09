// src/routes/payments.js
const router  = require('express').Router();
const crypto  = require('crypto');
const Razorpay = require('razorpay');
const { getDb } = require('../config/db');
const { authenticate, optionalAuth } = require('../middleware/auth');
const { ok, err, now } = require('../utils/helpers');

function getRazorpay() {
  if (!process.env.RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID.includes('XXXX')) {
    throw new Error('Razorpay credentials not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to .env');
  }
  return new Razorpay({
    key_id:     process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
}

// ── CREATE RAZORPAY ORDER ─────────────────────────────────────────
// Call this AFTER placing the order to get a Razorpay order ID
// POST /api/payments/create { orderId }
router.post('/create', optionalAuth, async (req, res) => {
  const { orderId } = req.body;
  if (!orderId) return err(res, 'orderId required');

  const db    = getDb();
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
  if (!order) return err(res, 'Order not found', 404);
  if (order.payment_status === 'paid') return err(res, 'Order already paid');

  // Auth check
  if (order.user_id && req.user?.id !== order.user_id && req.user?.role !== 'admin') {
    return err(res, 'Unauthorized', 403);
  }

  try {
    const razorpay     = getRazorpay();
    const rzpOrder     = await razorpay.orders.create({
      amount:   order.total,           // already in paise
      currency: 'INR',
      receipt:  order.order_number,
      notes:    { velvetpaws_order_id: order.id, order_number: order.order_number },
    });

    db.prepare('UPDATE orders SET razorpay_order_id=?, updated_at=? WHERE id=?')
      .run(rzpOrder.id, now(), orderId);

    return ok(res, {
      razorpayOrderId: rzpOrder.id,
      amount:          rzpOrder.amount,
      currency:        rzpOrder.currency,
      keyId:           process.env.RAZORPAY_KEY_ID,
      orderNumber:     order.order_number,
      prefill: {
        name:  order.shipping_name,
        email: db.prepare('SELECT email FROM users WHERE id=?').get(order.user_id)?.email || order.guest_email || '',
        contact: order.shipping_phone,
      },
    });
  } catch (e) {
    console.error('[Razorpay create error]', e.message);
    return err(res, e.message.includes('not configured') ? e.message : 'Payment setup failed. Try again.', 500);
  }
});

// ── VERIFY PAYMENT ────────────────────────────────────────────────
// Called by frontend after user completes payment
// POST /api/payments/verify { razorpayOrderId, razorpayPaymentId, razorpaySignature, orderId }
router.post('/verify', optionalAuth, async (req, res) => {
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature, orderId } = req.body;
  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature || !orderId) {
    return err(res, 'razorpayOrderId, razorpayPaymentId, razorpaySignature and orderId are required');
  }

  // Verify signature
  const expectedSig = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET || '')
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');

  if (expectedSig !== razorpaySignature) {
    return err(res, 'Payment verification failed. Possible tampering detected.', 400);
  }

  const db    = getDb();
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
  if (!order) return err(res, 'Order not found', 404);

  db.prepare(`
    UPDATE orders SET
      payment_status='paid',
      razorpay_order_id=?,
      razorpay_payment_id=?,
      status='confirmed',
      updated_at=?
    WHERE id=?
  `).run(razorpayOrderId, razorpayPaymentId, now(), orderId);

  const { v4: uuidv4 } = require('uuid');
  db.prepare('INSERT INTO order_status_history (id,order_id,status,note,created_at) VALUES (?,?,?,?,?)')
    .run(uuidv4(), orderId, 'confirmed', `Payment confirmed. Razorpay ID: ${razorpayPaymentId}`, now());

  return ok(res, {
    message: 'Payment verified successfully!',
    orderId,
    orderNumber: order.order_number,
    paymentId: razorpayPaymentId,
  });
});

// ── RAZORPAY WEBHOOK ──────────────────────────────────────────────
// Set this URL in Razorpay Dashboard → Webhooks
// POST /api/payments/webhook
router.post('/webhook', (req, res) => {
  const signature = req.headers['x-razorpay-signature'];
  const secret    = process.env.RAZORPAY_WEBHOOK_SECRET || '';

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(JSON.stringify(req.body))
    .digest('hex');

  if (expectedSig !== signature) {
    console.warn('[Razorpay Webhook] Invalid signature');
    return res.status(400).json({ error: 'Invalid signature' });
  }

  const { event, payload } = req.body;
  const db  = getDb();
  const { v4: uuidv4 } = require('uuid');

  if (event === 'payment.captured') {
    const paymentId = payload.payment.entity.id;
    const orderId   = payload.payment.entity.notes?.velvetpaws_order_id;
    if (orderId) {
      db.prepare("UPDATE orders SET payment_status='paid', status='confirmed', razorpay_payment_id=?, updated_at=? WHERE id=? AND payment_status='pending'")
        .run(paymentId, now(), orderId);
    }
  }

  if (event === 'payment.failed') {
    const orderId = payload.payment.entity.notes?.velvetpaws_order_id;
    if (orderId) {
      db.prepare("UPDATE orders SET payment_status='failed', updated_at=? WHERE id=?").run(now(), orderId);
    }
  }

  if (event === 'refund.created') {
    const orderId = payload.refund.entity.notes?.velvetpaws_order_id;
    if (orderId) {
      db.prepare("UPDATE orders SET payment_status='refunded', status='refunded', updated_at=? WHERE id=?").run(now(), orderId);
    }
  }

  return res.json({ received: true });
});

// ── COD CONFIRM (Cash on Delivery) ────────────────────────────────
router.post('/cod-confirm', optionalAuth, (req, res) => {
  const { orderId } = req.body;
  if (!orderId) return err(res, 'orderId required');

  const db    = getDb();
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
  if (!order) return err(res, 'Order not found', 404);

  db.prepare("UPDATE orders SET payment_method='cod', status='confirmed', updated_at=? WHERE id=?").run(now(), orderId);
  const { v4: uuidv4 } = require('uuid');
  db.prepare('INSERT INTO order_status_history (id,order_id,status,note,created_at) VALUES (?,?,?,?,?)')
    .run(uuidv4(), orderId, 'confirmed', 'Cash on delivery order confirmed', now());

  return ok(res, { message: 'COD order confirmed!', orderId });
});

// ── GET RAZORPAY KEY (public) ─────────────────────────────────────
router.get('/key', (req, res) => {
  const key = process.env.RAZORPAY_KEY_ID;
  if (!key || key.includes('XXXX')) return err(res, 'Payment not configured', 503);
  return ok(res, { keyId: key });
});

module.exports = router;
