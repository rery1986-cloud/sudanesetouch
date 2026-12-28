# بيئة اختبار معزولة — Sudanese Touch (P3)

## الحالة
- **لم تُنشأ أي بيئة مستضافة أو مدفوعة، ولم يُتصل بقاعدة الإنتاج.**
- في بيئة عمل زين الحالية: لا Docker ولا Supabase CLI ولا PostgreSQL،
  لذلك تشغيل Supabase المحلي هنا غير ممكن الآن (عائق أدوات، لا قرار).
- العزل مضمون برمجيًا قبل أي بيئة: انظر `assets/js/supabase-config.js`
  واختبارات `tests/supabase-config.test.cjs` — Preview بلا إعداد اختبار
  محظور الاتصال، وPreview بإعداد إنتاجي محظور، والبناء غير الإنتاجي
  برابط إنتاج يفشل (`build-public.sh`).

## الخيار الموصى به: Supabase محلي (مجاني، رسمي)
على جهاز رؤي أو أي جهاز تطوير فيه Docker:
1. تثبيت Supabase CLI الرسمي وDocker.
2. `supabase init` إن لم يوجد `supabase/config.toml` (غير موجود في الريبو حاليًا).
3. `supabase start` — يشغّل Postgres/Auth/Storage/Studio محليًا.
4. `supabase db reset` — يطبّق ترحيلات `supabase/migrations/` (80 ملفًا)
   ثم `supabase/seed.sql` إن وُجد.
5. تشغيل الموقع محليًا مع حقن الإعداد المحلي:
   `ST_SUPABASE_ENV=local ST_SUPABASE_URL=http://127.0.0.1:54321 ST_SUPABASE_PUBLISHABLE_KEY=<local publishable> sh build-public.sh`
   ثم تقديم `_site/` بأي خادم ثابت على localhost.
   (المفتاح المحلي يظهر من `supabase status`؛ لا يُحفظ في الريبو.)
6. بذر حسابات وهمية: `node scripts/seed-local-test-env.mjs`
   (يرفض أي رابط غير localhost/127.0.0.1).

## فجوات معروفة قبل أن تكون البيئة مطابقة
- الريبو لا يصف الإنتاج كاملًا (تدقيق P1): 27 RPC ودالتا Edge
  (`admin-session`/`admin-invite`) وتعريف `private.is_platform_admin()`
  خارج الريبو. بيئة مبنية من الريبو فقط قد تختلف عن الحي.
- لذلك قبل الاعتماد عليها لاختبار النشر: جرد حي **schema-only**
  قراءة-فقط بموافقة رؤي، ثم توليد ترحيلات ناقصة في الريبو.
- لا تُنسخ أي بيانات عملاء/تجار حقيقية؛ البذر وهمي بالكامل
  (نطاق `example.test`، أرقام `+2490000000xx` وهمية).

## حسابات البذر المخططة
| الحساب | الدور | الغرض |
|---|---|---|
| admin@example.test | إدارة | اختبار مركز الإدارة وMFA |
| store1@example.test | تاجر | متجر تجريبي ١ + منتجات وهمية |
| store2@example.test | تاجر | متجر تجريبي ٢ (عملة مختلفة) |
| customer@example.test | عميلة | طلب/حجز/تواصل واتساب تجريبي |
كلمات المرور تُولَّد وقت التشغيل وتُطبع محليًا فقط، لا تُحفظ في الريبو.

## بدائل مرفوضة/مؤجلة
- مشروع Supabase مستضاف ثانٍ: يحتاج موافقة رؤي (قد يستهلك كوتة المنظمة
  المحذّرة أصلًا) — لا يُنشأ دون موافقة.
- Vercel Preview وحده: كان سيضرب الإنتاج؛ الآن fail-closed، ويعمل فقط
  عند ضبط `ST_SUPABASE_*` لبيئة اختبار حقيقية في إعدادات Preview.
