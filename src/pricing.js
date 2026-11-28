'use strict';
const { toCents, fromCents } = require('./wallet');

class PricingError extends Error {
  constructor(message) { super(message); this.status = 400; }
}

/** يتحقق من كود الخصم ويحسب قيمته — كل شيء على السيرفر، العميل لا يرسل أي سعر */
async function evaluateDiscount(db, { code, userId, product, lock = false }) {
  if (!code) return { amount: 0, row: null };
  const c = String(code).trim().toUpperCase();
  const { rows } = await db.query(
    `SELECT * FROM discount_codes WHERE code = $1 ${lock ? 'FOR UPDATE' : ''}`, [c]
  );
  const d = rows[0];
  if (!d || !d.active) throw new PricingError('كود الخصم غير صحيح');
  if (d.expires_at && new Date(d.expires_at) < new Date()) throw new PricingError('كود الخصم منتهي الصلاحية');
  if (d.max_uses != null && d.used_count >= d.max_uses) throw new PricingError('انتهت مرات استخدام هذا الكود');
  if (d.applies_to !== 'all' && d.applies_to !== product.type) {
    throw new PricingError(d.applies_to === 'car' ? 'هذا الكود للسيارات فقط' : 'هذا الكود للموبايلات فقط');
  }
  const price = toCents(product.price);
  if (d.min_amount != null && price < toCents(d.min_amount)) throw new PricingError(`الكود يتطلب سعراً لا يقل عن ${d.min_amount}`);
  if (userId) {
    const used = await db.query('SELECT count(*)::int AS n FROM discount_redemptions WHERE code_id = $1 AND user_id = $2', [d.id, userId]);
    if (used.rows[0].n >= d.per_user) throw new PricingError('استخدمت هذا الكود من قبل');
  }
  let amount = d.kind === 'percent' ? Math.round(price * Number(d.value) / 100) : toCents(d.value);
  if (d.max_discount != null) amount = Math.min(amount, toCents(d.max_discount));
  amount = Math.min(amount, price - 100); // السعر النهائي لا ينزل تحت 1
  return { amount: fromCents(amount), row: d };
}

/** حساب خطة الأقساط بالكامل من إعدادات الإدارة */
function computePlan(settings, { price, discount = 0, plan, downPercent, months }) {
  const priceC = toCents(price);
  const discC = toCents(discount);
  const net = priceC - discC;
  if (plan === 'cash') {
    return { plan, price: fromCents(priceC), discount: fromCents(discC), total: fromCents(net), down: fromCents(net), months: 0, monthly: '0.00', schedule: [] };
  }
  const downs = (settings.down_options || []).map(Number);
  const monthsOpts = (settings.month_options || []).map(Number);
  downPercent = Number(downPercent); months = Number(months);
  if (!downs.includes(downPercent)) throw new PricingError('نسبة الدفعة الأولى غير متاحة');
  if (!monthsOpts.includes(months)) throw new PricingError('مدة التقسيط غير متاحة');
  if (downPercent < Number(settings.min_down_percent || 0)) throw new PricingError('الدفعة الأولى أقل من الحد الأدنى');

  const downC = Math.round(net * downPercent / 100);
  const financed = net - downC;
  const rate = months <= Number(settings.zero_interest_months || 0) ? 0 : Number(settings.yearly_rate || 0) / 100;
  const financedTotal = Math.round(financed * (1 + rate * months / 12));
  const monthlyC = Math.floor(financedTotal / months);
  const schedule = [];
  for (let i = 1; i <= months; i++) {
    const amt = i === months ? financedTotal - monthlyC * (months - 1) : monthlyC;
    schedule.push(fromCents(amt));
  }
  return {
    plan, price: fromCents(priceC), discount: fromCents(discC), down: fromCents(downC), downPercent, months,
    rate: rate * 100, monthly: fromCents(monthlyC), financed: fromCents(financedTotal),
    total: fromCents(downC + financedTotal), schedule
  };
}

module.exports = { evaluateDiscount, computePlan, PricingError };
