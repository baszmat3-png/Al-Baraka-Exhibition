'use strict';
const jwt = require('jsonwebtoken');
const { query } = require('./db');

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 24) {
  console.error('❌ JWT_SECRET مفقود أو قصير (24 حرفاً على الأقل).');
  process.exit(1);
}

function issueToken(user) {
  return jwt.sign({ uid: user.id, tv: user.token_version }, JWT_SECRET, { expiresIn: '30d' });
}

// الصلاحية تُقرأ من قاعدة البيانات في كل طلب — لا نثق بأي دور داخل التوكن
async function loadUser(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return null;
  try {
    const p = jwt.verify(token, JWT_SECRET);
    const { rows } = await query('SELECT id, name, phone, email, role, balance, blocked, token_version, city, avatar, is_review, phone_verified, password_hash, national_id, created_at FROM users WHERE id = $1', [p.uid]);
    const u = rows[0];
    if (!u || u.blocked || u.token_version !== p.tv) return null;
    return u;
  } catch (_) {
    return null;
  }
}

async function requireUser(req, res, next) {
  const u = await loadUser(req);
  if (!u) return res.status(401).json({ error: 'يجب تسجيل الدخول' });
  req.user = u;
  next();
}

async function requireAdmin(req, res, next) {
  const u = await loadUser(req);
  if (!u) return res.status(401).json({ error: 'يجب تسجيل الدخول' });
  if (u.role !== 'admin') return res.status(403).json({ error: 'غير مصرح' });
  req.user = u;
  next();
}

module.exports = { issueToken, loadUser, requireUser, requireAdmin };
