// src/routes/orders.js  — FIXED
const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../config/db');
const { authenticate, requireAdmin, optionalAuth } = require('../middleware/auth');
const { ok, err, nextOrderNumber, calcShipping, now, paginate, paginatedResponse } = require('../utils/helpers');
const { sendOrderConfirmation } = require('../utils/email');

// ── PUBLIC: TRACK ORDER ───────────────────────────────────────────
// FIX: api.js calls POST /api/orders/track — this was completely missing
// Must be registered BEFORE /:id to avoid "track" being treated as an id
router.post('/track', async (req, res) => {
  const { orderNumber, email } = req.body;
  if (!orderNumber || !email) return err(res, 'orderNumber and email are required');

  const db    = getDb();
  const order = db.prepare('SELECT * FROM orders WHERE order_number=?').get(orderNumber.toUpperCase().trim());
  if (!order) return err(res, 'Order not found. Please check your order number and email.', 404);

  // Verify email matches
  const orderEmail = order.user_id
    ? db.prepare('SELECT email FROM users WHERE id=?').get(order.user_id)?.email
    : order.guest_email;

  if (!orderEmail || orderEmail.toLowerCase() !== email.toLowerCase().trim()) {
    return err(res, 'Order not found. Please check your order number and email.', 404);
  }

  const history = db.prepare(
    'SELECT status, note, created_at FROM order_status_history WHERE order_id=? ORDER BY created_at ASC'
  ).all(order.id);

  const items = db.prepare(
    'SELECT product_name, variant_name, quantity, unit_price, image_url FROM order_items WHERE order_id=?'
  ).all(order.id).map(i => ({ ...i, unit_price: i.unit_price / 100 }));

  return ok(res, {
    order: {
      order_number:    order.order_number,
      status:          order.status,
      payment_status:  order.payment_status,
      total:           order.total / 100,
      shipping_charge: order.shipping_charge / 100,
      tracking_number: order.tracking_number,
      courier_name:    order.courier_name,
      shipped_at:      order.shipped_at,
      delivered_at:    order.delivered_at,
      created_at:      order.created_at,
    },
    items,
    history,
  });
});

// ── PLACE ORDER ───────────────────────────────────────────────────
router.post('/', optionalAuth, async (req, res) => {
  const {
    items, addressId, address,
    couponCode, express = false,
    guestEmail, guestPhone,
    customerNote, paymentMethod = 'razorpay',
  } = req.body;

  if (!items || !items.length) return err(res, 'Order items required');

  const db = getDb();

  // Resolve shipping address
  let shippingAddr;
  if (req.user && addressId) {
    shippingAddr = db.prepare('SELECT * FROM addresses WHERE id=? AND user_id=?').get(addressId, req.user.id);
    if (!shippingAddr) return err(res, 'Address not found', 404);
  } else if (address) {
    shippingAddr = address;
  } else {
    return err(res, 'Shipping address required');
  }

  // Validate + price items
  let subtotal   = 0;
  const orderItems = [];

  for (const item of items) {
    const product = db.prepare('SELECT * FROM products WHERE id=? AND is_active=1').get(item.productId);
    if (!product)              return err(res, `Product not found: ${item.productId}`);
    if (product.stock < item.quantity) return err(res, `Insufficient stock for ${product.name}`);

    let price = product.price, variantName = null;
    if (item.variantId) {
      const variant = db.prepare('SELECT * FROM product_variants WHERE id=? AND product_id=?').get(item.variantId, item.productId);
      if (!variant)                    return err(res, 'Variant not found');
      if (variant.stock < item.quantity) return err(res, 'Insufficient variant stock');
      if (variant.price) price = variant.price;
      variantName = variant.name;
    }

    const lineTotal = price * item.quantity;
    subtotal += lineTotal;
    const image = db.prepare('SELECT url FROM product_images WHERE product_id=? AND is_primary=1').get(item.productId);
    orderItems.push({
      id: uuidv4(), product_id: item.productId, variant_id: item.variantId||null,
      product_name: product.name, variant_name: variantName, sku: product.sku,
      quantity: item.quantity, unit_price: price, total_price: lineTotal,
      gst_percent: product.gst_percent || 18, image_url: image?.url||null,
    });
  }

  // Coupon
  let couponDiscount = 0, freeShipping = false;
  if (couponCode) {
    const coupon = db.prepare('SELECT * FROM coupons WHERE code=? AND is_active=1').get(couponCode.toUpperCase());
    if (coupon && (!coupon.expires_at || now() <= coupon.expires_at) && subtotal >= coupon.min_order) {
      if (coupon.type === 'percent') {
        couponDiscount = Math.round(subtotal * coupon.value / 100);
        if (coupon.max_discount) couponDiscount = Math.min(couponDiscount, coupon.max_discount);
      } else if (coupon.type === 'flat') {
        couponDiscount = Math.min(coupon.value, subtotal);
      } else if (coupon.type === 'free_shipping') {
        freeShipping = true;
      }
      db.prepare('UPDATE coupons SET uses_count = uses_count + 1 WHERE code=?').run(couponCode.toUpperCase());
    }
  }

  const discountedSubtotal = subtotal - couponDiscount;
  const shippingCharge     = freeShipping ? 0 : calcShipping(discountedSubtotal, express);
  const gstAmount          = Math.round(discountedSubtotal * 0.18 / 1.18);
  const total              = discountedSubtotal + shippingCharge;
  const orderId            = uuidv4();
  const orderNumber        = nextOrderNumber();

  const createOrder = db.transaction(() => {
    db.prepare(`
      INSERT INTO orders (
        id, order_number, user_id, guest_email, guest_phone,
        subtotal, discount, coupon_code, coupon_discount,
        shipping_charge, gst_amount, total,
        shipping_name, shipping_phone, shipping_line1, shipping_line2,
        shipping_city, shipping_state, shipping_pincode,
        payment_method, payment_status, customer_note,
        status, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(
      orderId, orderNumber,
      req.user?.id||null, guestEmail||null, guestPhone||null,
      subtotal, couponDiscount, couponCode||null, couponDiscount,
      shippingCharge, gstAmount, total,
      shippingAddr.name, shippingAddr.phone,
      shippingAddr.line1, shippingAddr.line2||null,
      shippingAddr.city, shippingAddr.state, shippingAddr.pincode,
      paymentMethod, 'pending', customerNote||null,
      'pending', now(), now()
    );

    orderItems.forEach(item => {
      db.prepare(`
        INSERT INTO order_items
        (id,order_id,product_id,variant_id,product_name,variant_name,sku,quantity,unit_price,total_price,gst_percent,image_url)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(item.id, orderId, item.product_id, item.variant_id,
             item.product_name, item.variant_name, item.sku,
             item.quantity, item.unit_price, item.total_price,
             item.gst_percent, item.image_url);
      db.prepare('UPDATE products SET stock = stock - ? WHERE id=?').run(item.quantity, item.product_id);
      if (item.variant_id) {
        db.prepare('UPDATE product_variants SET stock = stock - ? WHERE id=?').run(item.quantity, item.variant_id);
      }
    });

    db.prepare('INSERT INTO order_status_history (id,order_id,status,note,created_at) VALUES (?,?,?,?,?)')
      .run(uuidv4(), orderId, 'pending', 'Order placed', now());
  });

  createOrder();

  const order     = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
  const emailAddr = req.user?.email || guestEmail;
  if (emailAddr) await sendOrderConfirmation(emailAddr, shippingAddr.name, order, orderItems).catch(console.error);

  return ok(res, {
    message: 'Order placed successfully!',
    orderId, orderNumber, total: total / 100,
    payment: { method: paymentMethod, status: 'pending' },
  }, 201);
});

// ── GET SINGLE ORDER ──────────────────────────────────────────────
// FIX: must be after /track to avoid route shadowing
router.get('/:id', optionalAuth, (req, res) => {
  const db    = getDb();
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!order) return err(res, 'Order not found', 404);
  if (req.user?.role !== 'admin' && order.user_id && order.user_id !== req.user?.id) {
    return err(res, 'Unauthorized', 403);
  }
  const items   = db.prepare('SELECT * FROM order_items WHERE order_id=?').all(order.id);
  const history = db.prepare('SELECT * FROM order_status_history WHERE order_id=? ORDER BY created_at ASC').all(order.id);
  return ok(res, {
    order: {
      ...order,
      subtotal:        order.subtotal / 100,
      total:           order.total / 100,
      shipping_charge: order.shipping_charge / 100,
      gst_amount:      order.gst_amount / 100,
      coupon_discount: order.coupon_discount / 100,
    },
    items:   items.map(i => ({ ...i, unit_price: i.unit_price/100, total_price: i.total_price/100 })),
    history,
  });
});

// ── CANCEL ORDER ──────────────────────────────────────────────────
router.post('/:id/cancel', authenticate, (req, res) => {
  const db    = getDb();
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!order) return err(res, 'Order not found', 404);
  if (order.user_id !== req.user.id && req.user.role !== 'admin') return err(res, 'Unauthorized', 403);
  if (!['pending','confirmed'].includes(order.status)) return err(res, 'Order cannot be cancelled at this stage');

  db.prepare("UPDATE orders SET status='cancelled', updated_at=? WHERE id=?").run(now(), order.id);
  db.prepare('INSERT INTO order_status_history (id,order_id,status,note,created_by,created_at) VALUES (?,?,?,?,?,?)')
    .run(uuidv4(), order.id, 'cancelled', req.body.reason||'Cancelled by customer', req.user.id, now());

  // Restore stock
  db.prepare('SELECT * FROM order_items WHERE order_id=?').all(order.id).forEach(i => {
    db.prepare('UPDATE products SET stock = stock + ? WHERE id=?').run(i.quantity, i.product_id);
    if (i.variant_id) db.prepare('UPDATE product_variants SET stock = stock + ? WHERE id=?').run(i.quantity, i.variant_id);
  });

  return ok(res, { message: 'Order cancelled successfully' });
});

// ── ADMIN: UPDATE STATUS ──────────────────────────────────────────
router.patch('/:id/status', authenticate, requireAdmin, async (req, res) => {
  const { status, note, trackingNumber, courierName } = req.body;
  const valid = ['confirmed','processing','shipped','out_for_delivery','delivered',
                 'cancelled','return_requested','returned','refunded'];
  if (!valid.includes(status)) return err(res, 'Invalid status');

  const db    = getDb();
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!order) return err(res, 'Order not found', 404);

  const updates = ['status=?', 'updated_at=?'];
  const vals    = [status, now()];

  if (status === 'shipped') {
    updates.push('shipped_at=?', 'tracking_number=?', 'courier_name=?');
    vals.push(now(), trackingNumber||null, courierName||null);
  }
  if (status === 'delivered') {
    updates.push('delivered_at=?', 'payment_status=?');
    vals.push(now(), 'paid');
  }
  vals.push(order.id);

  db.prepare(`UPDATE orders SET ${updates.join(',')} WHERE id=?`).run(...vals);
  db.prepare('INSERT INTO order_status_history (id,order_id,status,note,created_by,created_at) VALUES (?,?,?,?,?,?)')
    .run(uuidv4(), order.id, status, note||null, req.user.id, now());

  if (status === 'shipped') {
    const { sendShippingUpdate } = require('../utils/email');
    const updated = db.prepare('SELECT * FROM orders WHERE id=?').get(order.id);
    const ea = order.user_id
      ? db.prepare('SELECT email,name FROM users WHERE id=?').get(order.user_id)
      : { email: order.guest_email, name: order.shipping_name };
    if (ea?.email) await sendShippingUpdate(ea.email, ea.name, updated).catch(console.error);
  }

  return ok(res, { message: `Order status updated to ${status}` });
});

// ── ADMIN: LIST ALL ORDERS ────────────────────────────────────────
// FIX: register after all specific routes to avoid conflicts
router.get('/', authenticate, requireAdmin, (req, res) => {
  const db     = getDb();
  const { page, limit, offset } = paginate(req);
  const status = req.query.status;
  const where  = status ? 'WHERE status=?' : '';
  const params = status ? [status] : [];
  const total  = db.prepare(`SELECT COUNT(*) as n FROM orders ${where}`).get(...params).n;
  const orders = db.prepare(`SELECT * FROM orders ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);
  return ok(res, paginatedResponse(orders.map(o => ({ ...o, total: o.total/100 })), total, page, limit));
});

module.exports = router;