'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { query, tx, getSettings, GOVERNORATES } = require('./db');
const { issueToken, requireUser } = require('./auth');
const { applyTx } = require('./wallet');
const { evaluateDiscount, computePlan } = require('./pricing');
const wa = require('./whatsapp');

const r = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: 'محاولات كثيرة، حاول بعد 15 دقيقة' } });
const actionLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'طلبات كثيرة، انتظر قليلاً' } });

const normPhone = (p) => String(p || '').replace(/[^\d+]/g, '').replace(/^\+?964/, '0');
const publicUser = (u) => ({ id: u.id, name: u.name, phone: u.phone, email: u.email, role: u.role, balance: u.balance, city: u.city, avatar: u.avatar || null, is_review: !!u.is_review, phone_verified: !!u.phone_verified, has_password: !!u.password_hash });

// GOOGLE_CLIENT_ID: معرّف واحد أو عدة معرّفات مفصولة بفواصل (الأول لزر الويب، والبقية مقبولة من تطبيق الأندرويد)
const googleClientIds = () => String(process.env.GOOGLE_CLIENT_ID || '').split(',').map((x) => x.trim()).filter(Boolean);

/** التحقق من توكن Google على خوادم Google نفسها (لا نثق بأي بيانات من المتصفح) */
async function verifyGoogleToken(idToken) {
  const clientIds = googleClientIds();
  if (!clientIds.length) { const e = new Error('تسجيل الدخول عبر Google غير مفعّل'); e.status = 400; throw e; }
  const res = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(String(idToken || '')));
  const p = await res.json().catch(() => ({}));
  const bad = (m) => { const e = new Error(m); e.status = 401; return e; };
  if (!res.ok || !p.sub) throw bad('توكن Google غير صالح');
  if (!clientIds.includes(p.aud)) throw bad('توكن Google لا يخص هذا التطبيق');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(p.iss)) throw bad('مصدر التوكن غير صحيح');
  if (String(p.email_verified) !== 'true') throw bad('بريد Google غير موثّق');
  if (Number(p.exp) * 1000 < Date.now()) throw bad('انتهت صلاحية التوكن');
  return p;
}

function publicSettings(s) {
  const plans = require('./pricing').effectivePlans(s);
  return { ...publicSettingsRaw(s), installment_plans: plans, month_options: plans.map((p) => p.months) };
}
function publicSettingsRaw(s) {
  const keys = ['app_name', 'tagline', 'primary_color', 'accent_color', 'currency', 'currency_symbol', 'whatsapp', 'support_phone',
    'announcement', 'yearly_rate', 'zero_interest_months', 'tier1_percent', 'tier1_months', 'tier2_percent', 'down_options', 'month_options', 'min_down_percent', 'topup_message',
    'cars_enabled', 'phones_enabled', 'owner_name', 'about_text', 'terms_text', 'privacy_text'];
  return Object.fromEntries(keys.map((k) => [k, s[k]]));
}

/* ---------- عام ---------- */
r.get('/bootstrap', wrap(async (req, res) => {
  const s = await getSettings();
  const banners = await query(`SELECT id, title, image, link FROM banners
    WHERE active AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at >= now())
    ORDER BY sort, id`);
  res.json({ settings: { ...publicSettings(s), google_client_id: googleClientIds()[0] || '', maptiler_key: process.env.MAPTILER_KEY || '', wa_otp: await wa.otpEnabled(), governorates: GOVERNORATES }, banners: banners.rows });
}));

r.post('/banners/:id/click', wrap(async (req, res) => {
  await query('UPDATE banners SET clicks = clicks + 1 WHERE id = $1', [Number(req.params.id) || 0]);
  res.json({ ok: true });
}));

r.get('/products', wrap(async (req, res) => {
  const { type, q, featured, source } = req.query;
  const params = [];
  // معرض المستخدمين قسم منفصل: المتجر يعرض منتجات المعرض فقط، و source=users يعرض عروض المستخدمين فقط
  let where = "status = 'active' AND owner_id IS " + (source === 'users' ? 'NOT NULL' : 'NULL');
  if (type === 'car' || type === 'phone') { params.push(type); where += ` AND type = $${params.length}`; }
  if (featured === '1') where += ' AND featured';
  if (q) { params.push(`%${String(q).slice(0, 60)}%`); where += ` AND (name ILIKE $${params.length} OR brand ILIKE $${params.length} OR city ILIKE $${params.length})`; }
  // ترقيم صفحات يفرضه السيرفر: 30 افتراضياً وحد أقصى 100 (ترتيب ثابت sort ثم id)
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
  const offset = Math.min(10000, Math.max(0, Number(req.query.offset) || 0));
  params.push(limit, offset);
  const { rows } = await query(`SELECT id, type, name, brand, year, mileage, trim, city, price, old_price, images, badge, featured, installment_allowed
    FROM products WHERE ${where} ORDER BY sort, id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  res.json(rows);
}));

r.get('/products/:id', wrap(async (req, res) => {
  const { rows } = await query(`SELECT p.*, split_part(u.name, ' ', 1) AS seller_name FROM products p LEFT JOIN users u ON u.id = p.owner_id
    WHERE p.id = $1 AND p.status <> 'hidden'`, [Number(req.params.id) || 0]);
  if (rows[0]) {
    delete rows[0].owner_id;
    // موقع تقريبي (≈ 1 كم) للزبائن حفاظاً على خصوصية البائع؛ الإدارة ترى الموقع الدقيق
    if (rows[0].lat != null) { rows[0].lat = Math.round(rows[0].lat * 100) / 100; rows[0].lng = Math.round(rows[0].lng * 100) / 100; }
  }
  if (!rows.length) return res.status(404).json({ error: 'المنتج غير موجود' });
  res.json(rows[0]);
}));

/* حساب الخطة + معاينة الخصم (لا يغيّر أي شيء) */
r.post('/quote', actionLimiter, wrap(async (req, res) => {
  const { productId, plan = 'installment', downPercent, months, code } = req.body || {};
  const s = await getSettings();
  const p = (await query("SELECT * FROM products WHERE id = $1 AND status = 'active'", [Number(productId) || 0])).rows[0];
  if (!p) return res.status(404).json({ error: 'المنتج غير متاح' });
  if (plan === 'installment' && !p.installment_allowed) return res.status(400).json({ error: 'هذا المنتج متاح نقداً فقط' });
  const u = req.headers.authorization ? await require('./auth').loadUser(req) : null;
  const d = await evaluateDiscount({ query }, { code, userId: u && u.id, product: p });
  res.json(computePlan(s, { price: p.price, discount: d.amount, plan, downPercent, months }));
}));

/* ---------- حساب ---------- */
const otpLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false,
  message: { error: 'طلبات رموز كثيرة، حاول بعد 10 دقائق' } });
r.post('/auth/otp', otpLimiter, wrap(async (req, res) => {
  const ph = normPhone(req.body && req.body.phone);
  if (!/^0?7\d{9}$/.test(ph)) return res.status(400).json({ error: 'رقم هاتف عراقي غير صالح (07xxxxxxxxx)' });
  const exists = await query('SELECT 1 FROM users WHERE phone = $1', [ph]);
  if (exists.rowCount) return res.status(400).json({ error: 'الرقم مسجّل مسبقاً' });
  try { await wa.sendOtp(ph); } catch (e) { return res.status(400).json({ error: 'تعذّر إرسال الرمز: ' + e.message }); }
  res.json({ ok: true, expires_in: 300 });
}));

r.post('/auth/register', authLimiter, wrap(async (req, res) => {
  const { name, phone, password, city, code } = req.body || {};
  const ph = normPhone(phone);
  if (!name || String(name).trim().length < 2) return res.status(400).json({ error: 'الاسم مطلوب' });
  if (!/^0?7\d{9}$/.test(ph)) return res.status(400).json({ error: 'رقم هاتف عراقي غير صالح (07xxxxxxxxx)' });
  if (!password || String(password).length < 6) return res.status(400).json({ error: 'كلمة المرور 6 أحرف على الأقل' });
  const exists = await query('SELECT 1 FROM users WHERE phone = $1', [ph]);
  if (exists.rowCount) return res.status(400).json({ error: 'الرقم مسجّل مسبقاً' });
  const otpOn = await wa.otpEnabled();
  if (otpOn) {
    if (!code) return res.status(400).json({ error: 'أدخل رمز التحقق المرسل على واتساب', needOtp: true });
    let valid = false;
    try { valid = await wa.verifyOtp(ph, code); } catch (e) { return res.status(400).json({ error: 'تعذّر التحقق: ' + e.message }); }
    if (!valid) return res.status(400).json({ error: 'رمز التحقق غير صحيح أو منتهي' });
  }
  if (city && !GOVERNORATES.includes(city)) return res.status(400).json({ error: 'اختر محافظة من القائمة' });
  const hash = await bcrypt.hash(String(password), 11);
  const { rows } = await query('INSERT INTO users(name, phone, password_hash, city, phone_verified) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [String(name).trim().slice(0, 80), ph, hash, city || null, otpOn]);
  res.json({ token: issueToken(rows[0]), user: publicUser(rows[0]) });
}));

r.post('/auth/login', authLimiter, wrap(async (req, res) => {
  const { phone, password } = req.body || {};
  const { rows } = await query('SELECT * FROM users WHERE phone = $1', [normPhone(phone)]);
  const u = rows[0];
  if (!u || !u.password_hash || !(await bcrypt.compare(String(password || ''), u.password_hash))) return res.status(400).json({ error: 'الرقم أو كلمة المرور غير صحيحة' });
  if (u.blocked) return res.status(403).json({ error: 'الحساب موقوف، تواصل مع الإدارة' });
  res.json({ token: issueToken(u), user: publicUser(u) });
}));

r.post('/auth/google', authLimiter, wrap(async (req, res) => {
  const g = await verifyGoogleToken(req.body && req.body.credential);
  let u = (await query('SELECT * FROM users WHERE google_sub = $1', [g.sub])).rows[0];
  if (!u) {
    u = (await query(`INSERT INTO users (name, email, google_sub) VALUES ($1, $2, $3) RETURNING *`,
      [String(g.name || g.email.split('@')[0]).slice(0, 80), String(g.email).slice(0, 120), g.sub])).rows[0];
  }
  if (u.blocked) return res.status(403).json({ error: 'الحساب موقوف، تواصل مع الإدارة' });
  res.json({ token: issueToken(u), user: publicUser(u) });
}));

r.get('/me', requireUser, wrap(async (req, res) => res.json(publicUser(req.user))));

/* ---------- تعديل الملف الشخصي: الاسم والمحافظة ---------- */
r.put('/me', requireUser, actionLimiter, wrap(async (req, res) => {
  const { name, city } = req.body || {};
  const u = req.user;
  const nm = String(name == null ? u.name : name).trim();
  if (nm.length < 2) return res.status(400).json({ error: 'الاسم قصير جداً' });
  const gov = city === undefined ? u.city : (city === null || city === '' ? null : String(city));
  if (gov && !GOVERNORATES.includes(gov)) return res.status(400).json({ error: 'اختر محافظة من القائمة' });
  const { rows } = await query('UPDATE users SET name = $1, city = $2 WHERE id = $3 RETURNING *', [nm.slice(0, 80), gov, u.id]);
  res.json(publicUser(rows[0]));
}));

/* ---------- رقم الهاتف وتوثيقه برمز OTP عبر واتساب ---------- */
async function checkNewPhone(u, raw) {
  const ph = normPhone(raw);
  const bad = (m) => { const e = new Error(m); e.status = 400; return e; };
  if (!/^0?7\d{9}$/.test(ph)) throw bad('رقم هاتف عراقي غير صالح (07xxxxxxxxx)');
  if (ph !== u.phone) {
    if (u.is_review) throw bad('رقم حساب المراجعة ثابت ولا يمكن تغييره');
    if (u.role === 'admin') throw bad('رقم المدير يُدار من متغيرات Render (ADMIN_PHONE)');
    const ex = await query('SELECT 1 FROM users WHERE phone = $1 AND id <> $2', [ph, u.id]);
    if (ex.rowCount) throw bad('الرقم مستخدم في حساب آخر');
  } else if (u.phone_verified) throw bad('هذا الرقم موثّق مسبقاً');
  return ph;
}

r.post('/me/phone-otp', requireUser, otpLimiter, wrap(async (req, res) => {
  const ph = await checkNewPhone(req.user, req.body && req.body.phone);
  if (!(await wa.otpEnabled())) return res.status(400).json({ error: 'التوثيق عبر واتساب غير مفعّل حالياً من الإدارة' });
  try { await wa.sendOtp(ph); } catch (e) { return res.status(400).json({ error: 'تعذّر إرسال الرمز: ' + e.message }); }
  res.json({ ok: true, expires_in: 300 });
}));

r.post('/me/phone-verify', requireUser, authLimiter, wrap(async (req, res) => {
  const { phone, code } = req.body || {};
  const ph = await checkNewPhone(req.user, phone);
  if (!(await wa.otpEnabled())) return res.status(400).json({ error: 'التوثيق عبر واتساب غير مفعّل حالياً من الإدارة' });
  if (!/^\d{4,8}$/.test(String(code || ''))) return res.status(400).json({ error: 'أدخل رمز التحقق' });
  let valid = false;
  try { valid = await wa.verifyOtp(ph, code); } catch (e) { return res.status(400).json({ error: 'تعذّر التحقق: ' + e.message }); }
  if (!valid) return res.status(400).json({ error: 'رمز التحقق غير صحيح أو منتهي' });
  const { rows } = await query('UPDATE users SET phone = $1, phone_verified = TRUE WHERE id = $2 RETURNING *', [ph, req.user.id]);
  res.json(publicUser(rows[0]));
}));

/* ---------- تغيير كلمة المرور ---------- */
r.post('/me/password', requireUser, authLimiter, wrap(async (req, res) => {
  const { current, password } = req.body || {};
  const u = req.user;
  if (u.is_review) return res.status(400).json({ error: 'كلمة مرور حساب المراجعة تُدار من الإدارة' });
  if (!password || String(password).length < 6) return res.status(400).json({ error: 'كلمة المرور الجديدة 6 أحرف على الأقل' });
  if (u.password_hash) {
    if (!(await bcrypt.compare(String(current || ''), u.password_hash))) return res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة' });
  } else if (!u.phone) {
    return res.status(400).json({ error: 'أضف رقم هاتفك ووثّقه أولاً، حتى تقدر تدخل بالرقم وكلمة المرور' });
  }
  const hash = await bcrypt.hash(String(password), 11);
  // تسجيل الخروج من الأجهزة الأخرى بعد تغيير كلمة المرور، وإرجاع توكن جديد لهذا الجهاز
  const { rows } = await query('UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2 RETURNING *', [hash, u.id]);
  res.json({ token: issueToken(rows[0]), user: publicUser(rows[0]) });
}));

/* ---------- صورة المستخدم ---------- */
r.post('/me/avatar', requireUser, actionLimiter, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '3mb' }), wrap(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'أرسل صورة (jpg/png/webp)' });
  const old = req.user.avatar;
  const url = await tx(async (c) => {
    const im = await c.query('INSERT INTO images (mime, data) VALUES ($1,$2) RETURNING id', [req.headers['content-type'], req.body]);
    const u = `/img/${im.rows[0].id}`;
    await c.query('UPDATE users SET avatar = $1 WHERE id = $2', [u, req.user.id]);
    const m = /^\/img\/(\d+)$/.exec(old || '');
    if (m) await c.query('DELETE FROM images WHERE id = $1', [Number(m[1])]);
    return u;
  });
  res.json({ avatar: url });
}));

r.delete('/me/avatar', requireUser, wrap(async (req, res) => {
  const m = /^\/img\/(\d+)$/.exec(req.user.avatar || '');
  await query('UPDATE users SET avatar = NULL WHERE id = $1', [req.user.id]);
  if (m) await query('DELETE FROM images WHERE id = $1', [Number(m[1])]);
  res.json({ ok: true });
}));

/* ---------- حذف الحساب (مطلوب لسياسة Google Play) ----------
   السجلات المالية (الحركات والطلبات والأقساط) لا تُحذف لأنها مطلوبة قانونياً ومحاسبياً،
   لكن تُمسح كل البيانات الشخصية ويُعطّل الحساب نهائياً. */
async function deleteAccount(u, password) {
  if (u.is_review) { const e = new Error('هذا حساب مراجعة محمي ولا يمكن حذفه'); e.status = 400; throw e; }
  if (u.role === 'admin') { const e = new Error('لا يمكن حذف حساب مدير من هنا'); e.status = 400; throw e; }
  if (u.password_hash) {
    const ok = password && await require('bcryptjs').compare(String(password), u.password_hash).catch(() => false);
    if (!ok) { const e = new Error('كلمة المرور غير صحيحة'); e.status = 400; throw e; }
  }
  const open = await query("SELECT 1 FROM orders WHERE user_id = $1 AND status IN ('pending','active','paid') LIMIT 1", [u.id]);
  if (open.rowCount) { const e = new Error('لديك طلب أو أقساط غير منتهية. يجب إكمالها أو إلغاؤها قبل حذف الحساب — تواصل مع الإدارة'); e.status = 400; throw e; }
  if (Number(u.balance) > 0) { const e = new Error(`لديك رصيد ${u.balance}$ في المحفظة. تواصل مع الإدارة لاسترداده قبل حذف الحساب`); e.status = 400; throw e; }
  const av = /^\/img\/(\d+)$/.exec(u.avatar || '');
  await query(`UPDATE users SET name = 'حساب محذوف', phone = NULL, email = NULL, google_sub = NULL, password_hash = NULL,
    avatar = NULL, city = NULL, national_id = NULL, blocked = TRUE, deleted_at = now(), token_version = token_version + 1 WHERE id = $1`, [u.id]);
  if (av) await query('DELETE FROM images WHERE id = $1', [Number(av[1])]);
}

r.post('/me/delete', requireUser, authLimiter, wrap(async (req, res) => {
  if (String((req.body || {}).confirm || '').trim() !== 'حذف') return res.status(400).json({ error: 'اكتب كلمة "حذف" للتأكيد' });
  await deleteAccount(req.user, (req.body || {}).password);
  res.json({ ok: true });
}));

// حذف الحساب من صفحة الويب العامة (برقم الهاتف وكلمة المرور)
r.post('/account/delete', authLimiter, wrap(async (req, res) => {
  const { phone, password, confirm } = req.body || {};
  if (String(confirm || '').trim() !== 'حذف') return res.status(400).json({ error: 'اكتب كلمة "حذف" للتأكيد' });
  const { rows } = await query('SELECT * FROM users WHERE phone = $1 AND deleted_at IS NULL', [normPhone(phone)]);
  if (!rows[0] || !rows[0].password_hash) return res.status(400).json({ error: 'رقم الهاتف أو كلمة المرور غير صحيحة' });
  await deleteAccount(rows[0], password);
  res.json({ ok: true });
}));

/* ---------- عرض المستخدم لسيارته / هاتفه للبيع (يظهر في المتجر بعد موافقة الإدارة) ---------- */
// صورة مصغّرة (≈400px) يرفعها التطبيق بعد الصورة الكاملة، تُعرض في القوائم بدل الأصل
r.post('/me/images/:id/thumb', requireUser, express.raw({ type: ['image/jpeg', 'image/webp'], limit: '300kb' }), wrap(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'صورة غير صالحة' });
  const { rowCount } = await query('UPDATE images SET thumb = $1, thumb_mime = $2 WHERE id = $3 AND owner_id = $4 AND thumb IS NULL',
    [req.body, req.headers['content-type'], Number(req.params.id), req.user.id]);
  res.json({ ok: rowCount > 0 });
}));

r.post('/me/images', requireUser, actionLimiter, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '3mb' }), wrap(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'أرسل صورة (jpg/png/webp)' });
  const n = await query("SELECT count(*)::int AS c FROM images WHERE owner_id = $1 AND created_at > now() - interval '1 day'", [req.user.id]);
  if (n.rows[0].c >= 60) return res.status(429).json({ error: 'تجاوزت حد رفع الصور اليومي، حاول غداً' });
  const im = await query('INSERT INTO images (mime, data, owner_id) VALUES ($1,$2,$3) RETURNING id', [req.headers['content-type'], req.body, req.user.id]);
  res.json({ url: `/img/${im.rows[0].id}` });
}));

const s2 = (v, n) => (v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, n));
async function listingFields(u, b) {
  const bad = (m) => { const e = new Error(m); e.status = 400; return e; };
  const type = b.type === 'phone' ? 'phone' : 'car';
  const name = s2(b.name, 120); if (!name || name.length < 3) throw bad('اكتب اسم السيارة/الهاتف');
  const price = Number(b.price); if (!(price > 0 && price < 10000000)) throw bad('السعر غير صالح');
  const year = b.year ? Number(b.year) : null; if (year && (year < 1950 || year > 2100)) throw bad('سنة الصنع غير صحيحة');
  const imgs = (Array.isArray(b.images) ? b.images : []).map(String).filter((x) => /^\/img\/\d+$/.test(x)).slice(0, 10);
  if (!imgs.length) throw bad('أضف صورة واحدة على الأقل');
  const ids = imgs.map((x) => Number(x.slice(5)));
  const own = await query('SELECT count(*)::int AS c FROM images WHERE id = ANY($1::int[]) AND owner_id = $2', [ids, u.id]);
  if (own.rows[0].c !== ids.length) throw bad('صور غير صالحة');
  // موقع السيارة/الهاتف (يحدده البائع من GPS) — إلزامي للعروض الجديدة
  const lat = Number(b.lat), lng = Number(b.lng);
  if (!(Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng))) throw bad('حدّد موقع المعروض على الخريطة');
  return [type, name, s2(b.brand, 60), year, s2(b.mileage, 40), s2(b.trim, 40), s2(b.city, 40), price, s2(b.description, 3000), JSON.stringify(imgs), lat, lng];
}

r.get('/my/listings', requireUser, wrap(async (req, res) => {
  const { rows } = await query(`SELECT id, type, name, brand, year, mileage, trim, city, price, description, images, lat, lng, status, approval, reject_reason, created_at
    FROM products WHERE owner_id = $1 ORDER BY id DESC LIMIT 100`, [req.user.id]);
  res.json(rows);
}));

r.post('/my/listings', requireUser, actionLimiter, wrap(async (req, res) => {
  const pend = await query("SELECT count(*)::int AS c FROM products WHERE owner_id = $1 AND approval = 'pending'", [req.user.id]);
  if (pend.rows[0].c >= 5) return res.status(400).json({ error: 'لديك 5 عروض بانتظار المراجعة، انتظر موافقة الإدارة' });
  const f = await listingFields(req.user, req.body || {});
  const sp = f[0] === 'car' ? require('./carspecs').carSpecs(f[1], f[3]) : null;
  const { rows } = await query(`INSERT INTO products (type,name,brand,year,mileage,trim,city,price,description,images,lat,lng,owner_id,approval,status,installment_allowed,sort,specs)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'pending','hidden',FALSE,0,$14) RETURNING id`, [...f, req.user.id, JSON.stringify(sp || [])]);
  try { require('./whatsapp').notify('admin_new_order', null, { order: 'عرض #' + rows[0].id, name: req.user.name, phone: req.user.phone || '', product: f[1], plan: 'عرض للبيع من مستخدم — بانتظار الموافقة', amount: f[7] + '$' }); } catch (_) { /* اختياري */ }
  res.json({ ok: true, id: rows[0].id });
}));

r.put('/my/listings/:id', requireUser, actionLimiter, wrap(async (req, res) => {
  const f = await listingFields(req.user, req.body || {});
  const { rowCount } = await query(`UPDATE products SET type=$1,name=$2,brand=$3,year=$4,mileage=$5,trim=$6,city=$7,price=$8,description=$9,images=$10,lat=$11,lng=$12,
    approval='pending', reject_reason=NULL, status='hidden', updated_at=now() WHERE id=$13 AND owner_id=$14 AND status <> 'sold'`, [...f, Number(req.params.id), req.user.id]);
  if (!rowCount) return res.status(404).json({ error: 'العرض غير موجود' });
  res.json({ ok: true });
}));

r.post('/my/listings/:id/sold', requireUser, wrap(async (req, res) => {
  await query("UPDATE products SET status='sold', updated_at=now() WHERE id=$1 AND owner_id=$2", [Number(req.params.id), req.user.id]);
  res.json({ ok: true });
}));

r.delete('/my/listings/:id', requireUser, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const used = await query('SELECT 1 FROM orders WHERE product_id = $1 LIMIT 1', [id]);
  if (used.rowCount) await query("UPDATE products SET status='hidden', approval='withdrawn' WHERE id=$1 AND owner_id=$2", [id, req.user.id]);
  else await query('DELETE FROM products WHERE id=$1 AND owner_id=$2', [id, req.user.id]);
  res.json({ ok: true });
}));

// تسجيل رمز إشعارات الهاتف (من تطبيق الأندرويد)
r.post('/me/push-token', requireUser, wrap(async (req, res) => {
  const t = String((req.body || {}).token || '').trim();
  if (!/^[\w:\-.]{20,4096}$/.test(t)) return res.status(400).json({ error: 'رمز غير صالح' });
  await query(`INSERT INTO push_tokens (token, user_id, platform) VALUES ($1,$2,$3)
    ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, updated_at = now()`, [t, req.user.id, String((req.body || {}).platform || 'android').slice(0, 20)]);
  res.json({ ok: true });
}));

// الإبلاغ عن عرض مستخدم (سياسة Google Play للمحتوى الذي ينشئه المستخدمون) — يُخفى تلقائياً بعد 3 بلاغات حتى تراجعه الإدارة
r.post('/products/:id/report', requireUser, actionLimiter, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const reason = String((req.body || {}).reason || '').trim().slice(0, 300);
  if (reason.length < 3) return res.status(400).json({ error: 'اكتب سبب البلاغ' });
  const p = (await query('SELECT id, owner_id FROM products WHERE id = $1', [id])).rows[0];
  if (!p || !p.owner_id) return res.status(404).json({ error: 'العرض غير موجود' });
  if (p.owner_id === req.user.id) return res.status(400).json({ error: 'لا يمكنك الإبلاغ عن عرضك' });
  await query('INSERT INTO product_reports (product_id, user_id, reason) VALUES ($1,$2,$3) ON CONFLICT (product_id, user_id) DO UPDATE SET reason = EXCLUDED.reason, created_at = now()', [id, req.user.id, reason]);
  const n = (await query('SELECT count(*)::int AS c FROM product_reports WHERE product_id = $1', [id])).rows[0].c;
  if (n >= 3) await query("UPDATE products SET status = 'hidden', approval = 'pending', updated_at = now() WHERE id = $1 AND approval = 'approved'", [id]);
  res.json({ ok: true });
}));

r.post('/auth/logout-all', requireUser, wrap(async (req, res) => {
  await query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [req.user.id]);
  res.json({ ok: true });
}));

/* ---------- المحفظة (قراءة فقط للمستخدم — الشحن عبر الإدارة فقط) ---------- */
r.get('/wallet', requireUser, wrap(async (req, res) => {
  const t = await query('SELECT id, amount, type, balance_after, note, ref, created_at FROM wallet_tx WHERE user_id = $1 ORDER BY id DESC LIMIT 100', [req.user.id]);
  res.json({ balance: req.user.balance, transactions: t.rows });
}));

/* ---------- الطلبات ---------- */
r.post('/orders', requireUser, actionLimiter, wrap(async (req, res) => {
  const { productId, plan, downPercent, months, code } = req.body || {};
  if (!['cash', 'installment'].includes(plan)) return res.status(400).json({ error: 'نوع الدفع غير صالح' });
  const s = await getSettings();
  const order = await tx(async (c) => {
    const p = (await c.query("SELECT * FROM products WHERE id = $1 AND status = 'active' FOR UPDATE", [Number(productId) || 0])).rows[0];
    if (!p) { const e = new Error('المنتج غير متاح'); e.status = 400; throw e; }
    if (plan === 'installment' && !p.installment_allowed) { const e = new Error('هذا المنتج متاح نقداً فقط'); e.status = 400; throw e; }
    const d = await evaluateDiscount(c, { code, userId: req.user.id, product: p, lock: true });
    const q = computePlan(s, { price: p.price, discount: d.amount, plan, downPercent, months });
    const status = plan === 'cash' ? 'paid' : 'pending';
    const o = (await c.query(
      `INSERT INTO orders (user_id, product_id, product_name, plan, price, discount_code, discount_amount, down_payment, months, monthly, total, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [req.user.id, p.id, p.name, plan, q.price, d.row ? d.row.code : null, q.discount, q.down, q.months, q.monthly, q.total, status]
    )).rows[0];
    // الدفع من المحفظة (نقداً = كامل المبلغ، أقساط = الدفعة الأولى)
    await applyTx(c, { userId: req.user.id, amount: -Number(q.down), type: plan === 'cash' ? 'purchase' : 'down_payment',
      note: `${plan === 'cash' ? 'شراء' : 'دفعة أولى'}: ${p.name}`, ref: `order:${o.id}` });
    if (d.row) {
      await c.query('UPDATE discount_codes SET used_count = used_count + 1 WHERE id = $1', [d.row.id]);
      await c.query('INSERT INTO discount_redemptions (code_id, user_id, order_id, amount) VALUES ($1,$2,$3,$4)', [d.row.id, req.user.id, o.id, q.discount]);
    }
    if (plan === 'cash') await c.query("UPDATE products SET status = 'sold', updated_at = now() WHERE id = $1 AND type = 'car'", [p.id]);
    return o;
  });
  const vars = { name: req.user.name, phone: req.user.phone || req.user.email, product: order.product_name, order: order.id,
    amount: order.down_payment, plan: order.plan === 'cash' ? 'نقداً' : `أقساط ${order.months} شهر` };
  wa.notify('order_created', req.user.phone, vars);
  wa.notify('admin_new_order', null, vars);
  res.json(order);
}));

r.get('/orders', requireUser, wrap(async (req, res) => {
  const o = await query(`SELECT o.*, p.images, p.type,
      (SELECT count(*)::int FROM installments i WHERE i.order_id = o.id AND i.paid_at IS NOT NULL) AS paid_count,
      (SELECT json_build_object('id', i.id, 'n', i.n, 'due_date', i.due_date, 'amount', i.amount) FROM installments i
         WHERE i.order_id = o.id AND i.paid_at IS NULL ORDER BY i.n LIMIT 1) AS next_installment,
      (SELECT coalesce(sum(i.amount), 0) FROM installments i WHERE i.order_id = o.id AND i.paid_at IS NULL) AS remaining
    FROM orders o JOIN products p ON p.id = o.product_id WHERE o.user_id = $1 ORDER BY o.id DESC LIMIT 100`, [req.user.id]);
  res.json(o.rows);
}));

r.get('/orders/:id/installments', requireUser, wrap(async (req, res) => {
  const o = await query('SELECT id FROM orders WHERE id = $1 AND user_id = $2', [Number(req.params.id) || 0, req.user.id]);
  if (!o.rowCount) return res.status(404).json({ error: 'غير موجود' });
  const i = await query('SELECT id, n, due_date, amount, paid_at FROM installments WHERE order_id = $1 ORDER BY n', [o.rows[0].id]);
  res.json(i.rows);
}));

/* تسديد قسط من المحفظة — المبلغ يُقرأ من قاعدة البيانات وليس من العميل */
r.post('/installments/:id/pay', requireUser, actionLimiter, wrap(async (req, res) => {
  const result = await tx(async (c) => {
    const i = (await c.query(`SELECT i.*, o.user_id, o.status, o.product_name FROM installments i JOIN orders o ON o.id = i.order_id
      WHERE i.id = $1 FOR UPDATE OF i`, [Number(req.params.id) || 0])).rows[0];
    if (!i || i.user_id !== req.user.id) { const e = new Error('القسط غير موجود'); e.status = 404; throw e; }
    if (i.paid_at) { const e = new Error('القسط مدفوع مسبقاً'); e.status = 400; throw e; }
    if (i.status !== 'active') { const e = new Error('العقد غير فعّال'); e.status = 400; throw e; }
    const earlier = await c.query('SELECT 1 FROM installments WHERE order_id = $1 AND n < $2 AND paid_at IS NULL', [i.order_id, i.n]);
    if (earlier.rowCount) { const e = new Error('سدّد الأقساط السابقة أولاً'); e.status = 400; throw e; }
    await applyTx(c, { userId: req.user.id, amount: -Number(i.amount), type: 'installment', note: `القسط ${i.n} — ${i.product_name}`, ref: `inst:${i.id}` });
    await c.query('UPDATE installments SET paid_at = now() WHERE id = $1', [i.id]);
    const left = await c.query('SELECT 1 FROM installments WHERE order_id = $1 AND paid_at IS NULL', [i.order_id]);
    if (!left.rowCount) await c.query("UPDATE orders SET status = 'completed', updated_at = now() WHERE id = $1", [i.order_id]);
    const rem = await c.query('SELECT coalesce(sum(amount),0) AS r FROM installments WHERE order_id = $1 AND paid_at IS NULL', [i.order_id]);
    return { ok: true, n: i.n, amount: i.amount, product: i.product_name, remaining: rem.rows[0].r };
  });
  wa.notify('installment_paid', req.user.phone, { name: req.user.name, n: result.n, amount: result.amount, product: result.product, remaining: result.remaining });
  res.json({ ok: true });
}));

module.exports = r;
