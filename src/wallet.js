'use strict';
const crypto = require('crypto');
const { query } = require('./db');

const LEDGER_SECRET = process.env.LEDGER_SECRET || process.env.JWT_SECRET;

// المبالغ تُعالج بالسنت (أعداد صحيحة) لتجنب أخطاء الكسور
const toCents = (v) => Math.round(Number(v) * 100);
const fromCents = (c) => (c / 100).toFixed(2);

class WalletError extends Error {
  constructor(code, message) { super(message); this.code = code; this.status = 400; }
}

function sign(row) {
  const payload = [row.user_id, fromCents(toCents(row.amount)), row.type, fromCents(toCents(row.balance_after)), row.ref || '', row.created_at].join('|');
  return crypto.createHmac('sha256', LEDGER_SECRET).update(payload).digest('hex');
}

/**
 * الطريقة الوحيدة لتغيير رصيد أي مستخدم.
 * يجب استدعاؤها داخل معاملة (client من tx()).
 * - تقفل صف المستخدم (FOR UPDATE) لمنع السباق والصرف المزدوج
 * - ترفض أي رصيد سالب
 * - تفعّل app.wallet_op محلياً للمعاملة فقط حتى يسمح الـ trigger بالتغيير
 * - تكتب حركة موقّعة في السجل الإلحاقي
 */
async function applyTx(client, { userId, amount, type, note = null, ref = null, adminId = null, idemKey = null }) {
  const cents = toCents(amount);
  if (!Number.isFinite(cents) || cents === 0) throw new WalletError('BAD_AMOUNT', 'مبلغ غير صالح');

  if (idemKey) {
    const dup = await client.query('SELECT id FROM wallet_tx WHERE idem_key = $1', [idemKey]);
    if (dup.rowCount) throw new WalletError('DUPLICATE', 'هذه العملية نُفّذت مسبقاً');
  }

  const { rows } = await client.query('SELECT id, balance, blocked FROM users WHERE id = $1 FOR UPDATE', [userId]);
  if (!rows.length) throw new WalletError('NO_USER', 'المستخدم غير موجود');

  const newBal = toCents(rows[0].balance) + cents;
  if (newBal < 0) throw new WalletError('INSUFFICIENT', 'الرصيد غير كافٍ');

  await client.query("SELECT set_config('app.wallet_op', 'on', true)");
  await client.query('UPDATE users SET balance = $1 WHERE id = $2', [fromCents(newBal), userId]);
  await client.query("SELECT set_config('app.wallet_op', 'off', true)");

  const createdAt = new Date().toISOString();
  const row = { user_id: userId, amount: fromCents(cents), type, balance_after: fromCents(newBal), ref, created_at: createdAt };
  const ins = await client.query(
    `INSERT INTO wallet_tx (user_id, amount, type, balance_after, note, ref, admin_id, idem_key, sig, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [userId, row.amount, type, row.balance_after, note, ref, adminId, idemKey, sign(row), createdAt]
  );
  return ins.rows[0];
}

/** فحص سلامة المحافظ: يطابق الرصيد مع مجموع الحركات ويتحقق من التواقيع */
async function integrityCheck() {
  const problems = [];
  // استعلامان فقط بدل استعلام لكل مستخدم (كان N+1)
  const [users, txs] = await Promise.all([
    query('SELECT id, name, phone, balance FROM users ORDER BY id'),
    query('SELECT * FROM wallet_tx ORDER BY user_id, id')
  ]);
  const byUser = new Map();
  for (const r of txs.rows) { if (!byUser.has(r.user_id)) byUser.set(r.user_id, []); byUser.get(r.user_id).push(r); }
  for (const u of users.rows) {
    let running = 0;
    for (const r of byUser.get(u.id) || []) {
      running += toCents(r.amount);
      if (running !== toCents(r.balance_after)) problems.push({ user: u.id, tx: r.id, issue: 'تسلسل الرصيد غير متطابق' });
      const expected = sign({ ...r, created_at: new Date(r.created_at).toISOString() });
      if (expected !== r.sig) problems.push({ user: u.id, tx: r.id, issue: 'توقيع الحركة غير صحيح' });
    }
    if (running !== toCents(u.balance)) {
      problems.push({ user: u.id, name: u.name, phone: u.phone, issue: `الرصيد ${u.balance} لا يطابق مجموع الحركات ${fromCents(running)}` });
    }
  }
  return { ok: problems.length === 0, users: users.rowCount, problems };
}

module.exports = { applyTx, integrityCheck, WalletError, toCents, fromCents };
