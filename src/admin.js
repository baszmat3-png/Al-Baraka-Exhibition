'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { query, tx, getSettings, DEFAULT_SETTINGS } = require('./db');
const { requireAdmin } = require('./auth');
const { applyTx, integrityCheck } = require('./wallet');
const wa = require('./whatsapp');

const r = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const bad = (msg, status = 400) => { const e = new Error(msg); e.status = status; return e; };

r.use(requireAdmin);

const moneyLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: 'عمليات شحن كثيرة خلال دقيقة' } });

async function audit(req, action, details) {
  await query('INSERT INTO audit_log (admin_id, action, details, ip) VALUES ($1,$2,$3,$4)',
    [req.user.id, action, JSON.stringify(details || {}), req.ip]);
}

const num = (v) => (v === '' || v == null ? null : Number(v));
const str = (v, n = 500) => (v == null || v === '' ? null : String(v).slice(0, n));

/* ---------- لوحة المعلومات ---------- */
r.get('/stats', wrap(async (req, res) => {
  const [u, p, o, w, due, b] = await Promise.all([
    query("SELECT count(*)::int AS n FROM users WHERE role = 'user'"),
    query("SELECT count(*) FILTER (WHERE type='car' AND status='active')::int AS cars, count(*) FILTER (WHERE type='phone' AND status='active')::int AS phones FROM products"),
    query("SELECT count(*) FILTER (WHERE status='pending')::int AS pending, count(*) FILTER (WHERE status='active')::int AS active, count(*)::int AS total, coalesce(sum(total) FILTER (WHERE status NOT IN ('rejected','cancelled')),0) AS sales FROM orders"),
    query("SELECT coalesce(sum(balance),0) AS balances FROM users"),
    query("SELECT count(*)::int AS overdue, coalesce(sum(amount),0) AS overdue_amount FROM installments i JOIN orders o ON o.id=i.order_id WHERE i.paid_at IS NULL AND i.due_date < current_date AND o.status='active'"),
    query("SELECT coalesce(sum(clicks),0)::int AS clicks FROM banners")
  ]);
  const recent = await query(`SELECT o.id, o.product_name, o.plan, o.total, o.status, o.created_at, u.name AS user_name
    FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.id DESC LIMIT 8`);
  res.json({ users: u.rows[0].n, ...p.rows[0], orders: o.rows[0], balances: w.rows[0].balances, ...due.rows[0], banner_clicks: b.rows[0].clicks, recent: recent.rows });
}));

/* ---------- الصور ---------- */
r.post('/images/:id/thumb', express.raw({ type: ['image/jpeg', 'image/webp'], limit: '300kb' }), wrap(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw bad('صورة غير صالحة');
  await query('UPDATE images SET thumb = $1, thumb_mime = $2 WHERE id = $3', [req.body, req.headers['content-type'], Number(req.params.id)]);
  res.json({ ok: true });
}));
r.post('/images', express.raw({ type: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], limit: '6mb' }), wrap(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw bad('أرسل صورة (jpg/png/webp)');
  const { rows } = await query('INSERT INTO images (mime, data) VALUES ($1,$2) RETURNING id', [req.headers['content-type'], req.body]);
  res.json({ url: `/img/${rows[0].id}` });
}));

/* ---------- المنتجات ---------- */
function productFields(b) {
  if (!['car', 'phone'].includes(b.type)) throw bad('النوع يجب أن يكون سيارة أو موبايل');
  if (!b.name) throw bad('الاسم مطلوب');
  if (!(Number(b.price) > 0)) throw bad('السعر غير صالح');
  const images = Array.isArray(b.images) ? b.images.map((x) => String(x).slice(0, 500)).slice(0, 15) : [];
  const specs = Array.isArray(b.specs) ? b.specs.filter((s) => s && s.k).map((s) => ({ k: String(s.k).slice(0, 40), v: String(s.v || '').slice(0, 80) })).slice(0, 30) : [];
  return [b.type, str(b.name, 120), str(b.brand, 60), num(b.year), str(b.mileage, 40), str(b.trim, 40), str(b.city, 40),
    Number(b.price), num(b.old_price), str(b.description, 4000), JSON.stringify(specs), JSON.stringify(images), str(b.badge, 30),
    !!b.featured, b.installment_allowed !== false, ['active', 'hidden', 'sold'].includes(b.status) ? b.status : 'active', Number(b.sort) || 0];
}

r.get('/products', wrap(async (req, res) => {
  const { rows } = await query(`SELECT p.*, u.name AS owner_name, u.phone AS owner_phone,
    (SELECT count(*)::int FROM product_reports r WHERE r.product_id = p.id) AS reports,
    (SELECT string_agg(r.reason, ' | ' ORDER BY r.id DESC) FROM product_reports r WHERE r.product_id = p.id) AS report_reasons
    FROM products p LEFT JOIN users u ON u.id = p.owner_id
    ORDER BY (p.approval = 'pending') DESC NULLS LAST, p.sort, p.id DESC LIMIT 1000`);
  res.json(rows);
}));

r.post('/products', wrap(async (req, res) => {
  const f = productFields(req.body || {});
  const { rows } = await query(`INSERT INTO products (type,name,brand,year,mileage,trim,city,price,old_price,description,specs,images,badge,featured,installment_allowed,status,sort)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`, f);
  await audit(req, 'product.create', { id: rows[0].id, name: rows[0].name });
  res.json(rows[0]);
}));

r.put('/products/:id', wrap(async (req, res) => {
  const f = productFields(req.body || {});
  const { rows } = await query(`UPDATE products SET type=$1,name=$2,brand=$3,year=$4,mileage=$5,trim=$6,city=$7,price=$8,old_price=$9,description=$10,
    specs=$11,images=$12,badge=$13,featured=$14,installment_allowed=$15,status=$16,sort=$17,updated_at=now(),
    approval = CASE WHEN approval = 'pending' AND $16 = 'active' THEN 'approved' ELSE approval END,
    image_credit = CASE WHEN $12::jsonb->>0 LIKE 'https://upload.wikimedia.org/%' THEN image_credit ELSE NULL END WHERE id=$18 RETURNING *`, [...f, Number(req.params.id)]);
  if (!rows.length) throw bad('غير موجود', 404);
  await audit(req, 'product.update', { id: rows[0].id, name: rows[0].name, price: rows[0].price });
  res.json(rows[0]);
}));

// تعديل جماعي لأسعار منتجات المعرض بنسبة مئوية (لا يمس عروض المستخدمين)
r.post('/products/bulk-price', wrap(async (req, res) => {
  const pct = Number((req.body || {}).percent);
  const type = (req.body || {}).type;
  if (!(pct >= -50 && pct <= 100) || pct === 0) throw bad('النسبة يجب أن تكون بين -50 و 100');
  const params = [1 + pct / 100];
  let where = 'owner_id IS NULL';
  if (type === 'car' || type === 'phone') { params.push(type); where += ' AND type = $2'; }
  const { rowCount } = await query(`UPDATE products SET price = round(price * $1), old_price = CASE WHEN old_price IS NULL THEN NULL ELSE round(old_price * $1) END,
    updated_at = now() WHERE ${where}`, params);
  await audit(req, 'products.bulk_price', { percent: pct, type: type || 'all', count: rowCount });
  res.json({ ok: true, count: rowCount });
}));

// إشعار عام لكل مستخدمي التطبيق
r.post('/push/broadcast', wrap(async (req, res) => {
  const push = require('./push');
  if (!push.enabled()) throw bad('الإشعارات غير مفعّلة: أضف FIREBASE_SERVICE_ACCOUNT في Render');
  const title = str((req.body || {}).title, 100), body = str((req.body || {}).body, 500);
  if (!title || !body) throw bad('اكتب العنوان والنص');
  const out = await push.broadcast(title, body, '#/');
  await audit(req, 'push.broadcast', { title, sent: out.sent });
  res.json(out);
}));
r.get('/push/status', wrap(async (req, res) => {
  const n = (await query('SELECT count(*)::int AS c, count(DISTINCT user_id)::int AS u FROM push_tokens')).rows[0];
  res.json({ enabled: require('./push').enabled(), devices: n.c, users: n.u });
}));

// عروض المستخدمين: موافقة / رفض
async function waSend(phone, msg) {
  const w = require('./whatsapp'); const cfg = await w.waConfig();
  if (cfg.wa_enabled && cfg.wa_api_key) await w.sendRaw(cfg, phone, msg, 'listing');
}
r.post('/products/:id/approve', wrap(async (req, res) => {
  const { rows } = await query(`UPDATE products SET approval='approved', reject_reason=NULL, status='active', updated_at=now()
    WHERE id=$1 AND owner_id IS NOT NULL RETURNING id, name, owner_id`, [Number(req.params.id)]);
  if (!rows.length) throw bad('غير موجود', 404);
  await query('DELETE FROM product_reports WHERE product_id = $1', [rows[0].id]);
  const u = (await query('SELECT name, phone FROM users WHERE id = $1', [rows[0].owner_id])).rows[0];
  if (u && u.phone) waSend(u.phone, `مرحباً ${u.name} 👋\nتمت الموافقة على عرضك «${rows[0].name}» وهو الآن ظاهر في المتجر.`).catch(() => {});
  require('./push').toUser(rows[0].owner_id, '✅ تمت الموافقة على عرضك', `«${rows[0].name}» ظاهر الآن في معرض المستخدمين`, '#/sell').catch(() => {});
  await audit(req, 'listing.approve', { id: rows[0].id, name: rows[0].name });
  res.json({ ok: true });
}));
r.post('/products/:id/reject', wrap(async (req, res) => {
  const reason = str((req.body || {}).reason, 300);
  const { rows } = await query(`UPDATE products SET approval='rejected', reject_reason=$2, status='hidden', updated_at=now()
    WHERE id=$1 AND owner_id IS NOT NULL RETURNING id, name, owner_id`, [Number(req.params.id), reason]);
  if (!rows.length) throw bad('غير موجود', 404);
  const u = (await query('SELECT name, phone FROM users WHERE id = $1', [rows[0].owner_id])).rows[0];
  require('./push').toUser(rows[0].owner_id, 'لم تتم الموافقة على عرضك', `«${rows[0].name}»${reason ? ' — ' + reason : ''}`, '#/sell').catch(() => {});
  if (u && u.phone) waSend(u.phone, `مرحباً ${u.name}\nلم تتم الموافقة على عرضك «${rows[0].name}».${reason ? '\nالسبب: ' + reason : ''}\nيمكنك تعديله وإعادة إرساله من التطبيق.`).catch(() => {});
  await audit(req, 'listing.reject', { id: rows[0].id, reason });
  res.json({ ok: true });
}));

r.post('/products/auto-images', wrap(async (req, res) => {
  const out = await require('./autoimages').fillMissingImages({ onlyEmpty: true });
  // تحديث صور الهواتف في الخلفية (يستغرق دقيقتين تقريباً)
  require('./autoimages').refreshPhoneImages()
    .then((r) => { console.log('📱 صور الهواتف:', r.updated, '/', r.total); return require('./autoimages').diversifyImages(); })
    .then((r) => console.log('🖼️ صور فريدة:', r)).catch(() => {});
  await audit(req, 'products.auto_images', { updated: out.updated, total: out.total });
  res.json(out);
}));

r.delete('/products/:id', wrap(async (req, res) => {
  const used = await query('SELECT 1 FROM orders WHERE product_id = $1 LIMIT 1', [Number(req.params.id)]);
  if (used.rowCount) {
    await query("UPDATE products SET status='hidden' WHERE id=$1", [Number(req.params.id)]);
    await audit(req, 'product.hide', { id: Number(req.params.id) });
    return res.json({ ok: true, hidden: true });
  }
  await query('DELETE FROM products WHERE id = $1', [Number(req.params.id)]);
  await audit(req, 'product.delete', { id: Number(req.params.id) });
  res.json({ ok: true });
}));

/* ---------- سلايدر الإعلانات ---------- */
function bannerFields(b) {
  if (!b.image) throw bad('صورة الإعلان مطلوبة');
  if (b.link && !/^(https?:\/\/|#\/|tel:|mailto:|whatsapp:)/i.test(b.link)) throw bad('الرابط يجب أن يبدأ بـ https:// أو #/ لصفحة داخل التطبيق');
  return [str(b.title, 120), String(b.image).slice(0, 500), str(b.link, 500), Number(b.sort) || 0, b.active !== false,
    b.starts_at || null, b.ends_at || null];
}
r.get('/banners', wrap(async (req, res) => res.json((await query('SELECT * FROM banners ORDER BY sort, id')).rows)));
r.post('/banners', wrap(async (req, res) => {
  const { rows } = await query('INSERT INTO banners (title,image,link,sort,active,starts_at,ends_at) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *', bannerFields(req.body || {}));
  await audit(req, 'banner.create', { id: rows[0].id });
  res.json(rows[0]);
}));
r.put('/banners/:id', wrap(async (req, res) => {
  const { rows } = await query('UPDATE banners SET title=$1,image=$2,link=$3,sort=$4,active=$5,starts_at=$6,ends_at=$7 WHERE id=$8 RETURNING *',
    [...bannerFields(req.body || {}), Number(req.params.id)]);
  await audit(req, 'banner.update', { id: Number(req.params.id) });
  res.json(rows[0]);
}));
r.delete('/banners/:id', wrap(async (req, res) => {
  await query('DELETE FROM banners WHERE id = $1', [Number(req.params.id)]);
  await audit(req, 'banner.delete', { id: Number(req.params.id) });
  res.json({ ok: true });
}));

/* ---------- أكواد الخصم ---------- */
function codeFields(b) {
  const code = String(b.code || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw bad('الكود: 3-30 حرفاً إنجليزياً أو رقماً');
  if (!['percent', 'fixed'].includes(b.kind)) throw bad('نوع الخصم غير صالح');
  if (!(Number(b.value) > 0)) throw bad('قيمة الخصم غير صالحة');
  if (b.kind === 'percent' && Number(b.value) > 90) throw bad('أقصى نسبة 90%');
  return [code, b.kind, Number(b.value), num(b.max_discount), num(b.min_amount), ['all', 'car', 'phone'].includes(b.applies_to) ? b.applies_to : 'all',
    num(b.max_uses), Math.max(1, Number(b.per_user) || 1), b.expires_at || null, b.active !== false];
}
r.get('/codes', wrap(async (req, res) => res.json((await query('SELECT * FROM discount_codes ORDER BY id DESC')).rows)));
r.post('/codes', wrap(async (req, res) => {
  const f = codeFields(req.body || {});
  const ex = await query('SELECT 1 FROM discount_codes WHERE code = $1', [f[0]]);
  if (ex.rowCount) throw bad('الكود موجود مسبقاً');
  const { rows } = await query(`INSERT INTO discount_codes (code,kind,value,max_discount,min_amount,applies_to,max_uses,per_user,expires_at,active)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, f);
  await audit(req, 'code.create', { code: rows[0].code });
  res.json(rows[0]);
}));
r.put('/codes/:id', wrap(async (req, res) => {
  const { rows } = await query(`UPDATE discount_codes SET code=$1,kind=$2,value=$3,max_discount=$4,min_amount=$5,applies_to=$6,max_uses=$7,per_user=$8,expires_at=$9,active=$10
    WHERE id=$11 RETURNING *`, [...codeFields(req.body || {}), Number(req.params.id)]);
  await audit(req, 'code.update', { id: Number(req.params.id) });
  res.json(rows[0]);
}));
r.delete('/codes/:id', wrap(async (req, res) => {
  const used = await query('SELECT 1 FROM discount_redemptions WHERE code_id = $1 LIMIT 1', [Number(req.params.id)]);
  if (used.rowCount) await query('UPDATE discount_codes SET active = false WHERE id = $1', [Number(req.params.id)]);
  else await query('DELETE FROM discount_codes WHERE id = $1', [Number(req.params.id)]);
  await audit(req, 'code.delete', { id: Number(req.params.id) });
  res.json({ ok: true });
}));

/* ---------- المستخدمون والمحفظة ---------- */
r.get('/users', wrap(async (req, res) => {
  const q = req.query.q ? `%${String(req.query.q).slice(0, 40)}%` : null;
  const { rows } = await query(`SELECT id, name, phone, email, role, balance, blocked, city, created_at, is_review,
      (SELECT count(*)::int FROM orders o WHERE o.user_id = u.id) AS orders
    FROM users u ${q ? 'WHERE name ILIKE $1 OR phone ILIKE $1 OR email ILIKE $1' : ''} ORDER BY id DESC LIMIT 300`, q ? [q] : []);
  res.json(rows);
}));

r.get('/users/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const u = await query('SELECT id, name, phone, email, role, balance, blocked, city, national_id, created_at FROM users WHERE id = $1', [id]);
  if (!u.rowCount) throw bad('غير موجود', 404);
  const t = await query(`SELECT w.*, a.name AS admin_name FROM wallet_tx w LEFT JOIN users a ON a.id = w.admin_id WHERE w.user_id = $1 ORDER BY w.id DESC LIMIT 200`, [id]);
  const o = await query('SELECT * FROM orders WHERE user_id = $1 ORDER BY id DESC', [id]);
  res.json({ user: u.rows[0], transactions: t.rows, orders: o.rows });
}));

/**
 * 💰 شحن / خصم رصيد — الطريق الوحيد لإضافة رصيد في النظام.
 * يتطلب: صلاحية أدمن من قاعدة البيانات + إعادة إدخال كلمة مرور الأدمن + مفتاح عدم تكرار + سقف أعلى + ملاحظة
 */
r.post('/users/:id/wallet', moneyLimiter, wrap(async (req, res) => {
  const { amount, action, note, password, idemKey } = req.body || {};
  const s = await getSettings();
  const value = Number(amount);
  if (!['topup', 'deduct'].includes(action)) throw bad('عملية غير صالحة');
  if (!(value > 0) || Math.round(value * 100) !== value * 100) throw bad('مبلغ غير صالح (رقمين عشريين كحد أقصى)');
  if (value > Number(s.max_topup)) throw bad(`أقصى مبلغ للعملية الواحدة ${s.max_topup}`);
  if (!note || String(note).trim().length < 3) throw bad('اكتب ملاحظة (مثلاً: رقم الوصل أو طريقة الدفع)');
  if (!idemKey || String(idemKey).length < 8) throw bad('مفتاح العملية مفقود');
  const me = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!(await bcrypt.compare(String(password || ''), me.rows[0].password_hash))) throw bad('كلمة مرور الأدمن غير صحيحة', 403);

  const t = await tx(async (c) => applyTx(c, {
    userId: Number(req.params.id), amount: action === 'topup' ? value : -value, type: action,
    note: String(note).slice(0, 200), adminId: req.user.id, idemKey: `adm:${req.user.id}:${idemKey}`
  }));
  await audit(req, `wallet.${action}`, { user: Number(req.params.id), amount: value, note, tx: t.id });
  const target = (await query('SELECT name, phone FROM users WHERE id = $1', [Number(req.params.id)])).rows[0];
  if (target) wa.notify(action, target.phone, { name: target.name, amount: value, balance: t.balance_after });
  res.json(t);
}));

r.post('/users/:id/block', wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) throw bad('لا يمكنك إيقاف حسابك');
  const rv = await query('SELECT is_review FROM users WHERE id = $1', [id]);
  if (rv.rows[0] && rv.rows[0].is_review) throw bad('حساب مراجعة Google Play محمي ولا يمكن إيقافه');
  const { rows } = await query('UPDATE users SET blocked = NOT blocked, token_version = token_version + 1 WHERE id = $1 RETURNING blocked', [id]);
  await audit(req, 'user.block', { id, blocked: rows[0] && rows[0].blocked });
  res.json(rows[0]);
}));

r.post('/users/:id/role', wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) throw bad('لا يمكنك تغيير صلاحيتك');
  const role = req.body.role === 'admin' ? 'admin' : 'user';
  const me = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!(await bcrypt.compare(String(req.body.password || ''), me.rows[0].password_hash))) throw bad('كلمة مرور الأدمن غير صحيحة', 403);
  await query('UPDATE users SET role = $1, token_version = token_version + 1 WHERE id = $2', [role, id]);
  await audit(req, 'user.role', { id, role });
  res.json({ ok: true });
}));

r.post('/users/:id/reset-password', wrap(async (req, res) => {
  const rv = await query('SELECT is_review FROM users WHERE id = $1', [Number(req.params.id)]);
  if (rv.rows[0] && rv.rows[0].is_review) throw bad('كلمة مرور حساب المراجعة تُدار من متغيرات Render (REVIEW_PASSWORD)');
  const pw = String(req.body.newPassword || '');
  if (pw.length < 6) throw bad('كلمة المرور 6 أحرف على الأقل');
  await query('UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2', [await bcrypt.hash(pw, 11), Number(req.params.id)]);
  await audit(req, 'user.reset_password', { id: Number(req.params.id) });
  res.json({ ok: true });
}));

/* ---------- الطلبات والأقساط ---------- */
r.get('/orders', wrap(async (req, res) => {
  const st = req.query.status;
  const { rows } = await query(`SELECT o.*, u.name AS user_name, u.phone AS user_phone,
      (SELECT count(*)::int FROM installments i WHERE i.order_id=o.id AND i.paid_at IS NOT NULL) AS paid_count,
      (SELECT count(*)::int FROM installments i WHERE i.order_id=o.id AND i.paid_at IS NULL AND i.due_date < current_date) AS overdue
    FROM orders o JOIN users u ON u.id = o.user_id ${st ? 'WHERE o.status = $1' : ''} ORDER BY o.id DESC LIMIT 300`, st ? [st] : []);
  res.json(rows);
}));

r.get('/orders/:id', wrap(async (req, res) => {
  const o = await query('SELECT o.*, u.name AS user_name, u.phone AS user_phone FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id = $1', [Number(req.params.id)]);
  if (!o.rowCount) throw bad('غير موجود', 404);
  const i = await query('SELECT * FROM installments WHERE order_id = $1 ORDER BY n', [Number(req.params.id)]);
  res.json({ order: o.rows[0], installments: i.rows });
}));

r.post('/orders/:id/approve', wrap(async (req, res) => {
  const out = await tx(async (c) => {
    const o = (await c.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [Number(req.params.id)])).rows[0];
    if (!o || o.status !== 'pending') throw bad('الطلب ليس بانتظار الموافقة');
    // نعتمد الجدول المحفوظ بالطلب وقت إنشائه: monthly × (months-1) + الباقي
    const financed = Math.round((Number(o.total) - Number(o.down_payment)) * 100);
    const monthly = Math.round(Number(o.monthly) * 100);
    const start = new Date();
    for (let n = 1; n <= o.months; n++) {
      const due = new Date(start.getFullYear(), start.getMonth() + n, Math.min(start.getDate(), 28));
      const amt = n === o.months ? financed - monthly * (o.months - 1) : monthly;
      await c.query('INSERT INTO installments (order_id, n, due_date, amount) VALUES ($1,$2,$3,$4)', [o.id, n, due.toISOString().slice(0, 10), (amt / 100).toFixed(2)]);
    }
    await c.query("UPDATE orders SET status='active', admin_note=$2, updated_at=now() WHERE id=$1", [o.id, str(req.body.note, 300)]);
    await c.query("UPDATE products SET status='sold', updated_at=now() WHERE id=$1 AND type='car'", [o.product_id]);
    return { ok: true, o };
  });
  await audit(req, 'order.approve', { id: Number(req.params.id) });
  const cu = (await query('SELECT name, phone FROM users WHERE id = $1', [out.o.user_id])).rows[0];
  if (cu) wa.notify('order_approved', cu.phone, { name: cu.name, order: out.o.id, product: out.o.product_name, monthly: out.o.monthly, months: out.o.months });
  res.json({ ok: true });
}));

r.post('/orders/:id/reject', wrap(async (req, res) => {
  const ro = await tx(async (c) => {
    const o = (await c.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [Number(req.params.id)])).rows[0];
    if (!o || !['pending', 'paid'].includes(o.status)) throw bad('لا يمكن رفض هذا الطلب');
    // إرجاع المبلغ المدفوع للمحفظة
    if (Number(o.down_payment) > 0) {
      await applyTx(c, { userId: o.user_id, amount: Number(o.down_payment), type: 'refund', note: `استرجاع: ${o.product_name}`,
        ref: `order:${o.id}`, adminId: req.user.id, idemKey: `refund:order:${o.id}` });
    }
    if (o.discount_code) {
      await c.query('UPDATE discount_codes SET used_count = GREATEST(used_count - 1, 0) WHERE code = $1', [o.discount_code]);
      await c.query('DELETE FROM discount_redemptions WHERE order_id = $1', [o.id]);
    }
    await c.query("UPDATE orders SET status='rejected', admin_note=$2, updated_at=now() WHERE id=$1", [o.id, str(req.body.note, 300)]);
    await c.query("UPDATE products SET status='active' WHERE id=$1 AND status='sold'", [o.product_id]);
    return o;
  });
  await audit(req, 'order.reject', { id: Number(req.params.id), note: req.body.note });
  const ru = (await query('SELECT name, phone FROM users WHERE id = $1', [ro.user_id])).rows[0];
  if (ru) wa.notify('order_rejected', ru.phone, { name: ru.name, order: ro.id, product: ro.product_name, amount: ro.down_payment, note: req.body.note ? 'السبب: ' + String(req.body.note).slice(0, 200) : '' });
  res.json({ ok: true });
}));

r.post('/orders/:id/deliver', wrap(async (req, res) => {
  const { rows } = await query("UPDATE orders SET status = CASE WHEN plan='cash' THEN 'delivered' ELSE status END, admin_note = coalesce($2, admin_note), updated_at=now() WHERE id=$1 RETURNING status", [Number(req.params.id), str(req.body.note, 300)]);
  await audit(req, 'order.deliver', { id: Number(req.params.id) });
  res.json(rows[0]);
}));

r.get('/installments/overdue', wrap(async (req, res) => {
  const { rows } = await query(`SELECT i.*, o.product_name, u.name AS user_name, u.phone AS user_phone, current_date - i.due_date AS days_late
    FROM installments i JOIN orders o ON o.id=i.order_id JOIN users u ON u.id=o.user_id
    WHERE i.paid_at IS NULL AND i.due_date < current_date AND o.status='active' ORDER BY i.due_date LIMIT 300`);
  res.json(rows);
}));

/* ---------- الإعدادات (تحكم كامل بالتطبيق) ---------- */
r.get('/settings', wrap(async (req, res) => res.json(await getSettings())));
r.put('/settings', wrap(async (req, res) => {
  const b = req.body || {};
  const allowed = Object.keys(DEFAULT_SETTINGS);
  const changed = {};
  for (const k of allowed) {
    if (!(k in b)) continue;
    let v = b[k];
    if (k === 'installment_plans') {
      if (!Array.isArray(v)) throw bad('خطط التقسيط غير صالحة');
      const seen = new Set();
      v = v.map((p) => ({ months: Math.round(Number(p.months)), percent: Math.round(Number(p.percent) * 100) / 100, active: p.active !== false }))
        .filter((p) => p.months > 0 && p.months <= 120 && p.percent >= 0 && p.percent <= 500)
        .filter((p) => (seen.has(p.months) ? false : seen.add(p.months)))
        .sort((a, b) => a.months - b.months);
      if (v.length && !v.some((p) => p.active)) throw bad('فعّل خطة واحدة على الأقل');
    }
    if (['down_options', 'month_options'].includes(k)) {
      v = (Array.isArray(v) ? v : String(v).split(',')).map(Number).filter((x) => x > 0 && x <= 120);
      if (!v.length) throw bad('قائمة الخيارات فارغة');
    }
    if (['yearly_rate', 'zero_interest_months', 'min_down_percent', 'max_topup', 'tier1_percent', 'tier1_months', 'tier2_percent'].includes(k)) {
      v = Number(v); if (!(v >= 0)) throw bad(`قيمة ${k} غير صالحة`);
    }
    if (['primary_color', 'accent_color'].includes(k) && !/^#[0-9a-f]{6}$/i.test(v)) throw bad('اللون بصيغة #RRGGBB');
    if (['cars_enabled', 'phones_enabled'].includes(k)) v = !!v;
    if (typeof v === 'string') v = v.slice(0, ['about_text', 'terms_text', 'privacy_text'].includes(k) ? 8000 : 500);
    await query('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [k, JSON.stringify(v)]);
    changed[k] = v;
  }
  await audit(req, 'settings.update', changed);
  res.json(await getSettings());
}));

/* ---------- ربط واتساب (WP Sender) ---------- */
const WA_KEYS = ['wa_enabled', 'wa_base_url', 'wa_session', 'wa_sender_phone', 'wa_admin_phone', 'wa_otp_enabled', 'wa_auto_reminders', 'wa_remind_days', 'wa_events', 'wa_templates'];
const mask = (k) => (k ? k.slice(0, 6) + '••••••' + k.slice(-4) : '');

r.get('/whatsapp', wrap(async (req, res) => {
  const c = await wa.waConfig();
  const last = (await query('SELECT * FROM wa_log ORDER BY id DESC LIMIT 1')).rows[0] || null;
  const st = (await query(`SELECT count(*) FILTER (WHERE ok)::int AS ok, count(*) FILTER (WHERE NOT ok)::int AS failed
    FROM wa_log WHERE created_at > now() - interval '24 hours'`)).rows[0];
  const out = {}; for (const k of WA_KEYS) out[k] = c[k];
  res.json({ ...out, wa_api_key_masked: mask(c.wa_api_key), has_key: !!c.wa_api_key, labels: wa.EVENT_LABELS, defaults: wa.WA_DEFAULTS.wa_templates, last, stats24h: st });
}));

r.put('/whatsapp', wrap(async (req, res) => {
  const b = req.body || {};
  const put = (k, v) => query('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [k, JSON.stringify(v)]);
  if (b.wa_base_url !== undefined) {
    const u = String(b.wa_base_url).trim();
    if (!/^https:\/\/[^\s]+$/i.test(u)) throw bad('رابط API يجب أن يبدأ بـ https://');
    await put('wa_base_url', u.replace(/\/+$/, ''));
  }
  if (b.wa_api_key) await put('wa_api_key', String(b.wa_api_key).trim().slice(0, 200)); // فارغ = إبقاء المفتاح الحالي
  for (const k of ['wa_enabled', 'wa_otp_enabled', 'wa_auto_reminders']) if (b[k] !== undefined) await put(k, !!b[k]);
  for (const k of ['wa_session', 'wa_sender_phone', 'wa_admin_phone']) if (b[k] !== undefined) await put(k, String(b[k]).trim().slice(0, 60));
  if (b.wa_remind_days !== undefined) await put('wa_remind_days', Math.max(0, Math.min(30, Number(b.wa_remind_days) || 0)));
  if (b.wa_events && typeof b.wa_events === 'object') {
    const ev = {}; for (const k of Object.keys(wa.EVENT_LABELS)) ev[k] = !!b.wa_events[k]; await put('wa_events', ev);
  }
  if (b.wa_templates && typeof b.wa_templates === 'object') {
    const t = {}; for (const k of Object.keys(wa.EVENT_LABELS)) t[k] = String(b.wa_templates[k] || wa.WA_DEFAULTS.wa_templates[k]).slice(0, 1000); await put('wa_templates', t);
  }
  await audit(req, 'whatsapp.update', { enabled: b.wa_enabled, keyChanged: !!b.wa_api_key });
  res.json({ ok: true });
}));

r.post('/whatsapp/test', wrap(async (req, res) => {
  const c = await wa.waConfig();
  const phone = req.body.phone || c.wa_admin_phone;
  if (!phone) throw bad('أدخل رقماً للتجربة');
  try { await wa.sendRaw(c, phone, String(req.body.message || `✅ رسالة تجربة من ${c._settings.app_name}`).slice(0, 1000), 'test'); }
  catch (e) { throw bad('فشل الإرسال: ' + e.message); }
  res.json({ ok: true });
}));

r.post('/whatsapp/send', wrap(async (req, res) => {
  const c = await wa.waConfig();
  const u = (await query('SELECT name, phone FROM users WHERE id = $1', [Number(req.body.userId)])).rows[0];
  if (!u || !u.phone) throw bad('المستخدم ليس لديه رقم هاتف');
  const msg = wa.fill(String(req.body.message || ''), { name: u.name, app: c._settings.app_name });
  if (!msg) throw bad('اكتب الرسالة');
  try { await wa.sendRaw(c, u.phone, msg.slice(0, 1500), 'manual'); } catch (e) { throw bad('فشل الإرسال: ' + e.message); }
  await audit(req, 'whatsapp.send', { user: Number(req.body.userId) });
  res.json({ ok: true });
}));

r.post('/whatsapp/remind', wrap(async (req, res) => {
  const out = await wa.sendDueReminders({ force: true });
  await audit(req, 'whatsapp.remind', out);
  res.json(out);
}));

r.get('/whatsapp/log', wrap(async (req, res) => res.json((await query('SELECT * FROM wa_log ORDER BY id DESC LIMIT 200')).rows)));

/* ---------- الأمان ---------- */
r.get('/integrity', wrap(async (req, res) => res.json(await integrityCheck())));
r.get('/audit', wrap(async (req, res) => {
  const { rows } = await query('SELECT a.*, u.name AS admin_name FROM audit_log a LEFT JOIN users u ON u.id = a.admin_id ORDER BY a.id DESC LIMIT 300');
  res.json(rows);
}));
r.get('/new-idem', (req, res) => res.json({ key: crypto.randomBytes(12).toString('hex') }));

module.exports = r;
