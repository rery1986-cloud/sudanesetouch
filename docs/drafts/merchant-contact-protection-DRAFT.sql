-- ============================================================================
-- مسودة — لا تُطبَّق على الإنتاج دون موافقة صريحة من مالكة المنصة،
-- وجرد حي قراءة-فقط لتعريف get_merchant_contact الحي وprivate.is_platform_admin()،
-- ومحاكاة متراجعة (rolled-back simulation) على نسخة آمنة أولاً.
-- DRAFT ONLY — NOT APPLIED. P1 closure, 2026-12-28.
--
-- الهدف: حماية get_merchant_contact من الجمع الجماعي لأرقام التجار
-- مع الحفاظ على تواصل واتساب المشروع.
-- الوضع الحالي (من الريبو، 20261127000011_merchant_products.sql):
--   أي مستخدم مسجل يكشف رقم أي تاجر معتمد متاح، بلا فحص is_active،
--   بلا حد معدل، بلا سجل كشف. حساب مجاني واحد يجمع كل الأرقام آلياً.
--
-- التصميم:
--   1) هوية: auth.uid() إلزامي؛ حساب profiles.is_active=false مرفوض.
--   2) المالك والإدارة: معفيان من الحد (وصول مشروع لرقمهما/إدارتهما)،
--      ويُسجَّل الكشف في السجل مع outcome='owner'/'admin'.
--   3) حد معدل على التجار الجدد (distinct merchants) فقط:
--        10 تجار جدد / ساعة  و  30 تاجراً جديداً / 24 ساعة  لكل حساب.
--      إعادة كشف تاجر سبق كشفه خلال 24 ساعة لا تستهلك الحد
--      (الرقم صار معروفاً أصلاً؛ المنع لا يحمي شيئاً ويكسر التواصل المشروع).
--      بهذا الحد جمع أرقام ~66 متجراً يحتاج 3 أيام على الأقل من حساب واحد
--      وكل خطوة مسجلة، بينما العميلة المشروعة نادراً تتجاوز بضعة متاجر/يوم.
--      الحدود قرار مالكة قابل للتعديل قبل التطبيق.
--   4) سجل تدقيق contact_reveal_log: من كشف، أي تاجر، متى، النتيجة —
--      دون تخزين رقم الهاتف نفسه. لا وصول مباشر لأي دور عميل؛
--      القراءة للإدارة فقط عبر سياسة RLS.
--   5) عقد أخطاء للواجهة: استثناءات برسائل ثابتة
--        'account_disabled' | 'contact_reveal_rate_limited'
--      بينما يبقى NULL لغير المسجل/تاجر غير متاح/لا رقم (كما اليوم)
--      حتى لا ينكسر أي مستدعٍ قائم.
--   6) قفل استشاري لكل حساب (advisory xact lock) لمنع تجاوز الحد
--      بطلبات متوازية.
-- ============================================================================

-- سجل الكشف ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contact_reveal_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id uuid NOT NULL,
  merchant_id uuid NOT NULL,
  outcome text NOT NULL CHECK (outcome IN
    ('revealed', 'repeat', 'owner', 'admin', 'order_exempt', 'rate_limited', 'disabled')),
  revealed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contact_reveal_log_actor_time_idx
  ON public.contact_reveal_log (actor_user_id, revealed_at DESC);
CREATE INDEX IF NOT EXISTS contact_reveal_log_merchant_time_idx
  ON public.contact_reveal_log (merchant_id, revealed_at DESC);

ALTER TABLE public.contact_reveal_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contact_reveal_log FROM PUBLIC, anon, authenticated;
-- لا منح مباشر: الإدخال من الدالة SECURITY DEFINER فقط،
-- والقراءة للإدارة عبر سياسة (تُفعَّل بعد التحقق من is_platform_admin حياً).
DROP POLICY IF EXISTS contact_reveal_log_admin_select ON public.contact_reveal_log;
CREATE POLICY contact_reveal_log_admin_select
  ON public.contact_reveal_log FOR SELECT TO authenticated
  USING (private.is_platform_admin());
GRANT SELECT ON public.contact_reveal_log TO authenticated;
-- احتفاظ مقترح: حذف أقدم من 180 يوماً بجدولة لاحقة بقرار مالكة (غير منفذ هنا).

-- الدالة المحمية -----------------------------------------------------------
-- ملاحظة: تُزال STABLE لأن الدالة صارت تكتب في سجل الكشف.
CREATE OR REPLACE FUNCTION public.get_merchant_contact(p_merchant_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor uuid := (SELECT auth.uid());
  phone text;
  owner_id uuid;
  is_admin boolean;
  hourly_new int;
  daily_new int;
  already boolean;
  -- حدود قابلة للتعديل بقرار المالكة قبل التطبيق:
  limit_hourly_new constant int := 10;   -- تجار جدد / ساعة
  limit_daily_new  constant int := 30;   -- تجار جدد / 24 ساعة
BEGIN
  IF actor IS NULL OR p_merchant_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT m.contact_phone, m.user_id INTO phone, owner_id
  FROM public.merchants m
  WHERE m.id = p_merchant_id
    AND (m.user_id = actor
         OR private.is_platform_admin()
         OR (m.verification_status = 'approved' AND m.is_available));
  IF NOT FOUND OR phone IS NULL OR btrim(phone) = '' THEN
    RETURN NULL;
  END IF;

  is_admin := private.is_platform_admin();

  -- المالك/الإدارة: وصول مشروع، يُسجَّل ولا يخضع للحد.
  IF owner_id = actor OR is_admin THEN
    INSERT INTO public.contact_reveal_log (actor_user_id, merchant_id, outcome)
    VALUES (actor, p_merchant_id, CASE WHEN owner_id = actor THEN 'owner' ELSE 'admin' END);
    RETURN phone;
  END IF;

  -- حساب معطّل: مرفوض صراحة (اليوم يستطيع الكشف).
  IF EXISTS (SELECT 1 FROM public.profiles p
             WHERE p.id = actor AND NOT p.is_active) THEN
    -- ملاحظة مثبتة بمحاكاة PGlite (2026-12-28): أي INSERT قبل RAISE يُلغى
    -- مع المعاملة، فلا يُسجَّل الحظر هنا. تسجيل المحاولات المحظورة يحتاج
    -- عقداً مختلفاً (قيمة مرجعة مميزة + تعديل كل المستدعين، أو تسجيل
    -- مستقل المعاملة) بقرار مالكة قبل التطبيق.
    RAISE EXCEPTION 'account_disabled';
  END IF;

  -- صاحبة طلب شراء فعلي لدى هذا التاجر (غير ملغي، آخر 90 يوماً): معفية من
  -- الحد حتى لا ينكسر واتساب ما بعد الطلب؛ الحصاد عبر هذا المسار يتطلب
  -- إنشاء طلبات مرئية للتجار ومسجلة هنا.
  IF EXISTS (SELECT 1 FROM public.sales_orders o
             WHERE o.customer_user_id = actor AND o.merchant_id = p_merchant_id
               AND o.status NOT IN ('cancelled', 'refunded')
               AND o.sale_at > now() - interval '90 days') THEN
    INSERT INTO public.contact_reveal_log (actor_user_id, merchant_id, outcome)
    VALUES (actor, p_merchant_id, 'order_exempt');
    RETURN phone;
  END IF;

  -- منع سباق الطلبات المتوازية لنفس الحساب.
  PERFORM pg_advisory_xact_lock(hashtext('contact_reveal:' || actor::text));

  -- إعادة كشف تاجر معروف خلال 24 ساعة: لا تستهلك الحد.
  SELECT EXISTS (
    SELECT 1 FROM public.contact_reveal_log l
    WHERE l.actor_user_id = actor AND l.merchant_id = p_merchant_id
      AND l.outcome IN ('revealed', 'repeat', 'order_exempt')
      AND l.revealed_at > now() - interval '24 hours'
  ) INTO already;
  IF already THEN
    INSERT INTO public.contact_reveal_log (actor_user_id, merchant_id, outcome)
    VALUES (actor, p_merchant_id, 'repeat');
    RETURN phone;
  END IF;

  -- عدّ التجار الجدد (distinct) في النافذتين.
  SELECT count(DISTINCT l.merchant_id) INTO hourly_new
  FROM public.contact_reveal_log l
  WHERE l.actor_user_id = actor AND l.outcome = 'revealed'
    AND l.revealed_at > now() - interval '1 hour';
  SELECT count(DISTINCT l.merchant_id) INTO daily_new
  FROM public.contact_reveal_log l
  WHERE l.actor_user_id = actor AND l.outcome = 'revealed'
    AND l.revealed_at > now() - interval '24 hours';

  IF hourly_new >= limit_hourly_new OR daily_new >= limit_daily_new THEN
    -- كما أعلاه: INSERT قبل RAISE يُلغى مع المعاملة (مثبت بمحاكاة PGlite).
    RAISE EXCEPTION 'contact_reveal_rate_limited';
  END IF;

  INSERT INTO public.contact_reveal_log (actor_user_id, merchant_id, outcome)
  VALUES (actor, p_merchant_id, 'revealed');
  RETURN phone;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_merchant_contact(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_merchant_contact(uuid) TO authenticated;

-- تراجع (rollback) عند الحاجة بعد أي تطبيق مستقبلي:
--   إعادة تعريف الدالة من 20261127000011_merchant_products.sql كما هي،
--   ثم DROP TABLE public.contact_reveal_log; (بعد حفظ نسخة إن لزم)
-- اختبارات القبول قبل التطبيق (محاكاة متراجعة):
--   1) عميلة تكشف 10 تجار جدد في ساعة: تنجح؛ الـ11: rate_limited.
--   2) إعادة كشف أي من العشرة: تنجح ولا تستهلك حداً.
--   3) 30 تاجراً جديداً في 24 ساعة: الـ31 rate_limited حتى مرور النافذة.
--   4) حساب is_active=false: account_disabled.
--   5) مالك/إدارة: ينجح دائماً ويُسجَّل owner/admin.
--   6) زائرة/تاجر غير معتمد أو غير متاح: NULL كما اليوم.
--   7) طلبات متوازية فوق الحد: لا تتجاوز الحد (advisory lock).
--   8) عميلة بلغت الحد ولديها طلب فعلي لدى تاجر جديد: يصلها الرقم order_exempt.
--   9) كل كشف ناجح له صف في contact_reveal_log بلا رقم هاتف؛ المحاولات
--      المحظورة (rate_limited/disabled) لا تُسجَّل بالعقد الحالي لأن
--      الاستثناء يلغي المعاملة — قيد صريح يحتاج قرار مالكة إن لزم سجلها.
-- حد متبقٍّ صريح: الحد لكل حساب لا يوقف تعدد الحسابات (Sybil)؛ خيارات لاحقة
-- بقرار مالكة: حد أشد للحسابات الجديدة، أو ربط الكشف بتأكيد بريد/هاتف.
