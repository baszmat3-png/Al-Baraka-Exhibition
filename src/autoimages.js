'use strict';
// جلب صور توضيحية للمنتجات من ويكيبيديا / ويكيميديا كومنز (صور برخص مفتوحة تسمح بالاستخدام التجاري مع ذكر المصدر)
const { query } = require('./db');

const UA = 'AlBarakaExhibition/1.0 (https://al-baraka-exhibition.onrender.com; installment car marketplace)';

// الاسم العربي (أطول تطابق أولاً) ← عنوان مقال ويكيبيديا الإنجليزية
const MAP = [
  ['تويوتا لاند كروزر برادو', 'Toyota Land Cruiser Prado'], ['تويوتا لاند كروزر', 'Toyota Land Cruiser'],
  ['تويوتا هايلوكس', 'Toyota Hilux'], ['تويوتا كامري', 'Toyota Camry'], ['تويوتا كورولا', 'Toyota Corolla'],
  ['تويوتا يارس', 'Toyota Yaris'], ['تويوتا هايلاندر', 'Toyota Highlander'], ['تويوتا أفالون', 'Toyota Avalon'],
  ['تويوتا هايس', 'Toyota HiAce'],
  ['شيفروليه تاهو', 'Chevrolet Tahoe'], ['شيفروليه ماليبو', 'Chevrolet Malibu'], ['شيفروليه كامارو', 'Chevrolet Camaro'],
  ['شيفروليه كروز', 'Chevrolet Cruze'], ['شيفروليه أفيو', 'Chevrolet Aveo'],
  ['لكزس LX', 'Lexus LX'], ['كاديلاك XT6', 'Cadillac XT6'],
  ['بي ام دبليو X5', 'BMW X5'], ['بي ام دبليو الفئة 7', 'BMW 7 Series'], ['بي ام دبليو الفئة 5', 'BMW 5 Series'],
  ['بي ام دبليو الفئة 2', 'BMW 2 Series Gran Coupé'],
  ['مرسيدس بنز S-Class', 'Mercedes-Benz S-Class'], ['مرسيدس بنز E-Class', 'Mercedes-Benz E-Class'],
  ['مرسيدس بنز C-Class', 'Mercedes-Benz C-Class'],
  ['جي ام سي يوكون', 'GMC Yukon'], ['جي ام سي اكاديا', 'GMC Acadia'], ['جي ام سي تيراين', 'GMC Terrain'],
  ['لاند روفر رانج روفر فوج', 'Range Rover'],
  ['جيب جراند شيروكي', 'Jeep Grand Cherokee'], ['جيب رانجلر', 'Jeep Wrangler'], ['جيب ليبرتي', 'Jeep Liberty'],
  ['جيب كومباس', 'Jeep Compass'], ['رام 1500', 'Ram pickup'],
  ['فورد برونكو', 'Ford Bronco'], ['فورد موستانج', 'Ford Mustang'], ['فورد إكسبلورر', 'Ford Explorer'],
  ['فورد إف-150', 'Ford F-Series'],
  ['دودج تشالنجر', 'Dodge Challenger'], ['دودج تشارجر', 'Dodge Charger (2005)'], ['دودج دورانجو', 'Dodge Durango'],
  ['دودج جورني', 'Dodge Journey'], ['كرايسلر 300', 'Chrysler 300'], ['كرايسلر 200', 'Chrysler 200'],
  ['جنسس G70', 'Genesis G70'],
  ['كيا سورينتو', 'Kia Sorento'], ['كيا سبورتاج', 'Kia Sportage'], ['كيا K5', 'Kia K5'], ['كيا اوبتيما', 'Kia K5'],
  ['كيا فورتي', 'Kia Forte'], ['كيا سيراتو', 'Kia Forte'], ['كيا بيكانتو', 'Kia Picanto'], ['كيا ريو', 'Kia Rio'],
  ['كيا كرنفال', 'Kia Carnival'], ['كيا نيرو', 'Kia Niro'], ['كيا تسمان', 'Kia Tasman'], ['كيا تيلورايد', 'Kia Telluride'],
  ['مازدا CX-90', 'Mazda CX-90'], ['مازدا 3', 'Mazda3'],
  ['هيونداي سوناتا', 'Hyundai Sonata'], ['هيونداي أفانتي', 'Hyundai Elantra'], ['هيونداي النترا', 'Hyundai Elantra'],
  ['هيونداي فلوستر', 'Hyundai Veloster'], ['هيونداي أكسنت', 'Hyundai Accent'], ['هيونداي توسان', 'Hyundai Tucson'],
  ['فولكسفاغن جيتا', 'Volkswagen Jetta'], ['فولكسفاغن جولف', 'Volkswagen Golf'],
  ['نيسان ألتيما', 'Nissan Altima'], ['نيسان سنترا', 'Nissan Sentra'], ['نيسان فيرسا', 'Nissan Versa'],
  ['نيسان باترول', 'Nissan Patrol'], ['نيسان ماكسيما', 'Nissan Maxima'],
  ['ميتسوبيشي باجيرو', 'Mitsubishi Pajero'], ['بي واي دي ديستروير 05', 'BYD Destroyer 05'],
  ['دونج فينج T5 EVO', 'Dongfeng Forthing T5 EVO'], ['بروتون ويرا', 'Proton Wira'], ['اودي A8', 'Audi A8'],
  ['هوندا سيفيك', 'Honda Civic'], ['جيتور T2', 'Jetour Traveller'], ['جيتور داشينج', 'Jetour Dashing'],
  ['سوئيست S09', 'Soueast S09'], ['بايك X25', 'BAIC Senova X25'], ['GWM دير', 'Great Wall Deer'],
  ['رينو فلوينس', 'Renault Fluence'], ['بيجو 405', 'Peugeot 405'], ['سايبا 131', 'SAIPA 131'],
  ['تويوتا كورولا كروس', 'Toyota Corolla Cross'], ['تويوتا سيكويا', 'Toyota Sequoia'], ['تويوتا تندرا', 'Toyota Tundra'],
  ['بي ام دبليو الفئة 3', 'BMW 3 Series'], ['بي ام دبليو X1', 'BMW X1'], ['بي ام دبليو X3', 'BMW X3'],
  ['مرسيدس بنز GLC', 'Mercedes-Benz GLC'], ['مرسيدس بنز CLA', 'Mercedes-Benz CLA'], ['جنسس G90', 'Genesis G90'],
  ['دودج افنجر', 'Dodge Avenger'], ['كيا سول', 'Kia Soul'], ['كيا K4', 'Kia K4'], ['كيا ستينغر', 'Kia Stinger'],
  ['هيونداي باليسيد', 'Hyundai Palisade'], ['هيونداي سانتافي', 'Hyundai Santa Fe'], ['نيسان باثفايندر', 'Nissan Pathfinder'],
  ['هوندا أكورد', 'Honda Accord'], ['فورد ادج', 'Ford Edge'], ['فورد إكسبيديشن', 'Ford Expedition'], ['لكزس ES', 'Lexus ES'],
  ['لاند روفر رانج روفر فيلار', 'Range Rover Velar'], ['شيفروليه سلفرادو', 'Chevrolet Silverado'],
  ['شيفروليه تريل بليزر', 'Chevrolet Trailblazer (2020)'], ['جاكوار إف-بيس', 'Jaguar F-Pace'], ['فولكسفاغن اطلس', 'Volkswagen Atlas'],
  ['آيفون 17 برو', 'iPhone 17 Pro'], ['آيفون 16', 'iPhone 16'], ['سامسونج S25 ألترا', 'Samsung Galaxy S25 Ultra'],
  ['شاومي 15', 'Xiaomi 15']
].sort((a, b) => b[0].length - a[0].length);

const PHONE_WIKI = new Map(require('./catalog3').products.map((p) => [p.name.toLowerCase(), p.wiki]));

function titleFor(p) {
  const n = String(p.name || '').trim();
  const pw = PHONE_WIKI.get(n.toLowerCase());
  if (pw) return pw;
  const hit = MAP.find(([ar]) => n.startsWith(ar));
  if (hit) return hit[1];
  return [p.brand, n.replace(/[؀-ۿ]+/g, '').trim()].filter(Boolean).join(' ').trim() || null;
}

// رابط مصغّر بعرض 960px بدل الصورة الأصلية الضخمة
function thumb(url, width = 500) {
  const m = String(url).match(/^https:\/\/upload\.wikimedia\.org\/wikipedia\/(commons|en)\/(\w)\/(\w\w)\/([^/]+)$/);
  if (!m || /\.svg$/i.test(m[4])) return url;
  return `https://upload.wikimedia.org/wikipedia/${m[1]}/thumb/${m[2]}/${m[3]}/${m[4]}/${width}px-${m[4]}`;
}

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

async function imageForTitle(title) {
  // 1) ملخّص المقال مباشرة
  const s = await getJson('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')));
  let src = s && (s.originalimage && s.originalimage.source || s.thumbnail && s.thumbnail.source);
  let page = s && s.content_urls && s.content_urls.desktop && s.content_urls.desktop.page;
  // 2) بحث إن لم يوجد المقال أو لم تكن له صورة
  if (!src) {
    const q = await getJson('https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=3&prop=pageimages|info&inprop=url&piprop=original&gsrsearch='
      + encodeURIComponent(title + ' car'));
    const pages = q && q.query && Object.values(q.query.pages || {}).sort((a, b) => a.index - b.index);
    const brand = title.split(' ')[0].toLowerCase();
    // نقبل نتيجة البحث فقط إذا كان عنوانها يحتوي اسم الماركة (لتجنّب صور خاطئة)
    const best = pages && pages.find((x) => x.original && x.original.source && String(x.title).toLowerCase().includes(brand));
    if (best) { src = best.original.source; page = best.fullurl; }
  }
  if (!src || !/^https:\/\/upload\.wikimedia\.org\//.test(src)) return null;
  const file = decodeURIComponent(src.split('/').pop());
  return { url: thumb(src), credit: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}`, article: page || null };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJsonRetry(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (res && res.ok) return res.json().catch(() => null);
    await sleep(1500 * (i + 1)); // تراجع تدريجي عند 429 أو انقطاع
  }
  return null;
}

/** صور عدة مقالات بطلب واحد (حتى 40 عنواناً) */
async function batchImages(titles) {
  const out = new Map();
  for (let i = 0; i < titles.length; i += 40) {
    const chunk = titles.slice(i, i + 40);
    const j = await getJsonRetry('https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageimages&piprop=original&titles='
      + encodeURIComponent(chunk.join('|')));
    if (!j || !j.query) continue;
    const alias = new Map();
    for (const n of j.query.normalized || []) alias.set(n.to, n.from);
    for (const r of j.query.redirects || []) alias.set(r.to, alias.get(r.from) || r.from);
    for (const pg of Object.values(j.query.pages || {})) {
      if (!pg.original || !pg.original.source) continue;
      const orig = alias.get(pg.title) || pg.title;
      out.set(orig, pg.original.source);
      out.set(pg.title, pg.original.source);
    }
    await sleep(800);
  }
  return out;
}

function toImg(src) {
  if (!src || !/^https:\/\/upload\.wikimedia\.org\//.test(src)) return null;
  const file = decodeURIComponent(src.split('/').pop());
  return { url: thumb(src), credit: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}` };
}

/** يضيف صورة لكل منتج بلا صور. يعيد عدد المحدّث */
async function fillMissingImages({ onlyEmpty = true } = {}) {
  const { rows } = await query(`SELECT id, name, brand, images FROM products ${onlyEmpty ? "WHERE images = '[]'::jsonb" : ''} ORDER BY id`);
  const titleOf = new Map(rows.map((p) => [p.id, titleFor(p)]));
  const titles = [...new Set([...titleOf.values()].filter(Boolean))];
  const found = await batchImages(titles);
  const imgs = new Map();
  for (const t of titles) {
    let img = toImg(found.get(t));
    if (!img) { // بحث احتياطي لكل موديل غير موجود
      try { const r = await imageForTitle(t); img = r ? { url: r.url, credit: r.credit } : null; } catch (_) { img = null; }
      await sleep(1200);
    }
    imgs.set(t, img);
  }
  let updated = 0; const missed = [];
  for (const p of rows) {
    const img = imgs.get(titleOf.get(p.id));
    if (!img) { missed.push(p.name); continue; }
    await query('UPDATE products SET images = $1, image_credit = $2, updated_at = now() WHERE id = $3', [JSON.stringify([img.url]), img.credit, p.id]);
    updated++;
  }
  return { updated, total: rows.length, missed: [...new Set(missed)] };
}

// ===== صور الهواتف: صور فوتوغرافية حقيقية (JPEG) من ويكيميديا كومنز بدل رسومات الشاشة المطفأة =====
const VARIANTS = ['pro', 'max', 'plus', 'mini', 'ultra', 'fe', 'edge', 'lite', 'air', 'e', 'flip', 'fold', 'duo'];
const BAD = /\b(logo|box|boxes|packag\w*|store|shop|building|headquarter\w*|hq|tower|office|screenshot|ui|wallpaper|keynote|event|chart|comparison|icon|case|cases|teardown|motherboard|board|battery|chip|soc|sim|tray|cable|charger|map|flag|sign|billboard|advert\w*|poster|banner|launch|stage|presentation|person|people|ceo|dummy|mockup|benchmark|diagram|label|receipt|bag)\b/;
const norm = (s) => String(s).toLowerCase()
  .replace(/^file:/, '').replace(/\.(jpe?g|png|webp|tiff?|gif)$/i, '')
  .replace(/\+/g, ' plus ').replace(/[_\-().,]/g, ' ')
  .replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2')
  .replace(/\s+/g, ' ').trim();

function modelTokens(name) {
  return norm(String(name).replace(/\((\d{4})\)/, '$1')).split(' ').filter(Boolean);
}

/** هل اسم الملف يطابق الموديل بالضبط (دون موديلات مشابهة)؟ يعيد درجة أو -1 */
function scoreFile(fileTitle, tokens) {
  const t = ' ' + norm(fileTitle) + ' ';
  if (BAD.test(t)) return -1;
  for (const k of tokens) {
    if (k === 'galaxy' || /^\d{4}$/.test(k)) continue; // اختياري
    if (!t.includes(' ' + k + ' ')) return -1;
  }
  for (const v of VARIANTS) if (!tokens.includes(v) && t.includes(' ' + v + ' ')) return -1;
  // آخر رمز رقمي يجب ألا يتبعه رقم آخر (Z Flip ≠ Z Flip 3 ، iPhone 12 ≠ iPhone 12 5)
  const last = tokens[tokens.length - 1];
  const re = new RegExp(' ' + last + ' (\\d{1,2}) ');
  const m = t.match(re); if (m && !tokens.includes(m[1]) && !/^\d{4}$/.test(m[1])) return -1;
  let s = 10;
  if (/\b(back|rear|front|screen|display|home|lock|on|in hand|hand|colou?rs?|unboxed|photo)\b/.test(t)) s += 3;
  if (/\b(render|official|press)\b/.test(t)) s -= 4; // غالباً رسومات بشاشة سوداء
  return s;
}

async function commonsPhotoFor(name, wiki) {
  const tokens = modelTokens(name);
  const queries = [name.replace(/[()]/g, ''), wiki].filter((q, i, arr) => q && arr.indexOf(q) === i);
  for (const q of queries) {
    const j = await getJsonRetry('https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=40'
      + '&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=500&gsrsearch=' + encodeURIComponent(q + ' filemime:image/jpeg'));
    await sleep(900);
    const pages = j && j.query && Object.values(j.query.pages || {});
    if (!pages || !pages.length) continue;
    const scored = pages.map((p) => {
      const ii = (p.imageinfo || [])[0];
      if (!ii || !/jpe?g/i.test(ii.mime || '') || (ii.width || 0) < 400) return null;
      const tk = q === wiki ? modelTokens(wiki.replace(/\(.*?\)/g, '')) : tokens;
      let s = scoreFile(p.title, tk);
      if (s < 0) return null;
      if (ii.width >= 1000) s += 1;
      return { s: s - (p.index || 0) / 100, url: ii.thumburl || ii.url, credit: ii.descriptionurl };
    }).filter(Boolean).sort((a, b) => b.s - a.s);
    if (scored.length) return { url: scored[0].url, credit: scored[0].credit };
  }
  return null;
}

/** يستبدل صور هواتف الكتالوج (التلقائية فقط، لا يمس الصور المرفوعة يدوياً) بصور فوتوغرافية مطابقة للموديل */
async function refreshPhoneImages() {
  const { rows } = await query("SELECT id, name, images, image_credit FROM products WHERE type = 'phone' AND (images = '[]'::jsonb OR image_credit IS NOT NULL) ORDER BY id");
  let updated = 0, cleared = 0; const missed = [];
  for (const p of rows) {
    const wiki = PHONE_WIKI.get(String(p.name).toLowerCase());
    if (!wiki) continue;
    let img = null;
    try { img = await commonsPhotoFor(p.name, wiki); } catch (_) { img = null; }
    if (img) {
      await query('UPDATE products SET images = $1, image_credit = $2, updated_at = now() WHERE id = $3', [JSON.stringify([img.url]), img.credit, p.id]);
      updated++;
    } else {
      missed.push(p.name);
      // صورة سابقة لا تخص الموديل (مثل صورة مبنى الشركة) ← نعرض الصورة الموحدة بدلها
      const cur = decodeURIComponent(String(p.image_credit || '').split('File:').pop());
      if (p.image_credit && scoreFile(cur, modelTokens(wiki.replace(/\(.*?\)/g, ''))) < 0 && scoreFile(cur, modelTokens(p.name)) < 0) {
        await query("UPDATE products SET images = '[]'::jsonb, image_credit = NULL, updated_at = now() WHERE id = $1", [p.id]);
        cleared++;
      }
    }
  }
  return { updated, cleared, total: rows.length, missed };
}

// ===== صورة مختلفة لكل منتج: لا تتكرر نفس الصورة على منتجين =====
const SEARCH_AR = {
  'كيا اوبتيما': 'Kia Optima', 'كيا سيراتو': 'Kia Cerato', 'هيونداي أفانتي': 'Hyundai Avante', 'جيب جراند شيروكي إل': 'Jeep Grand Cherokee L',
  'لاند روفر رانج روفر فوج': 'Range Rover', 'رام 1500': 'Ram 1500', 'فورد إف-150': 'Ford F-150', 'دودج تشارجر': 'Dodge Charger',
  'بي ام دبليو الفئة 2': 'BMW 2 Series Gran Coupe', 'جيتور T2': 'Jetour T2', 'بايك X25': 'BAIC X25', 'دونج فينج T5 EVO': 'Forthing T5'
};
const CAR_BAD = /\b(prado|concept|toy|toys|model|scale|lego|diecast|crash\w*|wreck\w*|accident|burn\w*|rust\w*|abandoned|interior|dashboard|engine|steering|seats?|trunk|boot|badge|emblem|logo|wheels?|rims?|headlights?|taillights?|lamp|grille|cockpit|gauges?|instruments?|console|keys?|rac(e|ing)|rally|nascar|drift|limo\w*|stretch\w*|hearse|ambulance|police|taxi|parts?|detail|close|closeup|sign|poster|brochure|advert\w*|showroom|production|factory|assembly|plant|map|chart|logo)\b/;
const searchQuery = (p) => {
  const n = String(p.name || '').trim();
  const hit = Object.keys(SEARCH_AR).sort((x, y) => y.length - x.length).find((ar) => n.startsWith(ar));
  return hit ? SEARCH_AR[hit] : (PHONE_WIKI.get(n.toLowerCase()) ? n : titleFor(p));
};
function carMatch(fileTitle, query) {
  const t = ' ' + norm(fileTitle) + ' ';
  // قائمة الكلمات الممنوعة الخاصة بالسيارات فقط (قائمة الهواتف تمنع «charger» فكانت تستبعد دودج تشارجر)
  if (CAR_BAD.test(/prado/i.test(query) ? t.replace(/ prado /g, ' ') : t)) return false;
  const q = norm(query.replace(/\(.*?\)/g, '')).split(' ').filter(Boolean);
  for (let i = 0; i < q.length; i++) {
    const k = q[i]; const next = q[i + 1];
    if (['class', 'series', 'gran', 'coupe'].includes(k)) continue;
    if (i === 1 && q[0] === 'mercedes' && k === 'benz') continue;
    if (next === 'class' && /^[a-z]$/.test(k)) { if (!new RegExp(` ${k} (class|\\d{3}) `).test(t)) return false; continue; }
    if (next === 'series' && /^\d$/.test(k)) { if (!new RegExp(` (${k} series|${k}\\d\\d) `).test(t)) return false; continue; }
    if (!t.includes(' ' + k + ' ')) return false;
  }
  const last = q.filter((k) => !['class', 'series', 'gran', 'coupe'].includes(k)).pop();
  const m = t.match(new RegExp(' ' + last + ' (\\d{1,2}) ')); // Land Cruiser 70 ≠ Land Cruiser
  if (m) return false;
  if (!/\bl\b/.test(norm(query)) && / grand cherokee l /.test(t)) return false;
  return true;
}
const fileKey = (u) => { const m = String(u || '').replace(/\?utm_[^/]*/g, '').match(/\/thumb\/\w\/\w\w\/([^/]+)\//); return m ? decodeURIComponent(m[1]).toLowerCase() : String(u || ''); };

async function commonsCandidates(query, extra) {
  const q = (extra ? `${query} ${extra}` : query) + ' filemime:image/jpeg';
  const j = await getJsonRetry('https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=50'
    + '&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=500&gsrsearch=' + encodeURIComponent(q));
  await sleep(900);
  const pages = (j && j.query && Object.values(j.query.pages || {})) || [];
  return pages.map((p) => {
    const ii = (p.imageinfo || [])[0];
    if (!ii || !/jpe?g/i.test(ii.mime || '') || (ii.width || 0) < 600 || (ii.width || 0) < (ii.height || 0)) return null; // صور أفقية فقط
    return { title: p.title, idx: p.index || 0, url: String(ii.thumburl || ii.url).replace(/\?utm_[^/]*/g, ''), credit: ii.descriptionurl };
  }).filter(Boolean);
}

/** يجعل صورة كل منتج فريدة: المنتجات التي تتشارك نفس الصورة تأخذ صوراً أخرى للموديل نفسه (الأقرب لسنة الصنع) */
async function diversifyImages() {
  const { rows } = await query("SELECT id, type, name, brand, year, images, image_credit FROM products WHERE images <> '[]'::jsonb ORDER BY id");
  const used = new Set(rows.map((p) => fileKey(p.images[0])));
  const groups = new Map();
  for (const p of rows) { const k = fileKey(p.images[0]); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
  let changed = 0, cleared = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const rest = list.slice(1).filter((p) => p.image_credit || /upload\.wikimedia\.org/.test(p.images[0] || '')); // لا نمس صور الإدارة المرفوعة
    if (!rest.length) continue;
    const qy = searchQuery(list[0]);
    const pool = new Map();
    const addAll = (arr) => arr.forEach((c) => { const k = fileKey(c.url); if (!pool.has(k)) pool.set(k, c); });
    try { addAll(await commonsCandidates(qy)); } catch (_) { /* تجاهل */ }
    for (const y of [...new Set(rest.map((p) => p.year).filter(Boolean))]) { try { addAll(await commonsCandidates(qy, y)); } catch (_) { /* تجاهل */ } }
    const isPhone = list[0].type === 'phone';
    const cands = [...pool.values()].filter((c) => (isPhone ? scoreFile(c.title, modelTokens(qy)) >= 0 : carMatch(c.title, qy)));
    for (const p of rest) {
      const y = Number(p.year) || 0;
      const best = cands.filter((c) => !used.has(fileKey(c.url)))
        .map((c) => { const yrs = (c.title.match(/\b(19|20)\d{2}\b/g) || []).map(Number); const near = yrs.length ? Math.min(...yrs.map((v) => Math.abs(v - y))) : 6;
          return { c, s: (y ? Math.max(0, 6 - near) * 2 : 0) - c.idx / 10 }; })
        .sort((a, b) => b.s - a.s)[0];
      if (best) {
        used.add(fileKey(best.c.url));
        await query('UPDATE products SET images = $1, image_credit = $2, updated_at = now() WHERE id = $3', [JSON.stringify([best.c.url]), best.c.credit, p.id]);
        changed++;
      } else {
        await query("UPDATE products SET images = '[]'::jsonb, image_credit = NULL, updated_at = now() WHERE id = $1", [p.id]);
        cleared++;
      }
    }
  }
  return { changed, cleared };
}

// ===== المنتجات التي بقيت بلا صورة: بحث موسّع في ويكيميديا كومنز بأسماء بديلة =====
// [بداية الاسم, [استعلامات البحث], [كلمات يجب أن تظهر في اسم الملف (بعد التطبيع)], [كلمات ممنوعة]]
const EMPTY_ALT = [
  ['Honor Magic V2', ['Honor Magic V2', 'HONOR Magic V2 foldable', 'Honor Magic V2 phone'], ['magic', 'v', '2'], ['v 3', 'v 5', 'vs']],
  ['آيفون 17 برو', ['iPhone 17 Pro', 'iPhone 17 Pro Max', 'Apple iPhone 17 Pro'], ['17', 'pro'], ['air']],
  ['iPhone 17 Pro', ['iPhone 17 Pro', 'iPhone 17 Pro Max'], ['17', 'pro'], ['air']],
  ['دونج فينج T5 EVO', ['Forthing T5 EVO', 'Dongfeng T5 EVO', 'Dongfeng Forthing T5', 'Forthing T5'], ['t', '5'], []],
  ['دودج تشارجر', ['Dodge Charger', 'Dodge Charger SXT', 'Dodge Charger GT', 'Dodge Charger 2021', 'Dodge Charger 2022'], ['charger'], ['daytona', 'police', 'nascar', '1968', '1969', '1970', 'concept']],
  ['بايك X25', ['BAIC X25', 'BAIC Senova X25', 'Senova X25', 'BAIC Motor X25'], ['x', '25'], ['x 35', 'x 55']],
  ['Galaxy S25 FE', ['Samsung Galaxy S25 FE', 'Galaxy S25 FE'], ['s', '25', 'fe'], []],
  ['Honor Magic4 Pro', ['Honor Magic4 Pro', 'Honor Magic 4 Pro'], ['magic', '4', 'pro'], []]
];

// مقالات ويكيبيديا للبحث في صورها [بداية الاسم, [عناوين], [كلمات لازمة في اسم الملف أو null]]
const ARTICLES = [
  ['دودج تشارجر', ['Dodge Charger (LD)', 'Dodge Charger (LX)', 'Dodge Charger'], ['charger']],
  ['Galaxy S25 FE', ['Samsung Galaxy S25 FE', 'Samsung Galaxy S25'], ['s', '25']],
  ['Honor Magic4 Pro', ['Honor Magic4', 'Honor Magic4 Pro'], ['magic']],
  ['Honor Magic V2', ['Honor Magic V2'], ['magic']],
  ['آيفون 17 برو', ['iPhone 17 Pro'], null],
  ['iPhone 17 Pro', ['iPhone 17 Pro'], null]
];

async function fillEmptyFromCommons() {
  const { rows } = await query("SELECT id, type, name, year FROM products WHERE images = '[]'::jsonb ORDER BY id");
  const usedRows = (await query("SELECT images FROM products WHERE images <> '[]'::jsonb")).rows;
  const used = new Set(usedRows.map((r) => fileKey(r.images[0])));
  const done = [], missed = [];
  for (const p of rows) {
    const n = String(p.name || '').trim();
    const alt = EMPTY_ALT.find(([ar]) => n.toLowerCase().startsWith(ar.toLowerCase()));
    const queries = alt ? alt[1] : [searchQuery(p)];
    let pick = null;
    for (const q of queries) {
      let cands = [];
      try {
        const j = await getJsonRetry('https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=50'
          + '&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=500&gsrsearch=' + encodeURIComponent(q + ' filetype:bitmap'));
        await sleep(900);
        cands = (j && j.query && Object.values(j.query.pages || {})) || [];
      } catch (_) { continue; }
      const ok = cands.map((pg) => {
        const ii = (pg.imageinfo || [])[0];
        if (!ii || !/jpe?g|png|webp/i.test(ii.mime || '') || (ii.width || 0) < 400) return null;
        const t = ' ' + norm(pg.title) + ' ';
        if (p.type === 'car' ? CAR_BAD.test(/prado/i.test(q) ? t.replace(/ prado /g, ' ') : t) : BAD.test(t)) return null;
        if (alt) {
          if (!alt[2].every((k) => t.includes(' ' + k + ' '))) return null;
          if (alt[3].some((k) => t.includes(' ' + k + ' '))) return null;
        } else if (p.type === 'car' ? !carMatch(pg.title, q) : scoreFile(pg.title, modelTokens(q)) < 0) return null;
        const url = String(ii.thumburl || ii.url).replace(/\?utm_[^/]*/g, '');
        if (used.has(fileKey(url))) return null;
        const yrs = (pg.title.match(/\b(19|20)\d{2}\b/g) || []).map(Number);
        const near = p.year && yrs.length ? Math.min(...yrs.map((v) => Math.abs(v - p.year))) : 6;
        let s = (/jpe?g/i.test(ii.mime) ? 3 : 0) + (ii.width >= ii.height ? 2 : 0) + Math.max(0, 6 - near) - (pg.index || 0) / 20;
        return { s, url, credit: ii.descriptionurl };
      }).filter(Boolean).sort((x, y) => y.s - x.s);
      if (ok.length) { pick = ok[0]; break; }
    }
    if (!pick) {
      // بديل أخير: صور المقالة نفسها في ويكيبيديا (المستضافة في كومنز فقط = مرخّصة)
      const art = ARTICLES.find(([ar]) => n.toLowerCase().startsWith(ar.toLowerCase()));
      for (const title of art ? art[1] : []) {
        try {
          const j = await getJsonRetry('https://en.wikipedia.org/w/api.php?action=query&format=json&prop=images&imlimit=50&titles=' + encodeURIComponent(title));
          await sleep(700);
          const files = Object.values((j && j.query && j.query.pages) || {}).flatMap((pg) => (pg.images || []).map((x) => x.title))
            .filter((f) => /\.(jpe?g|png)$/i.test(f) && !/logo|icon|flag|map|symbol|commons-|wiki|edit|question|ambox|portal/i.test(f));
          if (!files.length) continue;
          const k = await getJsonRetry('https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=500&titles='
            + encodeURIComponent(files.slice(0, 40).join('|')));
          await sleep(700);
          const opts = Object.values((k && k.query && k.query.pages) || {}).map((pg) => {
            const ii = (pg.imageinfo || [])[0];
            if (!ii || pg.missing !== undefined || (ii.width || 0) < 400) return null;
            const t = ' ' + norm(pg.title) + ' ';
            if (p.type === 'car' ? CAR_BAD.test(t) : BAD.test(t)) return null;
            if (art[2] && !art[2].every((w) => t.includes(' ' + w + ' '))) return null;
            const url = String(ii.thumburl || ii.url).replace(/\?utm_[^/]*/g, '');
            if (used.has(fileKey(url))) return null;
            return { s: (/jpe?g/i.test(ii.mime) ? 2 : 0) + (ii.width >= ii.height ? 1 : 0), url, credit: ii.descriptionurl };
          }).filter(Boolean).sort((x, y) => y.s - x.s);
          if (opts.length) { pick = opts[0]; break; }
        } catch (_) { /* التالي */ }
      }
    }
    if (pick) {
      used.add(fileKey(pick.url));
      await query('UPDATE products SET images = $1, image_credit = $2, updated_at = now() WHERE id = $3', [JSON.stringify([pick.url]), pick.credit, p.id]);
      done.push(n);
    } else missed.push(n);
  }
  return { done, missed };
}

module.exports = { fillMissingImages, titleFor, refreshPhoneImages, scoreFile, modelTokens, diversifyImages, carMatch, fillEmptyFromCommons };
