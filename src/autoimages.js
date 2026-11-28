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

module.exports = { fillMissingImages, titleFor, refreshPhoneImages, scoreFile, modelTokens };
