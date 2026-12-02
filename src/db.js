'use strict';
const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('❌ DATABASE_URL غير موجود. أضفه في متغيرات البيئة.');
  process.exit(1);
}

const pool = new Pool({
  connectionString,
  ssl: /localhost|127\.0\.0\.1/.test(connectionString) ? false : { rejectUnauthorized: false },
  max: 10
});

const query = (text, params) => pool.query(text, params);

async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) { /* ignore */ }
    throw e;
  } finally {
    client.release();
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  phone         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  balance       NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  blocked       BOOLEAN NOT NULL DEFAULT FALSE,
  token_version INT NOT NULL DEFAULT 0,
  national_id   TEXT,
  city          TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- تسجيل الدخول عبر Google: حساب بدون هاتف/كلمة مرور
ALTER TABLE users ALTER COLUMN phone DROP NOT NULL;
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT UNIQUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_review BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS img_cache (
  url        TEXT PRIMARY KEY,
  mime       TEXT NOT NULL,
  data       BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS images (
  id         SERIAL PRIMARY KEY,
  mime       TEXT NOT NULL,
  data       BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id                 SERIAL PRIMARY KEY,
  type               TEXT NOT NULL CHECK (type IN ('car','phone')),
  name               TEXT NOT NULL,
  brand              TEXT,
  year               INT,
  mileage            TEXT,
  trim               TEXT,
  city               TEXT,
  price              NUMERIC(14,2) NOT NULL CHECK (price > 0),
  old_price          NUMERIC(14,2),
  description        TEXT,
  specs              JSONB NOT NULL DEFAULT '[]',
  images             JSONB NOT NULL DEFAULT '[]',
  badge              TEXT,
  featured           BOOLEAN NOT NULL DEFAULT FALSE,
  installment_allowed BOOLEAN NOT NULL DEFAULT TRUE,
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','hidden','sold')),
  sort               INT NOT NULL DEFAULT 0,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE images ADD COLUMN IF NOT EXISTS owner_id INT;
ALTER TABLE images ADD COLUMN IF NOT EXISTS thumb BYTEA;
ALTER TABLE images ADD COLUMN IF NOT EXISTS thumb_mime TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS owner_id INT REFERENCES users(id);
ALTER TABLE products ADD COLUMN IF NOT EXISTS approval TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS reject_reason TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE products ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;

CREATE TABLE IF NOT EXISTS banners (
  id        SERIAL PRIMARY KEY,
  title     TEXT,
  image     TEXT NOT NULL,
  link      TEXT,
  sort      INT NOT NULL DEFAULT 0,
  active    BOOLEAN NOT NULL DEFAULT TRUE,
  starts_at TIMESTAMPTZ,
  ends_at   TIMESTAMPTZ,
  clicks    INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

-- سجل المحفظة: إلحاقي فقط، كل حركة موقّعة HMAC
CREATE TABLE IF NOT EXISTS wallet_tx (
  id            BIGSERIAL PRIMARY KEY,
  user_id       INT NOT NULL REFERENCES users(id),
  amount        NUMERIC(14,2) NOT NULL CHECK (amount <> 0),
  type          TEXT NOT NULL CHECK (type IN ('topup','deduct','purchase','down_payment','installment','refund')),
  balance_after NUMERIC(14,2) NOT NULL CHECK (balance_after >= 0),
  note          TEXT,
  ref           TEXT,
  admin_id      INT REFERENCES users(id),
  idem_key      TEXT UNIQUE,
  sig           TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_tx_user ON wallet_tx(user_id, id);

CREATE TABLE IF NOT EXISTS discount_codes (
  id            SERIAL PRIMARY KEY,
  code          TEXT NOT NULL UNIQUE,
  kind          TEXT NOT NULL CHECK (kind IN ('percent','fixed')),
  value         NUMERIC(14,2) NOT NULL CHECK (value > 0),
  max_discount  NUMERIC(14,2),
  min_amount    NUMERIC(14,2),
  applies_to    TEXT NOT NULL DEFAULT 'all' CHECK (applies_to IN ('all','car','phone')),
  max_uses      INT,
  per_user      INT NOT NULL DEFAULT 1,
  used_count    INT NOT NULL DEFAULT 0,
  expires_at    TIMESTAMPTZ,
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders (
  id              SERIAL PRIMARY KEY,
  user_id         INT NOT NULL REFERENCES users(id),
  product_id      INT NOT NULL REFERENCES products(id),
  product_name    TEXT NOT NULL,
  plan            TEXT NOT NULL CHECK (plan IN ('cash','installment')),
  price           NUMERIC(14,2) NOT NULL,
  discount_code   TEXT,
  discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  down_payment    NUMERIC(14,2) NOT NULL DEFAULT 0,
  months          INT NOT NULL DEFAULT 0,
  monthly         NUMERIC(14,2) NOT NULL DEFAULT 0,
  total           NUMERIC(14,2) NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('pending','active','paid','delivered','completed','rejected','cancelled')),
  admin_note      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS discount_redemptions (
  id       SERIAL PRIMARY KEY,
  code_id  INT NOT NULL REFERENCES discount_codes(id),
  user_id  INT NOT NULL REFERENCES users(id),
  order_id INT NOT NULL REFERENCES orders(id),
  amount   NUMERIC(14,2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS installments (
  id       SERIAL PRIMARY KEY,
  order_id INT NOT NULL REFERENCES orders(id),
  n        INT NOT NULL,
  due_date DATE NOT NULL,
  amount   NUMERIC(14,2) NOT NULL,
  paid_at  TIMESTAMPTZ,
  UNIQUE (order_id, n)
);

ALTER TABLE installments ADD COLUMN IF NOT EXISTS reminded_on DATE;
ALTER TABLE installments ADD COLUMN IF NOT EXISTS push_reminded_on DATE;
CREATE TABLE IF NOT EXISTS push_tokens (
  token      TEXT PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform   TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_tokens_user ON push_tokens(user_id);
CREATE TABLE IF NOT EXISTS product_reports (
  id         SERIAL PRIMARY KEY,
  product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason     TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (product_id, user_id)
);
ALTER TABLE products ADD COLUMN IF NOT EXISTS image_credit TEXT;

CREATE TABLE IF NOT EXISTS wa_log (
  id         BIGSERIAL PRIMARY KEY,
  phone      TEXT,
  event      TEXT,
  message    TEXT,
  ok         BOOLEAN NOT NULL,
  error      TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id        BIGSERIAL PRIMARY KEY,
  admin_id  INT REFERENCES users(id),
  action    TEXT NOT NULL,
  details   JSONB,
  ip        TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ⚡ فهارس الأداء: كل مفتاح أجنبي وكل عمود يُفلتر أو يُرتّب به في الاستعلامات الفعلية
CREATE INDEX IF NOT EXISTS products_list_idx ON products (type, sort, id DESC) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS products_owner_idx ON products (owner_id, id DESC) WHERE owner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS products_pending_idx ON products (id) WHERE approval = 'pending';
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders (user_id, id DESC);
CREATE INDEX IF NOT EXISTS orders_product_idx ON orders (product_id);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status, id DESC);
CREATE INDEX IF NOT EXISTS installments_due_unpaid_idx ON installments (due_date) WHERE paid_at IS NULL;
CREATE INDEX IF NOT EXISTS discount_red_code_user_idx ON discount_redemptions (code_id, user_id);
CREATE INDEX IF NOT EXISTS discount_red_order_idx ON discount_redemptions (order_id);
CREATE INDEX IF NOT EXISTS discount_red_user_idx ON discount_redemptions (user_id);
CREATE INDEX IF NOT EXISTS images_owner_idx ON images (owner_id, created_at) WHERE owner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS wallet_tx_admin_idx ON wallet_tx (admin_id) WHERE admin_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS audit_log_admin_idx ON audit_log (admin_id);
CREATE INDEX IF NOT EXISTS product_reports_user_idx ON product_reports (user_id);
CREATE INDEX IF NOT EXISTS wa_log_created_idx ON wa_log (created_at);

-- 🔒 حارس الرصيد: يمنع أي تعديل مباشر على الرصيد خارج دالة المحفظة
CREATE OR REPLACE FUNCTION guard_balance() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.balance <> 0 THEN RAISE EXCEPTION 'BALANCE_GUARD: new user balance must be 0'; END IF;
  ELSIF NEW.balance IS DISTINCT FROM OLD.balance
        AND coalesce(current_setting('app.wallet_op', true), '') <> 'on' THEN
    RAISE EXCEPTION 'BALANCE_GUARD: direct balance change is blocked';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS users_balance_guard ON users;
CREATE TRIGGER users_balance_guard BEFORE INSERT OR UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION guard_balance();

-- 🔒 سجل المحفظة لا يُعدّل ولا يُحذف
CREATE OR REPLACE FUNCTION wallet_tx_readonly() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'WALLET_TX_READONLY: ledger rows cannot be changed';
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS wallet_tx_no_change ON wallet_tx;
CREATE TRIGGER wallet_tx_no_change BEFORE UPDATE OR DELETE ON wallet_tx
  FOR EACH ROW EXECUTE FUNCTION wallet_tx_readonly();
`;

const DEFAULT_SETTINGS = {
  app_name: 'قسّطها',
  tagline: 'سيارات وموبايلات بالأقساط',
  primary_color: '#0B1220',
  accent_color: '#F2A93B',
  currency: 'USD',
  currency_symbol: '$',
  whatsapp: '',
  support_phone: '',
  announcement: 'قسّط سيارتك أو موبايلك بسهولة — موافقة خلال 24 ساعة',
  yearly_rate: 5,
  zero_interest_months: 0,
  // الفائدة بالشرائح: نسبة شهرية لأول N أشهر، ثم نسبة شهرية أخرى لما بعدها (على المبلغ المموَّل)
  tier1_percent: 5,
  tier1_months: 5,
  tier2_percent: 3,
  down_options: [10, 20, 30, 40],
  month_options: [12, 24, 36, 48],
  // خطط التقسيط من لوحة التحكم: لكل مدة نسبة فائدتها الكلية. إن وُجدت تتقدّم على month_options والشرائح
  installment_plans: [],
  min_down_percent: 10,
  max_topup: 100000,
  topup_message: 'شحن المحفظة يتم فقط عن طريق الإدارة. تواصل معنا عبر واتساب لإتمام الشحن.',
  cars_enabled: true,
  phones_enabled: true,
  owner_name: '',
  about_text: 'قسّطها تطبيق عراقي لبيع السيارات والموبايلات نقداً وبالأقساط الميسّرة.\nنعرض لك المنتجات بأسعار واضحة، وتقدر تحسب قسطك الشهري وتقدّم طلبك من التطبيق مباشرة، وتتابع أقساطك ومحفظتك بكل سهولة.',
  terms_text: '١. استخدامك للتطبيق يعني موافقتك على هذه الشروط.\n٢. جميع الطلبات بالأقساط تخضع لموافقة الإدارة، وفي حال الرفض يُعاد المقدّم كاملاً إلى محفظتك.\n٣. شحن المحفظة يتم عن طريق الإدارة فقط، ولا يحق لأي طرف آخر تعديل الرصيد.\n٤. يلتزم المستخدم بتسديد الأقساط في مواعيدها المحددة في جدول الأقساط.\n٥. الأسعار والعروض قابلة للتغيير، ويُعتمد السعر وقت تأكيد الطلب.\n٦. يحق للإدارة إيقاف أي حساب يخالف الشروط أو يقدّم معلومات غير صحيحة.\n٧. يجب أن تكون معلومات الحساب (الاسم، رقم الهاتف، المحافظة) صحيحة.',
  privacy_text: 'نحترم خصوصيتك ونحمي بياناتك.\n\nالبيانات التي نجمعها: الاسم، رقم الهاتف، المحافظة، صورة الحساب (اختيارية)، البريد الإلكتروني عند الدخول عبر Google، وسجل الطلبات والأقساط وحركات المحفظة.\n\nكيف نستخدمها: لإنشاء حسابك وتنفيذ طلباتك وإدارة أقساطك، ولإرسال رموز التحقق وتذكيرات الأقساط عبر واتساب.\n\nالمشاركة: لا نبيع بياناتك ولا نشاركها مع أي جهة إلا عند طلب قانوني.\n\nالحماية: كلمات المرور مشفّرة، والاتصال مشفّر (HTTPS).\n\nحذف الحساب: يمكنك حذف حسابك وبياناتك من التطبيق (حسابي ← شروط الاستخدام ← حذف الحساب) أو من صفحة /delete-account.'
};

async function init() {
  await query(SCHEMA);
  // ترقية: إلغاء "بدون فوائد حتى 12 شهراً" القديم لأن الفائدة صارت بالشرائح
  const mig = await query("SELECT 1 FROM settings WHERE key = 'tiers_migrated'");
  if (!mig.rowCount) {
    await query(`UPDATE settings SET value = '0' WHERE key = 'zero_interest_months'`);
    await query(`UPDATE settings SET value = $1 WHERE key = 'announcement' AND value::text LIKE '%بدون فوائد%'`,
      [JSON.stringify('قسّط سيارتك أو موبايلك بسهولة — موافقة خلال 24 ساعة')]);
    await query(`INSERT INTO settings (key, value) VALUES ('tiers_migrated', 'true') ON CONFLICT DO NOTHING`);
  }
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    await query('INSERT INTO settings(key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [k, JSON.stringify(v)]);
  }
}

async function getSettings() {
  const { rows } = await query('SELECT key, value FROM settings');
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) s[r.key] = r.value;
  return s;
}

// محافظات العراق الـ19 (القائمة المنسدلة في التطبيق)
const GOVERNORATES = ['بغداد', 'البصرة', 'نينوى', 'أربيل', 'السليمانية', 'دهوك', 'حلبجة', 'كركوك', 'الأنبار', 'ديالى',
  'صلاح الدين', 'بابل', 'كربلاء', 'النجف', 'واسط', 'القادسية', 'ميسان', 'ذي قار', 'المثنى'];

module.exports = { GOVERNORATES, pool, query, tx, init, getSettings, DEFAULT_SETTINGS };
