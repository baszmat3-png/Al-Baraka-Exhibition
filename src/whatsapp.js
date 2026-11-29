'use strict';
// ربط واتساب عبر WP Sender — إشعارات تلقائية للعملاء والإدارة
const { query, getSettings } = require('./db');

const WA_DEFAULTS = {
  wa_enabled: false,
  wa_base_url: 'https://wep-sender-wahsap.onrender.com',
  wa_api_key: '',
  wa_session: '',
  wa_sender_phone: '',
  wa_otp_enabled: false,
  wa_admin_phone: '',
  wa_auto_reminders: true,
  wa_remind_days: 3,
  wa_events: {
    topup: true, deduct: true, order_created: true, order_approved: true, order_rejected: true,
    installment_paid: true, installment_due: true, admin_new_order: true
  },
  wa_templates: {
    topup: 'مرحباً {name} 👋\nتم شحن محفظتك بمبلغ {amount}.\nرصيدك الحالي: {balance}\n{app}',
    deduct: 'مرحباً {name}\nتم خصم {amount} من محفظتك.\nرصيدك الحالي: {balance}\n{app}',
    order_created: 'مرحباً {name}\nاستلمنا طلبك رقم {order} لـ {product}.\nالمبلغ المدفوع: {amount}\nسنتواصل معك قريباً.\n{app}',
    order_approved: 'مبروك {name} 🎉\nتمت الموافقة على طلبك رقم {order} لـ {product}.\nالقسط الشهري: {monthly} لمدة {months} شهر.\n{app}',
    order_rejected: 'مرحباً {name}\nنعتذر، تم رفض طلبك رقم {order} لـ {product}.\nأُعيد {amount} إلى محفظتك.\n{note}\n{app}',
    installment_paid: 'شكراً {name} ✅\nتم تسديد القسط رقم {n} لـ {product} بمبلغ {amount}.\nالمتبقي: {remaining}\n{app}',
    installment_due: 'تذكير {name} ⏰\nالقسط رقم {n} لـ {product} بمبلغ {amount} مستحق بتاريخ {due}.\n{app}',
    admin_new_order: '🧾 طلب جديد رقم {order}\nالعميل: {name} ({phone})\nالمنتج: {product}\nالنوع: {plan}\nالمبلغ المدفوع: {amount}'
  }
};

const EVENT_LABELS = {
  topup: 'شحن المحفظة', deduct: 'خصم من المحفظة', order_created: 'استلام طلب جديد', order_approved: 'الموافقة على الطلب',
  order_rejected: 'رفض الطلب وإرجاع المبلغ', installment_paid: 'تسديد قسط', installment_due: 'تذكير بقسط مستحق/متأخر',
  admin_new_order: 'تنبيه الإدارة بطلب جديد'
};

async function waConfig() {
  const s = await getSettings();
  const c = {};
  for (const k of Object.keys(WA_DEFAULTS)) c[k] = s[k] !== undefined ? s[k] : WA_DEFAULTS[k];
  c.wa_events = { ...WA_DEFAULTS.wa_events, ...(c.wa_events || {}) };
  c.wa_templates = { ...WA_DEFAULTS.wa_templates, ...(c.wa_templates || {}) };
  c._settings = s;
  return c;
}

// 07xxxxxxxxx ← 9647xxxxxxxxx
function toIntl(phone) {
  let p = String(phone || '').replace(/\D/g, '');
  if (!p) return '';
  if (p.startsWith('00')) p = p.slice(2);
  if (p.startsWith('0')) p = '964' + p.slice(1);
  else if (p.length === 10 && p.startsWith('7')) p = '964' + p;
  return p;
}

function money(s, v) {
  const n = Number(v || 0);
  const t = n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return s.currency === 'IQD' ? `${t} د.ع` : `${s.currency_symbol || '$'}${t}`;
}

function fill(tpl, vars) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''))
    .replace(/\n{3,}/g, '\n\n').trim();
}

async function logWa(to, event, message, ok, error) {
  try {
    await query('INSERT INTO wa_log (phone, event, message, ok, error) VALUES ($1,$2,$3,$4,$5)',
      [to, event, String(message).slice(0, 1000), ok, error ? String(error).slice(0, 300) : null]);
  } catch (_) { /* السجل اختياري */ }
}

/** إرسال رسالة نصية عبر WP Sender */
async function sendRaw(cfg, phone, message, event = 'manual') {
  const to = toIntl(phone);
  if (!to) throw new Error('رقم الهاتف غير صالح');
  if (!cfg.wa_api_key) throw new Error('مفتاح API غير مضبوط');
  const base = String(cfg.wa_base_url || '').replace(/\/+$/, '');
  try {
    const res = await fetch(base + '/api/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': cfg.wa_api_key },
      body: JSON.stringify({ to, message, ...(cfg.wa_session ? { session: cfg.wa_session } : {}) }),
      signal: AbortSignal.timeout(25000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) throw new Error(data.error || `HTTP ${res.status}`);
    await logWa(to, event, message, true);
    return data;
  } catch (e) {
    await logWa(to, event, message, false, e.message);
    throw e;
  }
}

/**
 * إشعار تلقائي — لا يرمي خطأ أبداً ولا يؤخر العملية الأصلية
 * vars: name, phone, amount, balance, product, order, ...
 */
const PUSH_PATH = { topup: '#/wallet', deduct: '#/wallet', order_created: '#/orders', order_approved: '#/orders', order_rejected: '#/orders', installment_paid: '#/orders' };
function notify(event, phone, vars = {}) {
  setImmediate(async () => {
    try {
      const cfg = await waConfig();
      const s = cfg._settings;
      const v = { app: s.app_name, ...vars };
      for (const k of ['amount', 'balance', 'monthly', 'remaining']) if (vars[k] !== undefined) v[k] = money(s, vars[k]);
      const text = fill(cfg.wa_templates[event], v);
      // إشعار على الهاتف (Firebase) — مستقل عن تفعيل واتساب
      if (!event.startsWith('admin_') && phone) {
        const lines = text.split('\n').filter((l) => l.trim() && l.trim() !== s.app_name);
        require('./push').toPhone(phone, EVENT_LABELS[event] || s.app_name, lines.join('\n'), PUSH_PATH[event]).catch(() => {});
      }
      if (!cfg.wa_enabled || !cfg.wa_api_key || !cfg.wa_events[event]) return;
      const target = event.startsWith('admin_') ? cfg.wa_admin_phone : phone;
      if (!target) return;
      await sendRaw(cfg, target, text, event);
    } catch (e) {
      console.error('واتساب:', event, e.message);
    }
  });
}

/** تذكير بالأقساط المستحقة خلال N يوم أو المتأخرة — مرة واحدة يومياً لكل قسط */
async function sendDueReminders({ force = false } = {}) {
  const cfg = await waConfig();
  if (!cfg.wa_enabled || !cfg.wa_api_key) return { sent: 0, failed: 0, skipped: 'غير مفعّل' };
  if (!force && (!cfg.wa_auto_reminders || !cfg.wa_events.installment_due)) return { sent: 0, failed: 0, skipped: 'التذكير التلقائي متوقف' };
  const s = cfg._settings;
  const { rows } = await query(`SELECT i.id, i.n, i.amount, i.due_date, o.product_name, u.name, u.phone
    FROM installments i JOIN orders o ON o.id = i.order_id JOIN users u ON u.id = o.user_id
    WHERE i.paid_at IS NULL AND o.status = 'active' AND u.phone IS NOT NULL AND NOT u.blocked
      AND i.due_date <= current_date + $1::int AND (i.reminded_on IS NULL OR i.reminded_on < current_date)
    ORDER BY i.due_date LIMIT 300`, [Number(cfg.wa_remind_days) || 0]);
  let sent = 0, failed = 0;
  for (const r of rows) {
    const msg = fill(cfg.wa_templates.installment_due, {
      app: s.app_name, name: r.name, n: r.n, product: r.product_name, amount: money(s, r.amount),
      due: new Date(r.due_date).toISOString().slice(0, 10)
    });
    try {
      await sendRaw(cfg, r.phone, msg, 'installment_due');
      await query('UPDATE installments SET reminded_on = current_date WHERE id = $1', [r.id]);
      sent++;
    } catch (_) { failed++; }
    await new Promise((ok) => setTimeout(ok, 1500)); // تجنّب الإرسال السريع جداً
  }
  return { sent, failed, total: rows.length };
}

/** رموز التحقق عبر WP Sender (التوليد والتحقق يتمّان على خادم WP Sender) */
async function otpCall(path, body) {
  const cfg = await waConfig();
  if (!cfg.wa_enabled || !cfg.wa_otp_enabled || !cfg.wa_api_key) throw new Error('التحقق عبر واتساب غير مفعّل');
  const base = String(cfg.wa_base_url || '').replace(/\/+$/, '');
  const res = await fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': cfg.wa_api_key },
    body: JSON.stringify({ ...body, ...(cfg.wa_session ? { session: cfg.wa_session } : {}) }), signal: AbortSignal.timeout(25000)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
async function sendOtp(phone) {
  const to = toIntl(phone);
  try { await otpCall('/api/otp/send', { to, channel: 'whatsapp' }); await logWa(to, 'otp', 'رمز تحقق', true); }
  catch (e) { await logWa(to, 'otp', 'رمز تحقق', false, e.message); throw e; }
}
async function verifyOtp(phone, code) {
  const r = await otpCall('/api/otp/verify', { to: toIntl(phone), code: String(code || '') });
  return !!r.valid;
}
async function otpEnabled() {
  const c = await waConfig();
  return !!(c.wa_enabled && c.wa_otp_enabled && c.wa_api_key);
}

function startReminderLoop() {
  const run = () => sendDueReminders().catch((e) => console.error('تذكير الأقساط:', e.message));
  setTimeout(run, 60 * 1000);
  setInterval(run, 3 * 60 * 60 * 1000); // كل 3 ساعات (الإرسال مرة يومياً لكل قسط)
}

module.exports = { sendOtp, verifyOtp, otpEnabled, WA_DEFAULTS, EVENT_LABELS, waConfig, sendRaw, notify, sendDueReminders, startReminderLoop, toIntl, fill };
