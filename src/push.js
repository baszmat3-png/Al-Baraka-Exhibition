'use strict';
// إشعارات الهاتف (Firebase Cloud Messaging — HTTP v1)
// يتطلب متغير البيئة FIREBASE_SERVICE_ACCOUNT = محتوى ملف JSON لحساب الخدمة من Firebase
const crypto = require('crypto');
const { query } = require('./db');

let sa = null;
try { if (process.env.FIREBASE_SERVICE_ACCOUNT) sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT); } catch (e) { console.error('FIREBASE_SERVICE_ACCOUNT غير صالح:', e.message); }
const enabled = () => !!(sa && sa.private_key && sa.client_email && sa.project_id);

let tok = { value: null, exp: 0 };
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
async function accessToken() {
  if (tok.value && Date.now() < tok.exp - 60000) return tok.value;
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600
  });
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + unsigned + '.' + sig
  });
  const j = await r.json();
  if (!r.ok) throw new Error('FCM token: ' + (j.error_description || j.error || r.status));
  tok = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return tok.value;
}

async function sendToTokens(tokens, title, body, path) {
  if (!enabled() || !tokens.length) return { sent: 0, failed: 0 };
  const at = await accessToken();
  let sent = 0, failed = 0;
  for (const t of tokens) {
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + at, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: {
        token: t, notification: { title: String(title).slice(0, 100), body: String(body).slice(0, 900) },
        data: { path: path || '#/' },
        android: { priority: 'HIGH', notification: { channel_id: 'main', sound: 'default' } }
      } })
    }).catch(() => null);
    if (r && r.ok) { sent++; continue; }
    failed++;
    const j = r ? await r.json().catch(() => ({})) : {};
    const code = JSON.stringify(j);
    if (r && (r.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(code))) await query('DELETE FROM push_tokens WHERE token = $1', [t]);
  }
  return { sent, failed };
}

async function toUser(userId, title, body, path) {
  if (!enabled() || !userId) return;
  const { rows } = await query('SELECT token FROM push_tokens WHERE user_id = $1', [userId]);
  return sendToTokens(rows.map((r) => r.token), title, body, path);
}
async function toPhone(phone, title, body, path) {
  if (!enabled() || !phone) return;
  const { rows } = await query('SELECT t.token FROM push_tokens t JOIN users u ON u.id = t.user_id WHERE u.phone = $1', [phone]);
  return sendToTokens(rows.map((r) => r.token), title, body, path);
}
async function broadcast(title, body, path) {
  const { rows } = await query('SELECT t.token FROM push_tokens t JOIN users u ON u.id = t.user_id WHERE NOT u.blocked');
  return sendToTokens(rows.map((r) => r.token), title, body, path);
}

/** تذكير يومي بالأقساط المستحقة خلال 3 أيام أو المتأخرة — مرة واحدة يومياً لكل قسط */
async function dueReminders() {
  if (!enabled()) return;
  const { rows } = await query(`SELECT i.id, i.n, i.amount, i.due_date, o.product_name, o.user_id
    FROM installments i JOIN orders o ON o.id = i.order_id JOIN users u ON u.id = o.user_id
    WHERE i.paid_at IS NULL AND o.status = 'active' AND NOT u.blocked
      AND i.due_date <= current_date + 3 AND (i.push_reminded_on IS NULL OR i.push_reminded_on < current_date)
      AND EXISTS (SELECT 1 FROM push_tokens t WHERE t.user_id = o.user_id)
    ORDER BY i.due_date LIMIT 500`);
  for (const r of rows) {
    const late = new Date(r.due_date) < new Date(new Date().toDateString());
    await toUser(r.user_id, late ? '⚠️ قسط متأخر' : '⏰ تذكير بموعد القسط',
      `القسط رقم ${r.n} لـ ${r.product_name} بمبلغ ${Number(r.amount).toLocaleString('en-US')}$ ${late ? 'كان مستحقاً' : 'مستحق'} بتاريخ ${new Date(r.due_date).toISOString().slice(0, 10)}`, '#/orders').catch(() => {});
    await query('UPDATE installments SET push_reminded_on = current_date WHERE id = $1', [r.id]);
  }
}
function startPushLoop() {
  if (!enabled()) { console.log('🔕 الإشعارات غير مفعّلة (أضف FIREBASE_SERVICE_ACCOUNT)'); return; }
  console.log('🔔 الإشعارات مفعّلة:', sa.project_id);
  accessToken().then(() => console.log('✅ اتصال Firebase سليم')).catch((e) => console.error('❌ مفتاح Firebase:', e.message));
  const run = () => dueReminders().catch((e) => console.error('تذكير الإشعارات:', e.message));
  setTimeout(run, 90 * 1000);
  setInterval(run, 3 * 60 * 60 * 1000);
}

module.exports = { enabled, toUser, toPhone, broadcast, startPushLoop };
