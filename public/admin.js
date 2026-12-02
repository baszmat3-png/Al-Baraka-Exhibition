'use strict';
(() => {
  const $ = (s, el = document) => el.querySelector(s);

  // أي صورة تالفة: نجرب الأصل من ويكيميديا ثم الصورة الموحدة (يعمل لكل الصور بدون onerror لأن CSP يمنعه)
  document.addEventListener('error', (e) => {
    const im = e.target;
    if (!im || im.tagName !== 'IMG' || im.dataset.fb === '2') return;
    const src = im.getAttribute('src') || '';
    const m = src.match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/\w+)\/thumb\/(\w\/\w\w\/[^/]+)\/[^/]+$/);
    if (m && !im.dataset.fb) { im.dataset.fb = '1'; im.src = m[1] + '/' + m[2]; return; }
    im.dataset.fb = '2';
    im.src = /phone|موبايل|آيفون|سامسونج|شاومي/i.test(im.alt || '') ? '/placeholder-phone.svg' : '/placeholder-car.svg';
  }, true);
  const page = $('#page');
  let token = localStorage.getItem('admin_token');
  let settings = {};

  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => (typeof u === 'string' && (/^\/img\/\d+$/.test(u) || /^https:\/\//i.test(u)) ? u : '');
  const money = (v) => { const n = Number(v || 0); const t = n.toLocaleString('en-US', { maximumFractionDigits: 2 }); return settings.currency === 'IQD' ? `${t} د.ع` : `${settings.currency_symbol || '$'}${t}`; };
  const date = (d) => (d ? new Date(d).toLocaleString('ar-IQ') : '—');
  const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3000); };
  const statusTag = { pending: ['بانتظار الموافقة', 't-amber'], active: ['أقساط فعّالة', 't-green'], paid: ['مدفوع', 't-blue'], delivered: ['تم التسليم', 't-green'], completed: ['مكتمل', 't-green'], rejected: ['مرفوض', 't-red'], cancelled: ['ملغي', 't-gray'] };
  const txType = { topup: 'شحن', deduct: 'خصم إداري', purchase: 'شراء', down_payment: 'دفعة أولى', installment: 'قسط', refund: 'استرجاع' };
  const tag = (s) => { const [l, c] = statusTag[s] || [s, 't-gray']; return `<span class="tag ${c}">${l}</span>`; };

  async function api(path, opts = {}) {
    const headers = { Authorization: 'Bearer ' + token };
    let body = opts.body;
    if (body && !(body instanceof Blob)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
    if (body instanceof Blob) headers['Content-Type'] = body.type;
    const res = await fetch('/api' + path, { method: opts.method || 'GET', headers, body });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403 && /مصرح/.test(data.error || '')) { showLogin(); throw new Error(data.error || 'انتهت الجلسة'); }
    if (!res.ok) throw new Error(data.error || 'خطأ');
    return data;
  }

  /* تصغير الصورة قبل الرفع: نسخة كاملة (≤1600px) + مصغّرة للقوائم (≤400px)، بصيغة WebP (وJPEG إن لم يدعمها المتصفح) */
  async function encodeImage(bmp, maxSide, q) {
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    let blob = await new Promise((r) => c.toBlob(r, 'image/webp', q));
    if (!blob || blob.type !== 'image/webp') blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q + 0.05));
    return blob;
  }
  async function uploadImage(file) {
    const bmp = await createImageBitmap(file);
    const full = await encodeImage(bmp, 1600, 0.8);
    const url = (await api('/admin/images', { method: 'POST', body: full })).url;
    try { await api(url.replace('/img/', '/admin/images/') + '/thumb', { method: 'POST', body: await encodeImage(bmp, 400, 0.72) }); } catch (_) { /* المصغّر اختياري */ }
    return url;
  }
  function pickFiles(multiple) {
    return new Promise((resolve) => {
      const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.multiple = !!multiple;
      i.onchange = () => resolve([...i.files]); i.click();
    });
  }

  function modal(html, bind) {
    const m = $('#modal'); m.innerHTML = `<div class="dlg">${html}</div>`; m.style.display = 'flex';
    const close = () => { m.style.display = 'none'; m.innerHTML = ''; };
    m.onclick = (e) => { if (e.target === m || e.target.hasAttribute('data-close')) close(); };
    bind && bind(m, close);
  }
  const formData = (form) => {
    const o = {};
    form.querySelectorAll('[name]').forEach((el) => { o[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
    return o;
  };

  /* ---------- تسجيل الدخول ---------- */
  function showLogin() { $('#shell').style.display = 'none'; $('#modal').style.display = 'none'; $('#login').style.display = 'flex'; localStorage.removeItem('admin_token'); }
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(formData(e.target)) });
      const d = await r.json(); if (!r.ok) throw new Error(d.error);
      if (d.user.role !== 'admin') throw new Error('هذا الحساب ليس أدمن');
      token = d.token; localStorage.setItem('admin_token', token); start();
    } catch (err) { toast(err.message); }
  };
  $('#logout').onclick = () => { token = null; showLogin(); };
  $('#menuBtn').onclick = () => $('#side').classList.toggle('open');

  /* ---------- التنقل ---------- */
  const pages = { dashboard, orders, overdue, products, banners, codes, users, whatsapp: whatsappPage, settings: settingsPage, security };
  const titles = { dashboard: 'الرئيسية', orders: 'الطلبات', overdue: 'الأقساط المتأخرة', products: 'المنتجات', banners: 'سلايدر الإعلانات', codes: 'أكواد الخصم', users: 'المستخدمون والمحفظة', whatsapp: 'ربط واتساب (WP Sender)', settings: 'الإعدادات والتصميم', security: 'الأمان والسجل' };
  async function go(name) {
    if (!pages[name]) name = 'dashboard';
    location.hash = name;
    document.querySelectorAll('#menu a').forEach((a) => a.classList.toggle('on', a.dataset.page === name));
    $('#pageTitle').textContent = titles[name]; $('#side').classList.remove('open');
    page.innerHTML = '<div class="empty">جارٍ التحميل…</div>';
    try { await pages[name](); } catch (e) { page.innerHTML = `<div class="empty err">${esc(e.message)}</div>`; }
  }
  document.querySelectorAll('#menu a').forEach((a) => a.onclick = () => go(a.dataset.page));

  async function start() {
    try {
      const me = await api('/me'); if (me.role !== 'admin') return showLogin();
      settings = await api('/admin/settings');
      $('#login').style.display = 'none'; $('#shell').style.display = 'flex';
      $('#adminName').textContent = me.name; $('#brandName').textContent = settings.app_name;
      document.documentElement.style.setProperty('--ink', settings.primary_color); document.documentElement.style.setProperty('--accent', settings.accent_color);
      go((location.hash || '#dashboard').slice(1));
    } catch (_) { showLogin(); }
  }

  /* ---------- الرئيسية ---------- */
  async function dashboard() {
    const s = await api('/admin/stats');
    $('#pendingBadge').textContent = s.orders.pending || '';
    page.innerHTML = `
      <div class="stats">
        <div class="card stat dark"><span class="muted">إجمالي المبيعات</span><b>${money(s.orders.sales)}</b></div>
        <div class="card stat"><span class="muted">طلبات بانتظار الموافقة</span><b>${s.orders.pending}</b></div>
        <div class="card stat"><span class="muted">عقود أقساط فعّالة</span><b>${s.orders.active}</b></div>
        <div class="card stat"><span class="muted">أقساط متأخرة</span><b class="${s.overdue ? 'err' : ''}">${s.overdue}</b><span class="muted">${money(s.overdue_amount)}</span></div>
        <div class="card stat"><span class="muted">المستخدمون</span><b>${s.users}</b></div>
        <div class="card stat"><span class="muted">مجموع أرصدة المحافظ</span><b>${money(s.balances)}</b></div>
        <div class="card stat"><span class="muted">سيارات / موبايلات معروضة</span><b>${s.cars} / ${s.phones}</b></div>
        <div class="card stat"><span class="muted">نقرات الإعلانات</span><b>${s.banner_clicks}</b></div>
      </div>
      <div class="card"><div class="toolbar" style="justify-content:space-between;margin-bottom:10px"><b>أحدث الطلبات</b><button class="btn sm" data-go="orders">عرض الكل</button></div>
      <div class="tablewrap" style="border:0"><table><thead><tr><th>#</th><th>العميل</th><th>المنتج</th><th>النوع</th><th>الإجمالي</th><th>الحالة</th><th>التاريخ</th></tr></thead><tbody>
      ${s.recent.map((o) => `<tr><td>${o.id}</td><td>${esc(o.user_name)}</td><td>${esc(o.product_name)}</td><td>${o.plan === 'cash' ? 'نقداً' : 'أقساط'}</td><td>${money(o.total)}</td><td>${tag(o.status)}</td><td>${date(o.created_at)}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">لا توجد طلبات</td></tr>'}
      </tbody></table></div></div>`;
    page.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => go(b.dataset.go));
  }

  /* ---------- الطلبات ---------- */
  async function orders(filter = '') {
    const list = await api('/admin/orders' + (filter ? '?status=' + filter : ''));
    page.innerHTML = `<div class="toolbar"><select id="fs"><option value="">كل الحالات</option>${Object.entries(statusTag).map(([k, [l]]) => `<option value="${k}" ${k === filter ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="tablewrap"><table><thead><tr><th>#</th><th>العميل</th><th>المنتج</th><th>الخطة</th><th>الخصم</th><th>المدفوع مقدماً</th><th>الإجمالي</th><th>الأقساط</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${list.map((o) => `<tr><td>${o.id}</td><td>${esc(o.user_name)}<br><small class="muted" dir="ltr">${esc(o.user_phone)}</small></td><td>${esc(o.product_name)}</td>
        <td>${o.plan === 'cash' ? 'نقداً' : `${o.months} شهر × ${money(o.monthly)}`}</td><td>${o.discount_code ? `${esc(o.discount_code)}<br><small class="ok">−${money(o.discount_amount)}</small>` : '—'}</td>
        <td>${money(o.down_payment)}</td><td>${money(o.total)}</td><td>${o.plan === 'installment' ? `${o.paid_count}/${o.months}${o.overdue ? ` <span class="tag t-red">${o.overdue} متأخر</span>` : ''}` : '—'}</td><td>${tag(o.status)}</td>
        <td><div class="actions"><button class="btn sm" data-view="${o.id}">عرض</button>
        ${o.status === 'pending' ? `<button class="btn sm primary" data-approve="${o.id}">موافقة</button>` : ''}
        ${['pending', 'paid'].includes(o.status) ? `<button class="btn sm danger" data-reject="${o.id}">رفض</button>` : ''}
        ${o.status === 'paid' ? `<button class="btn sm" data-deliver="${o.id}">تم التسليم</button>` : ''}</div></td></tr>`).join('') || '<tr><td colspan="10" class="empty">لا توجد طلبات</td></tr>'}
      </tbody></table></div>`;
    $('#fs').onchange = (e) => orders(e.target.value);
    page.querySelectorAll('[data-approve]').forEach((b) => b.onclick = () => noteDialog('الموافقة على الطلب وإنشاء جدول الأقساط', 'موافقة', async (note) => { await api(`/admin/orders/${b.dataset.approve}/approve`, { method: 'POST', body: { note } }); toast('تمت الموافقة'); orders(filter); }));
    page.querySelectorAll('[data-reject]').forEach((b) => b.onclick = () => noteDialog('رفض الطلب — سيُعاد المبلغ المدفوع لمحفظة العميل تلقائياً', 'رفض وإرجاع المبلغ', async (note) => { await api(`/admin/orders/${b.dataset.reject}/reject`, { method: 'POST', body: { note } }); toast('تم الرفض وإرجاع المبلغ'); orders(filter); }));
    page.querySelectorAll('[data-deliver]').forEach((b) => b.onclick = async () => { await api(`/admin/orders/${b.dataset.deliver}/deliver`, { method: 'POST', body: {} }); toast('تم التحديث'); orders(filter); });
    page.querySelectorAll('[data-view]').forEach((b) => b.onclick = async () => {
      const d = await api('/admin/orders/' + b.dataset.view);
      modal(`<h3>طلب #${d.order.id} — ${esc(d.order.product_name)}</h3><div>${tag(d.order.status)} · ${esc(d.order.user_name)} (${esc(d.order.user_phone)})</div>
        ${d.order.admin_note ? `<div class="muted">ملاحظة: ${esc(d.order.admin_note)}</div>` : ''}
        <div class="tablewrap"><table style="min-width:0"><thead><tr><th>القسط</th><th>الاستحقاق</th><th>المبلغ</th><th>الحالة</th></tr></thead><tbody>
        ${d.installments.map((i) => `<tr><td>${i.n}</td><td>${new Date(i.due_date).toLocaleDateString('ar-IQ')}</td><td>${money(i.amount)}</td><td>${i.paid_at ? `<span class="tag t-green">مدفوع ${new Date(i.paid_at).toLocaleDateString('ar-IQ')}</span>` : new Date(i.due_date) < new Date() ? '<span class="tag t-red">متأخر</span>' : '<span class="tag t-gray">قادم</span>'}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">لا يوجد جدول أقساط</td></tr>'}
        </tbody></table></div><div class="foot"><button class="btn" data-close>إغلاق</button></div>`);
    });
  }
  function noteDialog(title, okText, fn) {
    modal(`<h3>${esc(title)}</h3><label>ملاحظة للعميل (اختياري)<textarea id="nt"></textarea></label><div class="foot"><button class="btn primary" id="ok">${esc(okText)}</button><button class="btn" data-close>إلغاء</button></div>`,
      (m, close) => { $('#ok', m).onclick = async (e) => { e.target.disabled = true; try { await fn($('#nt', m).value); close(); } catch (err) { toast(err.message); e.target.disabled = false; } }; });
  }

  async function overdue() {
    const list = await api('/admin/installments/overdue');
    page.innerHTML = `<div class="tablewrap"><table><thead><tr><th>العميل</th><th>الهاتف</th><th>المنتج</th><th>القسط</th><th>المبلغ</th><th>الاستحقاق</th><th>التأخير</th><th></th></tr></thead><tbody>
      ${list.map((i) => `<tr><td>${esc(i.user_name)}</td><td dir="ltr">${esc(i.user_phone)}</td><td>${esc(i.product_name)}</td><td>${i.n}</td><td>${money(i.amount)}</td><td>${new Date(i.due_date).toLocaleDateString('ar-IQ')}</td><td><span class="tag t-red">${i.days_late} يوم</span></td>
      <td><a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/${esc(String(i.user_phone || '').replace(/^0/, '964').replace(/\D/g, ''))}?text=${encodeURIComponent(`تذكير: القسط رقم ${i.n} لـ ${i.product_name} بقيمة ${money(i.amount)} متأخر ${i.days_late} يوم.`)}">تذكير واتساب</a></td></tr>`).join('') || '<tr><td colspan="8" class="empty">لا توجد أقساط متأخرة 👍</td></tr>'}
      </tbody></table></div>`;
  }

  /* ---------- المنتجات ---------- */
  async function products() {
    const list = await api('/admin/products');
    page.innerHTML = `<div class="toolbar"><button class="btn primary" id="add">+ إضافة منتج</button><button class="btn" id="autoImg">🖼️ صور تلقائية للمنتجات بلا صور</button><button class="btn" id="bulkPrice">٪ تعديل كل الأسعار</button><input id="pq" placeholder="بحث بالاسم"><select id="pt"><option value="">الكل</option><option value="car">سيارات</option><option value="phone">موبايلات</option><option value="pending">عروض المستخدمين بانتظار الموافقة (${list.filter((p) => p.approval === 'pending').length})</option><option value="users">كل عروض المستخدمين</option></select></div>
      <div class="tablewrap"><table><thead><tr><th></th><th>الاسم</th><th>النوع</th><th>السنة / الفئة</th><th>المدينة</th><th>السعر</th><th>مميز</th><th>أقساط</th><th>الحالة</th><th></th></tr></thead><tbody id="pb"></tbody></table></div>`;
    const paint = () => {
      const q = $('#pq').value.trim(); const t = $('#pt').value;
      $('#pb').innerHTML = list.filter((p) => (!q || p.name.includes(q)) && (!t || p.type === t || (t === 'pending' && p.approval === 'pending') || (t === 'users' && p.owner_id))).map((p) => `<tr>
        <td><img class="thumb" src="${esc(safeUrl(p.images[0]) || `/placeholder-${p.type === 'phone' ? 'phone' : 'car'}.svg`)}" alt="${p.type === 'phone' ? 'phone' : 'car'}"${safeUrl(p.images[0]) ? '' : ' title="لا توجد صورة — تُعرض الصورة الموحدة"'}></td>
        <td><b>${esc(p.name)}</b>${p.badge ? ` <span class="tag t-amber">${esc(p.badge)}</span>` : ''}${p.owner_id ? `<br><span class="tag t-blue">عرض مستخدم</span> <small>${esc(p.owner_name || '')} <span dir="ltr">${esc(p.owner_phone || '')}</span></small>${p.lat != null ? ` <a href="https://www.google.com/maps?q=${p.lat},${p.lng}" target="_blank" rel="noopener"><small>📍 الموقع</small></a>` : ''}${p.reports ? `<br><span class="tag t-red" title="${esc(p.report_reasons || '')}">🚩 ${p.reports} بلاغ</span> <small>${esc((p.report_reasons || '').slice(0, 120))}</small>` : ''}` : ''}</td><td>${p.type === 'car' ? 'سيارة' : 'موبايل'}</td>
        <td>${esc([p.year, p.trim].filter(Boolean).join(' · '))}</td><td>${esc(p.city || '')}</td><td>${money(p.price)}</td><td>${p.featured ? '⭐' : ''}</td><td>${p.installment_allowed ? '✓' : '—'}</td>
        <td>${p.approval === 'pending' ? '<span class="tag t-amber">بانتظار الموافقة</span>' : p.approval === 'rejected' ? '<span class="tag t-red">مرفوض</span>' : p.status === 'active' ? '<span class="tag t-green">معروض</span>' : p.status === 'sold' ? '<span class="tag t-blue">مباع</span>' : '<span class="tag t-gray">مخفي</span>'}</td>
        <td><div class="actions">${p.approval === 'pending' ? `<button class="btn sm primary" data-ok="${p.id}">موافقة</button><button class="btn sm danger" data-no="${p.id}">رفض</button>` : ''}<button class="btn sm" data-edit="${p.id}">تعديل</button><button class="btn sm danger" data-del="${p.id}">حذف</button></div></td></tr>`).join('') || '<tr><td colspan="10" class="empty">لا توجد منتجات</td></tr>';
      page.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => productForm(list.find((x) => String(x.id) === b.dataset.edit)));
      page.querySelectorAll('[data-ok]').forEach((b) => b.onclick = async () => { try { await api('/admin/products/' + b.dataset.ok + '/approve', { method: 'POST', body: {} }); toast('تمت الموافقة — ظهر في المتجر'); products(); } catch (e) { toast(e.message); } });
      page.querySelectorAll('[data-no]').forEach((b) => b.onclick = async () => { const reason = prompt('سبب الرفض (يُرسل للمستخدم):', ''); if (reason === null) return; try { await api('/admin/products/' + b.dataset.no + '/reject', { method: 'POST', body: { reason } }); toast('تم الرفض'); products(); } catch (e) { toast(e.message); } });
      page.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { if (!confirm('حذف المنتج؟ (إذا عليه طلبات سيتم إخفاؤه فقط)')) return; await api('/admin/products/' + b.dataset.del, { method: 'DELETE' }); toast('تم'); products(); });
    };
    $('#pq').oninput = paint; $('#pt').onchange = paint; $('#add').onclick = () => productForm(null); paint();
    $('#bulkPrice').onclick = async () => {
      const v = prompt('نسبة التعديل على أسعار منتجات المعرض (مثال: 3 للزيادة 3%، أو -5 للتخفيض 5%).\nلا تشمل عروض المستخدمين، وتُطبّق على النوع المختار في القائمة إن وُجد.', '3');
      if (v === null) return;
      const pct = Number(String(v).replace('%', '').trim()); const t = $('#pt').value;
      if (!pct) return toast('نسبة غير صالحة');
      if (!confirm(`تأكيد: ${pct > 0 ? 'زيادة' : 'تخفيض'} ${Math.abs(pct)}% على أسعار ${t === 'car' ? 'السيارات' : t === 'phone' ? 'الموبايلات' : 'كل منتجات المعرض'}؟`)) return;
      try { const r = await api('/admin/products/bulk-price', { method: 'POST', body: { percent: pct, type: t === 'car' || t === 'phone' ? t : '' } }); toast(`تم تعديل ${r.count} منتج`); products(); }
      catch (e) { toast(e.message); }
    };
    $('#autoImg').onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = 'جارٍ جلب الصور… (قد يستغرق دقيقة)';
      try { const r = await api('/admin/products/auto-images', { method: 'POST', body: {} }); toast(`أُضيفت صور لـ ${r.updated} من ${r.total}`); products(); }
      catch (err) { toast(err.message); e.target.disabled = false; }
    };
  }

  function productForm(p) {
    const d = p || { type: 'car', images: [], specs: [], installment_allowed: true, status: 'active', featured: false, sort: 0 };
    let images = [...(d.images || [])];
    let specs = [...(d.specs || [])];
    modal(`<h3>${p ? 'تعديل منتج' : 'إضافة منتج'}</h3>
      <form class="form" id="pf">
        <label>النوع<select name="type"><option value="car" ${d.type === 'car' ? 'selected' : ''}>سيارة</option><option value="phone" ${d.type === 'phone' ? 'selected' : ''}>موبايل</option></select></label>
        <label>الاسم<input name="name" required value="${esc(d.name || '')}" placeholder="تويوتا لاند كروزر"></label>
        <label>الماركة<input name="brand" value="${esc(d.brand || '')}"></label>
        <label>سنة الصنع<input name="year" type="number" value="${esc(d.year || '')}"></label>
        <label>العداد / السعة<input name="mileage" value="${esc(d.mileage || '')}" placeholder="60,000 كم"></label>
        <label>الفئة / الإصدار<input name="trim" value="${esc(d.trim || '')}" placeholder="GX.R"></label>
        <label>المدينة<input name="city" value="${esc(d.city || '')}"></label>
        <label>شارة على الصورة<input name="badge" value="${esc(d.badge || '')}" placeholder="ضمان الوكالة"></label>
        <label>السعر (${esc(settings.currency)})<input name="price" type="number" step="0.01" required value="${esc(d.price || '')}"></label>
        <label>السعر قبل الخصم (اختياري)<input name="old_price" type="number" step="0.01" value="${esc(d.old_price || '')}"></label>
        <label>الحالة<select name="status"><option value="active">معروض</option><option value="hidden">مخفي</option><option value="sold">مباع</option></select></label>
        <label>ترتيب العرض<input name="sort" type="number" value="${esc(d.sort || 0)}"></label>
        <label class="check"><input type="checkbox" name="featured" ${d.featured ? 'checked' : ''}> منتج مميز (يظهر في الأعلى)</label>
        <label class="check"><input type="checkbox" name="installment_allowed" ${d.installment_allowed ? 'checked' : ''}> متاح بالأقساط</label>
        <label class="full">الوصف<textarea name="description">${esc(d.description || '')}</textarea></label>
        <div class="full"><b>الصور</b> <small class="muted">(الأولى هي الرئيسية)</small><div class="images" id="imgs" style="margin-top:8px"></div>
          <div class="toolbar" style="margin-top:8px"><input id="imgUrl" placeholder="أو الصق رابط صورة https://"><button type="button" class="btn sm" id="addUrl">إضافة الرابط</button></div></div>
        <div class="full"><b>المواصفات</b><div id="specs" style="margin-top:8px"></div><button type="button" class="btn sm" id="addSpec">+ مواصفة</button></div>
      </form>
      <div class="foot"><button class="btn primary" id="save">حفظ</button><button class="btn" data-close>إلغاء</button></div>`, (m, close) => {
      $('[name=status]', m).value = d.status;
      const paintImgs = () => {
        $('#imgs', m).innerHTML = images.map((u, i) => `<div class="im"><img src="${esc(safeUrl(u))}" alt=""><button type="button" data-rm="${i}" aria-label="حذف">✕</button>${i ? `<button type="button" class="mv" data-first="${i}" aria-label="اجعلها الرئيسية">★</button>` : ''}</div>`).join('') + '<div class="upload" id="up">+ رفع صور</div>';
        m.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { images.splice(Number(b.dataset.rm), 1); paintImgs(); });
        m.querySelectorAll('[data-first]').forEach((b) => b.onclick = () => { const [x] = images.splice(Number(b.dataset.first), 1); images.unshift(x); paintImgs(); });
        $('#up', m).onclick = async () => {
          const files = await pickFiles(true);
          for (const f of files) { $('#up', m).textContent = 'جارٍ الرفع…'; try { images.push(await uploadImage(f)); } catch (e) { toast(e.message); } }
          paintImgs();
        };
      };
      const paintSpecs = () => {
        $('#specs', m).innerHTML = specs.map((s, i) => `<div class="spec-row"><input data-sk="${i}" value="${esc(s.k)}" placeholder="الخاصية (مثل: المحرك)"><input data-sv="${i}" value="${esc(s.v)}" placeholder="القيمة"><button type="button" class="btn sm danger" data-sr="${i}">✕</button></div>`).join('');
        m.querySelectorAll('[data-sk]').forEach((el) => el.oninput = () => { specs[el.dataset.sk].k = el.value; });
        m.querySelectorAll('[data-sv]').forEach((el) => el.oninput = () => { specs[el.dataset.sv].v = el.value; });
        m.querySelectorAll('[data-sr]').forEach((el) => el.onclick = () => { specs.splice(Number(el.dataset.sr), 1); paintSpecs(); });
      };
      $('#addSpec', m).onclick = () => { specs.push({ k: '', v: '' }); paintSpecs(); };
      $('#addUrl', m).onclick = () => { const u = $('#imgUrl', m).value.trim(); if (!safeUrl(u)) return toast('الرابط يجب أن يبدأ بـ https://'); images.push(u); $('#imgUrl', m).value = ''; paintImgs(); };
      paintImgs(); paintSpecs();
      $('#save', m).onclick = async (e) => {
        const body = { ...formData($('#pf', m)), images, specs };
        e.target.disabled = true;
        try { await api('/admin/products' + (p ? '/' + p.id : ''), { method: p ? 'PUT' : 'POST', body }); close(); toast('تم الحفظ'); products(); }
        catch (err) { toast(err.message); e.target.disabled = false; }
      };
    });
  }

  /* ---------- سلايدر الإعلانات ---------- */
  async function banners() {
    const list = await api('/admin/banners');
    page.innerHTML = `<div class="card muted">الإعلانات تظهر كسلايدر متحرك أعلى الصفحة الرئيسية في التطبيق. عند الضغط على الصورة يُفتح الرابط: رابط خارجي (https://…) أو صفحة داخلية مثل <b dir="ltr">#/p/5</b> لفتح منتج رقم 5. المقاس المثالي للصورة 1600×700.</div>
      <div class="toolbar"><button class="btn primary" id="add">+ إضافة إعلان</button></div>
      <div class="tablewrap"><table><thead><tr><th>الصورة</th><th>العنوان</th><th>الرابط</th><th>الترتيب</th><th>الفترة</th><th>النقرات</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${list.map((b) => `<tr><td>${safeUrl(b.image) ? `<img class="banner-thumb" src="${esc(safeUrl(b.image))}" alt="">` : ''}</td><td>${esc(b.title || '—')}</td><td dir="ltr" style="max-width:220px;overflow:hidden;text-overflow:ellipsis">${esc(b.link || '—')}</td>
        <td>${b.sort}</td><td><small>${b.starts_at ? new Date(b.starts_at).toLocaleDateString('ar-IQ') : 'الآن'} ← ${b.ends_at ? new Date(b.ends_at).toLocaleDateString('ar-IQ') : 'دائم'}</small></td><td>${b.clicks}</td>
        <td>${b.active ? '<span class="tag t-green">فعّال</span>' : '<span class="tag t-gray">متوقف</span>'}</td>
        <td><div class="actions"><button class="btn sm" data-edit="${b.id}">تعديل</button><button class="btn sm danger" data-del="${b.id}">حذف</button></div></td></tr>`).join('') || '<tr><td colspan="8" class="empty">لا توجد إعلانات بعد</td></tr>'}
      </tbody></table></div>`;
    $('#add').onclick = () => bannerForm(null);
    page.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => bannerForm(list.find((x) => String(x.id) === b.dataset.edit)));
    page.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { if (!confirm('حذف الإعلان؟')) return; await api('/admin/banners/' + b.dataset.del, { method: 'DELETE' }); toast('تم الحذف'); banners(); });
  }
  function bannerForm(b) {
    const d = b || { active: true, sort: 0 };
    let image = d.image || '';
    const dt = (v) => (v ? new Date(v).toISOString().slice(0, 16) : '');
    modal(`<h3>${b ? 'تعديل إعلان' : 'إعلان جديد'}</h3>
      <div id="bimg"></div>
      <form class="form" id="bf">
        <label class="full">عنوان يظهر على الصورة (اختياري)<input name="title" value="${esc(d.title || '')}"></label>
        <label class="full">الرابط عند الضغط<input name="link" dir="ltr" value="${esc(d.link || '')}" placeholder="https://wa.me/964... أو #/p/5"></label>
        <label>يبدأ من (اختياري)<input type="datetime-local" name="starts_at" value="${dt(d.starts_at)}"></label>
        <label>ينتهي في (اختياري)<input type="datetime-local" name="ends_at" value="${dt(d.ends_at)}"></label>
        <label>الترتيب<input type="number" name="sort" value="${esc(d.sort)}"></label>
        <label class="check"><input type="checkbox" name="active" ${d.active ? 'checked' : ''}> فعّال</label>
      </form>
      <div class="foot"><button class="btn primary" id="save">حفظ</button><button class="btn" data-close>إلغاء</button></div>`, (m, close) => {
      const paint = () => {
        $('#bimg', m).innerHTML = `${safeUrl(image) ? `<img src="${esc(safeUrl(image))}" alt="" style="width:100%;aspect-ratio:16/7;object-fit:cover;border-radius:16px;display:block">` : '<div class="upload" style="width:100%;height:160px">لا توجد صورة</div>'}
          <div class="toolbar" style="margin-top:8px"><button class="btn sm" id="up" type="button">رفع صورة</button><input id="iu" placeholder="أو رابط صورة https://" dir="ltr"><button class="btn sm" id="iuOk" type="button">استخدام الرابط</button></div>`;
        $('#up', m).onclick = async () => { const [f] = await pickFiles(false); if (!f) return; $('#up', m).textContent = 'جارٍ الرفع…'; try { image = await uploadImage(f); } catch (e) { toast(e.message); } paint(); };
        $('#iuOk', m).onclick = () => { const u = $('#iu', m).value.trim(); if (!safeUrl(u)) return toast('الرابط يجب أن يبدأ بـ https://'); image = u; paint(); };
      };
      paint();
      $('#save', m).onclick = async (e) => {
        const f = formData($('#bf', m));
        const body = { ...f, image, starts_at: f.starts_at ? new Date(f.starts_at).toISOString() : null, ends_at: f.ends_at ? new Date(f.ends_at).toISOString() : null };
        e.target.disabled = true;
        try { await api('/admin/banners' + (b ? '/' + b.id : ''), { method: b ? 'PUT' : 'POST', body }); close(); toast('تم الحفظ'); banners(); }
        catch (err) { toast(err.message); e.target.disabled = false; }
      };
    });
  }

  /* ---------- أكواد الخصم ---------- */
  async function codes() {
    const list = await api('/admin/codes');
    page.innerHTML = `<div class="toolbar"><button class="btn primary" id="add">+ كود خصم جديد</button></div>
      <div class="tablewrap"><table><thead><tr><th>الكود</th><th>الخصم</th><th>ينطبق على</th><th>الحد الأدنى</th><th>الاستخدام</th><th>لكل مستخدم</th><th>الانتهاء</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${list.map((c) => `<tr><td><b dir="ltr">${esc(c.code)}</b></td><td>${c.kind === 'percent' ? `${Number(c.value)}%${c.max_discount ? ` (حتى ${money(c.max_discount)})` : ''}` : money(c.value)}</td>
        <td>${{ all: 'الكل', car: 'السيارات', phone: 'الموبايلات' }[c.applies_to]}</td><td>${c.min_amount ? money(c.min_amount) : '—'}</td><td>${c.used_count}${c.max_uses ? ' / ' + c.max_uses : ''}</td><td>${c.per_user}</td>
        <td>${c.expires_at ? new Date(c.expires_at).toLocaleDateString('ar-IQ') : 'بدون'}</td><td>${c.active && (!c.expires_at || new Date(c.expires_at) > new Date()) ? '<span class="tag t-green">فعّال</span>' : '<span class="tag t-gray">متوقف</span>'}</td>
        <td><div class="actions"><button class="btn sm" data-edit="${c.id}">تعديل</button><button class="btn sm danger" data-del="${c.id}">حذف</button></div></td></tr>`).join('') || '<tr><td colspan="9" class="empty">لا توجد أكواد</td></tr>'}
      </tbody></table></div>`;
    $('#add').onclick = () => codeForm(null);
    page.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => codeForm(list.find((x) => String(x.id) === b.dataset.edit)));
    page.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { if (!confirm('حذف الكود؟ (إذا استُخدم سيتم إيقافه فقط)')) return; await api('/admin/codes/' + b.dataset.del, { method: 'DELETE' }); toast('تم'); codes(); });
  }
  function codeForm(c) {
    const d = c || { kind: 'percent', applies_to: 'all', per_user: 1, active: true };
    const gen = () => 'Q' + Math.random().toString(36).slice(2, 8).toUpperCase();
    modal(`<h3>${c ? 'تعديل كود' : 'كود خصم جديد'}</h3>
      <form class="form" id="cf">
        <label>الكود<div class="toolbar" style="flex-wrap:nowrap"><input name="code" dir="ltr" required value="${esc(d.code || '')}" style="text-transform:uppercase;min-width:0"><button type="button" class="btn sm" id="gen">توليد</button></div></label>
        <label>نوع الخصم<select name="kind"><option value="percent">نسبة %</option><option value="fixed">مبلغ ثابت</option></select></label>
        <label>القيمة<input name="value" type="number" step="0.01" required value="${esc(d.value || '')}"></label>
        <label>أقصى خصم (للنسبة، اختياري)<input name="max_discount" type="number" step="0.01" value="${esc(d.max_discount || '')}"></label>
        <label>أقل سعر للمنتج (اختياري)<input name="min_amount" type="number" step="0.01" value="${esc(d.min_amount || '')}"></label>
        <label>ينطبق على<select name="applies_to"><option value="all">كل المنتجات</option><option value="car">السيارات فقط</option><option value="phone">الموبايلات فقط</option></select></label>
        <label>عدد الاستخدامات الكلي (فارغ = غير محدود)<input name="max_uses" type="number" value="${esc(d.max_uses || '')}"></label>
        <label>مرات الاستخدام لكل مستخدم<input name="per_user" type="number" min="1" value="${esc(d.per_user)}"></label>
        <label>تاريخ الانتهاء (اختياري)<input name="expires_at" type="datetime-local" value="${d.expires_at ? new Date(d.expires_at).toISOString().slice(0, 16) : ''}"></label>
        <label class="check"><input type="checkbox" name="active" ${d.active ? 'checked' : ''}> فعّال</label>
      </form><div class="foot"><button class="btn primary" id="save">حفظ</button><button class="btn" data-close>إلغاء</button></div>`, (m, close) => {
      $('[name=kind]', m).value = d.kind; $('[name=applies_to]', m).value = d.applies_to;
      $('#gen', m).onclick = () => { $('[name=code]', m).value = gen(); };
      $('#save', m).onclick = async (e) => {
        const f = formData($('#cf', m)); f.expires_at = f.expires_at ? new Date(f.expires_at).toISOString() : null;
        e.target.disabled = true;
        try { await api('/admin/codes' + (c ? '/' + c.id : ''), { method: c ? 'PUT' : 'POST', body: f }); close(); toast('تم الحفظ'); codes(); }
        catch (err) { toast(err.message); e.target.disabled = false; }
      };
    });
  }

  /* ---------- المستخدمون والمحفظة ---------- */
  async function users(q = '') {
    const list = await api('/admin/users' + (q ? '?q=' + encodeURIComponent(q) : ''));
    page.innerHTML = `<div class="toolbar"><input id="uq" placeholder="بحث بالاسم أو الهاتف" value="${esc(q)}"><button class="btn" id="us">بحث</button></div>
      <div class="tablewrap"><table><thead><tr><th>#</th><th>الاسم</th><th>الهاتف</th><th>المدينة</th><th>الرصيد</th><th>الطلبات</th><th>الصلاحية</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${list.map((u) => `<tr><td>${u.id}</td><td>${esc(u.name)}</td><td dir="ltr">${esc(u.phone || u.email || '')}</td><td>${esc(u.city || '')}</td><td><b>${money(u.balance)}</b></td><td>${u.orders}</td>
        <td>${u.role === 'admin' ? '<span class="tag t-blue">أدمن</span>' : 'مستخدم'}</td><td>${u.is_review ? '<span class="tag t-blue">مراجعة Play</span>' : u.blocked ? '<span class="tag t-red">موقوف</span>' : '<span class="tag t-green">نشط</span>'}</td>
        <td><div class="actions"><button class="btn sm accent" data-wallet="${u.id}">شحن / خصم</button><button class="btn sm" data-open="${u.id}">التفاصيل</button></div></td></tr>`).join('') || '<tr><td colspan="9" class="empty">لا يوجد مستخدمون</td></tr>'}
      </tbody></table></div>`;
    $('#us').onclick = () => users($('#uq').value.trim());
    $('#uq').onkeydown = (e) => { if (e.key === 'Enter') users(e.target.value.trim()); };
    page.querySelectorAll('[data-wallet]').forEach((b) => b.onclick = () => walletDialog(list.find((x) => String(x.id) === b.dataset.wallet), () => users(q)));
    page.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => userDetail(b.dataset.open, () => users(q)));
  }

  async function walletDialog(u, after) {
    const { key } = await api('/admin/new-idem');
    modal(`<h3>محفظة ${esc(u.name)}</h3><div class="muted">الرصيد الحالي: <b>${money(u.balance)}</b></div>
      <form class="form" id="wf">
        <label>العملية<select name="action"><option value="topup">شحن رصيد (+)</option><option value="deduct">خصم رصيد (−)</option></select></label>
        <label>المبلغ (${esc(settings.currency)})<input name="amount" type="number" step="0.01" min="0.01" max="${esc(settings.max_topup)}" required></label>
        <label class="full">ملاحظة إلزامية (رقم الوصل / طريقة الدفع)<input name="note" required minlength="3"></label>
        <label class="full">🔒 كلمة مرور الأدمن للتأكيد<input name="password" type="password" required autocomplete="current-password"></label>
      </form>
      <div class="muted" style="font-size:13px">كل عملية تُسجَّل باسمك في سجل غير قابل للتعديل، وتُوقَّع رقمياً.</div>
      <div class="foot"><button class="btn primary" id="ok">تنفيذ</button><button class="btn" data-close>إلغاء</button></div>`, (m, close) => {
      $('#ok', m).onclick = async (e) => {
        const f = formData($('#wf', m));
        if (!(Number(f.amount) > 0)) return toast('أدخل مبلغاً صحيحاً');
        if (!confirm(`${f.action === 'topup' ? 'شحن' : 'خصم'} ${money(f.amount)} ${f.action === 'topup' ? 'إلى' : 'من'} محفظة ${u.name}؟`)) return;
        e.target.disabled = true;
        try { const t = await api(`/admin/users/${u.id}/wallet`, { method: 'POST', body: { ...f, idemKey: key } }); close(); toast(`تم — الرصيد الجديد ${money(t.balance_after)}`); after && after(); }
        catch (err) { toast(err.message); e.target.disabled = false; }
      };
    });
  }

  async function userDetail(id, after) {
    const d = await api('/admin/users/' + id); const u = d.user;
    modal(`<h3>${esc(u.name)} <small class="muted" dir="ltr">${esc(u.phone || u.email || '')}</small></h3>
      <div class="stats"><div class="card stat dark"><span class="muted">الرصيد</span><b>${money(u.balance)}</b></div><div class="card stat"><span class="muted">الطلبات</span><b>${d.orders.length}</b></div><div class="card stat"><span class="muted">منذ</span><b style="font-size:15px">${new Date(u.created_at).toLocaleDateString('ar-IQ')}</b></div></div>
      <div class="actions"><button class="btn accent" id="w">شحن / خصم</button><button class="btn" id="blk">${u.blocked ? 'إلغاء الإيقاف' : 'إيقاف الحساب'}</button><button class="btn" id="rp">تعيين كلمة مرور</button><button class="btn" id="waMsg">💬 رسالة واتساب</button><button class="btn" id="role">${u.role === 'admin' ? 'إزالة صلاحية الأدمن' : 'جعله أدمن'}</button></div>
      <b>سجل المحفظة</b>
      <div class="tablewrap"><table style="min-width:0"><thead><tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>الرصيد بعدها</th><th>ملاحظة</th><th>بواسطة</th></tr></thead><tbody>
      ${d.transactions.map((t) => `<tr><td><small>${date(t.created_at)}</small></td><td>${txType[t.type] || t.type}</td><td class="${Number(t.amount) > 0 ? 'ok' : 'err'}">${Number(t.amount) > 0 ? '+' : ''}${money(t.amount)}</td><td>${money(t.balance_after)}</td><td>${esc(t.note || '')}</td><td>${esc(t.admin_name || 'النظام')}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">لا توجد حركات</td></tr>'}
      </tbody></table></div><div class="foot"><button class="btn" data-close>إغلاق</button></div>`, (m, close) => {
      $('#w', m).onclick = () => walletDialog(u, () => userDetail(id, after));
      $('#waMsg', m).onclick = async () => {
        const msg = prompt('نص الرسالة (يمكنك استخدام {name})'); if (!msg) return;
        try { await api('/admin/whatsapp/send', { method: 'POST', body: { userId: id, message: msg } }); toast('تم الإرسال عبر واتساب'); } catch (e) { toast(e.message); }
      };
      $('#blk', m).onclick = async () => { await api(`/admin/users/${id}/block`, { method: 'POST', body: {} }).catch((e) => toast(e.message)); close(); after(); };
      $('#rp', m).onclick = async () => { const pw = prompt('كلمة المرور الجديدة (6 أحرف على الأقل)'); if (!pw) return; try { await api(`/admin/users/${id}/reset-password`, { method: 'POST', body: { newPassword: pw } }); toast('تم التغيير'); } catch (e) { toast(e.message); } };
      $('#role', m).onclick = async () => { const pw = prompt('أدخل كلمة مرورك كأدمن للتأكيد'); if (!pw) return; try { await api(`/admin/users/${id}/role`, { method: 'POST', body: { role: u.role === 'admin' ? 'user' : 'admin', password: pw } }); toast('تم'); close(); after(); } catch (e) { toast(e.message); } };
    });
  }

  /* ---------- الإعدادات والتصميم ---------- */
  async function settingsPage() {
    const s = settings = await api('/admin/settings');
    page.innerHTML = `<form id="sf" class="col" style="display:flex;flex-direction:column;gap:18px">
      <div class="card"><b>الهوية والتصميم</b><div class="form" style="margin-top:12px">
        <label>اسم التطبيق<input name="app_name" value="${esc(s.app_name)}"></label>
        <label>الشعار النصي<input name="tagline" value="${esc(s.tagline)}"></label>
        <label>اللون الأساسي<input type="color" name="primary_color" value="${esc(s.primary_color)}"></label>
        <label>لون التمييز<input type="color" name="accent_color" value="${esc(s.accent_color)}"></label>
        <label class="full">شريط الإعلان النصي في الرئيسية<input name="announcement" value="${esc(s.announcement)}"></label>
        <div class="full preview" id="pv"></div>
      </div></div>
      <div class="card"><b>الأقسام والعملة</b><div class="form" style="margin-top:12px">
        <label class="check"><input type="checkbox" name="cars_enabled" ${s.cars_enabled ? 'checked' : ''}> قسم السيارات ظاهر</label>
        <label class="check"><input type="checkbox" name="phones_enabled" ${s.phones_enabled ? 'checked' : ''}> قسم الموبايلات ظاهر</label>
        <label>العملة<select name="currency"><option value="USD">دولار USD</option><option value="IQD">دينار عراقي IQD</option></select></label>
        <label>رمز العملة<input name="currency_symbol" value="${esc(s.currency_symbol)}"></label>
      </div></div>
      <div class="card"><b>سياسة الأقساط</b><div class="form" style="margin-top:12px">
        <label>فائدة الشريحة الأولى % لكل شهر<input type="number" step="0.1" min="0" name="tier1_percent" value="${esc(s.tier1_percent ?? 5)}"></label>
        <label>عدد أشهر الشريحة الأولى<input type="number" min="0" name="tier1_months" value="${esc(s.tier1_months ?? 5)}"></label>
        <label>فائدة كل شهر بعدها %<input type="number" step="0.1" min="0" name="tier2_percent" value="${esc(s.tier2_percent ?? 3)}"></label>
        <label>بدون فوائد حتى (شهر) — 0 للإلغاء<input type="number" min="0" name="zero_interest_months" value="${esc(s.zero_interest_months)}"></label>
        <div class="full card" id="tierPreview" style="background:#F8FAFC"></div>
        <label>خيارات الدفعة الأولى % (مفصولة بفاصلة)<input name="down_options" value="${esc((s.down_options || []).join(','))}" dir="ltr"></label>
        <div class="full"><b>📅 خطط التقسيط (الأشهر وفائدتها)</b><p class="muted" style="margin:4px 0 10px">العميل يرى المدد المفعّلة فقط. النسبة هي الفائدة الكلية على المبلغ بعد الدفعة الأولى.</p>
          <div class="tablewrap"><table style="min-width:0"><thead><tr><th>عدد الأشهر</th><th>الفائدة الكلية %</th><th>مثال: 10,000 بمقدّم 20%</th><th>مفعّلة</th><th></th></tr></thead><tbody id="plansBody"></tbody></table></div>
          <div class="toolbar" style="margin-top:10px"><button type="button" class="btn sm" id="addPlan">+ إضافة مدة</button><button type="button" class="btn sm" id="fillTiers">ملء النسب من الشرائح أدناه</button></div></div>
        <input type="hidden" name="month_options" value="${esc((s.month_options || []).join(','))}">
        <label>أقل دفعة أولى %<input type="number" name="min_down_percent" value="${esc(s.min_down_percent)}"></label>
      </div></div>
      <div class="card"><b>المحفظة والتواصل</b><div class="form" style="margin-top:12px">
        <label>رقم واتساب الإدارة (مع رمز الدولة)<input name="whatsapp" dir="ltr" value="${esc(s.whatsapp)}" placeholder="9647xxxxxxxxx"></label>
        <label>رقم الاتصال<input name="support_phone" dir="ltr" value="${esc(s.support_phone)}"></label>
        <label>أقصى مبلغ شحن للعملية الواحدة<input type="number" name="max_topup" value="${esc(s.max_topup)}"></label>
        <label class="full">رسالة الشحن للعملاء<textarea name="topup_message">${esc(s.topup_message)}</textarea></label>
      </div></div>
      <div class="card"><b>حول التطبيق والشروط والخصوصية (تظهر في صفحة حسابي)</b><div class="form" style="margin-top:12px">
        <label>اسم صاحب التطبيق<input name="owner_name" value="${esc(s.owner_name || '')}"></label>
        <label class="full">حول التطبيق وصاحبه<textarea name="about_text" style="min-height:120px">${esc(s.about_text || '')}</textarea></label>
        <label class="full">شروط الاستخدام<textarea name="terms_text" style="min-height:180px">${esc(s.terms_text || '')}</textarea></label>
        <label class="full">سياسة الخصوصية (رابطها لـ Google Play: <span dir="ltr">${esc(location.origin)}/#/privacy</span>)<textarea name="privacy_text" style="min-height:180px">${esc(s.privacy_text || '')}</textarea></label>
      </div></div>
      <div><button class="btn primary" type="submit">حفظ كل الإعدادات</button></div></form>`;
    $('[name=currency]').value = s.currency;
    const pv = () => {
      const f = formData($('#sf'));
      $('#pv').innerHTML = `<div class="pbar" style="background:${esc(f.primary_color)}"><b>${esc(f.app_name)}</b><span class="pbtn" style="background:${esc(f.accent_color)};color:${esc(f.primary_color)}">اطلب بالأقساط</span></div>
        <div style="padding:10px 14px;background:#F3F4F6;font-size:13px"><b style="color:${esc(f.accent_color)}">●</b> ${esc(f.announcement)}</div>`;
    };
    const tierPv = () => {
      const f = formData($('#sf')); const opts = (window.__getPlans ? window.__getPlans().map((p) => Number(p.months)) : String(f.month_options || '').split(',').map(Number)).filter((x) => x > 0);
      const pct = (m) => (m <= Number(f.zero_interest_months || 0) ? 0 : Math.min(m, Number(f.tier1_months)) * Number(f.tier1_percent) + Math.max(0, m - Number(f.tier1_months)) * Number(f.tier2_percent));
      $('#tierPreview').innerHTML = '<b>معاينة الفائدة الكلية على المبلغ المموَّل:</b><div class="toolbar" style="margin-top:8px">' +
        opts.map((m) => `<span class="tag t-blue">${m} شهر ← ${Math.round(pct(m) * 100) / 100}%</span>`).join('') + '</div>';
    };
    // ---- جدول خطط التقسيط
    let plans = (Array.isArray(s.installment_plans) && s.installment_plans.length ? s.installment_plans
      : (s.month_options || []).map((m) => ({ months: m, percent: 0, active: true }))).map((p) => ({ ...p }));
    const tierCalc = (m) => { const f = formData($('#sf')); return m <= Number(f.zero_interest_months || 0) ? 0
      : Math.round((Math.min(m, Number(f.tier1_months)) * Number(f.tier1_percent) + Math.max(0, m - Number(f.tier1_months)) * Number(f.tier2_percent)) * 100) / 100; };
    if (!(Array.isArray(s.installment_plans) && s.installment_plans.length)) plans.forEach((p) => { p.percent = tierCalc(p.months); });
    const paintPlans = () => {
      $('#plansBody').innerHTML = plans.map((p, i) => {
        const total = 8000 * (1 + Number(p.percent || 0) / 100), mo = p.months ? total / p.months : 0;
        return `<tr><td><input type="number" min="1" max="120" data-pm="${i}" value="${esc(p.months)}" style="width:90px"></td>
          <td><input type="number" step="0.1" min="0" data-pp="${i}" value="${esc(p.percent)}" style="width:100px"></td>
          <td><small>${money(mo)} × ${esc(p.months)}<br>الإجمالي ${money(total + 2000)}</small></td>
          <td><input type="checkbox" data-pa="${i}" ${p.active !== false ? 'checked' : ''}></td>
          <td><button type="button" class="btn sm danger" data-pd="${i}">✕</button></td></tr>`;
      }).join('') || '<tr><td colspan="5" class="empty">أضف مدة واحدة على الأقل</td></tr>';
      page.querySelectorAll('[data-pm]').forEach((el) => el.onchange = () => { plans[el.dataset.pm].months = Number(el.value); paintPlans(); });
      page.querySelectorAll('[data-pp]').forEach((el) => el.onchange = () => { plans[el.dataset.pp].percent = Number(el.value); paintPlans(); });
      page.querySelectorAll('[data-pa]').forEach((el) => el.onchange = () => { plans[el.dataset.pa].active = el.checked; });
      page.querySelectorAll('[data-pd]').forEach((el) => el.onclick = () => { plans.splice(Number(el.dataset.pd), 1); paintPlans(); });
    };
    $('#addPlan').onclick = () => { const last = plans[plans.length - 1]; const m = last ? last.months + 6 : 6; plans.push({ months: m, percent: tierCalc(m), active: true }); paintPlans(); };
    $('#fillTiers').onclick = () => { plans.forEach((p) => { p.percent = tierCalc(p.months); }); paintPlans(); toast('تم حساب النسب من الشرائح'); };
    paintPlans();
    window.__getPlans = () => plans;
    $('#sf').oninput = () => { pv(); tierPv(); }; pv(); tierPv();
    $('#sf').onsubmit = async (e) => {
      e.preventDefault();
      const body = formData(e.target);
      if (window.__getPlans) {
        const pl = window.__getPlans().filter((p) => Number(p.months) > 0);
        body.installment_plans = pl;
        const act = pl.filter((p) => p.active !== false).map((p) => p.months);
        if (act.length) body.month_options = act.join(',');
      }
      try { settings = await api('/admin/settings', { method: 'PUT', body }); toast('تم حفظ الإعدادات — تظهر في التطبيق فوراً'); start(); }
      catch (err) { toast(err.message); }
    };
  }

  /* ---------- ربط واتساب ---------- */
  async function whatsappPage() {
    const c = await api('/admin/whatsapp');
    const evNames = Object.keys(c.labels);
    const last = c.last;
    page.innerHTML = `
      <div class="card" style="border-color:${c.wa_enabled && c.has_key ? '#86EFAC' : '#E5E7EB'}">
        <div class="toolbar" style="justify-content:space-between"><b>${c.wa_enabled && c.has_key ? '🟢 الربط مفعّل' : '⚪ الربط متوقف'}</b>
        <span class="muted">آخر 24 ساعة: <b class="ok">${c.stats24h.ok}</b> ناجحة · <b class="err">${c.stats24h.failed}</b> فاشلة</span></div>
        <p class="muted" style="margin:8px 0 0">الإعدادات تُحفظ في قاعدة البيانات وتعمل فوراً بلا إعادة تشغيل السيرفر.</p>
      </div>
      ${last ? `<div class="card" style="border-color:${last.ok ? '#86EFAC' : '#FECACA'}">
        <div class="toolbar" style="justify-content:space-between"><b class="${last.ok ? 'ok' : 'err'}">${last.ok ? '✅ آخر إرسال نجح' : '❌ آخر إرسال فشل'}</b><span class="muted">المفتاح: <span dir="ltr">${esc(c.wa_api_key_masked || '—')}</span></span></div>
        <div class="muted" style="margin-top:8px">آخر إرسال: ${date(last.created_at)} — <span dir="ltr">${esc(last.phone || '')}</span> — ${esc(c.labels[last.event] || last.event)}${last.ok ? '' : ` — <span class="err">${esc(last.error || '')}</span>`}</div></div>` : ''}
      <form id="wf" class="col" style="display:flex;flex-direction:column;gap:18px">
        <div class="card"><b>⚙️ الإعداد</b><div class="form" style="margin-top:12px">
          <label class="check full"><input type="checkbox" name="wa_enabled" ${c.wa_enabled ? 'checked' : ''}> تفعيل الإرسال عبر واتساب</label>
          <label>رقم واتساب المرسِل (المربوط في WP Sender)<input name="wa_sender_phone" dir="ltr" value="${esc(c.wa_sender_phone || '')}" placeholder="+9647xxxxxxxxx"></label>
          <label>مفتاح API (X-API-Key)<input name="wa_api_key" dir="ltr" autocomplete="off" placeholder="${c.has_key ? 'محفوظ — اتركه فارغاً لإبقائه' : 'wps_...'}"></label>
          <label>رقم الإدارة لاستلام تنبيهات الطلبات<input name="wa_admin_phone" dir="ltr" value="${esc(c.wa_admin_phone || '')}" placeholder="07xxxxxxxxx"></label>
          <label class="check"><input type="checkbox" name="wa_otp_enabled" ${c.wa_otp_enabled ? 'checked' : ''}> تشغيل إرسال رموز التحقق عبر واتساب عند التسجيل</label>
          <details class="full"><summary class="muted" style="cursor:pointer">▾ متقدم: رابط API والجلسة</summary><div class="form" style="margin-top:10px">
            <label>رابط API<input name="wa_base_url" dir="ltr" value="${esc(c.wa_base_url || '')}"></label>
            <label>معرّف الجلسة (اختياري)<input name="wa_session" dir="ltr" value="${esc(c.wa_session || '')}" placeholder="الافتراضية"></label></div></details>
        </div></div>
        <div class="card"><b>🔔 الإشعارات التلقائية</b><p class="muted" style="margin:6px 0 10px">المتغيرات المتاحة: {name} {amount} {balance} {product} {order} {monthly} {months} {n} {due} {remaining} {note} {phone} {plan} {app}</p>
          ${evNames.map((k) => `<div style="border-top:1px solid #F1F5F9;padding:12px 0">
            <label class="check"><input type="checkbox" data-ev="${k}" ${c.wa_events[k] ? 'checked' : ''}> <b>${esc(c.labels[k])}</b></label>
            <textarea data-tpl="${k}" style="margin-top:8px;min-height:80px">${esc(c.wa_templates[k])}</textarea></div>`).join('')}
        </div>
        <div class="card"><b>⏰ تذكير الأقساط</b><div class="form" style="margin-top:12px">
          <label class="check"><input type="checkbox" name="wa_auto_reminders" ${c.wa_auto_reminders ? 'checked' : ''}> تذكير تلقائي (مرة يومياً لكل قسط)</label>
          <label>التذكير قبل الاستحقاق بـ (أيام)<input type="number" min="0" max="30" name="wa_remind_days" value="${esc(c.wa_remind_days)}"></label>
          <div class="full"><button type="button" class="btn" id="remindNow">إرسال التذكيرات الآن</button></div></div></div>
        <div class="toolbar"><button class="btn primary" type="submit">💾 حفظ وتشغيل</button></div>
      </form>
      <div class="card" id="pushCard"><b>🔔 إشعارات التطبيق (Firebase)</b><div class="muted" id="pushSt" style="margin:6px 0 10px">…</div>
        <div class="toolbar"><input id="pT" placeholder="عنوان الإشعار" maxlength="100"><input id="pB" placeholder="نص الإشعار (مثال: عرض جديد على الهواتف!)" maxlength="500" style="flex:2">
        <button class="btn primary" id="pSend">إرسال للجميع</button></div></div>
      <div class="card"><b>🧪 تجربة الإرسال</b><div class="toolbar" style="margin-top:10px"><input id="tp" dir="ltr" placeholder="07xxxxxxxxx" value="${esc(c.wa_admin_phone || '')}"><button class="btn" id="testBtn">إرسال رسالة تجربة</button></div></div>
      <div class="card"><b>سجل الإرسال</b><div class="tablewrap" style="margin-top:10px;border:0"><table><thead><tr><th>الوقت</th><th>الرقم</th><th>النوع</th><th>الحالة</th><th>الرسالة</th></tr></thead><tbody id="wl"></tbody></table></div></div>`;
    $('#wf').onsubmit = async (e) => {
      e.preventDefault();
      const f = formData(e.target); const ev = {}, tpl = {};
      page.querySelectorAll('[data-ev]').forEach((el) => { ev[el.dataset.ev] = el.checked; });
      page.querySelectorAll('[data-tpl]').forEach((el) => { tpl[el.dataset.tpl] = el.value; });
      try { await api('/admin/whatsapp', { method: 'PUT', body: { ...f, wa_events: ev, wa_templates: tpl } }); toast('تم الحفظ والتشغيل'); whatsappPage(); } catch (err) { toast(err.message); }
    };
    api('/admin/push/status').then((st) => { $('#pushSt').innerHTML = st.enabled ? `🟢 مفعّلة — ${st.devices} جهاز مسجّل لـ ${st.users} مستخدم. تصل تلقائياً إشعارات الطلبات والمحفظة والأقساط وعروض المستخدمين.` : '⚪ غير مفعّلة — أضف متغير FIREBASE_SERVICE_ACCOUNT في Render (محتوى ملف حساب الخدمة).'; }).catch(() => {});
    $('#pSend').onclick = async () => {
      const title = $('#pT').value.trim(), body = $('#pB').value.trim();
      if (!title || !body) return toast('اكتب العنوان والنص');
      if (!confirm('إرسال الإشعار لكل مستخدمي التطبيق؟')) return;
      try { const r = await api('/admin/push/broadcast', { method: 'POST', body: { title, body } }); toast(`أُرسل إلى ${r.sent} جهاز${r.failed ? ` (فشل ${r.failed})` : ''}`); }
      catch (e) { toast(e.message); }
    };
    $('#testBtn').onclick = async (e) => {
      e.target.disabled = true;
      try { await api('/admin/whatsapp/test', { method: 'POST', body: { phone: $('#tp').value } }); toast('✅ تم إرسال رسالة التجربة'); } catch (err) { toast(err.message); }
      e.target.disabled = false; whatsappPage();
    };
    $('#remindNow').onclick = async (e) => {
      e.target.disabled = true;
      try { const r = await api('/admin/whatsapp/remind', { method: 'POST', body: {} }); toast(r.skipped ? r.skipped : `أُرسل ${r.sent} تذكير${r.failed ? ` · فشل ${r.failed}` : ''}`); } catch (err) { toast(err.message); }
      e.target.disabled = false;
    };
    const log = await api('/admin/whatsapp/log');
    $('#wl').innerHTML = log.map((l) => `<tr><td><small>${date(l.created_at)}</small></td><td dir="ltr">${esc(l.phone || '')}</td><td>${esc(c.labels[l.event] || l.event)}</td>
      <td>${l.ok ? '<span class="tag t-green">نجح</span>' : `<span class="tag t-red" title="${esc(l.error || '')}">فشل</span><br><small class="err">${esc(l.error || '')}</small>`}</td>
      <td><small style="white-space:pre-line;display:block;max-width:320px">${esc(String(l.message || '').slice(0, 160))}</small></td></tr>`).join('') || '<tr><td colspan="5" class="empty">لا توجد رسائل بعد</td></tr>';
  }

  /* ---------- الأمان ---------- */
  async function security() {
    page.innerHTML = `<div class="card"><b>🔒 فحص سلامة المحافظ</b><p class="muted">يتحقق أن رصيد كل مستخدم يساوي مجموع حركاته بالضبط، وأن كل حركة موقّعة ولم يُعبث بها في قاعدة البيانات.</p>
      <button class="btn primary" id="chk">تشغيل الفحص</button><div id="res" style="margin-top:12px"></div></div>
      <div class="card"><b>آلية الحماية</b><ul class="muted" style="line-height:2;margin:8px 0 0">
        <li>لا يوجد أي مسار في التطبيق يسمح للعميل بإضافة رصيد؛ الشحن فقط من هذه اللوحة.</li>
        <li>الشحن يتطلب صلاحية أدمن من قاعدة البيانات + إعادة إدخال كلمة المرور + ملاحظة + سقف أعلى.</li>
        <li>قاعدة البيانات نفسها ترفض تعديل الرصيد مباشرة (Trigger)، ولا تقبل رصيداً سالباً.</li>
        <li>سجل الحركات إلحاقي: لا يمكن تعديل أو حذف أي حركة، وكل حركة موقّعة HMAC.</li>
        <li>الأسعار والخصومات والأقساط تُحسب على الخادم فقط؛ العميل لا يرسل أي مبلغ.</li>
        <li>قفل الصفوف (FOR UPDATE) يمنع الصرف المزدوج عند الضغط المتكرر، ومفتاح عدم التكرار يمنع تكرار الشحن.</li></ul></div>
      <div class="card"><b>سجل عمليات الإدارة</b><div class="tablewrap" style="margin-top:10px;border:0"><table><thead><tr><th>التاريخ</th><th>الأدمن</th><th>العملية</th><th>التفاصيل</th><th>IP</th></tr></thead><tbody id="al"></tbody></table></div></div>`;
    $('#chk').onclick = async () => {
      $('#res').textContent = 'جارٍ الفحص…';
      const r = await api('/admin/integrity');
      $('#res').innerHTML = r.ok ? `<span class="tag t-green">✓ سليم — تم فحص ${r.users} حساب</span>` : `<span class="tag t-red">⚠ ${r.problems.length} مشكلة</span><pre style="white-space:pre-wrap;direction:ltr;text-align:left">${esc(JSON.stringify(r.problems, null, 2))}</pre>`;
    };
    const log = await api('/admin/audit');
    $('#al').innerHTML = log.map((a) => `<tr><td><small>${date(a.created_at)}</small></td><td>${esc(a.admin_name || '')}</td><td><code>${esc(a.action)}</code></td><td><small dir="ltr" style="display:block;text-align:left;max-width:380px;overflow:hidden;text-overflow:ellipsis">${esc(JSON.stringify(a.details))}</small></td><td><small>${esc(a.ip || '')}</small></td></tr>`).join('') || '<tr><td colspan="5" class="empty">لا يوجد سجل</td></tr>';
  }

  if (token) start(); else showLogin();
})();
