// src/utils/email.js  — FIXED (added sendContactNotification)
const nodemailer = require('nodemailer');

let transporter;

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host:   process.env.EMAIL_HOST || 'smtp.gmail.com',
      port:   parseInt(process.env.EMAIL_PORT || '587'),
      secure: process.env.EMAIL_PORT === '465',
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
    });
  }
  return transporter;
}

function baseTemplate(title, body) {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>
  body{font-family:'Segoe UI',Arial,sans-serif;background:#fdf8f2;margin:0;padding:0;}
  .wrap{max-width:600px;margin:32px auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(30,18,7,0.08);}
  .header{background:#1e1207;padding:28px 36px;text-align:center;}
  .logo{font-size:22px;font-weight:700;color:#e8c48a;}
  .logo em{font-style:italic;color:#c9883a;}
  .body{padding:36px;}
  .title{font-size:22px;font-weight:700;color:#1e1207;margin:0 0 16px;}
  p{font-size:15px;color:#4a2e12;line-height:1.7;margin:0 0 14px;}
  .btn{display:inline-block;background:#1e1207;color:#fdf8f2;padding:14px 32px;border-radius:100px;text-decoration:none;font-size:13px;font-weight:600;letter-spacing:1px;text-transform:uppercase;margin:8px 0;}
  .divider{height:1px;background:#f0e8de;margin:24px 0;}
  .info-box{background:#fdf8f2;border-radius:12px;padding:20px 24px;margin:16px 0;}
  .info-row{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #f0e8de;font-size:14px;}
  .info-row:last-child{border-bottom:none;}
  .info-label{color:#8a5c30;font-weight:600;}
  .info-val{color:#1e1207;font-weight:500;}
  .footer{background:#f7f0e6;padding:20px 36px;text-align:center;font-size:12px;color:#8a5c30;}
  .footer a{color:#c9883a;}
  .otp{font-size:40px;font-weight:800;letter-spacing:12px;color:#1e1207;text-align:center;padding:24px;background:#fdf8f2;border-radius:12px;margin:20px 0;}
</style></head><body>
<div class="wrap">
  <div class="header"><div class="logo">Velvet <em>Paws</em> 🐾</div></div>
  <div class="body"><div class="title">${title}</div>${body}</div>
  <div class="footer">
    © 2026 Velvet Paws · <a href="mailto:hello@velvetpaws.in">hello@velvetpaws.in</a> · <a href="https://velvetpaws.in">velvetpaws.in</a><br>
    <a href="https://velvetpaws.in/privacy.html">Privacy</a> · <a href="https://velvetpaws.in/terms.html">Terms</a>
  </div>
</div></body></html>`;
}

async function send({ to, subject, html }) {
  if (!process.env.EMAIL_USER) {
    console.log(`[Email skipped — no EMAIL_USER configured] To:${to} | Subject:${subject}`);
    return;
  }
  try {
    await getTransporter().sendMail({
      from: process.env.EMAIL_FROM || `"Velvet Paws 🐾" <${process.env.EMAIL_USER}>`,
      to, subject, html,
    });
    console.log(`[Email sent] ${to} | ${subject}`);
  } catch (e) {
    console.error(`[Email error] ${e.message}`);
  }
}

async function sendOtp(email, name, otp) {
  await send({
    to: email, subject: `Your Velvet Paws verification code: ${otp}`,
    html: baseTemplate(`Hi ${name}! 👋`, `
      <p>Thanks for joining Velvet Paws! Use the code below to verify your email address.</p>
      <div class="otp">${otp}</div>
      <p>This code expires in <strong>10 minutes</strong>. Do not share it with anyone.</p>
    `),
  });
}

async function sendWelcome(email, name) {
  await send({
    to: email, subject: `Welcome to Velvet Paws, ${name}! 🐾`,
    html: baseTemplate(`Welcome, ${name}! 🐾`, `
      <p>Your account is verified! You're part of a community of 10,000+ paw parents.</p>
      <a class="btn" href="https://velvetpaws.in/quiz.html">Find Your Dog's Perfect Routine →</a>
      <div class="divider"></div>
      <p>Use code <strong>VELVETNEW</strong> for 10% off your first order.</p>
    `),
  });
}

async function sendPasswordReset(email, name, token) {
  const link = `${process.env.FRONTEND_URL || 'https://velvetpaws.in'}/reset-password.html?token=${token}`;
  await send({
    to: email, subject: 'Reset your Velvet Paws password',
    html: baseTemplate('Reset your password 🔑', `
      <p>Hi ${name}, we received a request to reset your password.</p>
      <a class="btn" href="${link}">Reset Password →</a>
      <p>This link expires in <strong>1 hour</strong>. If you didn't request this, ignore this email.</p>
    `),
  });
}

async function sendOrderConfirmation(email, name, order, items) {
  const itemRows = items.map(i =>
    `<div class="info-row">
      <span class="info-label">${i.product_name} × ${i.quantity}</span>
      <span class="info-val">₹${(i.total_price / 100).toLocaleString('en-IN')}</span>
    </div>`
  ).join('');
  await send({
    to: email, subject: `Order confirmed! ${order.order_number} 🐾`,
    html: baseTemplate('Order Confirmed! 🎉', `
      <p>Hi ${name}! We've received your order and we're getting it ready.</p>
      <div class="info-box">
        <div class="info-row"><span class="info-label">Order Number</span><span class="info-val">${order.order_number}</span></div>
        ${itemRows}
        <div class="info-row"><span class="info-label">Shipping</span><span class="info-val">${order.shipping_charge === 0 ? 'FREE' : '₹' + order.shipping_charge / 100}</span></div>
        <div class="info-row"><span class="info-label" style="font-size:16px;color:#1e1207">Total</span><span class="info-val" style="font-size:16px;font-weight:700">₹${(order.total / 100).toLocaleString('en-IN')}</span></div>
      </div>
      <p>Delivering to: <strong>${order.shipping_line1}, ${order.shipping_city} - ${order.shipping_pincode}</strong></p>
      <a class="btn" href="${process.env.FRONTEND_URL || 'https://velvetpaws.in'}/tracking.html">Track Your Order →</a>
    `),
  });
}

async function sendShippingUpdate(email, name, order) {
  await send({
    to: email, subject: `Your order ${order.order_number} has been shipped! 🚚`,
    html: baseTemplate('Your order is on its way! 🚀', `
      <p>Hi ${name}! Your Velvet Paws order is on its way.</p>
      <div class="info-box">
        <div class="info-row"><span class="info-label">Order</span><span class="info-val">${order.order_number}</span></div>
        <div class="info-row"><span class="info-label">Courier</span><span class="info-val">${order.courier_name || 'Delhivery'}</span></div>
        <div class="info-row"><span class="info-label">Tracking</span><span class="info-val">${order.tracking_number || 'Will update shortly'}</span></div>
      </div>
      <a class="btn" href="${process.env.FRONTEND_URL || 'https://velvetpaws.in'}/tracking.html">Track My Order →</a>
    `),
  });
}

async function sendDeliveryConfirmation(email, name, order) {
  await send({
    to: email, subject: `Delivered! Your order ${order.order_number} 🐾`,
    html: baseTemplate('Your order has arrived! 🎁', `
      <p>Hi ${name}! Your Velvet Paws order has been delivered. We hope your dog loves it!</p>
      <a class="btn" href="${process.env.FRONTEND_URL || 'https://velvetpaws.in'}/product.html#reviews">Write a Review →</a>
    `),
  });
}

// FIX: NEW — contact form notification to admin
async function sendContactNotification({ firstName, lastName, email, phone, subject, dogName, message }) {
  const adminEmail = process.env.ADMIN_EMAIL || process.env.EMAIL_USER;
  if (!adminEmail) return;
  await send({
    to: adminEmail,
    subject: `New contact message from ${firstName || ''} ${lastName || ''} — Velvet Paws`,
    html: baseTemplate('New Contact Message 📬', `
      <div class="info-box">
        <div class="info-row"><span class="info-label">Name</span><span class="info-val">${firstName||''} ${lastName||''}</span></div>
        <div class="info-row"><span class="info-label">Email</span><span class="info-val">${email}</span></div>
        <div class="info-row"><span class="info-label">Phone</span><span class="info-val">${phone||'—'}</span></div>
        <div class="info-row"><span class="info-label">Dog</span><span class="info-val">${dogName||'—'}</span></div>
        <div class="info-row"><span class="info-label">Subject</span><span class="info-val">${subject||'—'}</span></div>
      </div>
      <div class="info-box"><p style="margin:0">${message}</p></div>
      <a class="btn" href="mailto:${email}">Reply to ${firstName||'Customer'} →</a>
    `),
  });
}

module.exports = {
  sendOtp, sendWelcome, sendPasswordReset,
  sendOrderConfirmation, sendShippingUpdate, sendDeliveryConfirmation,
  sendContactNotification,
};