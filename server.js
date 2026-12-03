'use strict';
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const bcrypt = require('bcryptjs');
const db = require('./src/db');

const app = express();
app.set('trust proxy', 1); // Render يعمل خلف proxy
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://accounts.google.com/gsi/client', 'https://unpkg.com/leaflet@1.9.4/'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://accounts.google.com/gsi/style', 'https://unpkg.com/leaflet@1.9.4/'],
      frameSrc: ['https://accounts.google.com/gsi/'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      connectSrc: ["'self'", 'https://accounts.google.com/gsi/'],
      frameAncestors: ["'none'"]
    }
  },
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' } // مطلوب لنافذة Google
}));
app.use(compression());
app.use(express.json({ limit: '200kb' }));

app.get('/health', (req, res) => res.json({ ok: true }));

// الصور المرفوعة من لوحة التحكم (مخزنة في قاعدة البيانات حتى لا تضيع عند إعادة النشر)
app.get('/img/:id', async (req, res, next) => {
  try {
    // ?w=sm يعرض الصورة المصغّرة (للقوائم) إن وُجدت، وإلا الأصل
    const sm = req.query.w === 'sm';
    const { rows } = await db.query(sm
      ? 'SELECT coalesce(thumb_mime, mime) AS mime, coalesce(thumb, data) AS data, thumb IS NOT NULL AS has_thumb FROM images WHERE id = $1'
      : 'SELECT mime, data FROM images WHERE id = $1', [Number(req.params.id) || 0]);
    if (!rows.length) return res.status(404).end();
    res.set('Content-Type', rows[0].mime);
    // الأصل ثابت للأبد؛ المصغّر قد يُضاف بعد ثوانٍ من الرفع فنكاش ساعة فقط إن لم يكن جاهزاً
    res.set('Cache-Control', sm && !rows[0].has_thumb ? 'public, max-age=3600' : 'public, max-age=31536000, immutable');
    res.send(rows[0].data);
  } catch (e) { next(e); }
});

// كاش قصير في الذاكرة للقراءات العامة الأكثر طلباً (قائمة المنتجات والإعدادات) — يُمسح عند أي تعديل من الإدارة
const hot = new Map();
app.use('/api/admin', (req, res, next) => { if (req.method !== 'GET') hot.clear(); next(); });
app.get(['/api/products', '/api/bootstrap'], (req, res, next) => {
  const k = req.originalUrl; const c = hot.get(k);
  res.set('Cache-Control', 'private, max-age=10, stale-while-revalidate=300');
  if (c && Date.now() - c.t < 20000) return res.type('json').send(c.body);
  const json = res.json.bind(res);
  res.json = (body) => { if (res.statusCode === 200) hot.set(k, { t: Date.now(), body: JSON.stringify(body) }); return json(body); };
  next();
});
// وكيل صور ويكيميديا: يجلب الصورة مرة واحدة ويخزّنها في قاعدة البيانات، ثم تُخدَم من سيرفرنا بكاش دائم.
// أسرع للزبون (نفس النطاق + كاش سنة) ويتفادى حظر ويكيميديا للطلبات الكثيرة المتزامنة من الهواتف.
const IMG_UA = 'AlBarakaExhibition/1.0 (https://al-baraka-exhibition.onrender.com; image cache)';
const memImg = new Map(); const inflight = new Map(); let active = 0; const waiters = [];
const slot = () => (active < 4 ? (active++, Promise.resolve()) : new Promise((r) => waiters.push(r)));
const release = () => { const w = waiters.shift(); if (w) w(); else active--; };
const cleanWiki = (u) => String(u).replace(/\?utm_[^/]*/g, '');
async function fetchWiki(url) {
  await slot();
  try {
    for (let i = 0; i < 3; i++) {
      const r = await fetch(url, { headers: { 'User-Agent': IMG_UA }, signal: AbortSignal.timeout(15000) }).catch(() => null);
      if (r && r.ok && /^image\//.test(r.headers.get('content-type') || '')) {
        return { mime: r.headers.get('content-type'), data: Buffer.from(await r.arrayBuffer()) };
      }
      if (r && r.status === 404) return null;
      // 429 = ويكيميديا تطلب التمهّل: ننتظر المدة التي تطلبها (حتى 30 ثانية) بدل المحاولة السريعة
      const wait = r && r.status === 429 ? Math.min(30000, (Number(r.headers.get('retry-after')) || 5) * 1000 * (i + 1)) : 800 * (i + 1);
      await new Promise((ok) => setTimeout(ok, wait));
    }
    return null;
  } finally { release(); }
}
async function warmWiki(u) {
  if (memImg.has(u)) return true;
  const row = (await db.query('SELECT 1 FROM img_cache WHERE url = $1', [u])).rows[0];
  if (row) return true;
  let got = await fetchWiki(u);
  if (!got && !/\/500px-/.test(u)) got = await fetchWiki(u.replace(/\/\d+px-([^/]+)$/, '/500px-$1'));
  if (!got) return false;
  await db.query('INSERT INTO img_cache (url, mime, data) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [u, got.mime, got.data]);
  return true;
}
app.get('/wimg', async (req, res, next) => {
  try {
    const u = cleanWiki(req.query.u || '');
    if (!/^https:\/\/upload\.wikimedia\.org\/wikipedia\/[\w-]+\/thumb\/\w\/\w\w\/[^/?#]+\/\d+px-[^/?#]+$/.test(u)) return res.status(400).end();
    let img = memImg.get(u);
    if (!img) {
      const row = (await db.query('SELECT mime, data FROM img_cache WHERE url = $1', [u])).rows[0];
      if (row) img = row;
      else {
        if (!inflight.has(u)) inflight.set(u, (async () => {
          let got = await fetchWiki(u);
          if (!got && !/\/500px-/.test(u)) got = await fetchWiki(u.replace(/\/\d+px-([^/]+)$/, '/500px-$1')); // حجم بديل قياسي
          if (got) await db.query('INSERT INTO img_cache (url, mime, data) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [u, got.mime, got.data]);
          return got;
        })().finally(() => setTimeout(() => inflight.delete(u), 1000)));
        img = await inflight.get(u);
      }
      if (!img) return res.status(404).set('Cache-Control', 'no-store').end();
      if (memImg.size > 300) memImg.delete(memImg.keys().next().value);
      memImg.set(u, img);
    }
    res.set('Content-Type', img.mime).set('Cache-Control', 'public, max-age=31536000, immutable').send(img.data);
  } catch (e) { next(e); }
});

app.use('/api/admin', require('./src/admin'));
app.use('/api', require('./src/api'));

// no-cache: المتصفح يتحقق من النسخة في كل مرة (يمنع بقاء نسخة قديمة بعد التحديث)
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'], setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
const noCache = { headers: { 'Cache-Control': 'no-cache' } };
// صفحات عامة بنص HTML مباشر (لروابط Google Play: سياسة الخصوصية وحذف الحساب)
const escH = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pageShell = (title, body) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${escH(title)}</title>
<style>body{font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;background:#F3F4F6;color:#0B1220;margin:0;line-height:1.9}
main{max-width:720px;margin:0 auto;padding:24px 18px 48px}h1{font-size:24px;margin:0 0 6px}h2{font-size:18px;margin:22px 0 6px}
.card{background:#fff;border:1px solid #E5E7EB;border-radius:18px;padding:18px 20px;margin-top:14px}.muted{color:#64748B;font-size:14px}
input{width:100%;box-sizing:border-box;height:48px;border:1px solid #CBD5E1;border-radius:12px;padding:0 14px;font-size:16px;margin:6px 0 12px}
button{width:100%;height:50px;border:0;border-radius:14px;background:#DC2626;color:#fff;font-size:16px;font-weight:700;cursor:pointer}
#msg{margin-top:12px;font-weight:600}.p{white-space:pre-line}</style></head><body><main>${body}</main></body></html>`;
const getSettings = async () => Object.fromEntries((await db.query('SELECT key, value FROM settings')).rows.map((r) => [r.key, r.value]));
const txt = (v) => { try { const j = JSON.parse(v); return typeof j === 'string' ? j : v; } catch (_) { return v; } };

app.get('/privacy', async (req, res, next) => {
  try {
    const s = await getSettings();
    const name = txt(s.app_name) || 'قسّطها';
    res.set('Cache-Control', 'no-cache').type('html').send(pageShell(`سياسة الخصوصية — ${name}`, `
      <h1>سياسة الخصوصية</h1><div class="muted">${escH(name)}</div>
      <div class="card p">${escH(txt(s.privacy_text) || '')}</div>
      <div class="card"><h2 style="margin-top:0">بيانات إضافية</h2>
      <p><b>الموقع:</b> عند عرض سيارة أو هاتف للبيع نطلب موقعك الدقيق لتحديد مكان المعروض، ويظهر للمشترين موقع تقريبي فقط (ضمن 1 كم). لا نجمع موقعك في أي وقت آخر.</p>
      <p><b>الإشعارات:</b> نحفظ رمز إشعارات جهازك (Firebase Cloud Messaging) لإرسال تنبيهات الطلبات والأقساط والمحفظة، ويمكنك إيقافها من إعدادات الهاتف.</p>
      <p><b>الصور:</b> نحفظ صورة حسابك وصور المعروضات التي ترفعها.</p>
      <p><b>رقم الهوية:</b> قد نطلبه لإتمام عقد التقسيط والتحقق ومنع الاحتيال.</p></div>
      <div class="card"><h2 style="margin-top:0">حذف الحساب والبيانات</h2>
      <p>يمكنك حذف حسابك في أي وقت من داخل التطبيق: <b>حسابي ← شروط الاستخدام ← حذف الحساب</b>، أو من صفحة
      <a href="/delete-account">حذف الحساب</a>.</p></div>`));
  } catch (e) { next(e); }
});

app.get('/terms', async (req, res, next) => {
  try {
    const s = await getSettings();
    const name = txt(s.app_name) || 'قسّطها';
    res.set('Cache-Control', 'no-cache').type('html').send(pageShell(`شروط الاستخدام — ${name}`, `
      <h1>شروط الاستخدام</h1><div class="muted">${escH(name)}</div>
      <div class="card p">${escH(txt(s.terms_text) || '')}</div>
      <div class="card"><h2 style="margin-top:0">عروض المستخدمين (معرض المستخدمين)</h2>
      <p>يتحمّل صاحب العرض مسؤولية صحة الصور والمعلومات والسعر. يُمنع نشر محتوى مسيء أو مخالف للقانون أو عروض وهمية أو احتيالية.
      تُراجع الإدارة كل عرض قبل نشره، ويحق لها رفضه أو حذفه. يمكن لأي مستخدم الإبلاغ عن عرض مخالف من زر «الإبلاغ عن هذا العرض»،
      ويُخفى العرض تلقائياً بعد تكرار البلاغات إلى حين مراجعته. المعرض وسيط عرض فقط في عروض المستخدمين.</p></div>
      <div class="card"><p style="margin:0"><a href="/privacy">سياسة الخصوصية</a> · <a href="/delete-account">حذف الحساب</a></p></div>`));
  } catch (e) { next(e); }
});

app.get('/delete-account', async (req, res, next) => {
  try {
    const s = await getSettings();
    const name = txt(s.app_name) || 'قسّطها';
    const wa = String(txt(s.whatsapp) || '').replace(/\D/g, '');
    res.set('Cache-Control', 'no-cache').type('html').send(pageShell(`حذف الحساب — ${name}`, `
      <h1>طلب حذف الحساب</h1><div class="muted">تطبيق ${escH(name)}</div>
      <div class="card">
        <h2 style="margin-top:0">طريقة الحذف</h2>
        <p>1) من داخل التطبيق: <b>حسابي ← شروط الاستخدام ← حذف الحساب</b>.<br>
        2) أو من هذه الصفحة: أدخل رقم هاتفك وكلمة المرور واكتب «حذف».<br>
        ${wa ? `3) إن كنت تسجّل الدخول عبر Google فقط: احذفه من داخل التطبيق، أو راسلنا عبر <a href="https://wa.me/${escH(wa)}">واتساب</a> من رقمك المسجّل.` : '3) إن كنت تسجّل الدخول عبر Google فقط: احذفه من داخل التطبيق.'}</p>
        <h2>ما الذي يُحذف؟</h2>
        <p>يُحذف فوراً: الاسم، رقم الهاتف، البريد الإلكتروني، ربط حساب Google، كلمة المرور، الصورة الشخصية، المدينة، رقم الهوية. ويُعطّل الحساب نهائياً.</p>
        <h2>ما الذي يُحتفظ به؟</h2>
        <p>سجلات المعاملات المالية (حركات المحفظة والطلبات والأقساط) تُحفظ مجهولة الهوية مدةً لا تتجاوز 5 سنوات للالتزامات القانونية والمحاسبية ومنع الاحتيال، ثم تُحذف.</p>
        <p class="muted">لا يمكن حذف الحساب إذا كان عليه أقساط غير منتهية أو رصيد في المحفظة — تواصل مع الإدارة أولاً.</p>
      </div>
      <div class="card"><form id="f">
        <label>رقم الهاتف</label><input name="phone" inputmode="tel" dir="ltr" required>
        <label>كلمة المرور</label><input name="password" type="password" required>
        <label>اكتب «حذف» للتأكيد</label><input name="confirm" required>
        <button>حذف حسابي نهائياً</button><div id="msg"></div></form></div>
      <script src="/delete-account.js"></script>`));
  } catch (e) { next(e); }
});

app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html'), noCache));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html'), noCache));

// معالج الأخطاء: لا نكشف تفاصيل داخلية للعميل
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || (err.code === '23505' ? 400 : 500);
  if (status >= 500) console.error(err);
  const msg = status >= 500
    ? (String(err.message || '').startsWith('BALANCE_GUARD') ? 'عملية رصيد مرفوضة' : 'حدث خطأ في الخادم')
    : err.message;
  res.status(status).json({ error: msg });
});

async function seedAdmin() {
  const phone = process.env.ADMIN_PHONE;
  const password = process.env.ADMIN_PASSWORD;
  if (!phone || !password) {
    console.warn('⚠️ ADMIN_PHONE / ADMIN_PASSWORD غير محددين — لن يُنشأ حساب أدمن تلقائياً.');
    return;
  }
  const ex = await db.query('SELECT id, role FROM users WHERE phone = $1', [phone]);
  if (!ex.rowCount) {
    await db.query("INSERT INTO users (name, phone, password_hash, role) VALUES ('المدير', $1, $2, 'admin')", [phone, await bcrypt.hash(password, 11)]);
    console.log('✅ تم إنشاء حساب الأدمن:', phone);
  } else if (ex.rows[0].role !== 'admin') {
    await db.query("UPDATE users SET role = 'admin' WHERE id = $1", [ex.rows[0].id]);
  }
}

// إضافة دفعات المركبات الأولية — كل دفعة مرة واحدة فقط (بعدها تُدار من لوحة التحكم)
async function seedCatalog() {
  const batches = [['catalog_v1', './src/catalog'], ['catalog_v2', './src/catalog2'], ['catalog_v3_us', './src/catalog4']];
  for (const [flag, file] of batches) {
    const done = await db.query('SELECT 1 FROM settings WHERE key = $1', [flag]);
    if (done.rowCount) continue;
    const cars = require(file);
    const start = (await db.query('SELECT coalesce(max(sort), 0)::int AS m FROM products')).rows[0].m + 1;
    for (const [i, c] of cars.entries()) {
      await db.query(`INSERT INTO products (type,name,brand,year,mileage,trim,city,price,featured,badge,sort)
        VALUES ('car',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [...c, start + i]);
    }
    await db.query("INSERT INTO settings (key, value) VALUES ($1, 'true')", [flag]);
    console.log(`✅ ${flag}: تمت إضافة ${cars.length} مركبة`);
  }
  // هواتف Apple / Samsung / Honor (2020 → 2026) بأسعار الإطلاق الرسمية بالدولار
  if (!(await db.query("SELECT 1 FROM settings WHERE key = 'catalog_phones_v1'")).rowCount) {
    const { products } = require('./src/catalog3');
    const start = (await db.query('SELECT coalesce(max(sort), 0)::int AS m FROM products')).rows[0].m + 1;
    let n = 0;
    for (const [i, p] of products.entries()) {
      const ex = await db.query("SELECT 1 FROM products WHERE type = 'phone' AND lower(name) = lower($1)", [p.name]);
      if (ex.rowCount) continue;
      await db.query(`INSERT INTO products (type,name,brand,year,trim,price,specs,description,sort)
        VALUES ('phone',$1,$2,$3,$4,$5,$6,$7,$8)`,
        [p.name, p.brand, p.year, p.storage, p.price, JSON.stringify(p.specs),
         `${p.brand} ${p.name} — إصدار ${p.year}. السعر المعروض هو سعر الإطلاق الرسمي${p.brand === 'Honor' ? ' (الأوروبي محوّلاً للدولار)' : ''} للنسخة الأساسية ${p.storage}.`, start + i]);
      n++;
    }
    await db.query("INSERT INTO settings (key, value) VALUES ('catalog_phones_v1', 'true')");
    console.log(`✅ catalog_phones_v1: تمت إضافة ${n} هاتف`);
  }
}

// حساب مراجعة Google Play: ثابت، محمي من الإيقاف، برصيد تجريبي مرة واحدة
async function seedReview() {
  const phone = process.env.REVIEW_PHONE, password = process.env.REVIEW_PASSWORD;
  if (!phone || !password) return;
  let u = (await db.query('SELECT * FROM users WHERE phone = $1', [phone])).rows[0];
  const hash = await bcrypt.hash(password, 11);
  if (!u) {
    u = (await db.query(`INSERT INTO users (name, phone, password_hash, is_review, city) VALUES ('مراجع Google Play', $1, $2, true, 'بغداد') RETURNING *`, [phone, hash])).rows[0];
    console.log('✅ تم إنشاء حساب المراجعة:', phone);
  } else {
    await db.query('UPDATE users SET password_hash = $1, is_review = true, blocked = false WHERE id = $2', [hash, u.id]);
  }
  const credit = Number(process.env.REVIEW_BALANCE || 20000);
  const done = await db.query("SELECT 1 FROM wallet_tx WHERE idem_key = $1", ['review-credit:' + u.id]);
  if (!done.rowCount && credit > 0) {
    const { applyTx } = require('./src/wallet');
    await db.tx((c) => applyTx(c, { userId: u.id, amount: credit, type: 'topup', note: 'رصيد تجريبي لحساب المراجعة', idemKey: 'review-credit:' + u.id }));
  }
}

async function seedDemo() {
  if (process.env.SEED_DEMO !== 'true') return;
  const n = await db.query("SELECT count(*)::int AS n FROM products WHERE type = 'phone'");
  if (n.rows[0].n > 0) return;
  const phones = [['آيفون 17 برو', 'Apple', '256GB', 1350], ['سامسونج S25 ألترا', 'Samsung', '512GB', 1200], ['شاومي 15', 'Xiaomi', '256GB', 650]];
  for (const p of phones) {
    await db.query(`INSERT INTO products (type,name,brand,trim,price,specs) VALUES ('phone',$1,$2,$3,$4,$5)`,
      [p[0], p[1], p[2], p[3], JSON.stringify([{ k: 'الحالة', v: 'جديد' }, { k: 'السعة', v: p[2] }])]);
  }
  await db.query(`INSERT INTO discount_codes (code, kind, value, applies_to, max_uses) VALUES ('WELCOME10','percent',10,'all',100) ON CONFLICT DO NOTHING`);
  console.log('✅ تمت إضافة بيانات تجريبية');
}

const PORT = process.env.PORT || 3000;
(async () => {
  await db.init();
  await seedAdmin();
  await seedReview();
  await seedCatalog();
  await seedDemo();
  app.listen(PORT, () => console.log(`🚀 يعمل على المنفذ ${PORT}`));
  require('./src/whatsapp').startReminderLoop();
  require('./src/push').startPushLoop();
  // إبقاء السيرفر مستيقظاً على خطة Render المجانية (تنام بعد 15 دقيقة بلا زيارات فيتأخر أول فتح ~دقيقة)
  // متوقف افتراضياً لتوفير ساعات Render المجانية؛ فعّله بوضع KEEP_AWAKE=on
  if (process.env.RENDER_EXTERNAL_URL && process.env.KEEP_AWAKE === 'on') {
    setInterval(() => { fetch(process.env.RENDER_EXTERNAL_URL + '/health').catch(() => {}); }, 10 * 60 * 1000).unref();
  }
  // صور توضيحية من ويكيميديا كومنز للمنتجات بلا صور — مرة واحدة عند أول تشغيل
  setTimeout(async () => {
    try {
      // مصغّرات أصغر (500px) لتفادي فشل التوليد عندما تكون الصورة الأصلية أصغر من 960px
      await db.query(`UPDATE products SET images = replace(images::text, '/960px-', '/500px-')::jsonb WHERE image_credit IS NOT NULL AND images::text LIKE '%/960px-%'`);
      // تنظيف روابط ويكيميديا من ?utm_… (كانت تجعل المسار غير صحيح)
      await db.query(`UPDATE products SET images = regexp_replace(images::text, '\\?utm_[^/"]*', '', 'g')::jsonb WHERE images::text LIKE '%?utm_%'`);
      // زيادة 3% على أسعار منتجات المعرض (طلب صاحب التطبيق) — مرة واحدة فقط
      try {
        await db.tx(async (c) => {
          const ins = await c.query("INSERT INTO settings (key, value) VALUES ('price_up_3_v1', 'true') ON CONFLICT DO NOTHING");
          if (!ins.rowCount) return;
          const up = await c.query(`UPDATE products SET price = round(price * 1.03), old_price = CASE WHEN old_price IS NULL THEN NULL ELSE round(old_price * 1.03) END,
            updated_at = now() WHERE owner_id IS NULL`);
          console.log(`💲 زيادة 3% على ${up.rowCount} منتج`); hot.clear();
        });
      } catch (e) { console.error('زيادة الأسعار:', e.message); }
      // مواصفات تلقائية للسيارات والهواتف التي بلا مواصفات (تُكمَل عند كل تشغيل، لا تمس ما عدّلته الإدارة)
      try {
        const { carSpecs, DEMO_PHONES } = require('./src/carspecs');
        const { rows: empty } = await db.query(`SELECT id, type, name, year, trim, specs FROM products
          WHERE specs = '[]'::jsonb OR (type = 'phone' AND jsonb_array_length(specs) <= 2 AND specs::text LIKE '%الحالة%')`);
        let n = 0;
        for (const p of empty) {
          let sp = p.type === 'car' ? carSpecs(p.name, p.year) : DEMO_PHONES[p.name] ? [...DEMO_PHONES[p.name], { k: 'السعة', v: p.trim || '' }, { k: 'الحالة', v: 'جديد' }].filter((x) => x.v) : null;
          if (!sp) continue;
          await db.query('UPDATE products SET specs = $1 WHERE id = $2', [JSON.stringify(sp), p.id]); n++;
        }
        if (n) console.log(`📋 أُضيفت مواصفات لـ ${n} منتج`);
      } catch (e) { console.error('مواصفات:', e.message); }
      // صور فوتوغرافية حقيقية للهواتف (بدل رسومات الشاشة المطفأة) — مرة واحدة
      if (!(await db.query("SELECT 1 FROM settings WHERE key = 'phones_commons_v1'")).rowCount) {
        const pr = await require('./src/autoimages').refreshPhoneImages();
        await db.query("INSERT INTO settings (key, value) VALUES ('phones_commons_v1', 'true') ON CONFLICT DO NOTHING");
        console.log(`📱 صور الهواتف: ${pr.updated}/${pr.total} (أُزيلت ${pr.cleared} خاطئة)`, pr.missed.length ? 'بدون صورة: ' + pr.missed.join('، ') : '');
      }
      // صورة مختلفة لكل منتج (لا تكرار) — مرة واحدة
      if (!(await db.query("SELECT 1 FROM settings WHERE key = 'images_unique_v1'")).rowCount) {
        const ur = await require('./src/autoimages').diversifyImages();
        await db.query("INSERT INTO settings (key, value) VALUES ('images_unique_v1', 'true') ON CONFLICT DO NOTHING");
        console.log(`🖼️ صور فريدة: استُبدلت ${ur.changed}، وبدون بديل ${ur.cleared}`);
      }
      // فحص كل صور ويكيميديا: تجهيزها في الكاش (أسرع للزبائن) وإزالة أي صورة لا تُحمَّل لتُستبدل
      if (!(await db.query("SELECT 1 FROM settings WHERE key = 'images_verified_v1'")).rowCount) {
        // صور طلب صاحب التطبيق استبدالها
        await db.query("UPDATE products SET images = '[]'::jsonb, image_credit = NULL WHERE name = ANY($1::text[])", [['آيفون 17 برو']]);
        const { rows: all } = await db.query("SELECT id, name, images FROM products WHERE images::text LIKE '%upload.wikimedia.org%'");
        const broken = [];
        await Promise.all(Array.from({ length: 3 }, async (_, w) => {
          for (let i = w; i < all.length; i += 3) {
            const p = all[i];
            const u = cleanWiki(p.images[0]);
            const m = u.match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/[\w-]+\/thumb\/\w\/\w\w\/([^/]+))\/\d+px-[^/]+$/);
            if (!m) continue;
            let ok = true;
            for (const wdt of [330, 500]) { if (!(await warmWiki(`${m[1]}/${wdt}px-${m[2]}`))) { ok = false; break; } }
            if (!ok) { broken.push(p.name); await db.query("UPDATE products SET images = '[]'::jsonb, image_credit = NULL WHERE id = $1", [p.id]); }
          }
        }));
        await db.query("INSERT INTO settings (key, value) VALUES ('images_verified_v1', 'true') ON CONFLICT DO NOTHING");
        console.log(`✅ فحص الصور: ${all.length - broken.length}/${all.length} سليمة`, broken.length ? '| معطوبة أُزيلت: ' + broken.join('، ') : '');
      }
      // المنتجات التي بقيت بلا صورة: بحث موسّع (يُعاد عند كل تشغيل للمنتجات الفارغة فقط)
      try {
        const fe = await require('./src/autoimages').fillEmptyFromCommons();
        if (fe.done.length || fe.missed.length) console.log('🖼️ صور للفارغة:', fe.done.length ? 'تمت: ' + fe.done.join('، ') : '', fe.missed.length ? '| بدون نتيجة: ' + fe.missed.join('، ') : '');
      } catch (e) { console.error('صور الفارغة:', e.message); }
      // تجهيز كل صور ويكيميديا غير المخزّنة في الكاش ببطء (عند كل تشغيل) حتى لا تظهر «الصورة قريباً» بسبب حظر الطلبات الكثيرة
      try {
        const { rows: wp } = await db.query("SELECT id, name, images FROM products WHERE images::text LIKE '%upload.wikimedia.org%' ORDER BY sort, id");
        let warmed = 0; const failed = [];
        for (const p of wp) {
          const m = cleanWiki(p.images[0]).match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/[\w-]+\/thumb\/\w\/\w\w\/([^/]+))\/\d+px-[^/]+$/);
          if (!m) continue;
          for (const wdt of [330, 500]) {
            const u = `${m[1]}/${wdt}px-${m[2]}`;
            if ((await db.query('SELECT 1 FROM img_cache WHERE url = $1', [u])).rowCount) continue;
            if (await warmWiki(u)) warmed++; else { failed.push(p.name); break; }
            await new Promise((ok) => setTimeout(ok, 1200));
          }
        }
        if (warmed || failed.length) console.log(`🗂️ كاش الصور: جُهّزت ${warmed}`, failed.length ? '| تعذّر: ' + failed.join('، ') : '');
      } catch (e) { console.error('كاش الصور:', e.message); }
      const done = await db.query("SELECT 1 FROM settings WHERE key = 'images_wiki_v3'");
      if (done.rowCount) return;
      const r = await require('./src/autoimages').fillMissingImages();
      await db.query("INSERT INTO settings (key, value) VALUES ('images_wiki_v3', 'true') ON CONFLICT DO NOTHING");
      console.log(`🖼️ صور تلقائية: ${r.updated}/${r.total}`, r.missed.length ? 'بدون صورة: ' + r.missed.join('، ') : '');
    } catch (e) { console.error('صور تلقائية:', e.message); }
  }, 5000);
})().catch((e) => { console.error(e); process.exit(1); });
