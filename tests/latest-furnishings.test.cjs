const assert = require('node:assert');
const fs = require('node:fs');
const home = fs.readFileSync('assets/js/home-market.js', 'utf8');
const index = fs.readFileSync('assets/js/store.js', 'utf8'); // تصنيفات المتجر في store.js منذ مرحلة التفكيك 8
assert(home.includes('"الثوب السوداني", "مفروشات"'), 'مفروشات بعد الثوب السوداني');
assert(home.includes('dynamicCats'), 'مجموعات ديناميكية لكل تصنيف');
assert(home.includes('"جديد المتاجر"'), 'منتجات أخرى تظهر في جديد المتاجر');
assert(home.indexOf('addBlock("الأسر المنتجة"') > home.indexOf('dynamicCats.slice'), 'الأسر المنتجة أخيرة');
assert(index.includes('"مفروشات"'), 'مفروشات في تصنيفات المتجر');
assert(fs.readFileSync('index.html', 'utf8').includes('home-market.js?v=20270102-latest'), 'كسر كاش');
console.log('latest-furnishings ok');
