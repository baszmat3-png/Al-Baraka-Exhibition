'use strict';
(() => {
  const $ = (s, el = document) => el.querySelector(s);

  // أي صورة تالفة: نجرب الأصل من ويكيميديا ثم الصورة الموحدة (يعمل لكل الصور بدون onerror لأن CSP يمنعه)
  document.addEventListener('error', (e) => {
    const im = e.target;
    if (!im || im.tagName !== 'IMG' || im.dataset.fb === '2') return;
    const src = im.getAttribute('src') || '';
    // فشل وكيل الصور في سيرفرنا (/wimg) ← جرّب الصورة مباشرة من ويكيميديا قبل الصورة الموحدة
    if (!im.dataset.fb && src.startsWith('/wimg?u=')) { im.dataset.fb = '1'; try { im.src = decodeURIComponent(src.slice(8)); return; } catch (_) { /* تابع */ } }
    const m = src.match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/\w+)\/thumb\/(\w\/\w\w\/[^/]+)\/[^/]+$/);
    // فشل المصغّر ← جرّب مصغّراً قياسياً أصغر (وليس الأصل الضخم الذي قد يتجاوز عدة ميغابايت)
    if (m && !im.dataset.fb && !/\/330px-/.test(src)) { im.dataset.fb = '1'; im.src = src.replace(/\/\d+px-([^/]+)$/, '/330px-$1'); return; }
    im.dataset.fb = '2';
    im.src = /phone|موبايل|آيفون|سامسونج|شاومي/i.test(im.alt || '') ? '/placeholder-phone.svg' : '/placeholder-car.svg';
  }, true);
  const view = $('#view');
  const state = { settings: {}, banners: [], token: localStorage.getItem('token') || null, user: null, tab: 'car', q: '' };
  const listCache = new Map();
  for (const t of ['car', 'phone']) {
    try { localStorage.removeItem('lc:/products?type=' + t); const v = localStorage.getItem('lc2:/products?type=' + t); if (v) listCache.set('/products?type=' + t, JSON.parse(v)); } catch (_) { /* تجاهل */ }
  }
  // جلب مسبق لصفحة المنتج عند لمس البطاقة (قبل انتهاء النقرة)
  const detailCache = new Map();
  const prefetch = (id) => { if (!detailCache.has(id)) detailCache.set(id, api('/products/' + id).catch((e) => { detailCache.delete(id); throw e; })); return detailCache.get(id); };
  document.addEventListener('pointerdown', (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#/p/"]');
    if (a) prefetch(a.getAttribute('href').slice(4)).catch(() => {});
  }, { passive: true });

  /* ---------- أدوات ---------- */
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => (typeof u === 'string' && (/^\/img\/\d+$/.test(u) || /^https:\/\//i.test(u)) ? u : '');
  const money = (v) => {
    const s = state.settings;
    const n = Number(v || 0);
    const txt = n.toLocaleString('en-US', { maximumFractionDigits: n % 1 ? 2 : 0 });
    return s.currency === 'IQD' ? `${txt} د.ع` : `${s.currency_symbol || '$'}${txt}`;
  };
  const toast = (msg) => { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2800); };
  const icon = {
    car: '<svg viewBox="0 0 24 24"><path d="M5 17h14M3 13l2-6h14l2 6v4H3z"/><circle cx="7.5" cy="17" r="1.5"/><circle cx="16.5" cy="17" r="1.5"/></svg>',
    phone: '<svg viewBox="0 0 24 24"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>',
    back: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    pin: '<svg viewBox="0 0 24 24" style="width:14px;height:14px"><path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>',
    wa: '<svg viewBox="0 0 24 24"><path d="M3 21l1.6-4.7A8.5 8.5 0 1 1 8 19.6z"/><path d="M9 9c0 3 3 6 6 6l1.5-1.5-2-1-1 1c-1 0-2.5-1.5-2.5-2.5l1-1-1-2z"/></svg>'
  };
  // صورة موحدة للمنتجات بلا صور — تختفي تلقائياً عند رفع صورة للمنتج
  const placeholder = (type) => `/placeholder-${type === 'phone' ? 'phone' : 'car'}.svg`;
  // مصغّر أصغر للبطاقات (330px قياسي في ويكيميديا ≈ ثلث الحجم) — الصفحة التفصيلية تبقى 500px
  // صور ويكيميديا تمر عبر سيرفرنا (/wimg) المخزّن مؤقتاً: أسرع ولا تُحظر
  const wimg = (u, w) => {
    u = String(u || '').replace(/\?utm_[^/]*/g, '');
    const m = u.match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/[\w-]+\/thumb\/\w\/\w\w\/([^/]+))\/\d+px-[^/]+$/);
    return m ? '/wimg?u=' + encodeURIComponent(`${m[1]}/${w}px-${m[2]}`) : u;
  };
  const small = (u) => (/^\/img\/\d+$/.test(String(u || '')) ? u + '?w=sm' : wimg(u, 330));
  let imgN = 0; // أول 4 صور تُحمَّل فوراً بأولوية عالية، والباقي عند الاقتراب منها
  const img = (src, alt, type) => {
    const eager = imgN++ < 4;
    return `<img src="${esc(small(safeUrl(src)) || placeholder(type))}" alt="${esc(alt)}${type === 'phone' ? ' · phone' : ''}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
  };

  async function api(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    const res = await fetch('/api' + path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && state.token) { logout(true); }
    if (!res.ok) throw new Error(data.error || 'حدث خطأ');
    return data;
  }
  function logout(silent) { state.token = null; state.user = null; localStorage.removeItem('token'); if (!silent) location.hash = '#/'; }

  function applyTheme() {
    const s = state.settings;
    document.documentElement.style.setProperty('--ink', s.primary_color || '#0B1220');
    document.documentElement.style.setProperty('--accent', s.accent_color || '#F2A93B');
    document.title = s.app_name || 'قسّطها';
    const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = s.primary_color || '#0B1220';
  }

  // قسط تقديري للبطاقات (الحساب الرسمي على السيرفر)
  function estMonthly(price) {
    const s = state.settings;
    const plans = (s.installment_plans || []).length ? s.installment_plans : [{ months: 24, percent: 0 }];
    // البطاقات تعرض أطول خطة حتى 24 شهراً (أو أقصرها إن كانت كلها أطول)
    const pick = plans.filter((p) => p.months <= 24).pop() || plans[0];
    const down = Number((s.down_options || [20])[1] || (s.down_options || [20])[0]) / 100;
    return { value: price * (1 - down) * (1 + Number(pick.percent) / 100) / pick.months, months: pick.months, down: down * 100 };
  }

  /* ---------- الراوتر ---------- */
  const routes = [
    [/^#?\/?$/, home], [/^#\/p\/(\d+)$/, product], [/^#\/wallet$/, wallet], [/^#\/orders$/, orders],
    [/^#\/orders\/(\d+)$/, orderDetail], [/^#\/account$/, account], [/^#\/login$/, login], [/^#\/register$/, register],
    [/^#\/(terms|privacy|about)$/, infoPage], [/^#\/sell$/, myListings], [/^#\/sell\/(new|\d+)$/, listingForm]
  ];
  // حفظ موضع التمرير لكل قائمة: عند الرجوع من صفحة منتج تعود القائمة لنفس المكان بدل البداية
  try { history.scrollRestoration = 'manual'; } catch (_) { /* قديم */ }
  const scrollMem = new Map();
  let scrollKey = '';
  let restoring = false;
  window.addEventListener('scroll', () => { if (!restoring && scrollKey && !/^#\/p\//.test(scrollKey)) scrollMem.set(scrollKey, window.scrollY); }, { passive: true });
  function restoreScroll() {
    const y = scrollMem.get(scrollKey);
    if (!y) { requestAnimationFrame(() => { restoring = false; }); return; }
    restoring = true;
    let tries = 0;
    const tick = () => {
      // ننتظر حتى تُرسم القائمة بطول كافٍ ثم نعود للموضع
      if (document.documentElement.scrollHeight - window.innerHeight >= y - 4 || tries > 40) { window.scrollTo(0, y); restoring = false; return; }
      tries++; setTimeout(tick, 50);
    };
    tick();
  }

  // إشعارات الهاتف: تطبيق الأندرويد يعطينا رمز FCM فنربطه بحساب المستخدم
  function registerPush() {
    try {
      if (!state.token || !window.AndroidApp || !window.AndroidApp.pushToken) return;
      const t = window.AndroidApp.pushToken();
      const mark = t + '|' + state.token.slice(-16);
      if (!t || localStorage.getItem('pushSent') === mark) return;
      api('/me/push-token', { method: 'POST', body: { token: t, platform: 'android' } }).then(() => localStorage.setItem('pushSent', mark)).catch(() => {});
    } catch (_) { /* تجاهل */ }
  }
  window.onPushToken = () => registerPush();

  async function router() {
    registerPush();
    let h = location.hash || '#/';
    const isAuth = /^#\/(login|register)$/.test(h);
    // أول ما يفتح التطبيق: واجهة تسجيل الدخول لمن لم يسجّل بعد
    const isPublic = /^#\/(terms|privacy|about)$/.test(h); // صفحات عامة (رابط سياسة الخصوصية لـ Google Play)
    if (!state.token && !isAuth && !isPublic) { location.replace('#/login'); return; }
    if (state.token && isAuth) { location.replace('#/'); return; }
    document.getElementById('tabbar').style.display = isAuth || (isPublic && !state.token) ? 'none' : '';
    view.style.paddingBottom = isAuth ? '0' : '';
    const tab = h.startsWith('#/wallet') ? 'wallet' : h.startsWith('#/orders') ? 'orders' : (h.startsWith('#/account') || h.startsWith('#/login') || h.startsWith('#/register') || isPublic) ? 'account' : 'home';
    document.querySelectorAll('#tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
    for (const [re, fn] of routes) {
      const m = h.match(re);
      if (m) {
        restoring = true;
        scrollKey = h === '#/' || h === '#' ? '#/:' + state.tab : h;
        window.scrollTo(0, 0);
        // هيكل تحميل (skeleton) بشكل الصفحة إن تأخرت البيانات أكثر من 150ms — لا شاشة فارغة ولا بقاء الصفحة السابقة
        let done = false;
        const isProduct = /^#\/p\//.test(h);
        const startNode = view.firstElementChild;
        const skelT = setTimeout(() => {
          if (done || view.firstElementChild !== startNode) return; // الصفحة رسمت هيكلها بنفسها
          view.innerHTML = isProduct
            ? `<div class="skel" style="height:300px;border-radius:0"></div><div class="pad col" style="gap:12px"><div class="skel" style="height:28px;width:60%"></div><div class="skel" style="height:18px;width:35%"></div><div class="row" style="gap:10px">${'<div class="skel" style="height:72px;flex:1"></div>'.repeat(3)}</div><div class="skel" style="height:160px"></div></div>`
            : `<div class="pad col" style="gap:12px"><div class="skel" style="height:30px;width:45%"></div>${'<div class="skel" style="height:96px"></div>'.repeat(4)}</div>`;
        }, 150);
        try { await fn(...m.slice(1)); } catch (e) {
          view.innerHTML = `<div class="empty">${esc(e.message || 'تعذّر التحميل')}<br><button class="btn ghost" id="retryRoute" style="width:auto;margin-top:12px;padding:0 18px">إعادة المحاولة</button></div>`;
          const rb = $('#retryRoute'); if (rb) rb.onclick = () => router();
        }
        done = true; clearTimeout(skelT);
        restoreScroll();
        return;
      }
    }
    location.hash = '#/';
  }
  const needLogin = () => { if (!state.token) { location.hash = '#/login'; return true; } return false; };

  /* ---------- الرئيسية ---------- */
  async function home() {
    const s = state.settings;
    if (!s.cars_enabled && state.tab === 'car') state.tab = 'phone';
    if (!s.phones_enabled && state.tab === 'phone') state.tab = 'car';
    view.innerHTML = `
      <div class="pad col" style="gap:14px">
        <div class="row between">
          <div class="col" style="gap:0"><span class="h1">${esc(s.app_name)}</span><span class="muted">${esc(s.tagline || '')}</span></div>
          <a class="iconbtn" href="#/wallet" aria-label="المحفظة"><svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M16 15h2"/></svg></a>
        </div>
        <label class="search">${icon.search}<input id="q" type="search" placeholder="ابحث عن سيارة أو موبايل" value="${esc(state.q)}" aria-label="بحث"></label>
        ${s.announcement ? `<div class="announce"><b>●</b>${esc(s.announcement)}</div>` : ''}
      </div>
      ${state.banners.length ? `<div class="slider" id="slider"><div class="slides">${state.banners.map((b) => `
        <button class="slide" data-banner="${b.id}" aria-label="${esc(b.title || 'إعلان')}">${img(b.image, b.title || 'إعلان')}${b.title ? `<span class="cap">${esc(b.title)}</span>` : ''}</button>`).join('')}
        </div><div class="dots">${state.banners.map((_, i) => `<span class="${i ? '' : 'on'}"></span>`).join('')}</div></div>` : ''}
      <div class="pad" style="padding-bottom:4px"><div class="seg" role="tablist">
        ${s.cars_enabled ? `<button data-tab="car" class="${state.tab === 'car' ? 'on' : ''}">${icon.car}سيارات</button>` : ''}
        ${s.phones_enabled ? `<button data-tab="phone" class="${state.tab === 'phone' ? 'on' : ''}">${icon.phone}موبايلات</button>` : ''}
        <button data-tab="users" class="${state.tab === 'users' ? 'on' : ''}">${rowIcon.user}معرض المستخدمين</button></div></div>
      <div class="pad" style="padding-top:6px;padding-bottom:4px"><a class="card row between" href="#/sell" style="padding:12px 14px;gap:10px;border:1.5px dashed #CBD5E1;box-shadow:none">
        <span class="col" style="gap:0"><b>لديك ${state.tab === 'phone' ? 'هاتف' : state.tab === 'users' ? 'سيارة أو هاتف' : 'سيارة'} للبيع؟</b><span class="muted small">اعرضها في المتجر مع صورها وتفاصيلها</span></span>
        <span class="btn accent" style="width:auto;height:40px;padding:0 14px">+ اعرض</span></a></div>
      <div id="list"><div class="pad col" style="gap:10px">${'<div class="skel" style="height:134px"></div>'.repeat(4)}</div></div>`;

    $('#q').addEventListener('input', debounce((e) => { state.q = e.target.value; loadList(); }, 350));
    view.querySelectorAll('.seg button').forEach((b) => b.onclick = () => { state.tab = b.dataset.tab; restoring = true; scrollKey = '#/:' + state.tab; window.scrollTo(0, 0); home().then(restoreScroll); });
    setupSlider();
    loadList();
  }

  function setupSlider() {
    const wrap = $('#slider'); if (!wrap) return;
    const track = $('.slides', wrap); const dots = wrap.querySelectorAll('.dots span');
    let i = 0;
    const step = () => (track.firstElementChild ? track.firstElementChild.offsetWidth + 10 : track.clientWidth);
    const go = (n) => { i = (n + dots.length) % dots.length; track.scrollTo({ left: step() * i * (getComputedStyle(track).direction === 'rtl' ? -1 : 1), behavior: 'smooth' }); };
    track.addEventListener('scroll', debounce(() => {
      i = Math.round(Math.abs(track.scrollLeft) / step());
      dots.forEach((d, k) => d.classList.toggle('on', k === i));
    }, 60));
    clearInterval(state._slideTimer);
    if (dots.length > 1) state._slideTimer = setInterval(() => { if (document.body.contains(track)) go(i + 1); else clearInterval(state._slideTimer); }, 4500);
    wrap.querySelectorAll('[data-banner]').forEach((el) => el.onclick = () => {
      const b = state.banners.find((x) => String(x.id) === el.dataset.banner);
      fetch(`/api/banners/${b.id}/click`, { method: 'POST' }).catch(() => {});
      if (!b.link) return;
      if (b.link.startsWith('#/')) location.hash = b.link;
      else window.open(b.link, '_blank', 'noopener'); // داخل تطبيق الأندرويد يُفتح بالمتصفح أو التطبيق المناسب
    });
  }

  // القوائم تُحمَّل صفحة صفحة (30 منتجاً) مع تحميل تلقائي عند الاقتراب من آخر القائمة
  const PAGE = 30;
  const withPage = (key, offset) => key + (key.includes('?') ? '&' : '?') + `limit=${PAGE}&offset=${offset}`;
  let moreObs = null, moreBusy = false;

  async function loadList() {
    const list = $('#list'); if (!list) return;
    const type = state.tab;
    const key = (type === 'users' ? '/products?source=users' : `/products?type=${type}`) + (state.q ? '&q=' + encodeURIComponent(state.q) : '');
    // عرض فوري من الذاكرة ثم تحديث صامت من السيرفر (stale-while-revalidate)
    const cached = listCache.get(key);
    if (cached) renderList(list, type, key, cached);
    let first, featured;
    try {
      // الطلبان مستقلان فيُرسلان معاً (بدون انتظار متسلسل)
      [first, featured] = await Promise.all([
        api(withPage(key, 0)),
        type === 'car' && !state.q ? api('/products?type=car&featured=1&limit=20') : Promise.resolve([])
      ]);
    } catch (e) {
      if (cached) return;
      if ($('#list')) $('#list').innerHTML = `<div class="empty">تعذّر تحميل المنتجات<br><button class="btn ghost" id="retryList" style="width:auto;margin-top:10px;padding:0 18px">إعادة المحاولة</button></div>`;
      const rb = $('#retryList'); if (rb) rb.onclick = () => loadList();
      return;
    }
    if (cached && JSON.stringify(cached.items.slice(0, PAGE)) === JSON.stringify(first) && JSON.stringify(cached.featured || []) === JSON.stringify(featured)) return;
    const st = { items: first, done: first.length < PAGE, featured };
    listCache.set(key, st);
    if (!state.q && type !== 'users') { try { localStorage.setItem('lc2:' + key, JSON.stringify(st)); } catch (_) { /* ممتلئ */ } }
    if (!$('#list')) return;
    renderList($('#list'), type, key, st);
  }

  async function loadMore(type, key) {
    const st = listCache.get(key);
    if (!st || st.done || moreBusy) return;
    moreBusy = true;
    const btn = $('#moreBtn'); if (btn) { btn.disabled = true; btn.textContent = 'جارٍ التحميل…'; }
    try {
      const more = await api(withPage(key, st.items.length));
      st.items.push(...more);
      st.done = more.length < PAGE;
      const rows = $('#rows');
      if (rows && state.tab === type) rows.insertAdjacentHTML('beforeend', more.map((p) => rowHtml(type, p)).join(''));
    } catch (_) { /* زر المحاولة يبقى */ }
    moreBusy = false;
    renderMore(type, key);
  }

  function renderMore(type, key) {
    const box = $('#moreBox'); if (!box) return;
    const st = listCache.get(key);
    if (moreObs) { moreObs.disconnect(); moreObs = null; }
    if (!st || st.done) { box.innerHTML = ''; return; }
    box.innerHTML = `<button class="btn ghost" id="moreBtn" style="margin:12px auto 4px;display:block;width:auto;padding:0 22px">عرض المزيد</button>`;
    $('#moreBtn').onclick = () => loadMore(type, key);
    if ('IntersectionObserver' in window) {
      moreObs = new IntersectionObserver((ents) => { if (ents.some((e) => e.isIntersecting)) loadMore(type, key); }, { rootMargin: '600px' });
      moreObs.observe(box);
    }
  }

  function rowHtml(type, p) {
    const est = p.installment_allowed ? `<span class="mpill">${money(estMonthly(p.price).value)} / شهر</span>` : '<span class="mpill">نقداً</span>';
    if (type === 'users') return `
          <a class="card lcard" href="#/p/${p.id}"><div class="ph">${img(p.images[0], p.name, p.type)}</div>
          <div class="body"><span class="name">${esc(p.name)}</span>
          <div class="chips"><span class="chip">${p.type === 'phone' ? 'هاتف' : 'سيارة'}</span>${[p.year, p.mileage, p.trim].filter(Boolean).map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>
          <div class="row between" style="margin-top:auto;align-items:flex-end"><div class="col" style="gap:0"><span class="price">${money(p.price)}</span>
          <span class="muted small">${p.city ? icon.pin + ' ' + esc(p.city) : ''}</span></div>${est}</div></div></a>`;
    if (type === 'car') return `
          <a class="card lcard" href="#/p/${p.id}"><div class="ph">${img(p.images[0], p.name, 'car')}</div>
          <div class="body"><span class="name">${esc(p.name)}</span>
          <div class="chips">${[p.year, p.mileage, p.trim].filter(Boolean).map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>
          <div class="row between" style="margin-top:auto;align-items:flex-end"><div class="col" style="gap:0"><span class="price">${money(p.price)}</span>
          <span class="muted small">${p.city ? icon.pin + ' ' + esc(p.city) : ''}</span></div>${est}</div></div></a>`;
    return `
        <a class="card pcard" href="#/p/${p.id}"><div class="ph">${img(p.images[0], p.name, 'phone')}</div>
        <span class="name" style="font-size:14px">${esc(p.name)}</span><span class="muted small">${esc(p.trim || p.brand || '')}</span>
        <b>${money(p.price)}</b>${p.installment_allowed ? `<span class="muted small">أو ${money(estMonthly(p.price).value)} / شهر</span>` : ''}</a>`;
  }

  function renderList(list, type, key, st) {
    imgN = 0;
    const items = st.items;
    if (!items.length) { list.innerHTML = type === 'users' ? '<div class="empty">لا توجد عروض من المستخدمين بعد — كن أول من يعرض سيارته أو هاتفه</div>' : '<div class="empty">لا توجد منتجات حالياً</div>'; return; }
    const rows = items.map((p) => rowHtml(type, p)).join('');
    if (type === 'users') {
      list.innerHTML = `<div class="pad row between" style="padding-bottom:8px"><span class="h2">${state.q ? 'نتائج البحث' : 'معروضات المستخدمين'}</span></div>
        <div class="col" id="rows" style="padding:0 18px;gap:10px">${rows}</div><div id="moreBox"></div>`;
    } else if (type === 'car') {
      const featured = st.featured || [];
      const head = estMonthly(1);
      list.innerHTML = `
        ${featured.length && !state.q ? `<div class="pad row between" style="padding-bottom:8px"><span class="h2">مميّزة بالأقساط</span></div>
        <div class="hscroll">${featured.map((p) => `
          <a class="card fcard" href="#/p/${p.id}"><div class="ph">${img(p.images[0], p.name, 'car')}${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ''}</div>
          <div class="col" style="padding:12px 14px 14px"><span class="name">${esc(p.name)}</span>
          <span class="muted small">${esc([p.year, p.mileage, p.city].filter(Boolean).join(' · '))}</span>
          <div class="row between" style="align-items:flex-end;margin-top:4px">${p.installment_allowed ? `<div class="col" style="gap:0"><span class="muted small">قسط شهري من</span><b style="font-size:17px">${money(estMonthly(p.price).value)}</b></div>` : '<b>نقداً</b>'}
          <span class="muted">${money(p.price)}</span></div></div></a>`).join('')}</div>` : ''}
        <div class="pad row between" style="padding-bottom:8px"><span class="h2">${state.q ? 'نتائج البحث' : 'أحدث السيارات'}</span><span class="muted small">القسط على ${head.months} شهراً · مقدّم ${head.down}%</span></div>
        <div class="col" id="rows" style="padding:0 18px;gap:10px">${rows}</div><div id="moreBox"></div>`;
    } else {
      list.innerHTML = `<div class="pad" style="padding-top:8px"><div class="grid2" id="rows">${rows}</div></div><div id="moreBox"></div>`;
    }
    renderMore(type, key);
  }

  /* ---------- صفحة المنتج ---------- */
  async function product(id) {
    const p = await prefetch(String(id));
    setTimeout(() => detailCache.delete(String(id)), 60000); // صلاحية دقيقة
    const s = state.settings;
    const downs = (s.down_options || []).map(Number); const months = (s.month_options || []).map(Number);
    const st = { plan: p.installment_allowed ? 'installment' : 'cash', down: downs[1] || downs[0], months: months[1] || months[0], code: '' };
    const images = (p.images || []).map(safeUrl).filter(Boolean).map((u) => wimg(u, 500));
    const specs = [['السنة', p.year], [p.type === 'car' ? 'العداد' : 'السعة', p.mileage || (p.type === 'phone' ? p.trim : '')], ['الفئة', p.type === 'car' ? p.trim : p.brand], ['المدينة', p.city]].filter((x) => x[1]);
    view.innerHTML = `
      <div class="gallery">
        <div class="topbtns"><button class="iconbtn" id="backBtn" aria-label="رجوع">${icon.back}</button></div>
        <div class="slides" id="gal">${images.length ? images.map((u, i) => `<div class="slide"><img src="${esc(u)}" alt="${esc(p.name)}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async"></div>`).join('') : `<div class="slide">${img('', p.name, p.type)}</div>`}</div>
        ${images.length > 1 ? `<span class="counter" id="gc">1 / ${images.length}</span>` : ''}
        ${p.status === 'sold' ? '<span class="badge" style="top:auto;bottom:12px">مباع</span>' : p.badge ? `<span class="badge" style="top:auto;bottom:12px">${esc(p.badge)}</span>` : ''}
      </div>
      <div class="pad col" style="gap:16px">
        <div class="row between" style="align-items:flex-start">
          <div class="col" style="gap:2px"><span class="h1" style="font-size:21px">${esc(p.name)}</span><span class="muted">${esc([p.brand, p.year].filter(Boolean).join(' · '))}</span>${p.seller_name ? `<span class="tag t-blue" style="align-self:flex-start;margin-top:4px">معروض من مستخدم: ${esc(p.seller_name)}</span>` : ''}</div>
          <div class="col" style="align-items:flex-end;gap:0"><span class="muted small">السعر نقداً</span><b style="font-size:17px">${money(p.price)}</b>
          ${p.old_price ? `<s class="muted small">${money(p.old_price)}</s>` : ''}</div>
        </div>
        ${specs.length ? `<div class="specs">${specs.map(([k, v]) => `<div class="card spec"><span class="muted small">${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>` : ''}
        ${p.status === 'active' ? `
        <div class="card col" style="padding:16px;gap:14px">
          ${p.installment_allowed ? `<div class="seg"><button data-plan="installment">بالأقساط</button><button data-plan="cash">نقداً</button></div>` : ''}
          <div id="instOpts" class="col" style="gap:12px">
            <div class="col"><span class="muted" style="font-weight:500;color:#334155">الدفعة الأولى</span><div class="opts">${downs.map((d) => `<button class="opt" data-down="${d}">${d}%</button>`).join('')}</div></div>
            <div class="col"><span class="muted" style="font-weight:500;color:#334155">مدة التقسيط</span><div class="opts">${months.map((m) => { const pl = (s.installment_plans || []).find((x) => x.months === m); return `<button class="opt" data-months="${m}" style="height:auto;min-height:44px;padding:6px 2px;line-height:1.3">${m} شهر${pl ? `<br><small style="opacity:.75;font-size:11px">فائدة ${pl.percent}%</small>` : ''}</button>`; }).join('')}</div></div>
          </div>
          <div class="row"><input class="input" id="code" placeholder="كود الخصم (اختياري)" style="text-transform:uppercase" aria-label="كود الخصم"><button class="btn ghost" id="applyCode" style="width:auto">تطبيق</button></div>
          <div id="codeMsg" class="small"></div>
          <div class="sum" id="sum"></div>
        </div>` : '<div class="card pad empty">هذا المنتج غير متاح حالياً</div>'}
        ${(p.specs || []).length ? `<div class="card pad"><span class="h2">المواصفات</span>${p.specs.filter((x) => x.k !== 'ملاحظة').map((x) => `<div class="kv"><span class="muted">${esc(x.k)}</span><b style="text-align:left">${esc(x.v)}</b></div>`).join('')}
          ${p.specs.some((x) => x.k === 'ملاحظة') ? `<span class="muted small" style="display:block;margin-top:8px">${esc(p.specs.find((x) => x.k === 'ملاحظة').v)}</span>` : ''}</div>` : ''}
        ${p.description ? `<div class="card pad"><span class="h2">الوصف</span><p style="white-space:pre-line;line-height:1.8;margin:8px 0 0">${esc(p.description)}</p></div>` : ''}
        ${p.lat != null ? `<div class="card pad col" style="gap:10px">
          <div class="row between"><span class="col" style="gap:2px"><b>📍 موقع ${p.type === 'phone' ? 'الهاتف' : 'السيارة'}</b><span class="muted small">${esc(p.city || '')} · موقع تقريبي (ضمن 1 كم)</span></span>
          <a class="btn ghost" href="https://www.google.com/maps?q=${p.lat},${p.lng}" target="_blank" rel="noopener" style="width:auto;height:38px;padding:0 14px">الاتجاهات</a></div>
          <div id="pmap" style="height:220px;border-radius:14px;overflow:hidden;background:#EEF1F5"></div></div>` : ''}
        ${p.seller_name ? `<button class="btn ghost" id="reportBtn" style="height:40px;color:#B91C1C">🚩 الإبلاغ عن هذا العرض</button>` : ''}
        ${p.image_credit ? `<a class="muted" style="font-size:11px;text-align:center;opacity:.6" href="${esc(p.image_credit)}" target="_blank" rel="noopener">الصورة توضيحية · المصدر</a>` : ''}
        ${s.whatsapp ? `<a class="btn ghost" href="https://wa.me/${esc(String(s.whatsapp).replace(/\D/g, ''))}?text=${encodeURIComponent('استفسار عن: ' + p.name)}" target="_blank" rel="noopener">${icon.wa} استفسار عبر واتساب</a>` : ''}
      </div>
      ${p.status === 'active' ? `<div class="buybar"><div class="col" style="gap:0"><span class="muted small" id="bbLabel"></span><b style="font-size:19px" id="bbVal">—</b><span class="muted small" id="bbSub"></span></div>
        <button class="btn accent" id="buy" style="flex:1">${p.installment_allowed ? 'اطلب بالأقساط' : 'اشترِ الآن'}</button></div>` : ''}`;

    $('#backBtn').onclick = () => (history.length > 1 ? history.back() : (location.hash = '#/'));
    const rb = $('#reportBtn');
    if (rb) rb.onclick = () => sheet(`<span class="h2">الإبلاغ عن العرض</span>
      <p class="muted" style="margin:0">سيراجع فريقنا البلاغ، ويُخفى العرض إن خالف الشروط.</p>
      <select class="input" id="rr"><option>محتوى أو صور غير لائقة</option><option>احتيال أو عرض وهمي</option><option>معلومات أو سعر مضلل</option><option>العرض مباع أو غير متوفر</option><option>سبب آخر</option></select>
      <textarea class="input" id="rt" rows="3" maxlength="250" style="height:auto;padding:12px" placeholder="تفاصيل إضافية (اختياري)"></textarea>
      <button class="btn" id="rgo" style="background:#DC2626;color:#fff">إرسال البلاغ</button>`, (el, close) => {
      $('#rgo', el).onclick = async () => {
        const reason = $('#rr', el).value + ($('#rt', el).value.trim() ? ' — ' + $('#rt', el).value.trim() : '');
        try { await api(`/products/${p.id}/report`, { method: 'POST', body: { reason } }); close(); toast('شكراً، وصل بلاغك للإدارة'); } catch (e) { toast(e.message); }
      };
    });
    if (p.lat != null && $('#pmap')) {
      makeMap($('#pmap'), [p.lat, p.lng], 14, { scrollWheelZoom: false }).then(({ L, map }) => {
        L.circle([p.lat, p.lng], { radius: 1000, color: '#F59E0B', weight: 2, fillColor: '#F59E0B', fillOpacity: 0.18 }).addTo(map);
      }).catch(() => { const m = $('#pmap'); if (m) m.remove(); });
    }
    const gal = $('#gal'); const gc = $('#gc');
    if (gal && gc) gal.addEventListener('scroll', debounce(() => { gc.textContent = `${Math.round(Math.abs(gal.scrollLeft) / gal.clientWidth) + 1} / ${images.length}`; }, 50));
    if (p.status !== 'active') return;

    let quote = null;
    const paint = () => {
      view.querySelectorAll('[data-plan]').forEach((b) => b.classList.toggle('on', b.dataset.plan === st.plan));
      view.querySelectorAll('[data-down]').forEach((b) => b.classList.toggle('on', Number(b.dataset.down) === st.down));
      view.querySelectorAll('[data-months]').forEach((b) => b.classList.toggle('on', Number(b.dataset.months) === st.months));
      $('#instOpts').style.display = st.plan === 'installment' ? '' : 'none';
      $('#buy').textContent = st.plan === 'installment' ? 'اطلب بالأقساط' : 'اشترِ الآن';
    };
    const refresh = async () => {
      paint();
      try {
        quote = await api('/quote', { method: 'POST', body: { productId: p.id, plan: st.plan, downPercent: st.down, months: st.months, code: st.code || undefined } });
        const disc = Number(quote.discount) > 0 ? `<div class="col" style="gap:2px"><span class="muted small">الخصم</span><b class="ok">− ${money(quote.discount)}</b></div>` : '';
        $('#sum').innerHTML = st.plan === 'installment'
          ? `<div class="col" style="gap:2px"><span class="muted small">المقدّم (من المحفظة)</span><b>${money(quote.down)}</b></div>
             <div class="col" style="gap:2px"><span class="muted small">الإجمالي بالأقساط</span><b>${money(quote.total)}</b></div>${disc}
             <div class="col" style="gap:2px"><span class="muted small">الفائدة على المدة كاملة</span><b>${quote.rate ? quote.rate + '%' : 'بدون فوائد'}</b></div>`
          : `<div class="col" style="gap:2px"><span class="muted small">السعر</span><b>${money(quote.price)}</b></div>${disc}
             <div class="col" style="gap:2px"><span class="muted small">المطلوب من المحفظة</span><b>${money(quote.total)}</b></div>`;
        $('#bbLabel').textContent = st.plan === 'installment' ? 'القسط الشهري' : 'الإجمالي';
        $('#bbVal').textContent = st.plan === 'installment' ? money(quote.monthly) : money(quote.total);
        $('#bbSub').textContent = st.plan === 'installment' ? `× ${quote.months} شهر` : '';
      } catch (e) {
        if (st.code) { $('#codeMsg').className = 'small err'; $('#codeMsg').textContent = e.message; st.code = ''; return refresh(); }
        toast(e.message);
      }
    };
    view.querySelectorAll('[data-plan]').forEach((b) => b.onclick = () => { st.plan = b.dataset.plan; refresh(); });
    view.querySelectorAll('[data-down]').forEach((b) => b.onclick = () => { st.down = Number(b.dataset.down); refresh(); });
    view.querySelectorAll('[data-months]').forEach((b) => b.onclick = () => { st.months = Number(b.dataset.months); refresh(); });
    $('#applyCode').onclick = async () => {
      st.code = $('#code').value.trim().toUpperCase();
      $('#codeMsg').className = 'small'; $('#codeMsg').textContent = '';
      await refresh();
      if (st.code && quote && Number(quote.discount) > 0) { $('#codeMsg').className = 'small ok'; $('#codeMsg').textContent = `تم تطبيق الخصم: ${money(quote.discount)}`; }
    };
    $('#buy').onclick = () => {
      if (needLogin()) return;
      if (!quote) return;
      const bal = Number(state.user ? state.user.balance : 0);
      sheet(`<span class="h2">تأكيد الطلب</span>
        <div><div class="kv"><span class="muted">المنتج</span><b>${esc(p.name)}</b></div>
        ${Number(quote.discount) > 0 ? `<div class="kv"><span class="muted">الخصم (${esc(st.code)})</span><b class="ok">− ${money(quote.discount)}</b></div>` : ''}
        ${st.plan === 'installment' ? `<div class="kv"><span class="muted">الدفعة الأولى</span><b>${money(quote.down)}</b></div>
        <div class="kv"><span class="muted">القسط الشهري</span><b>${money(quote.monthly)} × ${quote.months}</b></div>` : ''}
        <div class="kv"><span class="muted">يُخصم الآن من محفظتك</span><b>${money(quote.down)}</b></div>
        <div class="kv"><span class="muted">رصيدك الحالي</span><b class="${bal >= Number(quote.down) ? 'ok' : 'err'}">${money(bal)}</b></div></div>
        ${bal < Number(quote.down) ? `<p class="muted" style="margin:0">${esc(s.topup_message)}</p>` : ''}
        <p class="muted small" style="margin:0">${st.plan === 'installment' ? 'يُراجع الطلب من الإدارة، وفي حال الرفض يُعاد المقدّم لمحفظتك كاملاً.' : ''}</p>
        <button class="btn accent" id="confirm" ${bal < Number(quote.down) ? 'disabled' : ''}>تأكيد ودفع ${money(quote.down)}</button>
        ${bal < Number(quote.down) && s.whatsapp ? `<a class="btn ghost" target="_blank" rel="noopener" href="https://wa.me/${esc(String(s.whatsapp).replace(/\D/g, ''))}?text=${encodeURIComponent('أريد شحن محفظتي — حسابي: ' + (state.user ? (state.user.phone || state.user.email) + ' (رقم ' + state.user.id + ')' : ''))}">${icon.wa} اطلب شحن المحفظة</a>` : ''}`,
      (el, close) => {
        const c = $('#confirm', el); if (!c) return;
        c.onclick = async () => {
          c.disabled = true; c.textContent = 'جارٍ التنفيذ…';
          try {
            await api('/orders', { method: 'POST', body: { productId: p.id, plan: st.plan, downPercent: st.down, months: st.months, code: st.code || undefined } });
            await refreshMe(); close(); toast(st.plan === 'installment' ? 'تم إرسال طلبك، بانتظار موافقة الإدارة' : 'تم الشراء بنجاح'); location.hash = '#/orders';
          } catch (e) { toast(e.message); c.disabled = false; c.textContent = 'تأكيد'; }
        };
      });
    };
    refresh();
  }

  /* ---------- المحفظة ---------- */
  const txLabel = { topup: ['شحن من الإدارة', 't-green'], deduct: ['خصم من الإدارة', 't-red'], purchase: ['شراء', 't-blue'], down_payment: ['دفعة أولى', 't-blue'], installment: ['تسديد قسط', 't-amber'], refund: ['استرجاع', 't-green'] };
  async function wallet() {
    if (needLogin()) return;
    const w = await api('/wallet'); const s = state.settings;
    view.innerHTML = `<div class="pad col" style="gap:16px">
      <span class="h1">المحفظة</span>
      <div class="hero"><span style="color:#94A3B8;font-size:13px">رصيدك الحالي</span><span class="big">${money(w.balance)}</span>
        <span style="color:#CBD5E1;font-size:13px;line-height:1.7">🔒 ${esc(s.topup_message)}</span>
        ${s.whatsapp ? `<a class="btn accent" target="_blank" rel="noopener" href="https://wa.me/${esc(String(s.whatsapp).replace(/\D/g, ''))}?text=${encodeURIComponent('أريد شحن محفظتي — حسابي: ' + (state.user ? (state.user.phone || state.user.email) + ' (رقم ' + state.user.id + ')' : ''))}">${icon.wa} طلب شحن عبر واتساب</a>` : ''}
      </div>
      <span class="h2">سجل الحركات</span>
      <div class="card" style="padding:0 16px">${w.transactions.length ? w.transactions.map((t) => {
        const [lbl, cls] = txLabel[t.type] || [t.type, 't-gray']; const plus = Number(t.amount) > 0;
        return `<div class="txrow"><span class="dot ${cls}">${plus ? '+' : '−'}</span><div class="col" style="flex:1;gap:0;min-width:0"><b style="font-size:14px">${esc(lbl)}</b>
          <span class="muted small" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t.note || '')}</span><span class="muted small">${new Date(t.created_at).toLocaleString('ar-IQ')}</span></div>
          <div class="col" style="align-items:flex-end;gap:0"><b class="${plus ? 'ok' : 'err'}">${plus ? '+' : ''}${money(t.amount)}</b><span class="muted small">الرصيد ${money(t.balance_after)}</span></div></div>`;
      }).join('') : '<div class="empty">لا توجد حركات بعد</div>'}</div></div>`;
  }

  /* ---------- الطلبات والأقساط ---------- */
  const orderStatus = { pending: ['بانتظار الموافقة', 't-amber'], active: ['منتظم', 't-green'], paid: ['مدفوع', 't-blue'], delivered: ['تم التسليم', 't-green'], completed: ['مكتمل', 't-green'], rejected: ['مرفوض', 't-red'], cancelled: ['ملغي', 't-gray'] };
  async function orders() {
    if (needLogin()) return;
    const list = await api('/orders');
    view.innerHTML = `<div class="pad col" style="gap:14px"><span class="h1">أقساطي وطلباتي</span>
      ${list.length ? list.map((o) => {
        const [lbl, cls] = orderStatus[o.status] || [o.status, 't-gray'];
        const pct = o.months ? Math.round(o.paid_count * 100 / o.months) : 100;
        return o.plan === 'installment' && ['active', 'completed'].includes(o.status) ? `
        <a class="hero" href="#/orders/${o.id}"><div class="row between"><div class="row"><div style="width:56px;height:44px;border-radius:12px;overflow:hidden" class="ph">${img(o.images[0], '', o.type)}</div>
          <div class="col" style="gap:0"><b>${esc(o.product_name)}</b><span style="color:#94A3B8;font-size:12px">عقد رقم ${o.id}</span></div></div><span class="tag ${cls}">${lbl}</span></div>
          <div class="col" style="gap:2px"><span style="color:#94A3B8;font-size:12px">المبلغ المتبقي</span><span class="big" style="font-size:26px">${money(o.remaining)}</span></div>
          <div class="col" style="gap:6px"><div class="bar"><i style="width:${pct}%"></i></div><div class="row between" style="font-size:12px;color:#CBD5E1"><span>تم دفع ${o.paid_count} من ${o.months} قسطاً</span><span>${pct}%</span></div></div>
          ${o.next_installment ? `<div class="row between" style="background:#1E293B;border-radius:14px;padding:12px"><div class="col" style="gap:0"><span style="color:#94A3B8;font-size:12px">القسط القادم · ${new Date(o.next_installment.due_date).toLocaleDateString('ar-IQ')}</span><b>${money(o.next_installment.amount)}</b></div><span class="tag" style="background:var(--accent);color:var(--ink)">التفاصيل</span></div>` : ''}
        </a>` : `
        <div class="card row" style="padding:12px;align-items:center"><div style="width:64px;height:52px;border-radius:12px;overflow:hidden;flex-shrink:0" class="ph">${img(o.images[0], '', o.type)}</div>
          <div class="col" style="flex:1;gap:2px;min-width:0"><b class="name" style="font-size:14px">${esc(o.product_name)}</b><span class="muted small">${o.plan === 'cash' ? 'نقداً' : `أقساط ${o.months} شهر`} · ${money(o.total)}</span>
          ${o.admin_note ? `<span class="muted small">ملاحظة: ${esc(o.admin_note)}</span>` : ''}</div><span class="tag ${cls}">${lbl}</span></div>`;
      }).join('') : '<div class="empty">لا توجد طلبات بعد<br><br><a class="btn" href="#/" style="width:auto">تصفّح المنتجات</a></div>'}</div>`;
  }

  async function orderDetail(id) {
    if (needLogin()) return;
    const [list, inst] = await Promise.all([api('/orders'), api(`/orders/${id}/installments`)]);
    const o = list.find((x) => String(x.id) === String(id)); if (!o) throw new Error('غير موجود');
    const firstUnpaid = inst.find((i) => !i.paid_at);
    const today = new Date().toISOString().slice(0, 10);
    view.innerHTML = `<div class="pad col" style="gap:14px">
      <div class="row"><a class="iconbtn" href="#/orders" aria-label="رجوع">${icon.back}</a><span class="h2">${esc(o.product_name)}</span></div>
      <div class="card row between" style="padding:16px"><div class="col" style="gap:2px"><span class="muted small">رصيد المحفظة</span><b>${money(state.user.balance)}</b></div>
        <div class="col" style="gap:2px;align-items:flex-end"><span class="muted small">المتبقي</span><b>${money(o.remaining)}</b></div></div>
      <span class="h2">جدول الأقساط</span>
      <div class="card" style="padding:0 16px">${inst.map((i) => {
        const paid = !!i.paid_at; const late = !paid && i.due_date.slice(0, 10) < today; const next = firstUnpaid && firstUnpaid.id === i.id;
        return `<div class="txrow"><span class="dot ${paid ? 't-green' : next ? 't-amber' : late ? 't-red' : 't-gray'}">${i.n}</span>
          <div class="col" style="flex:1;gap:0"><b style="font-size:14px">${new Date(i.due_date).toLocaleDateString('ar-IQ', { year: 'numeric', month: 'long', day: 'numeric' })}</b><span class="muted small">${money(i.amount)}</span></div>
          ${paid ? '<span class="tag t-green">مدفوع</span>' : next && o.status === 'active' ? `<button class="btn accent" style="width:auto;height:40px" data-pay="${i.id}" data-amt="${i.amount}">ادفع</button>` : `<span class="tag ${late ? 't-red' : 't-gray'}">${late ? 'متأخر' : 'قادم'}</span>`}</div>`;
      }).join('')}</div></div>`;
    view.querySelectorAll('[data-pay]').forEach((b) => b.onclick = () => sheet(`<span class="h2">تسديد القسط</span>
      <p class="muted" style="margin:0">سيُخصم ${money(b.dataset.amt)} من محفظتك (رصيدك ${money(state.user.balance)}).</p>
      <button class="btn accent" id="okPay">تأكيد الدفع</button>`, (el, close) => {
        $('#okPay', el).onclick = async (e) => {
          e.target.disabled = true;
          try { await api(`/installments/${b.dataset.pay}/pay`, { method: 'POST' }); await refreshMe(); close(); toast('تم تسديد القسط'); orderDetail(id); }
          catch (err) { toast(err.message); e.target.disabled = false; }
        };
      }));
  }

  /* ---------- الحساب ---------- */
  const govOptions = (sel) => `<option value="">اختر المحافظة</option>` + (state.settings.governorates || [])
    .map((g) => `<option value="${esc(g)}" ${g === sel ? 'selected' : ''}>${esc(g)}</option>`).join('');
  const avatarHtml = (u, size) => safeUrl(u.avatar)
    ? `<img src="${esc(safeUrl(u.avatar))}" alt="" style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover;display:block">`
    : `<div class="dot t-blue" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .4)}px">${esc((u.name || '?').slice(0, 1))}</div>`;

  // تصغير الصورة على الجهاز قبل الرفع (512px JPEG) — أسرع وأخف على الإنترنت
  function shrinkImage(file, max = 512) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file); const im = new Image();
      im.onload = () => {
        const k = Math.min(1, max / Math.max(im.width, im.height));
        const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        // WebP أصغر بنحو 30% من JPEG؛ إن لم يدعمه المتصفح نرجع لـ JPEG
        c.toBlob((b) => {
          if (b && b.type === 'image/webp') return resolve(b);
          c.toBlob((j) => (j ? resolve(j) : reject(new Error('تعذّر قراءة الصورة'))), 'image/jpeg', 0.85);
        }, 'image/webp', 0.8);
      };
      im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('الملف ليس صورة صالحة')); };
      im.src = url;
    });
  }

  const rowIcon = {
    user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>',
    phone: '<svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
    lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    doc: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg>',
    eye: '<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
    wallet: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M16 15h2"/></svg>',
    list: '<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>'
  };
  const chev = '<svg viewBox="0 0 24 24" class="chev"><path d="M15 6l-6 6 6 6"/></svg>';
  const srow = (id, ic, title, sub, end) => `<button class="srow" id="${id}"><span class="sic">${rowIcon[ic]}</span>
    <span class="col" style="gap:2px;flex:1;min-width:0;text-align:right"><b>${title}</b>${sub ? `<span class="muted small">${sub}</span>` : ''}</span>${end || chev}</button>`;

  async function account() {
    if (needLogin()) return;
    await refreshMe(); const u = state.user; const s = state.settings;
    const verified = u.phone && u.phone_verified;
    const phoneBadge = !u.phone ? '<span class="tag t-amber">أضف رقمك</span>' : verified ? '<span class="tag t-green">✓ موثّق</span>' : '<span class="tag t-red">غير موثّق</span>';
    view.innerHTML = `<div class="pad col" style="gap:14px"><span class="h1">حسابي</span>
      <div class="card row" style="padding:16px;gap:14px">
        <button id="avBtn" aria-label="تغيير الصورة" style="position:relative;border:0;background:none;padding:0;cursor:pointer;flex-shrink:0">
          ${avatarHtml(u, 64)}
          <span style="position:absolute;bottom:-2px;left:-2px;width:26px;height:26px;border-radius:50%;background:var(--accent);display:grid;place-items:center;border:2px solid #fff">
            <svg viewBox="0 0 24 24" style="width:14px;height:14px;stroke:var(--ink)"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg></span>
        </button>
        <input type="file" id="avFile" accept="image/*" hidden>
        <div class="col" style="gap:2px;min-width:0;flex:1"><b>${esc(u.name)}</b>
          <span class="muted" dir="ltr" style="text-align:right">${esc(u.phone || u.email || '')}</span>
          ${u.city ? `<span class="muted small">${icon.pin} ${esc(u.city)}</span>` : ''}</div>
      </div>

      <div class="sec">معلوماتي</div>
      <div class="card" style="padding:0 14px">
        ${srow('rName', 'user', 'الاسم', esc(u.name))}
        ${srow('rPhone', 'phone', 'رقم الهاتف', `<span dir="ltr">${esc(u.phone || 'لم يُضف بعد')}</span>`, `${phoneBadge}${chev}`)}
        <label class="srow" style="cursor:default"><span class="sic">${icon.pin.replace('style="width:14px;height:14px"', '')}</span>
          <span class="col" style="gap:6px;flex:1;min-width:0"><b>المحافظة</b>
          <select class="input" id="govSel" style="height:44px">${govOptions(u.city)}</select></span></label>
      </div>

      <div class="card" style="padding:0 14px">
        ${srow('rWallet', 'wallet', 'المحفظة', '', `<b>${money(u.balance)}</b>${chev}`)}
        ${srow('rOrders', 'list', 'طلباتي وأقساطي', '')}
        ${srow('rSell', 'doc', 'اعرض سيارتك أو هاتفك للبيع', 'عروضي في المتجر')}
        ${s.whatsapp ? srow('rWa', 'phone', 'تواصل مع الدعم', 'واتساب') : ''}
        ${u.role === 'admin' ? srow('rAdmin', 'lock', 'لوحة التحكم', '') : ''}
      </div>

      <div class="sec">إعدادات التطبيق</div>
      <div class="card" style="padding:0 14px">
        ${srow('rAbout', 'info', 'حول التطبيق وصاحبه', 'معلومات التطبيق · التواصل')}
        ${srow('rPass', 'lock', u.has_password ? 'تغيير كلمة المرور' : 'تعيين كلمة مرور', 'تحديث كلمة المرور الخاصة بك')}
        ${srow('rTerms', 'doc', 'شروط الاستخدام', 'عرض الشروط والأحكام')}
        ${srow('rPrivacy', 'eye', 'الخصوصية', 'كيف نحمي بياناتك')}
      </div>

      <button class="btn accent" id="lo">تسجيل الخروج</button>
      <button class="btn ghost" id="loAll" style="color:var(--red)">تسجيل الخروج من كل الأجهزة</button></div>`;

    const go = (id, fn) => { const el = $('#' + id); if (el) el.onclick = fn; };
    go('rWallet', () => (location.hash = '#/wallet'));
    go('rOrders', () => (location.hash = '#/orders'));
    go('rSell', () => (location.hash = '#/sell'));
    go('rWa', () => window.open(`https://wa.me/${String(s.whatsapp).replace(/\D/g, '')}`, '_blank', 'noopener'));
    go('rAdmin', () => (location.href = '/admin'));
    go('rAbout', () => (location.hash = '#/about'));
    go('rTerms', () => (location.hash = '#/terms'));
    go('rPrivacy', () => (location.hash = '#/privacy'));
    $('#lo').onclick = () => { logout(); toast('تم تسجيل الخروج'); };
    $('#loAll').onclick = async () => { await api('/auth/logout-all', { method: 'POST' }).catch(() => {}); logout(); };

    // المحافظة: تُحفظ مباشرة عند الاختيار
    $('#govSel').onchange = async (e) => {
      try { state.user = await api('/me', { method: 'PUT', body: { city: e.target.value } }); toast(e.target.value ? 'تم حفظ المحافظة: ' + e.target.value : 'تم'); account(); }
      catch (err) { toast(err.message); e.target.value = u.city || ''; }
    };

    // الاسم
    go('rName', () => sheet(`<span class="h2">تعديل الاسم</span>
      <form id="nf" class="col" style="gap:12px"><input class="input" name="name" required minlength="2" maxlength="80" value="${esc(u.name)}" autocomplete="name">
      <button class="btn accent">حفظ</button></form>`, (el, close) => {
      $('#nf', el).onsubmit = async (e) => {
        e.preventDefault();
        try { state.user = await api('/me', { method: 'PUT', body: { name: e.target.name.value } }); close(); toast('تم حفظ الاسم'); account(); } catch (err) { toast(err.message); }
      };
    }));

    // رقم الهاتف + توثيق OTP
    go('rPhone', () => {
      const locked = u.is_review || u.role === 'admin';
      if (locked && verified) return toast('هذا الرقم ثابت وموثّق');
      sheet(`<span class="h2">${u.phone ? (verified ? 'تغيير رقم الهاتف' : 'توثيق رقم الهاتف') : 'إضافة رقم الهاتف'}</span>
        <p class="muted small" style="margin:0">نرسل لك رمز تحقق (OTP) على واتساب للتأكد أن الرقم لك.</p>
        <form id="phf" class="col" style="gap:12px">
          <label class="field">رقم الهاتف<input class="input" name="phone" required inputmode="tel" placeholder="07xxxxxxxxx" dir="ltr"
            value="${esc(verified ? '' : (u.phone || ''))}" autocomplete="tel" ${locked ? 'readonly style="background:#F1F5F9"' : ''}></label>
          <label class="field" id="otpWrap" style="display:none">رمز التحقق<input class="input" name="code" inputmode="numeric" maxlength="6" dir="ltr" autocomplete="one-time-code" style="letter-spacing:6px;text-align:center;font-size:20px"></label>
          <button class="btn accent" id="phBtn">إرسال رمز التحقق</button>
          <button type="button" class="btn ghost" id="resend" style="display:none">إعادة إرسال الرمز</button>
        </form>`, (el, close) => {
        let sent = false; const btn = $('#phBtn', el);
        const send = async () => {
          await api('/me/phone-otp', { method: 'POST', body: { phone: $('[name=phone]', el).value } });
          sent = true; $('#otpWrap', el).style.display = ''; $('[name=code]', el).required = true; $('[name=code]', el).focus();
          $('[name=phone]', el).readOnly = true; btn.textContent = 'تأكيد الرمز'; $('#resend', el).style.display = '';
          toast('أرسلنا الرمز على واتساب');
        };
        $('#resend', el).onclick = async () => { try { await send(); } catch (err) { toast(err.message); } };
        $('#phf', el).onsubmit = async (e) => {
          e.preventDefault(); btn.disabled = true;
          try {
            if (!sent) await send();
            else { state.user = await api('/me/phone-verify', { method: 'POST', body: { phone: e.target.phone.value, code: e.target.code.value } }); close(); toast('تم توثيق رقمك ✓'); account(); }
          } catch (err) { toast(err.message); }
          btn.disabled = false;
        };
      });
    });

    // كلمة المرور
    go('rPass', () => {
      if (u.is_review) return toast('كلمة مرور حساب المراجعة تُدار من الإدارة');
      sheet(`<span class="h2">${u.has_password ? 'تغيير كلمة المرور' : 'تعيين كلمة مرور'}</span>
        <form id="pwf" class="col" style="gap:12px">
          ${u.has_password ? '<label class="field">كلمة المرور الحالية<input class="input" name="current" type="password" required autocomplete="current-password"></label>' : '<p class="muted small" style="margin:0">بعدها تقدر تدخل برقم هاتفك وكلمة المرور بدل Google.</p>'}
          <label class="field">كلمة المرور الجديدة<input class="input" name="password" type="password" required minlength="6" autocomplete="new-password"></label>
          <label class="field">تأكيد كلمة المرور<input class="input" name="confirm" type="password" required minlength="6" autocomplete="new-password"></label>
          <button class="btn accent">حفظ</button>
        </form>`, (el, close) => {
        $('#pwf', el).onsubmit = async (e) => {
          e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
          if (d.password !== d.confirm) return toast('كلمتا المرور غير متطابقتين');
          try {
            const r = await api('/me/password', { method: 'POST', body: { current: d.current, password: d.password } });
            state.token = r.token; state.user = r.user; localStorage.setItem('token', r.token);
            close(); toast('تم تغيير كلمة المرور'); account();
          } catch (err) { toast(err.message); }
        };
      });
    });

    // الصورة: اختيار صورة جديدة أو حذف الحالية
    const pick = () => $('#avFile').click();
    $('#avBtn').onclick = () => u.avatar ? sheet(`<span class="h2">صورة الحساب</span>
        <button class="btn" id="avNew">اختيار صورة جديدة</button><button class="btn ghost" id="avDel" style="color:var(--red)">حذف الصورة</button>`, (el, close) => {
        $('#avNew', el).onclick = () => { close(); pick(); };
        $('#avDel', el).onclick = async () => { try { await api('/me/avatar', { method: 'DELETE' }); close(); toast('تم حذف الصورة'); account(); } catch (e) { toast(e.message); } };
      }) : pick();
    $('#avFile').onchange = async (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      try {
        toast('جارٍ رفع الصورة…');
        const blob = await shrinkImage(f);
        const res = await fetch('/api/me/avatar', { method: 'POST', headers: { 'Content-Type': blob.type || 'image/jpeg', Authorization: 'Bearer ' + state.token }, body: blob });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || 'تعذّر رفع الصورة');
        toast('تم تحديث الصورة'); account();
      } catch (err) { toast(err.message); }
    };
  }

  /* ---------- الخريطة (Leaflet + MapTiler، وبديلها OpenStreetMap) ---------- */
  let leafletP = null;
  function loadLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (!leafletP) leafletP = new Promise((ok, fail) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(css);
      const js = document.createElement('script'); js.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      js.onload = () => ok(window.L); js.onerror = () => { leafletP = null; fail(new Error('تعذّر تحميل الخريطة')); };
      document.head.appendChild(js);
    });
    return leafletP;
  }
  const BAGHDAD = [33.3152, 44.3661];
  async function makeMap(el, center, zoom, opts = {}) {
    const L = await loadLeaflet();
    const map = L.map(el, { zoomControl: true, attributionControl: true, ...opts }).setView(center, zoom);
    const key = state.settings.maptiler_key;
    if (key) {
      L.tileLayer(`https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}.png?key=${encodeURIComponent(key)}`, {
        maxZoom: 19, attribution: '© MapTiler © OpenStreetMap contributors' }).addTo(map);
    } else {
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(map);
    }
    setTimeout(() => map.invalidateSize(), 200);
    return { L, map };
  }
  const pinIcon = (L) => L.divIcon({ className: '', iconSize: [34, 44], iconAnchor: [17, 42],
    html: '<svg width="34" height="44" viewBox="0 0 34 44"><path d="M17 1C8.2 1 1 8 1 16.8 1 28.5 17 43 17 43s16-14.5 16-26.2C33 8 25.8 1 17 1z" fill="#F59E0B" stroke="#0B1220" stroke-width="2"/><circle cx="17" cy="17" r="6" fill="#0B1220"/></svg>' });

  /* ---------- عروضي: المستخدم يعرض سيارته/هاتفه للبيع ---------- */
  const apprTag = (l) => l.status === 'sold' ? '<span class="tag t-blue">مباع</span>'
    : l.approval === 'pending' ? '<span class="tag t-amber">بانتظار موافقة الإدارة</span>'
    : l.approval === 'rejected' ? '<span class="tag t-red">مرفوض</span>'
    : l.approval === 'withdrawn' ? '<span class="tag t-gray">مسحوب</span>'
    : l.status === 'active' ? '<span class="tag t-green">ظاهر في المتجر</span>' : '<span class="tag t-gray">مخفي</span>';

  async function myListings() {
    if (!state.token) { location.hash = '#/login'; return; }
    view.innerHTML = `<div class="pad col" style="gap:14px">
      <div class="row"><button class="iconbtn" id="backBtn" aria-label="رجوع">${icon.back}</button><span class="h2">عروضي للبيع</span></div>
      <a class="btn accent" href="#/sell/new">+ اعرض سيارة أو هاتف للبيع</a>
      <p class="muted small" style="margin:0">يظهر عرضك في المتجر بعد مراجعته وموافقة الإدارة عليه. أضف صوراً واضحة وسعراً حقيقياً.</p>
      <div id="ml" class="col" style="gap:10px"><div class="skel" style="height:96px"></div></div></div>`;
    $('#backBtn').onclick = () => (history.length > 1 ? history.back() : (location.hash = '#/account'));
    const items = await api('/my/listings');
    const ml = $('#ml'); if (!ml) return;
    ml.innerHTML = items.length ? items.map((l) => `<div class="card col" style="padding:12px;gap:10px">
      <div class="row" style="gap:12px;align-items:flex-start">
        <img src="${esc(safeUrl(l.images[0]) || placeholder(l.type))}" alt="" style="width:84px;height:64px;border-radius:12px;object-fit:cover;flex-shrink:0">
        <div class="col" style="gap:4px;flex:1;min-width:0"><b>${esc(l.name)}</b><span class="muted small">${esc([l.year, l.mileage, l.city].filter(Boolean).join(' · '))}</span>
          <div class="row between"><b>${money(l.price)}</b>${apprTag(l)}</div></div></div>
      ${l.approval === 'rejected' && l.reject_reason ? `<span class="small" style="color:#B91C1C">سبب الرفض: ${esc(l.reject_reason)}</span>` : ''}
      <div class="row" style="gap:8px">
        ${l.status === 'active' ? `<a class="btn ghost" style="height:40px" href="#/p/${l.id}">عرض</a>` : ''}
        ${l.status !== 'sold' ? `<a class="btn ghost" style="height:40px" href="#/sell/${l.id}">تعديل</a>` : ''}
        ${l.status === 'active' ? `<button class="btn ghost" style="height:40px" data-sold="${l.id}">تم البيع</button>` : ''}
        <button class="btn ghost" style="height:40px;color:#B91C1C" data-rm="${l.id}">حذف</button></div></div>`).join('')
      : '<div class="card empty">لم تعرض شيئاً بعد</div>';
    ml.querySelectorAll('[data-sold]').forEach((b) => b.onclick = async () => { try { await api(`/my/listings/${b.dataset.sold}/sold`, { method: 'POST' }); toast('تم تعليمه كمباع'); myListings(); } catch (e) { toast(e.message); } });
    ml.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => sheet(`<span class="h2">حذف العرض؟</span><p class="muted" style="margin:0">سيختفي من المتجر نهائياً.</p>
      <button class="btn" id="okRm" style="background:#DC2626">حذف</button>`, (el, close) => {
      $('#okRm', el).onclick = async () => { try { await api('/my/listings/' + b.dataset.rm, { method: 'DELETE' }); close(); toast('تم الحذف'); myListings(); } catch (e) { toast(e.message); } };
    }));
  }

  async function listingForm(id) {
    if (!state.token) { location.hash = '#/login'; return; }
    let l = { type: state.tab === 'phone' ? 'phone' : 'car', images: [] };
    if (id !== 'new') { l = (await api('/my/listings')).find((x) => String(x.id) === String(id)); if (!l) { location.hash = '#/sell'; return; } }
    const imgs = [...(l.images || [])];
    const f = (name, label, attrs = '') => `<label class="col" style="gap:6px;flex:1;min-width:0"><b class="small">${label}</b><input class="input" name="${name}" value="${esc(l[name] ?? '')}" ${attrs}></label>`;
    view.innerHTML = `<div class="pad col" style="gap:14px;padding-bottom:40px">
      <div class="row"><button class="iconbtn" id="backBtn" aria-label="رجوع">${icon.back}</button><span class="h2">${id === 'new' ? 'عرض جديد للبيع' : 'تعديل العرض'}</span></div>
      <form id="lf" class="col" style="gap:12px">
        <div class="seg" id="ltype"><button type="button" data-t="car" class="${l.type !== 'phone' ? 'on' : ''}">${icon.car}سيارة</button><button type="button" data-t="phone" class="${l.type === 'phone' ? 'on' : ''}">${icon.phone}هاتف</button></div>
        <div class="col" style="gap:6px"><b class="small">الصور (حتى 10) — الأولى هي الرئيسية</b>
          <div id="limgs" class="row" style="gap:8px;flex-wrap:wrap"></div>
          <input type="file" id="lfile" accept="image/*" multiple hidden></div>
        ${f('name', 'الاسم والموديل *', 'required maxlength="120" placeholder="مثال: تويوتا كامري"')}
        <div class="row" style="gap:10px">${f('brand', 'الشركة', 'maxlength="60"')}${f('year', 'سنة الصنع', 'inputmode="numeric" maxlength="4"')}</div>
        <div class="row" style="gap:10px"><span id="mileWrap" style="flex:1">${f('mileage', l.type === 'phone' ? 'السعة' : 'العداد (كم)', 'maxlength="40"')}</span>${f('trim', l.type === 'phone' ? 'اللون / الحالة' : 'الفئة / المواصفة', 'maxlength="40"')}</div>
        <label class="col" style="gap:6px"><b class="small">المحافظة</b><select class="input" name="city">${govOptions(l.city || (state.user && state.user.city))}</select></label>
        ${f('price', 'السعر المطلوب ($) *', 'required inputmode="decimal"')}
        <div class="col" style="gap:6px"><b class="small">موقع المعروض *</b>
          <div id="lmap" style="height:260px;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;background:#EEF1F5"></div>
          <button type="button" class="btn ghost" id="lgeo">📍 تحديد موقعي الحالي</button>
          <span class="muted small" id="lgeoTxt">اضغط على الخريطة أو اسحب الدبوس لتحديد المكان بدقة</span>
          <span class="muted small">يظهر للمشترين موقع تقريبي (ضمن 1 كم تقريباً) وليس عنوانك الدقيق.</span></div>
        <label class="col" style="gap:6px"><b class="small">التفاصيل</b><textarea class="input" name="description" rows="5" maxlength="3000" style="height:auto;padding:12px" placeholder="الحالة، الصبغ، الحوادث، الملاحظات...">${esc(l.description || '')}</textarea></label>
        <button class="btn accent" id="lsave">${id === 'new' ? 'إرسال للمراجعة' : 'حفظ وإعادة الإرسال للمراجعة'}</button>
      </form></div>`;
    $('#backBtn').onclick = () => (location.hash = '#/sell');
    let type = l.type === 'phone' ? 'phone' : 'car';
    let geo = l.lat != null ? { lat: l.lat, lng: l.lng } : null;
    let mk = null, mp = null;
    const setGeo = (lat, lng, pan) => {
      geo = { lat: +(+lat).toFixed(6), lng: +(+lng).toFixed(6) };
      if (mp) {
        if (!mk) { mk = mp.L.marker([geo.lat, geo.lng], { draggable: true, icon: pinIcon(mp.L) }).addTo(mp.map); mk.on('dragend', () => { const p = mk.getLatLng(); setGeo(p.lat, p.lng, false); }); }
        else mk.setLatLng([geo.lat, geo.lng]);
        if (pan) mp.map.setView([geo.lat, geo.lng], 16);
      }
      showGeo();
    };
    const showGeo = () => { $('#lgeoTxt').innerHTML = geo ? '✅ تم تحديد الموقع — يمكنك سحب الدبوس لتعديله' : 'اضغط على الخريطة أو اسحب الدبوس لتحديد المكان بدقة'; };
    makeMap($('#lmap'), geo ? [geo.lat, geo.lng] : BAGHDAD, geo ? 16 : 11).then((m) => {
      mp = m;
      m.map.on('click', (e) => setGeo(e.latlng.lat, e.latlng.lng, false));
      if (geo) setGeo(geo.lat, geo.lng, false);
    }).catch(() => { $('#lmap').innerHTML = '<div class="empty small">تعذّر تحميل الخريطة — استخدم زر تحديد موقعي</div>'; });
    showGeo();
    $('#lgeo').onclick = () => {
      if (!navigator.geolocation) { toast('جهازك لا يدعم تحديد الموقع'); return; }
      const b = $('#lgeo'); b.disabled = true; b.textContent = 'جارٍ تحديد الموقع…';
      navigator.geolocation.getCurrentPosition((pos) => {
        b.disabled = false; b.textContent = '📍 إعادة تحديد موقعي';
        setGeo(pos.coords.latitude, pos.coords.longitude, true);
      }, (err) => {
        b.disabled = false; b.textContent = '📍 تحديد موقعي الحالي';
        toast(err.code === 1 ? 'اسمح للتطبيق باستخدام الموقع من إعدادات الهاتف' : 'تعذّر تحديد الموقع، فعّل GPS وحاول مجدداً');
      }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
    };
    view.querySelectorAll('#ltype button').forEach((b) => b.onclick = () => {
      type = b.dataset.t; view.querySelectorAll('#ltype button').forEach((x) => x.classList.toggle('on', x === b));
      $('#mileWrap b').textContent = type === 'phone' ? 'السعة' : 'العداد (كم)';
    });
    const paint = () => {
      $('#limgs').innerHTML = imgs.map((u, i) => `<div style="position:relative;width:86px;height:86px"><img src="${esc(u)}" alt="" style="width:86px;height:86px;object-fit:cover;border-radius:12px;${i ? '' : 'outline:2.5px solid var(--accent)'}">
        <button type="button" data-x="${i}" aria-label="حذف" style="position:absolute;top:-6px;left:-6px;width:24px;height:24px;border-radius:50%;border:0;background:#0B1220;color:#fff">×</button></div>`).join('')
        + (imgs.length < 10 ? `<button type="button" id="laddImg" style="width:86px;height:86px;border-radius:12px;border:1.5px dashed #94A3B8;background:#fff;font-size:26px;color:#64748B">+</button>` : '');
      $('#limgs').querySelectorAll('[data-x]').forEach((b) => b.onclick = () => { imgs.splice(Number(b.dataset.x), 1); paint(); });
      const add = $('#laddImg'); if (add) add.onclick = () => $('#lfile').click();
    };
    paint();
    $('#lfile').onchange = async (e) => {
      const files = [...e.target.files].slice(0, 10 - imgs.length); e.target.value = '';
      for (const file of files) {
        try {
          toast('جارٍ رفع الصورة…');
          const [blob, thumb] = await Promise.all([shrinkImage(file, 1280), shrinkImage(file, 400)]);
          const res = await fetch('/api/me/images', { method: 'POST', headers: { 'Content-Type': blob.type, Authorization: 'Bearer ' + state.token }, body: blob });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(d.error || 'تعذّر رفع الصورة');
          // مصغّرة للقوائم (≈400px) — اختيارية
          fetch(d.url.replace('/img/', '/api/me/images/') + '/thumb', { method: 'POST', headers: { 'Content-Type': thumb.type, Authorization: 'Bearer ' + state.token }, body: thumb }).catch(() => {});
          imgs.push(d.url); paint();
        } catch (err) { toast(err.message); break; }
      }
    };
    $('#lf').onsubmit = async (e) => {
      e.preventDefault();
      if (!imgs.length) { toast('أضف صورة واحدة على الأقل'); return; }
      if (!geo) { toast('حدّد موقع المعروض أولاً'); $('#lgeo').scrollIntoView({ block: 'center' }); return; }
      const body = Object.fromEntries(new FormData(e.target)); body.type = type; body.images = imgs; body.lat = geo.lat; body.lng = geo.lng;
      const btn = $('#lsave'); btn.disabled = true;
      try {
        await api('/my/listings' + (id === 'new' ? '' : '/' + id), { method: id === 'new' ? 'POST' : 'PUT', body });
        toast('تم الإرسال — سيظهر في المتجر بعد موافقة الإدارة'); location.hash = '#/sell';
      } catch (err) { toast(err.message); btn.disabled = false; }
    };
  }

  /* ---------- حول التطبيق / الشروط / الخصوصية ---------- */
  function infoPage(kind) {
    const s = state.settings;
    const titles = { about: 'حول التطبيق وصاحبه', terms: 'شروط الاستخدام', privacy: 'سياسة الخصوصية' };
    const text = { about: s.about_text, terms: s.terms_text, privacy: s.privacy_text }[kind] || '';
    const wa = s.whatsapp ? String(s.whatsapp).replace(/\D/g, '') : '';
    view.innerHTML = `<div class="pad col" style="gap:14px">
      <div class="row"><button class="iconbtn" id="backBtn" aria-label="رجوع">${icon.back}</button><span class="h2">${titles[kind]}</span></div>
      ${kind === 'about' ? `<div class="hero" style="align-items:center;text-align:center">
        <img src="/icon-512.png" alt="" style="width:72px;height:72px;border-radius:20px">
        <span class="big" style="font-size:24px">${esc(s.app_name)}</span><span style="color:#CBD5E1">${esc(s.tagline || '')}</span></div>` : ''}
      <div class="card pad"><p style="white-space:pre-line;line-height:1.9;margin:0">${esc(text)}</p></div>
      ${kind === 'about' ? `<div class="card" style="padding:0 16px">
        ${s.owner_name ? `<div class="kv"><span class="muted">صاحب التطبيق</span><b>${esc(s.owner_name)}</b></div>` : ''}
        ${wa ? `<a class="kv" target="_blank" rel="noopener" href="https://wa.me/${esc(wa)}"><span>واتساب</span><span class="muted" dir="ltr">+${esc(wa)}</span></a>` : ''}
        ${s.support_phone ? `<a class="kv" href="tel:${esc(s.support_phone)}"><span>اتصل بنا</span><span class="muted" dir="ltr">${esc(s.support_phone)}</span></a>` : ''}
        <div class="kv"><span class="muted">الإصدار</span><b>1.0</b></div></div>` : ''}
      ${kind !== 'about' ? `<div class="card pad col" style="gap:10px">
        <span class="h2">حذف الحساب</span>
        <span class="muted small">يحذف اسمك ورقمك وبريدك وصورتك وكل بياناتك الشخصية نهائياً، ويُعطّل الحساب. تُحفظ سجلات المعاملات المالية مجهولة الهوية للالتزامات القانونية فقط.</span>
        ${state.token ? `<button class="btn" id="delAcc" style="background:#DC2626;color:#fff">حذف حسابي نهائياً</button>`
          : `<a class="btn ghost" href="/delete-account" style="text-align:center">طلب حذف الحساب</a>`}
        <a class="muted small" href="/privacy" target="_blank" rel="noopener" style="text-align:center">رابط سياسة الخصوصية · رابط حذف الحساب</a>
      </div>` : ''}
    </div>`;
    $('#backBtn').onclick = () => (history.length > 1 ? history.back() : (location.hash = state.token ? '#/account' : '#/login'));
    const del = $('#delAcc');
    if (del) del.onclick = () => {
      const needPw = !(state.user && state.user.has_password === false);
      const box = document.createElement('div');
      box.className = 'card pad col'; box.style.gap = '10px';
      box.innerHTML = `<b style="color:#DC2626">تأكيد الحذف — لا يمكن التراجع</b>
        ${needPw ? '<input class="input" id="dpw" type="password" placeholder="كلمة المرور (اتركها فارغة إن كنت تدخل عبر Google)">' : ''}
        <input class="input" id="dcf" placeholder='اكتب "حذف" للتأكيد'>
        <button class="btn" id="dgo" style="background:#DC2626;color:#fff">تأكيد الحذف</button>`;
      del.replaceWith(box);
      $('#dgo').onclick = async () => {
        try {
          await api('/me/delete', { method: 'POST', body: { password: ($('#dpw') || {}).value || '', confirm: $('#dcf').value } });
          toast('تم حذف حسابك نهائياً');
          logout(true); location.hash = '#/login';
        } catch (err) { toast(err.message); }
      };
    };
  }

  function authForm(isReg) {
    const st = state.settings;
    view.innerHTML = `<div class="pad col" style="gap:18px;min-height:100vh;justify-content:center;max-width:420px;margin:0 auto">
      <div class="col" style="align-items:center;gap:10px;text-align:center">
        <img src="/icon-512.png" alt="" style="width:84px;height:84px;border-radius:24px;box-shadow:0 10px 30px rgba(11,18,32,.18)">
        <span class="h1" style="font-size:26px">${esc(st.app_name)}</span>
        <span class="muted">${esc(st.tagline || '')}</span>
      </div>
      <div class="card col" style="padding:20px;gap:14px">
        <span class="h2" style="text-align:center">${isReg ? 'إنشاء حساب جديد' : 'تسجيل الدخول'}</span>
        <div id="gWrap" class="col" style="gap:12px;display:none">
          <button type="button" class="btn ghost" id="gNative" style="display:none;height:52px">${GOOGLE_ICON} المتابعة عبر Google</button>
          <div id="gBtn" style="display:flex;justify-content:center;min-height:44px"></div>
          <div class="row" style="gap:10px"><span style="flex:1;height:1px;background:var(--line)"></span><span class="muted small">أو برقم الهاتف</span><span style="flex:1;height:1px;background:var(--line)"></span></div>
        </div>
        <form id="f" class="col" style="gap:12px">
          ${isReg ? '<label class="field">الاسم الكامل<input class="input" name="name" required autocomplete="name"></label>' : ''}
          <label class="field">رقم الهاتف<input class="input" name="phone" required inputmode="tel" placeholder="07xxxxxxxxx" dir="ltr" autocomplete="tel"></label>
          ${isReg ? `<label class="field">المحافظة<select class="input" name="city" required>${govOptions('')}</select></label>` : ''}
          <label class="field">كلمة المرور<input class="input" name="password" type="password" required minlength="6" autocomplete="${isReg ? 'new-password' : 'current-password'}"></label>
          ${isReg && st.wa_otp ? '<label class="field" id="codeWrap" style="display:none">رمز التحقق المرسل على واتساب<input class="input" name="code" inputmode="numeric" maxlength="6" dir="ltr" autocomplete="one-time-code"></label>' : ''}
          <button class="btn">${isReg ? (st.wa_otp ? 'إرسال رمز التحقق' : 'إنشاء الحساب') : 'دخول'}</button>
        </form>
      </div>
      ${isReg ? '<p class="muted small" style="text-align:center;margin:0">بإنشاء حساب أنت توافق على <a href="#/terms" style="color:var(--ink);font-weight:600">شروط الاستخدام</a> و<a href="#/privacy" style="color:var(--ink);font-weight:600">سياسة الخصوصية</a></p>' : ''}
      <a href="${isReg ? '#/login' : '#/register'}" class="muted" style="text-align:center;padding:8px">${isReg ? 'لديك حساب؟ <b style="color:var(--ink)">سجّل الدخول</b>' : 'ليس لديك حساب؟ <b style="color:var(--ink)">أنشئ حساباً</b>'}</a>
    </div>`;
    setupGoogle();
    let otpSent = false;
    $('#f').onsubmit = async (e) => {
      e.preventDefault(); const btn = $('button', e.target); btn.disabled = true;
      try {
        const data = Object.fromEntries(new FormData(e.target));
        if (isReg && state.settings.wa_otp && !otpSent) {
          await api('/auth/otp', { method: 'POST', body: { phone: data.phone } });
          otpSent = true; $('#codeWrap').style.display = ''; $('[name=code]').required = true; $('[name=code]').focus();
          btn.textContent = 'تأكيد وإنشاء الحساب'; btn.disabled = false; toast('أرسلنا رمز التحقق على واتساب'); return;
        }
        const r = await api(isReg ? '/auth/register' : '/auth/login', { method: 'POST', body: data });
        state.token = r.token; state.user = r.user; localStorage.setItem('token', r.token);
        toast('أهلاً ' + r.user.name); location.hash = '#/';
      } catch (err) { toast(err.message); btn.disabled = false; }
    };
  }
  /* ---------- المتابعة عبر Google ---------- */
  const GOOGLE_ICON = '<svg viewBox="0 0 48 48" style="width:20px;height:20px;stroke:none"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 6.9-10.3 6.9-17.7z"/><path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.1 1.4-4.9 2.3-8.2 2.3-6.2 0-11.5-4.1-13.4-9.8l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>';

  async function loginWithGoogle(credential) {
    try {
      const r = await api('/auth/google', { method: 'POST', body: { credential } });
      state.token = r.token; state.user = r.user; localStorage.setItem('token', r.token);
      toast('أهلاً ' + r.user.name); location.hash = '#/';
    } catch (err) { toast(err.message); }
  }
  // يستدعيها تطبيق الأندرويد بعد تسجيل الدخول الأصلي
  window.onGoogleCredential = (token) => loginWithGoogle(token);
  window.onGoogleError = (msg) => { if (msg) toast(msg); };

  function setupGoogle() {
    const native = window.AndroidApp && typeof window.AndroidApp.googleSignIn === 'function' && window.AndroidApp.isGoogleAvailable && window.AndroidApp.isGoogleAvailable();
    const clientId = state.settings.google_client_id;
    if (native) {
      $('#gWrap').style.display = ''; $('#gNative').style.display = '';
      $('#gNative').onclick = () => window.AndroidApp.googleSignIn();
      return;
    }
    if (!clientId || /QassithaApp/.test(navigator.userAgent)) return; // داخل WebView بدون دعم أصلي: Google يمنع الدخول
    $('#gWrap').style.display = '';
    const render = () => {
      window.google.accounts.id.initialize({ client_id: clientId, callback: (r) => loginWithGoogle(r.credential), ux_mode: 'popup' });
      window.google.accounts.id.renderButton($('#gBtn'), { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', locale: 'ar', width: Math.min(360, $('#gBtn').clientWidth || 320) });
    };
    if (window.google && window.google.accounts) return render();
    const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true; sc.onload = render;
    document.head.appendChild(sc);
  }

  function login() { return authForm(false); }
  function register() { return authForm(true); }

  /* ---------- عام ---------- */
  function sheet(html, bind) {
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}<button class="btn ghost" data-close>إلغاء</button></div>`;
    const close = () => bg.remove();
    bg.onclick = (e) => { if (e.target === bg || e.target.hasAttribute('data-close')) close(); };
    document.body.appendChild(bg); bind && bind(bg, close);
  }
  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
  async function refreshMe() { if (!state.token) return; try { state.user = await api('/me'); } catch (_) { /* ignore */ } }

  (async () => {
    try {
      const b = await api('/bootstrap'); state.settings = b.settings; state.banners = b.banners;
    } catch (_) { view.innerHTML = '<div class="empty">تعذّر الاتصال بالخادم، تحقق من الإنترنت</div>'; return; }
    applyTheme(); await refreshMe();
    window.addEventListener('hashchange', router); router();
  })();
})();
