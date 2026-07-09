// src/config/seedDb.js
// Seeds the database with categories, products, admin user
// Run: node src/config/seedDb.js

const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
require('dotenv').config();

const DB_PATH = process.env.DB_PATH || './velvetpaws.db';
const db = new Database(DB_PATH);
db.pragma('foreign_keys = ON');

console.log('🌱 Seeding Velvet Paws database...\n');

// ── HELPERS ───────────────────────────────────────────────────────────
function slug(str) {
  return str.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
function paise(rupees) { return Math.round(rupees * 100); }
const now = () => Math.floor(Date.now() / 1000);

// ── ADMIN USER ────────────────────────────────────────────────────────
const adminEmail = process.env.ADMIN_EMAIL || 'admin@velvetpaws.in';
const adminPass  = process.env.ADMIN_PASSWORD || 'Admin@VelvetPaws123!';

const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
if (!existingAdmin) {
  const hashed = bcrypt.hashSync(adminPass, 12);
  db.prepare(`INSERT INTO users (id,name,email,password,role,is_verified) VALUES (?,?,?,?,?,?)`)
    .run(uuidv4(), 'Admin', adminEmail, hashed, 'admin', 1);
  console.log(`✅ Admin user created: ${adminEmail}`);
} else {
  console.log('⏭  Admin already exists');
}

// ── CATEGORIES ────────────────────────────────────────────────────────
const categories = [
  { name: 'Bath & Grooming',    desc: 'Premium shampoos, conditioners, and grooming essentials',    img: '🛁' },
  { name: 'Natural Wellness',   desc: 'Holistic supplements, calming mists, and skin treatments',   img: '🌿' },
  { name: 'Paw & Coat Care',    desc: 'Targeted treatments for paws, coats, and nails',             img: '🐾' },
  { name: 'Gift Sets',          desc: 'Thoughtfully curated gift boxes for every occasion',         img: '🎁' },
  { name: 'Brushes & Tools',    desc: 'Professional-grade grooming tools',                          img: '🪮' },
];

const insertCat = db.prepare(`
  INSERT OR IGNORE INTO categories (id,name,slug,description,image_url,created_at)
  VALUES (?,?,?,?,?,?)
`);

const catIds = {};
categories.forEach(c => {
  const id = uuidv4();
  catIds[c.name] = id;
  insertCat.run(id, c.name, slug(c.name), c.desc, c.img, now());
});
console.log('✅ Categories seeded');

// ── PRODUCTS ──────────────────────────────────────────────────────────
const products = [
  // BATH & GROOMING
  {
    name: 'Silk Coat Shampoo',
    cat: 'Bath & Grooming',
    desc: 'Our bestselling sulphate-free shampoo infused with oat protein and silk amino acids. Leaves fur silky, gleaming and beautifully scented. Suitable for all coat types and breeds. pH-balanced for dogs.',
    short: 'Bestselling sulphate-free shampoo with oat protein & silk amino acids.',
    price: 799, compare: 1099, cost: 280,
    stock: 150, featured: 1, bestseller: 1,
    tags: '["shampoo","bestseller","all-coats","sulphate-free"]',
    variants: [
      { name: '250ml · Floral Bloom', o1: '250ml', o2: 'Floral Bloom', price: 799, stock: 60, isDefault: 1 },
      { name: '250ml · Vanilla Musk', o1: '250ml', o2: 'Vanilla Musk', price: 799, stock: 45 },
      { name: '500ml · Floral Bloom', o1: '500ml', o2: 'Floral Bloom', price: 1299, stock: 45 },
    ]
  },
  {
    name: 'Deep Conditioning Rinse',
    cat: 'Bath & Grooming',
    desc: 'Intensive conditioning treatment with shea butter, argan oil and vitamin E. Detangles, adds shine and reduces frizz. Leave on for 3 minutes for best results.',
    short: 'Intensive conditioner with shea butter & argan oil.',
    price: 699, compare: 899, cost: 220,
    stock: 120, featured: 0, bestseller: 0, isNew: 1,
    tags: '["conditioner","shea-butter","argan-oil"]',
    variants: [
      { name: '200ml', o1: '200ml', stock: 120, isDefault: 1 },
    ]
  },
  {
    name: 'Oat & Aloe Sensitive Shampoo',
    cat: 'Bath & Grooming',
    desc: 'Ultra-gentle formula for dogs with sensitive, reactive or allergy-prone skin. Free from all common irritants. Colloidal oat and aloe vera soothe and repair the skin barrier.',
    short: 'Hypoallergenic shampoo for sensitive & reactive skin.',
    price: 849, compare: 1049, cost: 300,
    stock: 90, featured: 1, bestseller: 0, isNew: 0,
    tags: '["sensitive","hypoallergenic","oat","aloe"]',
    variants: [
      { name: '250ml', o1: '250ml', stock: 90, isDefault: 1 },
    ]
  },
  {
    name: 'Puppy Gentle Shampoo',
    cat: 'Bath & Grooming',
    desc: 'Tear-free, ultra-gentle formula specially designed for puppies 8 weeks and older. Natural botanicals calm and nourish delicate puppy skin. Safe if accidentally ingested.',
    short: 'Tear-free shampoo for puppies 8 weeks+.',
    price: 699, compare: null, cost: 230,
    stock: 80, featured: 0, bestseller: 0, isNew: 1,
    tags: '["puppy","tear-free","gentle"]',
    variants: [
      { name: '200ml', o1: '200ml', stock: 80, isDefault: 1 },
    ]
  },

  // NATURAL WELLNESS
  {
    name: 'Lavender Calm Mist',
    cat: 'Natural Wellness',
    desc: 'A beautifully scented calming spray with lavender, chamomile and valerian root. Helps ease anxiety during thunderstorms, car rides, firecrackers and vet visits. Spray on bedding, collar or coat.',
    short: 'Calming spray with lavender & chamomile for anxious dogs.',
    price: 649, compare: null, cost: 180,
    stock: 110, featured: 1, bestseller: 1, isNew: 0,
    tags: '["calming","anxiety","lavender","wellness"]',
    variants: [
      { name: '150ml', o1: '150ml', stock: 110, isDefault: 1 },
    ]
  },
  {
    name: 'Probiotic Gut Drops',
    cat: 'Natural Wellness',
    desc: '5-strain probiotic formula with prebiotics and digestive enzymes. Supports healthy gut flora, reduces bloating, improves stool quality and boosts immunity. Add to food daily.',
    short: '5-strain probiotic with prebiotics & digestive enzymes.',
    price: 849, compare: 1099, cost: 310,
    stock: 75, featured: 1, bestseller: 0, isNew: 0,
    tags: '["probiotic","gut-health","immunity","supplement"]',
    variants: [
      { name: '30ml · 1 Month Supply', o1: '30ml', o2: '1 Month', stock: 75, isDefault: 1 },
    ]
  },
  {
    name: 'Skin Repair Serum',
    cat: 'Natural Wellness',
    desc: 'Targeted treatment serum for dry, itchy, inflamed or flakey skin. Ceramides, niacinamide and sea buckthorn restore the skin barrier and reduce inflammation in 7 days.',
    short: 'Ceramide serum that repairs dry, itchy & inflamed skin.',
    price: 1099, compare: 1399, cost: 380,
    stock: 60, featured: 0, bestseller: 0, isNew: 1,
    tags: '["skin-repair","ceramide","sensitive","serum"]',
    variants: [
      { name: '30ml', o1: '30ml', stock: 60, isDefault: 1 },
    ]
  },
  {
    name: 'Calming Night Mist',
    cat: 'Natural Wellness',
    desc: 'A dreamy bedtime spray with melatonin-boosting ingredients — valerian, passionflower and warm vanilla. Spritz on your dog\'s bed for better sleep and calmer nights.',
    short: 'Bedtime spray with valerian & passionflower for better sleep.',
    price: 749, compare: null, cost: 220,
    stock: 85, featured: 0, bestseller: 0, isNew: 1,
    tags: '["sleep","calming","night","wellness"]',
    variants: [
      { name: '100ml', o1: '100ml', stock: 85, isDefault: 1 },
    ]
  },

  // PAW & COAT CARE
  {
    name: 'Golden Paw Balm',
    cat: 'Paw & Coat Care',
    desc: 'Intensive healing balm with beeswax, shea butter, calendula and vitamin E. Repairs cracked, dry and irritated paw pads overnight. Also works on dry nose and elbows.',
    short: 'Overnight healing balm for cracked, dry paw pads.',
    price: 649, compare: 799, cost: 180,
    stock: 200, featured: 1, bestseller: 1, isNew: 0,
    tags: '["paw-balm","bestseller","healing","shea-butter"]',
    variants: [
      { name: '50g Tin', o1: '50g', stock: 120, isDefault: 1 },
      { name: '100g Tin', o1: '100g', price: 1099, stock: 80 },
    ]
  },
  {
    name: 'Silk Coat Serum',
    cat: 'Paw & Coat Care',
    desc: 'Lightweight leave-in serum with argan oil, silk proteins and vitamin B5. Transforms dull, coarse coats to mirror-like shine. Apply to damp or dry fur after bathing.',
    short: 'Leave-in serum with argan oil & silk proteins for glossy coats.',
    price: 899, compare: 1099, cost: 280,
    stock: 95, featured: 1, bestseller: 0, isNew: 1,
    tags: '["coat-serum","argan-oil","shine","leave-in"]',
    variants: [
      { name: '100ml', o1: '100ml', stock: 95, isDefault: 1 },
    ]
  },
  {
    name: 'Bamboo Detangle Brush',
    cat: 'Brushes & Tools',
    desc: 'Eco-friendly bamboo handle with flexible boar bristles and rounded pins. Glides through tangles without pulling or causing pain. Perfect for long-haired breeds.',
    short: 'Eco bamboo brush that glides through tangles painlessly.',
    price: 549, compare: null, cost: 150,
    stock: 130, featured: 0, bestseller: 0, isNew: 0,
    tags: '["brush","bamboo","eco","detangling"]',
    variants: [
      { name: 'Standard', o1: 'Standard', stock: 130, isDefault: 1 },
    ]
  },
  {
    name: 'Deep Nourish Coat Oil',
    cat: 'Paw & Coat Care',
    desc: 'Cold-pressed coconut and jojoba oil blend enriched with omega-3 fatty acids. Penetrates deep to nourish skin and follicles, reduce shedding by up to 40% and add lasting shine.',
    short: 'Cold-pressed oil blend that reduces shedding & adds shine.',
    price: 799, compare: 999, cost: 240,
    stock: 88, featured: 0, bestseller: 0, isNew: 0,
    tags: '["coat-oil","shedding","coconut-oil","jojoba"]',
    variants: [
      { name: '60ml', o1: '60ml', stock: 88, isDefault: 1 },
    ]
  },

  // GIFT SETS
  {
    name: 'Royal Pamper Kit',
    cat: 'Gift Sets',
    desc: 'Our most luxurious gift set — everything your dog needs for a full spa day at home. Silk Coat Shampoo, Golden Paw Balm, Deep Nourish Coat Oil, Bamboo Detangle Brush, Rose Water Coat Spritz and a personalised message card. Beautifully boxed.',
    short: 'Complete luxury spa set — 5 full-size products + gift box.',
    price: 2999, compare: 4145, cost: 980,
    stock: 45, featured: 1, bestseller: 1, isNew: 0,
    tags: '["gift-set","bestseller","luxury","bundle"]',
    variants: [
      { name: 'Full Set', o1: 'Full Set', stock: 45, isDefault: 1 },
    ]
  },
  {
    name: 'Welcome Pup Starter Kit',
    cat: 'Gift Sets',
    desc: 'The perfect welcome gift for a new puppy. Gentle Puppy Shampoo, soft brush, Golden Paw Balm, detangling spray and a puppy milestone journal. Everything to start your bonding journey.',
    short: 'Perfect new puppy gift — 5 gentle products + milestone journal.',
    price: 1499, compare: 1995, cost: 520,
    stock: 38, featured: 0, bestseller: 0, isNew: 1,
    tags: '["gift-set","puppy","new-pup","starter"]',
    variants: [
      { name: 'Full Set', o1: 'Full Set', stock: 38, isDefault: 1 },
    ]
  },
];

const insertProduct  = db.prepare(`
  INSERT OR IGNORE INTO products
  (id,name,slug,description,short_desc,category_id,price,compare_price,cost_price,
   stock,is_featured,is_bestseller,is_new,tags,is_active,created_at,updated_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)
`);
const insertVariant  = db.prepare(`
  INSERT OR IGNORE INTO product_variants
  (id,product_id,name,option1,option2,price,stock,is_default,created_at)
  VALUES (?,?,?,?,?,?,?,?,?)
`);

let productCount = 0, variantCount = 0;
products.forEach(p => {
  const pid = uuidv4();
  const catId = catIds[p.cat];
  const t = now();
  insertProduct.run(
    pid, p.name, slug(p.name), p.desc, p.short,
    catId, paise(p.price), p.compare ? paise(p.compare) : null,
    paise(p.cost), p.stock,
    p.featured||0, p.bestseller||0, p.isNew||0, p.tags||'[]', t, t
  );
  p.variants.forEach(v => {
    insertVariant.run(
      uuidv4(), pid, v.name, v.o1||null, v.o2||null,
      v.price ? paise(v.price) : null,
      v.stock, v.isDefault||0, t
    );
    variantCount++;
  });
  productCount++;
});
console.log(`✅ ${productCount} products seeded`);
console.log(`✅ ${variantCount} variants seeded`);

// ── SAMPLE COUPONS ────────────────────────────────────────────────────
const insertCoupon = db.prepare(`
  INSERT OR IGNORE INTO coupons (id,code,type,value,min_order,max_discount,uses_per_user)
  VALUES (?,?,?,?,?,?,?)
`);
[
  ['VELVETNEW', 'percent', 10, paise(499), paise(200), 1],
  ['FREESHIP',  'free_shipping', 0, 0, null, 3],
  ['PAWS20',    'flat', paise(200), paise(999), null, 2],
  ['WELCOME15', 'percent', 15, paise(699), paise(300), 1],
].forEach(([code,type,val,min,maxD,perUser]) => {
  insertCoupon.run(uuidv4(), code, type, val, min, maxD, perUser);
});
console.log('✅ Sample coupons seeded: VELVETNEW, FREESHIP, PAWS20, WELCOME15');

// ── SAMPLE REVIEWS ────────────────────────────────────────────────────
const silkShampoo = db.prepare("SELECT id FROM products WHERE slug = 'silk-coat-shampoo'").get();
if (silkShampoo) {
  const insertReview = db.prepare(`
    INSERT OR IGNORE INTO reviews
    (id,product_id,name,dog_name,dog_breed,rating,title,body,is_verified,is_approved,created_at)
    VALUES (?,?,?,?,?,?,?,?,1,1,?)
  `);
  [
    ['Priya S.', 'Mia', 'Golden Retriever', 5, 'Transformed Mia\'s coat!',
     'I\'ve tried everything for Mia\'s dull coat. After two washes with this, her fur is literally gleaming. The scent is divine and she doesn\'t scratch anymore. Worth every rupee.'],
    ['Arjun M.', 'Bruno', 'Labrador', 5, 'Our groomer was shocked!',
     'Bruno has always had a rough, dry coat. After 3 weeks using this shampoo + the coat oil, our groomer literally asked what we changed. Cannot recommend enough.'],
    ['Kavya R.', 'Coco', 'Cocker Spaniel', 4, 'Great but wish it lathered more',
     'The formula is excellent — Coco\'s coat is noticeably shinier and she smells amazing for days. Docking one star only because it doesn\'t lather as much as I expected with sulphate-free. Still buying again.'],
  ].forEach(([name,dog,breed,rating,title,body]) => {
    insertReview.run(uuidv4(), silkShampoo.id, name, dog, breed, rating, title, body, now() - Math.floor(Math.random() * 2592000));
  });
  console.log('✅ Sample reviews seeded');
}

// ── NEWSLETTER SUBSCRIBERS ────────────────────────────────────────────
const insertNewsletter = db.prepare(`INSERT OR IGNORE INTO newsletter (id,email,name) VALUES (?,?,?)`);
['demo@velvetpaws.in', 'test@example.com'].forEach(e => insertNewsletter.run(uuidv4(), e, 'Demo'));
console.log('✅ Sample newsletter subscribers seeded');

console.log('\n🎉 Database seeded successfully!');
console.log('\n📋 Quick reference:');
console.log(`   Admin login: ${adminEmail} / ${adminPass}`);
console.log('   Coupon codes: VELVETNEW, FREESHIP, PAWS20, WELCOME15');
console.log('\nNext step: npm run dev\n');

db.close();
