// api.js — FIXED v1.1
// Shared API client. Include via <script src="api.js"></script> on every page.

(function () {
  'use strict';

  const API = (window.VP_API_URL || 'http://localhost:4000/api');

  // ── Session & Auth ───────────────────────────────────────────────
  function getSessionId() {
    let sid = localStorage.getItem('vp_session');
    if (!sid) {
      sid = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));
      localStorage.setItem('vp_session', sid);
    }
    return sid;
  }
  function getToken()    { return localStorage.getItem('vp_token'); }
  function setToken(t)   { t ? localStorage.setItem('vp_token', t) : localStorage.removeItem('vp_token'); }
  function setUser(u)    { u ? localStorage.setItem('vp_user', JSON.stringify(u)) : localStorage.removeItem('vp_user'); }
  function getUser()     { try { return JSON.parse(localStorage.getItem('vp_user')); } catch { return null; } }

  function authHeaders() {
    const h = { 'x-session-id': getSessionId() };
    const t = getToken();
    if (t) h['Authorization'] = 'Bearer ' + t;
    return h;
  }

  // ── HTTP ─────────────────────────────────────────────────────────
  async function apiGet(path) {
    const r = await fetch(API + path, { headers: authHeaders() });
    if (!r.ok && r.status === 401) { setToken(null); setUser(null); }
    return r.json();
  }
  async function apiPost(path, data) {
    const r = await fetch(API + path, {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!r.ok && r.status === 401) { setToken(null); setUser(null); }
    return r.json();
  }
  async function apiPut(path, data) {
    const r = await fetch(API + path, {
      method: 'PUT',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return r.json();
  }
  async function apiDel(path) {
    const r = await fetch(API + path, { method: 'DELETE', headers: authHeaders() });
    return r.json();
  }

  // Expose for page-specific scripts
  window._vpAPI = { get: apiGet, post: apiPost, put: apiPut, del: apiDel,
                    getSessionId, getToken, setToken, getUser, setUser };

  // ── Emoji / colour helpers ───────────────────────────────────────
  const EMOJI_MAP = {
    'bath-grooming':    { default: '🧴', bg: '#faecd8' },
    'natural-wellness': { default: '🌿', bg: '#eef4ee' },
    'paw-coat-care':    { default: '🐾', bg: '#f5f0fa' },
    'gift-sets':        { default: '🎁', bg: '#fff4e6' },
    'brushes-tools':    { default: '🪮', bg: '#f0f5ff' },
  };
  const TAG_EMOJI = {
    shampoo: '🧴', conditioner: '🌸', balm: '🐾', serum: '✨',
    oil: '💧', mist: '💨', brush: '🪮', gift: '🎁', supplement: '🔬',
    puppy: '🐶', calming: '🌙', wellness: '🌿',
  };
  function emojiForProduct(p, catSlug) {
    const tags = ((Array.isArray(p.tags) ? p.tags.join(' ') : p.tags) || '').toLowerCase();
    const name = (p.name || '').toLowerCase();
    for (const [key, em] of Object.entries(TAG_EMOJI)) {
      if (tags.includes(key) || name.includes(key)) return em;
    }
    return (EMOJI_MAP[catSlug] || {}).default || '🐾';
  }
  function bgForCat(catSlug) {
    return (EMOJI_MAP[catSlug] || {}).bg || '#faecd8';
  }

  // ── Cart ─────────────────────────────────────────────────────────
  let cartState = { items: [], subtotal: 0, count: 0 };

  async function syncCart() {
    try {
      const data = await apiGet('/cart');
      if (data.items !== undefined) { cartState = data; _renderCart(); _updateCartCount(); }
    } catch (e) { console.warn('[Cart sync failed]', e.message); }
  }

  function _updateCartCount() {
    const n = (cartState.items || []).reduce((s, i) => s + i.quantity, 0);
    document.querySelectorAll('#cartCount').forEach(el => { el.textContent = n; });
  }

  function _renderCart() {
    const body  = document.getElementById('cartBody');
    const foot  = document.getElementById('cartFoot');
    const empty = document.getElementById('cartEmpty');
    const items = cartState.items || [];

    _updateCartCount();

    if (!items.length) {
      if (empty) empty.style.display = 'flex';
      if (foot)  foot.style.display  = 'none';
      if (body)  { body.innerHTML = ''; if (empty) body.appendChild(empty); }
      return;
    }
    if (empty) empty.style.display = 'none';
    if (foot)  foot.style.display  = 'block';

    if (body) {
      body.innerHTML = items.map(item => {
        // FIX: use total_price (now returned by fixed backend) falling back to line_total
        const lineTotal = item.total_price || item.line_total || 0;
        return `
        <div class="cart-item" style="display:flex;gap:16px;padding:18px 0;border-bottom:1px solid var(--border)">
          <div style="width:72px;height:72px;border-radius:12px;background:var(--gold-pale);display:flex;align-items:center;justify-content:center;font-size:32px;flex-shrink:0">${item._emoji || '🐾'}</div>
          <div style="flex:1">
            <div style="font-size:10px;letter-spacing:1.5px;text-transform:uppercase;color:var(--gold);margin-bottom:2px">Velvet Paws</div>
            <div style="font-family:var(--serif);font-size:15px;font-weight:600;margin-bottom:2px">${item.product_name || item._name || ''}</div>
            <div style="font-size:11px;color:var(--muted);margin-bottom:10px">${item.variant_name || item._variant || ''}</div>
            <div style="display:flex;align-items:center;justify-content:space-between">
              <div style="display:flex;align-items:center;border:1px solid var(--border);border-radius:100px;overflow:hidden;background:var(--soft)">
                <button style="width:32px;height:32px;background:transparent;font-size:16px;cursor:pointer;border:none;display:flex;align-items:center;justify-content:center" onclick="vpCartQty('${item.id}',-1)">−</button>
                <span style="width:28px;text-align:center;font-size:13px;font-weight:500">${item.quantity}</span>
                <button style="width:32px;height:32px;background:transparent;font-size:16px;cursor:pointer;border:none;display:flex;align-items:center;justify-content:center" onclick="vpCartQty('${item.id}',1)">+</button>
              </div>
              <div style="display:flex;align-items:center;gap:8px">
                <span style="font-family:var(--serif);font-size:15px;font-weight:600">₹${lineTotal.toLocaleString('en-IN')}</span>
                <button onclick="vpCartRemove('${item.id}')" style="width:28px;height:28px;border-radius:50%;border:1px solid var(--border);background:transparent;font-size:11px;color:var(--muted);cursor:pointer;display:flex;align-items:center;justify-content:center">✕</button>
              </div>
            </div>
          </div>
        </div>`;
      }).join('');
    }

    // FIX: use total_price fallback to line_total
    const total = items.reduce((s, i) => s + (i.total_price || i.line_total || 0), 0);
    const tv = document.getElementById('cartTotal');
    if (tv) tv.textContent = '₹' + total.toLocaleString('en-IN');
    const rem = Math.max(0, 999 - total);
    const sf  = document.getElementById('shipFill');
    if (sf)  sf.style.width = Math.min(100, (total / 999) * 100) + '%';
    const sm  = document.getElementById('shipMsg');
    if (sm) {
      if (!rem) { sm.textContent = '🎉 Free shipping unlocked!'; sm.style.color = 'var(--sage)'; }
      else { sm.innerHTML = '🚚 Add ₹' + rem.toFixed(0) + ' more for free shipping!'; sm.style.color = ''; }
    }
  }

  window.addToCart = async function (item) {
    try {
      const payload = {
        productId: item.productId || null,
        variantId: item.variantId || null,
        quantity:  item.quantity  || 1,
        sessionId: getSessionId(),
      };
      const data = await apiPost('/cart/add', payload);
      if (data.items !== undefined) {
        cartState = data;
        // Attach display emoji to newly added item
        const last = data.items[data.items.length - 1];
        if (last) { last._name = item.name; last._emoji = item.emoji || '🐾'; last._variant = item.variant || ''; }
        _renderCart();
      }
      if (typeof showToast === 'function') showToast((item.name || 'Item') + ' added to cart! 🛍');
      if (typeof openCart  === 'function') setTimeout(openCart, 350);
    } catch (e) {
      if (typeof showToast === 'function') showToast((item.name || 'Item') + ' added to cart! 🛍');
    }
  };

  window.vpCartQty = async function (itemId, delta) {
    const item = (cartState.items || []).find(i => i.id === itemId);
    if (!item) return;
    const newQty = Math.max(1, item.quantity + delta);
    try {
      const data = await apiPut('/cart/item/' + itemId, { quantity: newQty });
      if (data.items !== undefined) { cartState = data; _renderCart(); }
    } catch (e) {}
  };

  window.vpCartRemove = async function (itemId) {
    try {
      const data = await apiDel('/cart/item/' + itemId);
      if (data.items !== undefined) { cartState = data; _renderCart(); }
    } catch (e) {}
  };

  // ── Search ───────────────────────────────────────────────────────
  let _searchTimer = null;
  window.handleSearch = function (q) {
    clearTimeout(_searchTimer);
    const res = document.getElementById('searchResults');
    const trd = document.getElementById('searchTrending');
    if (!q || !q.trim()) {
      if (res) res.innerHTML = '';
      if (trd) trd.style.display = '';
      return;
    }
    if (trd) trd.style.display = 'none';
    if (res) res.innerHTML = '<div style="text-align:center;padding:20px;color:var(--muted);font-size:13px">Searching…</div>';
    _searchTimer = setTimeout(async function () {
      try {
        const data  = await apiGet('/search/suggest?q=' + encodeURIComponent(q));
        const prods = data.suggestions || [];
        if (!prods.length) {
          if (res) res.innerHTML = '<div style="text-align:center;padding:32px;color:var(--muted);grid-column:1/-1;font-size:14px">No results for "' + q + '"<br><small>Try: shampoo, balm, brush</small></div>';
          return;
        }
        if (res) res.innerHTML = prods.map(function (p) {
          return '<div class="search-result-card" onclick="window.location.href=\'product.html?slug=' + p.slug + '\'">' +
            '<div class="search-result-img">🐾</div>' +
            '<div class="search-result-body"><div class="search-result-name">' + p.name + '</div>' +
            '<div class="search-result-price">₹' + Number(p.price).toLocaleString('en-IN') + '</div></div></div>';
        }).join('');
      } catch (e) {}
    }, 300);
  };

  // ── Newsletter ───────────────────────────────────────────────────
  window.handleNewsletter = async function (e) {
    e.preventDefault();
    const form  = e.target;
    const input = form.querySelector('input[type="email"]') || form.querySelector('input');
    if (!input || !input.value.trim()) return;
    try {
      const data = await apiPost('/newsletter/subscribe', { email: input.value.trim(), source: 'website' });
      if (typeof showToast === 'function') showToast(data.message || '🎉 Welcome! Check your inbox for 10% off.');
    } catch (e) {
      if (typeof showToast === 'function') showToast('🎉 Welcome! Check your inbox for 10% off.');
    }
    input.value = '';
  };

  // ── Wishlist ─────────────────────────────────────────────────────
  let _wishIds = new Set();

  async function _loadWishlistState() {
    if (!getToken()) return;
    try {
      const data  = await apiGet('/wishlist');
      const wlist = data.data || data.wishlist || [];
      _wishIds    = new Set(wlist.map(w => String(w.product_id)));
      document.querySelectorAll('[data-product-id]').forEach(function (card) {
        const btn = card.querySelector('.prod-wish-btn, .prod-wish');
        if (btn) btn.textContent = _wishIds.has(card.dataset.productId) ? '♥' : '♡';
      });
    } catch (e) {}
  }

  // FIX: properly toggle — POST toggles (add if not present, remove if present)
  window.toggleWish = async function (e, btn) {
    e.stopPropagation();
    const card      = btn.closest('[data-product-id]');
    const productId = card && card.dataset.productId;

    if (!productId) {
      // No product ID — pure visual toggle (fallback for static pages)
      const on = btn.textContent.trim() === '♥';
      btn.textContent = on ? '♡' : '♥';
      btn.style.color = on ? '' : '#e05050';
      if (typeof showToast === 'function') showToast(on ? 'Removed from wishlist' : 'Added to wishlist! ♥');
      return;
    }

    if (!getToken()) {
      if (typeof showToast === 'function') showToast('Please log in to save to wishlist');
      return;
    }

    try {
      // FIX: POST now toggles — backend returns { action: 'added' | 'removed' }
      const data  = await apiPost('/wishlist/' + productId, {});
      const added = data.action === 'added';
      btn.textContent = added ? '♥' : '♡';
      btn.style.color = added ? '#e05050' : '';
      if (added) _wishIds.add(String(productId)); else _wishIds.delete(String(productId));
      if (typeof showToast === 'function') showToast(added ? 'Added to wishlist! ♥' : 'Removed from wishlist');
    } catch (e) {
      if (typeof showToast === 'function') showToast('Could not update wishlist');
    }
  };

  // ── Product Card Renderer ────────────────────────────────────────
  window.vpRenderCard = function (p, delay) {
    const catSlug = p.category_slug || (p.category && p.category.slug) || '';
    const emoji   = emojiForProduct(p, catSlug);
    const bg      = bgForCat(catSlug);
    const badge   = p.is_bestseller ? '<span class="prod-tag tag-best">Bestseller</span>'
                  : p.is_new        ? '<span class="prod-tag tag-new">New</span>'
                  : '';
    const stars   = p.rating ? p.rating.average.toFixed(1) : '5.0';
    const count   = p.rating ? p.rating.count : 0;
    const starStr = '★'.repeat(Math.min(5, Math.round(p.rating ? p.rating.average : 5)));
    const old     = p.compare_price ? '<span class="prod-card-old">₹' + Number(p.compare_price).toLocaleString('en-IN') + '</span>' : '';
    const d       = delay ? ' reveal-delay-' + delay : '';
    const wished  = _wishIds.has(String(p.id)) ? '♥' : '♡';

    return '<article class="prod-card reveal' + d + '" data-product-id="' + p.id + '">' +
      '<div class="prod-card-img" style="background:' + bg + '">' +
        '<span class="prod-card-emoji">' + emoji + '</span>' + badge +
        '<button class="prod-wish-btn" onclick="toggleWish(event,this)" aria-label="Wishlist">' + wished + '</button>' +
        '<div class="prod-quick" onclick="window.location.href=\'product.html?slug=' + p.slug + '\'">Quick View →</div>' +
      '</div>' +
      '<div class="prod-card-body">' +
        '<p class="prod-card-brand">Velvet Paws</p>' +
        '<h2 class="prod-card-name">' + p.name + '</h2>' +
        '<div class="prod-card-stars">' + starStr + ' <span>(' + count + ')</span></div>' +
        '<p class="prod-card-desc">' + (p.short_desc || '') + '</p>' +
        '<div class="prod-card-footer">' +
          '<div><span class="prod-card-price">₹' + Number(p.price).toLocaleString('en-IN') + '</span>' + old + '</div>' +
          '<button class="prod-add" onclick="addToCart({name:\'' + p.name.replace(/'/g, "\\'") + '\',price:' + p.price + ',emoji:\'' + emoji + '\',productId:\'' + p.id + '\'})">+ Add</button>' +
        '</div>' +
      '</div>' +
    '</article>';
  };

  // ── Category Grid Loader ─────────────────────────────────────────
  async function loadCategoryGrid(categorySlug, extraParams) {
    const grid = document.getElementById('productsGrid');
    if (!grid) return;
    grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:60px 20px;color:var(--muted)">Loading products…</div>';
    try {
      const qs    = '/products?category=' + categorySlug + '&limit=20' + (extraParams || '');
      const data  = await apiGet(qs);
      const prods = data.data || data.products || [];
      if (!prods.length) {
        grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:60px 20px;color:var(--muted)">No products found.</div>';
        return;
      }
      grid.innerHTML = prods.map(function (p, i) { return vpRenderCard(p, (i % 4) + 1); }).join('');
      if (window._revealIO) grid.querySelectorAll('.reveal').forEach(function (el) { window._revealIO.observe(el); });
    } catch (e) {
      grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:60px 20px;color:var(--muted)">Could not load products. Make sure the server is running at ' + API + '</div>';
    }
  }
  window.loadCategoryGrid = loadCategoryGrid;

  // ── Product Detail ───────────────────────────────────────────────
  async function loadProductDetail(slug) {
    try {
      const data = await apiGet('/products/' + slug);
      const p    = data.product;
      if (!p) return;

      const setTxt  = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
      const setHTML = (id, val) => { const el = document.getElementById(id); if (el) el.innerHTML   = val; };

      setTxt('pdName',     p.name);
      setTxt('pdBrand',    'Velvet Paws');
      setTxt('pdPrice',    '₹' + Number(p.price).toLocaleString('en-IN'));
      setTxt('pdDesc',     p.description || '');
      setTxt('pdShort',    p.short_desc  || '');
      if (p.compare_price) setTxt('pdOldPrice', '₹' + Number(p.compare_price).toLocaleString('en-IN'));
      if (p.rating) {
        setTxt('pdRating',      p.rating.average.toFixed(1));
        setTxt('pdRatingCount', '(' + p.rating.count + ' reviews)');
      }

      const varSel = document.getElementById('pdVariants');
      if (varSel && p.variants && p.variants.length) {
        varSel.innerHTML = p.variants.map(v =>
          '<option value="' + v.id + '"' + (v.is_default ? ' selected' : '') + '>' +
          v.name + ' — ₹' + Number(v.price || p.price).toLocaleString('en-IN') + '</option>'
        ).join('');
      }

      const bcCat = document.getElementById('pdBreadCat');
      if (bcCat && p.category_name) bcCat.textContent = p.category_name;

      const addBtn = document.getElementById('pdAddToCart');
      if (addBtn) {
        addBtn.onclick = function () {
          const vid = varSel ? varSel.value : null;
          addToCart({ name: p.name, price: p.price, emoji: '🐾', productId: p.id, variantId: vid });
        };
      }

      loadProductReviews(p.id);
    } catch (e) { console.error('[Product detail error]', e); }
  }

  async function loadProductReviews(productId) {
    const container = document.getElementById('reviewsList');
    if (!container) return;
    try {
      const data    = await apiGet('/reviews/' + productId);
      // FIX: backend returns data.data (paginated) — reviews have .name and .body
      const reviews = data.data || data.reviews || [];
      if (!reviews.length) {
        container.innerHTML = '<p style="color:var(--muted);text-align:center;padding:24px">No reviews yet. Be the first!</p>';
        return;
      }
      container.innerHTML = reviews.map(function (r) {
        return '<div style="border-bottom:1px solid var(--border);padding:20px 0">' +
          '<div style="display:flex;align-items:center;gap:12px;margin-bottom:8px">' +
            '<span style="font-weight:600;font-size:14px">' + (r.reviewer_name || r.name || 'Anonymous') + '</span>' +  // FIX: both aliases
            (r.dog_name ? '<span style="font-size:12px;color:var(--muted)">🐾 ' + r.dog_name + '</span>' : '') +
            '<span style="color:var(--gold);font-size:13px">' + '★'.repeat(Math.min(5, r.rating || 0)) + '</span>' +
          '</div>' +
          (r.title ? '<div style="font-weight:600;font-size:13px;margin-bottom:6px">' + r.title + '</div>' : '') +
          '<p style="font-size:14px;color:var(--muted);line-height:1.7">' + (r.comment || r.body || '') + '</p>' +  // FIX: both aliases
          (r.is_verified ? '<span style="font-size:11px;color:var(--sage);font-weight:500">✓ Verified Purchase</span>' : '') +
        '</div>';
      }).join('');
    } catch (e) {}
  }

  // ── Wishlist Page ────────────────────────────────────────────────
  async function loadWishlistPage() {
    const grid = document.getElementById('wishGrid') || document.getElementById('wishlistGrid');
    if (!grid) return;
    if (!getToken()) {
      grid.innerHTML = '<div style="text-align:center;padding:60px;color:var(--muted)">' +
        '<p style="font-size:16px;margin-bottom:16px">Please log in to view your wishlist.</p>' +
        '<a href="index.html" class="btn-primary" style="display:inline-block">Go to Home</a></div>';
      return;
    }
    try {
      const data  = await apiGet('/wishlist');
      // FIX: backend returns { wishlist: [...] } — items have .name .slug .price etc at top level
      const items = data.wishlist || data.data || [];
      const grid2 = document.getElementById('wishGrid');
      if (!items.length) {
        if (grid2) { grid2.style.display = 'none'; }
        const empty = document.getElementById('wishEmpty');
        if (empty) empty.style.display = 'block';
        return;
      }
      if (grid2) {
        grid2.innerHTML = items.map(function (w, i) {
          return vpRenderCard({
            id:            w.product_id,
            name:          w.name,          // FIX: was w.product_name
            slug:          w.slug,          // FIX: was w.product_slug
            price:         w.price,
            compare_price: w.compare_price,
            short_desc:    w.short_desc,
            is_bestseller: w.is_bestseller,
            is_new:        w.is_new,
            category_slug: w.category_slug,
            rating: {
              average: w.rating_avg   || 0,  // FIX: backend now returns these aliases
              count:   w.rating_count || 0,
            },
          }, (i % 4) + 1);
        }).join('');
        if (window._revealIO) grid2.querySelectorAll('.reveal').forEach(el => window._revealIO.observe(el));
      }
    } catch (e) { console.error('[Wishlist page error]', e); }
  }

  // ── Order Tracking ───────────────────────────────────────────────
  async function handleTrackSubmit(e) {
    e.preventDefault();
    const orderNum  = (document.getElementById('trackOrderNum') || document.getElementById('orderNum'))?.value?.trim();
    const emailVal  = (document.getElementById('trackEmail')    || document.getElementById('orderEmail'))?.value?.trim();
    const resultEl  = document.getElementById('trackResult');
    if (!orderNum || !emailVal) return;
    if (resultEl) resultEl.innerHTML = '<div style="text-align:center;padding:32px;color:var(--muted)">Looking up your order…</div>';
    try {
      // FIX: correct endpoint is POST /api/orders/track
      const data = await apiPost('/orders/track', { orderNumber: orderNum, email: emailVal });
      if (!data.order) {
        if (resultEl) resultEl.innerHTML = '<div style="text-align:center;padding:32px;color:#c0392b">Order not found. Please check your order number and email.</div>';
        return;
      }
      const o       = data.order;
      const history = data.history || [];
      const STEPS   = ['pending','confirmed','processing','shipped','out_for_delivery','delivered'];
      const LABELS  = { pending:'Order Placed', confirmed:'Confirmed', processing:'Packed',
                        shipped:'Shipped', out_for_delivery:'Out for Delivery', delivered:'Delivered', cancelled:'Cancelled' };
      const curIdx  = STEPS.indexOf(o.status);
      const stepsHTML = STEPS.map((s, i) => {
        const done    = i <= curIdx;
        const current = i === curIdx;
        const hist    = history.find(h => h.status === s);
        return '<div style="display:flex;align-items:flex-start;gap:16px;margin-bottom:24px">' +
          '<div style="width:32px;height:32px;border-radius:50%;background:' + (done ? 'var(--gold)' : 'var(--border)') + ';display:flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0;color:' + (done ? 'white' : 'var(--muted)') + '">' + (done ? '✓' : (i + 1)) + '</div>' +
          '<div><div style="font-weight:600;font-size:14px;color:' + (current ? 'var(--gold)' : done ? 'var(--bark)' : 'var(--muted)') + '">' + (LABELS[s] || s) + '</div>' +
          (hist ? '<div style="font-size:12px;color:var(--muted)">' + new Date(hist.created_at * 1000).toLocaleDateString('en-IN', { day:'numeric',month:'short',year:'numeric' }) + '</div>' : '') +
          '</div></div>';
      }).join('');
      if (resultEl) resultEl.innerHTML =
        '<div style="border:1px solid var(--border);border-radius:var(--radius-lg);padding:32px;margin-top:24px">' +
        '<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:28px">' +
        '<div><div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:var(--gold)">Order Number</div><div style="font-size:18px;font-weight:600;font-family:var(--serif)">' + o.order_number + '</div></div>' +
        '<div><div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:var(--gold)">Total</div><div style="font-size:18px;font-weight:600">₹' + Number(o.total).toLocaleString('en-IN') + '</div></div>' +
        '<div><div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:var(--gold)">Status</div><div style="font-size:14px;font-weight:600;color:var(--gold)">' + (LABELS[o.status] || o.status) + '</div></div>' +
        '</div>' + stepsHTML +
        (o.tracking_number ? '<div style="margin-top:16px;padding:16px;background:var(--soft);border-radius:var(--radius-md);font-size:14px">📦 Tracking: <strong>' + o.tracking_number + '</strong>' + (o.courier_name ? ' via ' + o.courier_name : '') + '</div>' : '') +
        '</div>';
    } catch (err) {
      if (resultEl) resultEl.innerHTML = '<div style="text-align:center;padding:32px;color:#c0392b">Something went wrong. Please try again.</div>';
    }
  }

  // ── Contact Form ─────────────────────────────────────────────────
  async function handleContactSubmit(e) {
    e.preventDefault();
    const form = e.target;
    const get  = id => (form.querySelector('#' + id) || document.getElementById(id))?.value?.trim() || '';
    const payload = {
      firstName: get('firstName') || get('fname'),
      lastName:  get('lastName')  || get('lname'),
      email:     get('email')     || get('contactEmail'),
      phone:     get('phone'),
      subject:   get('subject'),
      dogName:   get('dogName')   || get('petName'),
      message:   get('message'),
    };
    const newsEl    = form.querySelector('[name="newsletter"]') || form.querySelector('#newsletter');
    const wantsNews = newsEl ? newsEl.checked : false;
    try {
      await apiPost('/contact', payload);
      if (wantsNews && payload.email) apiPost('/newsletter/subscribe', { email: payload.email, source: 'contact-form' }).catch(() => {});
      if (typeof showToast === 'function') showToast('Message sent! We\'ll get back to you within 24 hours 🐾');
      form.reset();
    } catch (err) {
      if (typeof showToast === 'function') showToast('Something went wrong. Please email us directly at hello@velvetpaws.in');
    }
  }

  // ── Init ─────────────────────────────────────────────────────────
  document.addEventListener('DOMContentLoaded', async function () {
    // Sync cart on every page load
    await syncCart();

    // Load wishlist state if logged in
    if (getToken()) _loadWishlistState();

    // Update nav UI for logged-in user
    const user = getUser();
    if (user) {
      document.querySelectorAll('.nav-user-name').forEach(el => { el.textContent = user.name || ''; });
    }

    // Category pages: auto-load if grid has data-category attribute
    const grid = document.getElementById('productsGrid');
    if (grid && grid.dataset.category) {
      await loadCategoryGrid(grid.dataset.category);

      const sortSel = document.getElementById('sortSelect');
      if (sortSel) {
        sortSel.addEventListener('change', function () {
          loadCategoryGrid(grid.dataset.category, '&sort=' + sortSel.value);
        });
      }

      document.querySelectorAll('[data-filter]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          document.querySelectorAll('[data-filter]').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          const sub  = btn.dataset.filter;
          const extra = (sub && sub !== 'all') ? '&subcategory=' + sub : '';
          const sort  = sortSel ? '&sort=' + sortSel.value : '';
          loadCategoryGrid(grid.dataset.category, extra + sort);
        });
      });
    }

    // Product detail page
    if (document.getElementById('productDetail')) {
      const slug = new URLSearchParams(window.location.search).get('slug');
      if (slug) loadProductDetail(slug);
    }

    // Wishlist page
    if (document.getElementById('wishGrid') || document.getElementById('wishlistGrid')) {
      loadWishlistPage();
    }

    // Order tracking form
    const trackForm = document.getElementById('trackForm');
    if (trackForm) trackForm.addEventListener('submit', handleTrackSubmit);

    // Contact form
    const contactForm = document.getElementById('contactForm');
    if (contactForm) contactForm.addEventListener('submit', handleContactSubmit);

    // Expose reveal IO for re-observation
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('visible'); io.unobserve(e.target); } });
    }, { threshold: 0.1 });
    window._revealIO = io;
    document.querySelectorAll('.reveal').forEach(el => io.observe(el));
  });

})();