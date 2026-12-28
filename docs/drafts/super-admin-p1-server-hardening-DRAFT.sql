-- ============================================================================
-- مسودة — لا تُطبَّق على الإنتاج دون موافقة صريحة من مالكة المنصة ومحاكاة متراجعة.
-- DRAFT ONLY — do not apply to production without owner approval + rolled-back simulation.
-- مرحلة تحصين أمان مركز الإدارة (P1) — 2026-12-28
-- قبل التطبيق: جرد حي قراءة-فقط لتعريفات private.is_platform_admin()
-- وget_booking_provider_contact وسياسات الجداول المعنية، لأن الريبو لا يصف الحي كاملاً.
-- ============================================================================

-- 1) قائمة صلاحيات الرابط المفتوح: إضافة manage_merchants وapprove_registrations
--    (الواجهة تعرضهما الآن؛ الخادم يرفضهما حتى تُطبَّق هذه المسودة).
--    يُعاد تعريف create_open_moderator_invitation بنفس جسم
--    20261127000023_open_invites.sql مع توسيع قائمة التحقق فقط إلى:
--    ('manage_ads','manage_providers','manage_reports','manage_categories',
--     'manage_merchants','approve_registrations')
--    [الجسم الكامل يُنسخ من التعريف الحي وقت التطبيق، لا من هذه المسودة.]

-- 2) فحص manage_reports خادمياً في دوال النزاعات
--    حالياً دوال staff_* في 20261127000018_disputes.sql تكتفي بـ is_moderator().
--    المقترح: استبدال الشرط بـ private.mod_has_perm('manage_reports')
--    مع إبقاء تجاوز الإدارة الكاملة داخل mod_has_perm إن وُجد،
--    بعد التحقق من تعريفه الحي. [لا يُكتب الجسم هنا قبل الجرد الحي.]

-- 3) سجل كشف أرقام التواصل + حد معدل لـ get_merchant_contact
--    المقترح: جدول contact_reveal_log(actor_user_id, merchant_id, revealed_at)
--    بلا رقم الهاتف نفسه، وحد مثل 30 كشفاً/ساعة/حساب و200/يوم،
--    وفحص profiles.is_active للطالب، مع إبقاء التواصل المشروع عبر واتساب.
--    [تصميم فقط — يحتاج قرار المالكة في الحدود قبل أي تطبيق.]

-- 4) إنفاذ is_active خادمياً
--    الواجهة الآن ترفض الحساب المعطّل في كل مسارات الدخول غير الإدارية،
--    لكن RLS/RPC العامة لا تفحص is_active غالباً. المقترح لاحقاً:
--    دالة private.is_active_account() تُدمج تدريجياً في سياسات الكتابة
--    الحساسة، بعد جرد السياسات الحية واختبار عدم كسر الجلسات القائمة.

-- 5) خصوصية النساء خادمياً
--    توثيق تعريفات admin_set_provider_visibility وجدول private_section_access
--    وعمودي audience/visibility في الريبو من الجرد الحي، ثم إضافة قيد:
--    audience='women' يستلزم visibility='private' (trigger أو check)،
--    حتى لا يعتمد الحارس على الواجهة وحدها.
