# إعداد وتشغيل اختبارات المبيعات والنسخ الاحتياطي

كل الإعدادات تخص فرع `sales-management`. لا ترسلي كلمات المرور أو مفاتيح S3 أو URI في المحادثة أو ملفات Git.

## 1) اختبار Playwright

Workflow:
`.github/workflows/sales-preview-playwright.yml`

رابط Actions:
https://github.com/rery1986-cloud/sudanesetouch/actions/workflows/sales-preview-playwright.yml

أضيفي القيم التالية في **Settings → Secrets and variables → Actions → Repository secrets**:

- `SALES_ADMIN_EMAIL`
- `SALES_ADMIN_PASSWORD`
- `SALES_MERCHANT1_EMAIL`
- `SALES_MERCHANT1_PASSWORD`
- `SALES_MERCHANT2_EMAIL`
- `SALES_MERCHANT2_PASSWORD`
- `VERCEL_AUTOMATION_BYPASS_SECRET` فقط إذا كان Preview محمياً بـ Vercel Deployment Protection، وباستخدام bypass secret مخصص للاختبار.

لا تضعي كلمات المرور في ملفات المشروع. عند غياب الأسرار، ينفذ الاختبار فحص الوصول وعزل Supabase فقط، ويصرّح بأن اختبارات الدخول متخطاة. الاختبار يمنع أي طلب إلى Supabase الإنتاجي.

## 2) النسخ الاحتياطي والاستعادة

Workflow:
`.github/workflows/sales-backup-restore.yml`

رابط Actions:
https://github.com/rery1986-cloud/sudanesetouch/actions/workflows/sales-backup-restore.yml

أنشئي GitHub Environment باسم `sales-backup`، وفعّلي **Required reviewers** قبل إضافة أسرار البيئة التالية:

- `SALES_PRODUCTION_DATABASE_URL`
- `SALES_PRODUCTION_S3_ENDPOINT`
- `SALES_PRODUCTION_S3_ACCESS_KEY_ID`
- `SALES_PRODUCTION_S3_SECRET_ACCESS_KEY`
- `SALES_BACKUP_AGE_RECIPIENT`
- `SALES_BACKUP_AGE_IDENTITY`
- `SALES_BACKUP_S3_BUCKET`
- `SALES_BACKUP_KMS_KEY_ID`
- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`
- `AWS_REGION`
- `SALES_RESTORE_TEST_PROJECT_REF`
- `SALES_RESTORE_TEST_DATABASE_URL`
- `SALES_RESTORE_TEST_S3_ENDPOINT`
- `SALES_RESTORE_TEST_S3_ACCESS_KEY_ID`
- `SALES_RESTORE_TEST_S3_SECRET_ACCESS_KEY`

مخزن النسخ الخارجي يجب أن يكون خاصاً، مع تفعيل S3 Versioning وBlock Public Access. تُشفّر الحزمة باستخدام age قبل رفعها، ويُستخدم SSE-KMS عند الرفع. لا ينشئ الـWorkflow GitHub Artifacts ولا يرفع بيانات الإنتاج إلى GitHub.

**تشغيل النسخ الاحتياطي دون دمج إلى main:** من GitHub افتحي فرع `sales-management` وأنشئي الملف `tools/sales-release/requests/backup.txt` ومحتواه سطر واحد:
`BACKUP PRODUCTION`

**تشغيل الاستعادة:** أنشئي الملف `tools/sales-release/requests/restore.txt` بسطرين:
1. `RESTORE TO ISOLATED TEST`
2. مفتاح كائن النسخة المشفرة الذي أعاده تشغيل النسخ.

ثم احفظي الملف على فرع `sales-management`. سيبدأ الـWorkflow بعد الـPush، وسيطلب موافقة المراجع المحدد في Environment قبل إتاحة الأسرار.

الاستعادة تتطلب مشروع Supabase مخصصاً وفارغاً، لا الإنتاج `gjoybqpjmiobsoskzlgf` ولا مشروع UI الاختباري `fdizivsvvvszvaqswfpj`. لا ينشئ الـWorkflow مشروعاً أو فرعاً أو مورداً مدفوعاً. إذا لم يكن مشروع الاستعادة المخصص موجوداً، لا تشغّلي خطوة restore.

## 3) حدود التغطية

نسخة قاعدة البيانات تستثني مخططات Supabase المُدارة، ونسخة Storage تشمل buckets: `media`, `chat-images`, `receipts`. Auth password hashes وMFA والأسرار وإعدادات المشروع ليست ضمن النسخة. لا تعتبريها نسخة شاملة لكل مكونات Supabase.
