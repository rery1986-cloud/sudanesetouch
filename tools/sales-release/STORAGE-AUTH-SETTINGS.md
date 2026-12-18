# تصدير Storage وAuth وإعدادات المشروع

هذه خطوات مستقلة عن `backup-production.sh`. لا تضع أي مفتاح أو كلمة مرور أو ملف تصدير يحتوي بيانات مستخدمين داخل Git.

## Storage objects
1. من لوحة Supabase للإنتاج افتحي **Storage → S3** واستخرجي S3 endpoint وAccess/Secret keys المخصصة لـ S3.
2. على جهاز موثوق ثبّتي `rclone`، ثم شغّلي من جذر المستودع:
   ```bash
   SUPABASE_PROJECT_REF=gjoybqpjmiobsoskzlgf SUPABASE_S3_ENDPOINT='https://PROJECT_REF.storage.supabase.co/storage/v1/s3' ./tools/sales-release/export-storage.sh
   ```
3. أدخلي المفاتيح في المطالبات المخفية. لا تضعيها في الأمر أو ملف shell أو Git. السكربت يكتب إعداد rclone مؤقتاً بصلاحية 600 ويحذفه عند الخروج.
4. افحصي `SHA256SUMS` وعدد الملفات وأحجامها. المجلدات `media` و`chat-images` و`receipts` تُنسخ إلى مجلد النسخ المحلي؛ عملية `copy` لا تحذف من المصدر.

## Auth users (بدون أسرار المصادقة)
- لا تصدّري جدول `auth.users` كاملاً ولا حقول `encrypted_password` أو refresh/access tokens أو MFA secrets.
- من SQL Editor في مشروع اختبار/نسخة آمنة، صدّري فقط الحد الأدنى اللازم لجرد الحسابات وإعادة دعوتها، مثل:
  ```sql
  select id, email, phone, created_at, email_confirmed_at, phone_confirmed_at,
         raw_app_meta_data ->> 'role' as app_role
  from auth.users
  order by created_at;
  ```
- هذا الملف يحتوي بيانات شخصية؛ خزّنيه مشفراً ومقيد الوصول، ولا ترفعيه للمستودع. لا يحتوي كلمات المرور. بعد الاستعادة قد يلزم إرسال دعوات أو روابط إعادة تعيين كلمة المرور، وإعادة إعداد MFA لكل مستخدم.
- لا تنفّذي استيراداً مباشراً إلى `auth.users` في الإنتاج أو الاختبار دون خطة مستقلة ومراجعة.

## Project settings
سجّلي يدوياً في مستند محمي (لا في Git) ما يلي:
- إصدار/منطقة المشروع، إعدادات Auth providers، Site URL وRedirect URLs.
- SMTP provider واسم المرسل (لا تسجّلي كلمات المرور أو API secrets).
- أسماء Edge Functions وإعدادات الجدولة، مع قائمة بأسماء الأسرار فقط؛ أعيدي إدخال قيم الأسرار من مدير الأسرار.
- إعدادات Storage buckets وسياسات الوصول، CORS/allowed origins، إعدادات الدومين وDNS.
- إعدادات النسخ الاحتياطي/الاحتفاظ والخطة وحدودها.
- أسماء مفاتيح API العامة فقط عند الحاجة؛ لا تنسخي service-role أو secret keys إلى الملفات.

## حدود النسخة
نسخة قاعدة البيانات لا تشمل Storage objects أو Auth password hashes أو إعدادات لوحة Supabase. لا تسمّيها نسخة كاملة ولا تعتمديها قبل اختبار استعادة منفصل لكل جزء.
