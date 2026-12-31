# خط أساس تفكيك index.html — المرحلتان 0 و1
تاريخ: 2026-12-31 | قاعدة العمل: main عند `8362837` | حجم index.html قبل: 1,096,876 بايت / 9,929 سطرًا.

## قاعدة كل مرحلة
قسم واحد، نقل حرفي دون إعادة تسمية أو تغيير سلوك، PR مستقل قابل للرجوع، نفس ترتيب تحميل السكربتات والتنسيقات، رقم نسخة في رابط الملف الجديد ضد الكاش، اختبارات الريبو + تحقق حي. خطوط حمراء لا تُمس قواعدها أثناء النقل: بوابة التسجيل، خصوصية النساء، مسار واتساب، الأدمن، تسجيل الدخول.

## خريطة الملف (قبل المرحلة 1)
- `head`: ميتا/OG، Tailwind CDN، supabase-js، خطوط Cairo/Amiri، كتلة `<style>` رئيسية (الأسطر 34–192)، ثم home-market.css وsections.css وnew-year-season-2027.css.
- `body` هيكل: شريط علوي، شريط إعلاني، هيدر وتنقل، حاوية العرض الرئيسي، التذييل (من ~262)، modalRoot/modalContent (~301)، toastContainer (~307).
- سكربتات مبكرة (~309–319): supabase-env، supabase-config، home-market، admin-mfa، admin-ops، admin-support، admin-marketing، admin-finance، admin-pages، auth-entry (بوابة التسجيل)، faq.
- السكربت الداخلي الكبير: إعداد Supabase وحارس البيئة، `supabaseClient` (~931)، الحالة `db = loadDB()` و`appState` (~1222)، ثم دوال العرض والأقسام: الرئيسية/البحث، الخدمات بتبويبات الخصوصية الأربعة (فيها كتلة `<style>` صغيرة داخل قالب الخدمات ~5520 تُنقل مع مرحلة الخدمات 7)، المتجر/المنتجات، العروض، الرسائل، التسجيل/الدخول، لوحة التاجر/مقدم الخدمة، أجزاء أدمن.
- سكربتات أخيرة (~9753 ثم ~9906–9926): lightbox، product-page، audience، legal-text، terms-consent، support-tickets، private-section، bottom-nav، sales-management، commerce، super-admin، admin-visitors، admin-conversations، admin-returns، admin-notifications، store-directory، store-rich-cards-config، store-sharing، new-year-season-2027.config، new-year-season-2027. وبينها روابط bottom-nav.css وstore-directory.css.
- متغيرات/واجهات مشتركة يجب بقاء أسمائها: `db`، `appState`، `supabaseClient`، وخصائص `window.*` التي تتبادلها الملفات المفصولة (مثل `window.__stAuth`، `window.audienceMatches`، `window.openSupportTickets`، دوال دليل المتاجر `window.__storeDirectory*`).
- مفصول أصلًا: 35 ملف JS في assets/js، و6 ملفات CSS، وصفحات مستقلة faq/contact/support/complaints/privacy/terms، و17 ملف اختبار.

## خط أساس الاختبارات (قبل أي نقل)
`node --test tests/*.test.cjs`: ‏122 ناجح / 2 فاشل من 124. الفشلان سابقان لهذه المرحلة:
1. `season end remains local midnight on January 3, 2027` — إعداد الموسم تغيّر لبنر الإعلانات من 2 يناير.
2. `pages, routes, build and sitemap are wired` (restaurants-live) — المطاعم/اللايف أُزيلا من الموقع الحي عمدًا وبقي الاختبار على التوصيل القديم.
لا يُصلحان داخل مرحلتي 0–1؛ موثقان هنا حتى لا يُنسبا للنقل.

## المرحلة 1 — التنسيقات
نُقلت كتلة `<style>` الرئيسية حرفيًا إلى `assets/css/app.css` ورُبطت في نفس موضعها (بعد الخطوط، قبل home-market.css) برقم نسخة `?v=20261231-split1`. build-public.sh ينسخ assets كلها أصلًا فلا تغيير فيه.
ملاحظة موثقة لا تُغيَّر هنا: رابط `sections.css` في head بينما build-public.sh يحذف الملف من النشر (بقايا إزالة المطاعم/اللايف) فيرجع 404 حيًا؛ إزالة الرابط أو إعادة الملف قرار منفصل خارج النقل الحرفي.
