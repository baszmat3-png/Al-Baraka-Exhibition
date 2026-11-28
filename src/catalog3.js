'use strict';
// هواتف Apple و Samsung و Honor من 2020 حتى 2026 — أسعار الإطلاق الرسمية بالدولار (النسخة الأساسية)
// Honor تُطرح بالأسواق الأوروبية باليورو: حُوّلت بسعر 1 يورو = 1.15 دولار (تقريباً، مقرّبة لأقرب 10)
// [الاسم, الماركة, سنة الإصدار, الشاشة, المعالج, الكاميرا الرئيسية, البطارية, السعة الأساسية, السعر $, مقال ويكيبيديا للصورة]
const EUR = 1.15;
const eur = (v) => Math.round((v * EUR) / 10) * 10;

const PHONES = [
  // ---------------- Apple ----------------
  ['iPhone SE (2020)', 'Apple', 2020, '4.7"', 'A13 Bionic', '12MP', null, '64GB', 399, 'iPhone SE (2nd generation)'],
  ['iPhone 12 mini', 'Apple', 2020, '5.4" OLED', 'A14 Bionic', '12MP ثنائية', null, '64GB', 699, 'iPhone 12'],
  ['iPhone 12', 'Apple', 2020, '6.1" OLED', 'A14 Bionic', '12MP ثنائية', null, '64GB', 799, 'iPhone 12'],
  ['iPhone 12 Pro', 'Apple', 2020, '6.1" OLED', 'A14 Bionic', '12MP ثلاثية + LiDAR', null, '128GB', 999, 'iPhone 12 Pro'],
  ['iPhone 12 Pro Max', 'Apple', 2020, '6.7" OLED', 'A14 Bionic', '12MP ثلاثية + LiDAR', null, '128GB', 1099, 'iPhone 12 Pro'],
  ['iPhone 13 mini', 'Apple', 2021, '5.4" OLED', 'A15 Bionic', '12MP ثنائية', null, '128GB', 699, 'iPhone 13'],
  ['iPhone 13', 'Apple', 2021, '6.1" OLED', 'A15 Bionic', '12MP ثنائية', null, '128GB', 799, 'iPhone 13'],
  ['iPhone 13 Pro', 'Apple', 2021, '6.1" ProMotion 120Hz', 'A15 Bionic', '12MP ثلاثية', null, '128GB', 999, 'iPhone 13 Pro'],
  ['iPhone 13 Pro Max', 'Apple', 2021, '6.7" ProMotion 120Hz', 'A15 Bionic', '12MP ثلاثية', null, '128GB', 1099, 'iPhone 13 Pro'],
  ['iPhone SE (2022)', 'Apple', 2022, '4.7"', 'A15 Bionic', '12MP', null, '64GB', 429, 'iPhone SE (3rd generation)'],
  ['iPhone 14', 'Apple', 2022, '6.1" OLED', 'A15 Bionic', '12MP ثنائية', null, '128GB', 799, 'iPhone 14'],
  ['iPhone 14 Plus', 'Apple', 2022, '6.7" OLED', 'A15 Bionic', '12MP ثنائية', null, '128GB', 899, 'iPhone 14'],
  ['iPhone 14 Pro', 'Apple', 2022, '6.1" Always-On 120Hz', 'A16 Bionic', '48MP ثلاثية', null, '128GB', 999, 'iPhone 14 Pro'],
  ['iPhone 14 Pro Max', 'Apple', 2022, '6.7" Always-On 120Hz', 'A16 Bionic', '48MP ثلاثية', null, '128GB', 1099, 'iPhone 14 Pro'],
  ['iPhone 15', 'Apple', 2023, '6.1" Dynamic Island', 'A16 Bionic', '48MP ثنائية', null, '128GB', 799, 'iPhone 15'],
  ['iPhone 15 Plus', 'Apple', 2023, '6.7" Dynamic Island', 'A16 Bionic', '48MP ثنائية', null, '128GB', 899, 'iPhone 15'],
  ['iPhone 15 Pro', 'Apple', 2023, '6.1" 120Hz تيتانيوم', 'A17 Pro', '48MP ثلاثية', null, '128GB', 999, 'iPhone 15 Pro'],
  ['iPhone 15 Pro Max', 'Apple', 2023, '6.7" 120Hz تيتانيوم', 'A17 Pro', '48MP ثلاثية · تقريب 5x', null, '256GB', 1199, 'iPhone 15 Pro'],
  ['iPhone 16', 'Apple', 2024, '6.1" OLED', 'A18', '48MP ثنائية', null, '128GB', 799, 'iPhone 16'],
  ['iPhone 16 Plus', 'Apple', 2024, '6.7" OLED', 'A18', '48MP ثنائية', null, '128GB', 899, 'iPhone 16'],
  ['iPhone 16 Pro', 'Apple', 2024, '6.3" 120Hz', 'A18 Pro', '48MP ثلاثية · تقريب 5x', null, '128GB', 999, 'iPhone 16 Pro'],
  ['iPhone 16 Pro Max', 'Apple', 2024, '6.9" 120Hz', 'A18 Pro', '48MP ثلاثية · تقريب 5x', null, '256GB', 1199, 'iPhone 16 Pro'],
  ['iPhone 16e', 'Apple', 2025, '6.1" OLED', 'A18', '48MP', null, '128GB', 599, 'iPhone 16e'],
  ['iPhone 17', 'Apple', 2025, '6.3" ProMotion 120Hz', 'A19', '48MP ثنائية', null, '256GB', 799, 'iPhone 17'],
  ['iPhone Air', 'Apple', 2025, '6.5" ProMotion 120Hz · الأنحف', 'A19 Pro', '48MP', null, '256GB', 999, 'iPhone Air'],
  ['iPhone 17 Pro', 'Apple', 2025, '6.3" ProMotion 120Hz', 'A19 Pro', '48MP ثلاثية', null, '256GB', 1099, 'iPhone 17 Pro'],
  ['iPhone 17 Pro Max', 'Apple', 2025, '6.9" ProMotion 120Hz', 'A19 Pro', '48MP ثلاثية', null, '256GB', 1199, 'iPhone 17 Pro'],
  ['iPhone 17e', 'Apple', 2026, '6.1" OLED', 'A19', '48MP', null, '256GB', 599, 'iPhone 17e'],
  ['iPhone 18 Pro', 'Apple', 2026, '6.3"', 'شريحة Apple بدقة 2 نانومتر', 'كاميرا ثلاثية', null, '256GB', 1199, 'iPhone 18 Pro'],
  ['iPhone 18 Pro Max', 'Apple', 2026, '6.9"', 'شريحة Apple بدقة 2 نانومتر', 'كاميرا ثلاثية', null, '256GB', 1299, 'iPhone 18 Pro'],

  // ---------------- Samsung ----------------
  ['Galaxy S20', 'Samsung', 2020, '6.2" 120Hz', 'Snapdragon 865 / Exynos 990', '12MP + تقريب 64MP', '4000mAh', '128GB', 999, 'Samsung Galaxy S20'],
  ['Galaxy S20+', 'Samsung', 2020, '6.7" 120Hz', 'Snapdragon 865 / Exynos 990', '12MP + تقريب 64MP', '4500mAh', '128GB', 1199, 'Samsung Galaxy S20'],
  ['Galaxy S20 Ultra', 'Samsung', 2020, '6.9" 120Hz', 'Snapdragon 865 / Exynos 990', '108MP · تقريب 100x', '5000mAh', '128GB', 1399, 'Samsung Galaxy S20'],
  ['Galaxy S20 FE', 'Samsung', 2020, '6.5" 120Hz', 'Snapdragon 865 / Exynos 990', '12MP ثلاثية', '4500mAh', '128GB', 699, 'Samsung Galaxy S20 FE'],
  ['Galaxy S21', 'Samsung', 2021, '6.2" 120Hz', 'Snapdragon 888 / Exynos 2100', '12MP ثلاثية', '4000mAh', '128GB', 799, 'Samsung Galaxy S21'],
  ['Galaxy S21+', 'Samsung', 2021, '6.7" 120Hz', 'Snapdragon 888 / Exynos 2100', '12MP ثلاثية', '4800mAh', '128GB', 999, 'Samsung Galaxy S21'],
  ['Galaxy S21 Ultra', 'Samsung', 2021, '6.8" 120Hz', 'Snapdragon 888 / Exynos 2100', '108MP رباعية', '5000mAh', '128GB', 1199, 'Samsung Galaxy S21'],
  ['Galaxy S21 FE', 'Samsung', 2022, '6.4" 120Hz', 'Snapdragon 888 / Exynos 2100', '12MP ثلاثية', '4500mAh', '128GB', 699, 'Samsung Galaxy S21 FE'],
  ['Galaxy S22', 'Samsung', 2022, '6.1" 120Hz', 'Snapdragon 8 Gen 1 / Exynos 2200', '50MP ثلاثية', '3700mAh', '128GB', 799, 'Samsung Galaxy S22'],
  ['Galaxy S22+', 'Samsung', 2022, '6.6" 120Hz', 'Snapdragon 8 Gen 1 / Exynos 2200', '50MP ثلاثية', '4500mAh', '128GB', 999, 'Samsung Galaxy S22'],
  ['Galaxy S22 Ultra', 'Samsung', 2022, '6.8" 120Hz · قلم S Pen', 'Snapdragon 8 Gen 1 / Exynos 2200', '108MP رباعية', '5000mAh', '128GB', 1199, 'Samsung Galaxy S22'],
  ['Galaxy S23', 'Samsung', 2023, '6.1" 120Hz', 'Snapdragon 8 Gen 2', '50MP ثلاثية', '3900mAh', '128GB', 799, 'Samsung Galaxy S23'],
  ['Galaxy S23+', 'Samsung', 2023, '6.6" 120Hz', 'Snapdragon 8 Gen 2', '50MP ثلاثية', '4700mAh', '256GB', 999, 'Samsung Galaxy S23'],
  ['Galaxy S23 Ultra', 'Samsung', 2023, '6.8" 120Hz · قلم S Pen', 'Snapdragon 8 Gen 2', '200MP رباعية', '5000mAh', '256GB', 1199, 'Samsung Galaxy S23'],
  ['Galaxy S23 FE', 'Samsung', 2023, '6.4" 120Hz', 'Exynos 2200 / Snapdragon 8 Gen 1', '50MP ثلاثية', '4500mAh', '128GB', 599, 'Samsung Galaxy S23 FE'],
  ['Galaxy S24', 'Samsung', 2024, '6.2" 120Hz', 'Exynos 2400 / Snapdragon 8 Gen 3', '50MP ثلاثية', '4000mAh', '128GB', 799, 'Samsung Galaxy S24'],
  ['Galaxy S24+', 'Samsung', 2024, '6.7" 120Hz', 'Exynos 2400 / Snapdragon 8 Gen 3', '50MP ثلاثية', '4900mAh', '256GB', 999, 'Samsung Galaxy S24'],
  ['Galaxy S24 Ultra', 'Samsung', 2024, '6.8" 120Hz · قلم S Pen · تيتانيوم', 'Snapdragon 8 Gen 3', '200MP رباعية', '5000mAh', '256GB', 1299, 'Samsung Galaxy S24'],
  ['Galaxy S24 FE', 'Samsung', 2024, '6.7" 120Hz', 'Exynos 2400e', '50MP ثلاثية', '4700mAh', '128GB', 649, 'Samsung Galaxy S24 FE'],
  ['Galaxy S25', 'Samsung', 2025, '6.2" 120Hz', 'Snapdragon 8 Elite', '50MP ثلاثية', '4000mAh', '128GB', 799, 'Samsung Galaxy S25'],
  ['Galaxy S25+', 'Samsung', 2025, '6.7" 120Hz', 'Snapdragon 8 Elite', '50MP ثلاثية', '4900mAh', '256GB', 999, 'Samsung Galaxy S25'],
  ['Galaxy S25 Ultra', 'Samsung', 2025, '6.9" 120Hz · قلم S Pen', 'Snapdragon 8 Elite', '200MP رباعية', '5000mAh', '256GB', 1299, 'Samsung Galaxy S25'],
  ['Galaxy S25 Edge', 'Samsung', 2025, '6.7" 120Hz · سماكة 5.8mm', 'Snapdragon 8 Elite', '200MP ثنائية', '3900mAh', '256GB', 1099, 'Samsung Galaxy S25 Edge'],
  ['Galaxy S25 FE', 'Samsung', 2025, '6.7" 120Hz', 'Exynos 2400', '50MP ثلاثية', '4900mAh', '128GB', 649, 'Samsung Galaxy S25 FE'],
  ['Galaxy S26', 'Samsung', 2026, '120Hz', 'Galaxy AI', 'كاميرا ثلاثية', null, '256GB', 899, 'Samsung Galaxy S26'],
  ['Galaxy S26+', 'Samsung', 2026, '120Hz', 'Galaxy AI', 'كاميرا ثلاثية', null, '256GB', 1099, 'Samsung Galaxy S26'],
  ['Galaxy S26 Ultra', 'Samsung', 2026, 'شاشة خصوصية Privacy Display', 'Snapdragon 8 Elite Gen 5 for Galaxy', '200MP', null, '256GB', 1299, 'Samsung Galaxy S26'],
  ['Galaxy Z Flip', 'Samsung', 2020, '6.7" قابلة للطي', 'Snapdragon 855+', '12MP ثنائية', '3300mAh', '256GB', 1380, 'Samsung Galaxy Z Flip'],
  ['Galaxy Z Fold2', 'Samsung', 2020, '7.6" قابلة للطي 120Hz', 'Snapdragon 865+', '12MP ثلاثية', '4500mAh', '256GB', 1999, 'Samsung Galaxy Z Fold 2'],
  ['Galaxy Z Flip3', 'Samsung', 2021, '6.7" قابلة للطي 120Hz', 'Snapdragon 888', '12MP ثنائية', '3300mAh', '128GB', 999, 'Samsung Galaxy Z Flip 3'],
  ['Galaxy Z Fold3', 'Samsung', 2021, '7.6" قابلة للطي · قلم S Pen', 'Snapdragon 888', '12MP ثلاثية', '4400mAh', '256GB', 1799, 'Samsung Galaxy Z Fold 3'],
  ['Galaxy Z Flip4', 'Samsung', 2022, '6.7" قابلة للطي 120Hz', 'Snapdragon 8+ Gen 1', '12MP ثنائية', '3700mAh', '128GB', 999, 'Samsung Galaxy Z Flip 4'],
  ['Galaxy Z Fold4', 'Samsung', 2022, '7.6" قابلة للطي 120Hz', 'Snapdragon 8+ Gen 1', '50MP ثلاثية', '4400mAh', '256GB', 1799, 'Samsung Galaxy Z Fold 4'],
  ['Galaxy Z Flip5', 'Samsung', 2023, '6.7" + شاشة خارجية 3.4"', 'Snapdragon 8 Gen 2', '12MP ثنائية', '3700mAh', '256GB', 999, 'Samsung Galaxy Z Flip 5'],
  ['Galaxy Z Fold5', 'Samsung', 2023, '7.6" قابلة للطي 120Hz', 'Snapdragon 8 Gen 2', '50MP ثلاثية', '4400mAh', '256GB', 1799, 'Samsung Galaxy Z Fold 5'],
  ['Galaxy Z Flip6', 'Samsung', 2024, '6.7" + شاشة خارجية 3.4"', 'Snapdragon 8 Gen 3', '50MP ثنائية', '4000mAh', '256GB', 1099, 'Samsung Galaxy Z Flip 6'],
  ['Galaxy Z Fold6', 'Samsung', 2024, '7.6" قابلة للطي 120Hz', 'Snapdragon 8 Gen 3', '50MP ثلاثية', '4400mAh', '256GB', 1899, 'Samsung Galaxy Z Fold 6'],
  ['Galaxy Z Flip7', 'Samsung', 2025, '6.9" + شاشة خارجية 4.1"', 'Exynos 2500', '50MP ثنائية', '4300mAh', '256GB', 1099, 'Samsung Galaxy Z Flip 7'],
  ['Galaxy Z Flip7 FE', 'Samsung', 2025, '6.7" قابلة للطي', 'Exynos 2400', '50MP ثنائية', '4000mAh', '128GB', 899, 'Samsung Galaxy Z Flip 7 FE'],
  ['Galaxy Z Fold7', 'Samsung', 2025, '8.0" قابلة للطي · سماكة 8.9mm', 'Snapdragon 8 Elite', '200MP ثلاثية', '4400mAh', '256GB', 1999, 'Samsung Galaxy Z Fold 7'],
  ['Galaxy Z Flip8', 'Samsung', 2026, 'قابلة للطي', 'Snapdragon 8 Elite Gen 5 for Galaxy', 'كاميرا ثنائية', null, '256GB', 1199, 'Samsung Galaxy Z Flip 8'],
  ['Galaxy Z Fold8', 'Samsung', 2026, 'قابلة للطي · تصميم عريض', 'Snapdragon 8 Elite Gen 5 for Galaxy', 'كاميرا ثنائية', null, '256GB', 1899, 'Samsung Galaxy Z Fold 8'],
  ['Galaxy Z Fold8 Ultra', 'Samsung', 2026, 'قابلة للطي', 'Snapdragon 8 Elite Gen 5 for Galaxy', 'كاميرا ثلاثية', null, '256GB', 2099, 'Samsung Galaxy Z Fold 8'],

  // ---------------- Honor (السعر الأوروبي محوّل للدولار) ----------------
  ['Honor 70', 'Honor', 2022, '6.67" OLED 120Hz', 'Snapdragon 778G+', '54MP', '4800mAh', '128GB', eur(549), 'Honor 70'],
  ['Honor Magic4 Pro', 'Honor', 2022, '6.81" LTPO 120Hz', 'Snapdragon 8 Gen 1', '50MP ثلاثية', '4600mAh', '256GB', eur(1099), 'Honor Magic4 Pro'],
  ['Honor 90', 'Honor', 2023, '6.7" AMOLED 120Hz', 'Snapdragon 7 Gen 1', '200MP', '5000mAh', '256GB', eur(549), 'Honor 90'],
  ['Honor Magic5 Pro', 'Honor', 2023, '6.81" LTPO 120Hz', 'Snapdragon 8 Gen 2', '50MP ثلاثية', '5100mAh', '512GB', eur(1199), 'Honor Magic5 Pro'],
  ['Honor Magic V2', 'Honor', 2024, '7.92" قابلة للطي', 'Snapdragon 8 Gen 2', '50MP ثلاثية', '5000mAh', '512GB', eur(1999), 'Honor Magic V2'],
  ['Honor Magic6 Pro', 'Honor', 2024, '6.8" LTPO 120Hz', 'Snapdragon 8 Gen 3', '50MP + تقريب 180MP', '5600mAh', '512GB', eur(1299), 'Honor Magic6 Pro'],
  ['Honor 200', 'Honor', 2024, '6.7" OLED 120Hz', 'Snapdragon 7 Gen 3', '50MP ثلاثية', '5200mAh', '256GB', eur(599), 'Honor 200'],
  ['Honor 200 Pro', 'Honor', 2024, '6.78" OLED 120Hz', 'Snapdragon 8s Gen 3', '50MP ثلاثية', '5200mAh', '512GB', eur(799), 'Honor 200'],
  ['Honor Magic V3', 'Honor', 2024, '7.92" قابلة للطي · سماكة 9.2mm', 'Snapdragon 8 Gen 3', '50MP ثلاثية', '5150mAh', '512GB', eur(1999), 'Honor Magic V3'],
  ['Honor Magic7 Pro', 'Honor', 2025, '6.8" LTPO 120Hz', 'Snapdragon 8 Elite', '50MP + تقريب 200MP', '5270mAh', '512GB', eur(1299), 'Honor Magic7 Pro'],
  ['Honor 400', 'Honor', 2025, '6.55" AMOLED 120Hz', 'Snapdragon 7 Gen 3', '200MP', '5300mAh', '256GB', eur(499), 'Honor 400'],
  ['Honor 400 Pro', 'Honor', 2025, '6.7" AMOLED 120Hz', 'Snapdragon 8 Gen 3', '200MP ثلاثية', '5300mAh', '512GB', eur(799), 'Honor 400'],
  ['Honor Magic V5', 'Honor', 2025, '7.95" قابلة للطي', 'Snapdragon 8 Elite', '50MP ثلاثية', '5820mAh', '512GB', eur(1999), 'Honor Magic V5'],
  ['Honor Magic8 Pro', 'Honor', 2026, '6.71" OLED', 'Snapdragon 8 Elite Gen 5', '50MP + تقريب 200MP', '6270mAh', '512GB', eur(1299), 'Honor Magic8 Pro']
];

// تحويل لصيغة المنتج
const products = PHONES.map(([name, brand, year, screen, chip, cam, battery, storage, price, wiki]) => ({
  name, brand, year, storage, price, wiki,
  specs: [
    { k: 'سنة الإصدار', v: String(year) },
    { k: 'الشاشة', v: screen },
    { k: 'المعالج', v: chip },
    { k: 'الكاميرا الرئيسية', v: cam },
    ...(battery ? [{ k: 'البطارية', v: battery }] : []),
    { k: 'السعة الأساسية', v: storage },
    { k: 'السعر', v: brand === 'Honor' ? 'سعر الإطلاق الأوروبي محوّل للدولار' : 'سعر الإطلاق الرسمي في أمريكا' }
  ]
}));

module.exports = { products, EUR };
