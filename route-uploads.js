// src/routes/uploads.js
const router  = require('express').Router();
const multer  = require('multer');
const path    = require('path');
const fs      = require('fs');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../config/db');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { ok, err, now } = require('../utils/helpers');

// ── MULTER CONFIG ─────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, '../../uploads');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uuidv4()}${ext}`);
  },
});

const fileFilter = (req, file, cb) => {
  const allowed = ['.jpg', '.jpeg', '.png', '.webp'];
  const ext     = path.extname(file.originalname).toLowerCase();
  if (allowed.includes(ext)) cb(null, true);
  else cb(new Error('Only JPG, PNG and WebP images allowed'));
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
});

// ── UPLOAD TO CLOUDINARY (if configured) or local ────────────────
async function uploadImage(filePath, folder = 'velvetpaws') {
  if (
    process.env.CLOUDINARY_CLOUD_NAME &&
    !process.env.CLOUDINARY_CLOUD_NAME.includes('your_')
  ) {
    const cloudinary = require('cloudinary').v2;
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key:    process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
    });
    const result = await cloudinary.uploader.upload(filePath, { folder });
    fs.unlinkSync(filePath); // remove local file after upload
    return { url: result.secure_url, publicId: result.public_id };
  }
  // Fallback: serve from local /uploads
  const filename = path.basename(filePath);
  const url = `${process.env.FRONTEND_URL || 'http://localhost:4000'}/uploads/${filename}`;
  return { url, publicId: filename };
}

// ── UPLOAD PRODUCT IMAGE ──────────────────────────────────────────
router.post('/product/:productId', authenticate, requireAdmin, upload.array('images', 10), async (req, res) => {
  const db      = getDb();
  const product = db.prepare('SELECT id FROM products WHERE id=?').get(req.params.productId);
  if (!product) return err(res, 'Product not found', 404);
  if (!req.files || !req.files.length) return err(res, 'No files uploaded');

  const inserted = [];
  const existingCount = db.prepare('SELECT COUNT(*) as n FROM product_images WHERE product_id=?').get(req.params.productId).n;

  for (let i = 0; i < req.files.length; i++) {
    const file   = req.files[i];
    const { url } = await uploadImage(file.path, 'velvetpaws/products');
    const isPrimary = existingCount === 0 && i === 0 ? 1 : 0;
    const id = uuidv4();
    db.prepare('INSERT INTO product_images (id,product_id,url,alt,sort_order,is_primary,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(id, req.params.productId, url, req.body.alt||null, existingCount + i, isPrimary, now());
    inserted.push({ id, url, is_primary: isPrimary });
  }

  return ok(res, { images: inserted }, 201);
});

// ── SET PRIMARY IMAGE ─────────────────────────────────────────────
router.patch('/product/:productId/primary/:imageId', authenticate, requireAdmin, (req, res) => {
  const db = getDb();
  db.prepare('UPDATE product_images SET is_primary=0 WHERE product_id=?').run(req.params.productId);
  db.prepare('UPDATE product_images SET is_primary=1 WHERE id=? AND product_id=?').run(req.params.imageId, req.params.productId);
  return ok(res, { message: 'Primary image updated' });
});

// ── DELETE IMAGE ──────────────────────────────────────────────────
router.delete('/product/:productId/image/:imageId', authenticate, requireAdmin, async (req, res) => {
  const db  = getDb();
  const img = db.prepare('SELECT * FROM product_images WHERE id=? AND product_id=?').get(req.params.imageId, req.params.productId);
  if (!img) return err(res, 'Image not found', 404);

  // Delete from Cloudinary if applicable
  if (img.url.includes('cloudinary') && process.env.CLOUDINARY_CLOUD_NAME) {
    try {
      const cloudinary = require('cloudinary').v2;
      const publicId   = img.url.split('/').slice(-2).join('/').replace(/\.[^.]+$/, '');
      await cloudinary.uploader.destroy(publicId);
    } catch (e) { console.error('Cloudinary delete error:', e.message); }
  } else {
    // Delete local file
    const localPath = path.join(__dirname, '../../uploads', path.basename(img.url));
    if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
  }

  db.prepare('DELETE FROM product_images WHERE id=?').run(img.id);
  return ok(res, { message: 'Image deleted' });
});

// ── UPLOAD AVATAR ─────────────────────────────────────────────────
router.post('/avatar', authenticate, upload.single('avatar'), async (req, res) => {
  if (!req.file) return err(res, 'No file uploaded');
  const { url } = await uploadImage(req.file.path, 'velvetpaws/avatars');
  const db = getDb();
  db.prepare('UPDATE users SET avatar_url=?, updated_at=? WHERE id=?').run(url, now(), req.user.id);
  return ok(res, { avatarUrl: url });
});

module.exports = router;
