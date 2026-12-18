# تقرير جاهزية إصدار المبيعات — تحديث 2026-12-18

## ملخص الحالة

| المرحلة | الحالة | الدليل |
|---|---|---|
| PostgreSQL 17 والترحيلات الخمسة واختبارات SQL | **نجحت** | [GitHub Actions run 50339410417](https://github.com/rery1986-cloud/sudanesetouch/actions/runs/50339410417) |
| تحديث GitHub Actions إلى Node.js 24 | **نجح** | Checkout v6 وUpload Artifact v6؛ سجل التشغيل لا يحتوي تحذير Node.js 20 |
| Playwright على GitHub-hosted Ubuntu | **وصل إلى Preview واكتشف حماية Vercel SSO** | [Playwright run 50339410363](https://github.com/rery1986-cloud/sudanesetouch/actions/runs/50339410363) |
| اختبار دخول المدير والتاجرين وعزلهم عبر الواجهة | **لم يُنفذ** | Vercel SSO منع الوصول؛ أسرار الحسابات وbypass secret غير مضبوطة |
| توجيه Preview إلى Supabase الاختباري | **أُصلح في المصدر** | كل مضيفات `sudanesetouch-*.vercel.app` تستخدم مشروع الاختبار `fdizivsvvvszvaqswfpj` |
| Backup حقيقي لقاعدة الإنتاج وStorage | **لم يُنفذ** | لم تُستخدم بيانات اتصال الإنتاج أو مفاتيح Storage |
| استعادة حقيقية إلى بيئة منفصلة | **لم تُنفذ** | أُعد Workflow محمي؛ لم تُجهز أسراره أو وجهة الاستعادة المخصصة |

## 1. PostgreSQL وGitHub Actions

- طبّقت الترحيلات الخمسة الأصلية على PostgreSQL 17 في GitHub-hosted Ubuntu.
- شغّلت اختبارات SQL للتسجيل متعدد البنود، الإجمالي، idempotency، رفض payload مختلف، رفض منتج متجر آخر، تأكيد المدير، عزل التاجر الثاني، سجل التاجر، تقارير المدير وكتالوج المتاجر.
- نجحت اختبارات سرية التعامل مع بيانات اعتماد Backup/Storage الاصطناعية فقط.
- آخر تشغيل ناجح موثق: [50339410417](https://github.com/rery1986-cloud/sudanesetouch/actions/runs/50339410417).
- سجل التشغيل: [Artifact 17244504336](https://github.com/rery1986-cloud/sudanesetouch/actions/runs/50339410417/artifacts/17244504336).
- تم تحديث الإجراءات إلى `actions/checkout@v6` و`actions/upload-artifact@v6` المتوافقة مع Node.js 24. فحص سجل التشغيل لم يجد تحذيرات Node.js 20.

**حدود الاختبار:** قاعدة PostgreSQL المستخدمة Fixture اصطناعية لعقد الجداول الذي تعتمد عليه الترحيلات؛ النجاح لا يثبت وحده مطابقة كل مخطط Supabase الإنتاجي.

## 2. Preview واختبار Playwright

- رابط المعاينة المستقر لفرع العمل:  
  https://sudanesetouch-git-sales-management-rery1986-2759.vercel.app
- آخر نشر Preview عند تحديث هذا التقرير:  
  https://sudanesetouch-1ynuw3fzo-rery1986-2759.vercel.app
- اكتشف Vercel API أن الرابط القديم الذي أُرسل سابقاً `sudanesetouch-4qmx4v8fl-rery1986-2759.vercel.app` كان مبنياً على Commit أقدم `3dc9a40`، بينما نشر الفرع الحالي أحدث بكثير.
- اكتشف Playwright أن رابط الفرع محمي بـ Vercel SSO/Deployment Protection (HTTP 200 مع صفحة الحماية). لذلك لم يحاول تسجيل الدخول إلى التطبيق.
- أسرار `SALES_ADMIN_*` و`SALES_MERCHANT1_*` و`SALES_MERCHANT2_*` و`VERCEL_AUTOMATION_BYPASS_SECRET` لم تكن متاحة في بيئة التشغيل.
- أُصلح مصدر التطبيق بحيث أي Preview على `sudanesetouch-*.vercel.app` يستخدم مشروع Supabase الاختباري `fdizivsvvvszvaqswfpj`، بينما يظل النطاق الإنتاجي المخصص على مشروع الإنتاج `gjoybqpjmiobsoskzlgf`.
- يمنع اختبار Playwright أي طلب إلى مضيف Supabase الإنتاجي. وبعد ضبط bypass secret وأسرار حسابات الاختبار، يمكنه تنفيذ اختبارات المدير والتاجرين، البيع المعلق والمؤكد، عزل التاجر، وضغطات واتساب.

**النتيجة الدقيقة:** لم تُختبر واجهة المدير أو التاجرين وظيفياً بعد. تشغيل Playwright الناجح يعني أنه حدّد عائق SSO بأمان، وليس أن اختبارات الأدوار نجحت.

## 3. Backup وStorage والاستعادة

أُضيف Workflow يدوي محمي:
`.github/workflows/sales-backup-restore.yml`

ضوابطه:
- يستخدم GitHub Environment باسم `sales-backup` مع إمكانية فرض موافقة مراجع قبل إتاحة الأسرار.
- يتحقق من أن مصدر النسخ هو مشروع الإنتاج المحدد فقط.
- يشترط مخزن S3 خاصاً مع Versioning وBlock Public Access، ويشفّر الحزمة باستخدام age وSSE-KMS.
- لا يرفع ملفات قاعدة البيانات أو Storage إلى GitHub Artifacts.
- يرفض الاستعادة إلى الإنتاج أو مشروع UI الاختباري، ويشترط مشروع استعادة مخصصاً وفارغاً.
- يرفض ملفات الأرشيف ذات المسارات غير الآمنة.
- لا ينشئ مشاريع أو فروع Supabase أو موارد مدفوعة.

**ما لم يحدث:** لم تُنشأ نسخة حقيقية من الإنتاج، ولم تُصدّر ملفات Storage، ولم تُستعد نسخة إلى مشروع اختبار. يجب إعداد أسرار البيئة ووجهة الاستعادة المخصصة أولاً. تفاصيل الإعداد وأسماء الأسرار وطريقة طلب التشغيل موجودة في `WORKFLOW-SETUP-AR.md`.

نسخة قاعدة البيانات تستثني مخططات Supabase المُدارة؛ ولا تشمل كلمات مرور Auth أو MFA أو إعدادات المشروع. لذلك لا تُسمّى نسخة كاملة لكل مكونات Supabase.

## 4. حدود الأمان والتغييرات

- جميع التغييرات على `sales-management` فقط.
- لم يحدث دمج إلى `main`.
- لم تُنفذ أي كتابة أو Migration على قاعدة الإنتاج.
- لم يحدث Production Deploy؛ عمليات Vercel التي ظهرت هي Preview deployments للفرع.
- لم تُنشأ موارد مدفوعة.
- لم تُطلب كلمات مرور أو مفاتيح حقيقية في المحادثة.
- لا توجد بيانات إنتاج أو بيانات عملاء في GitHub Artifacts.

## الخلاصة

اختبارات PostgreSQL نجحت بعد تحديث إجراءات Node.js 24. تم إعداد Playwright على GitHub-hosted Ubuntu، لكنه أكد أن Vercel SSO يمنع اختبارات الدخول حتى تُضبط أسرار الوصول والحسابات. كما أصبح Workflow النسخ المشفر والاستعادة المنفصلة جاهزاً من ناحية الإعداد، لكنه لم يُشغّل ببيانات حقيقية. لا يُعلن إصدار المبيعات جاهزاً للإطلاق قبل اكتمال اختبار الأدوار وBackup/Restore الحقيقي.
