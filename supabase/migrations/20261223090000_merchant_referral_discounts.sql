-- Merchant referral attribution and configurable annual subscription discounts.
-- Additive only: existing profiles and subscriptions are preserved.
CREATE TABLE IF NOT EXISTS public.merchant_referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  referred_user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT merchant_referrals_not_self CHECK (merchant_user_id <> referred_user_id)
);
CREATE INDEX IF NOT EXISTS merchant_referrals_merchant_created_idx
  ON public.merchant_referrals (merchant_user_id, created_at DESC);
ALTER TABLE public.merchant_referrals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.merchant_referrals FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.merchant_referral_discount_tiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  min_referrals integer NOT NULL UNIQUE CHECK (min_referrals > 0),
  discount_percent numeric(5,2) NOT NULL CHECK (discount_percent >= 0 AND discount_percent <= 100),
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.merchant_referral_discount_tiers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.merchant_referral_discount_tiers FROM PUBLIC, anon, authenticated;

-- Preserve the existing published promise: 100 confirmed referrals = 30% off annual plans.
INSERT INTO public.merchant_referral_discount_tiers (min_referrals, discount_percent)
VALUES (100, 30)
ON CONFLICT (min_referrals) DO NOTHING;

CREATE OR REPLACE FUNCTION private.capture_merchant_referral()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.registration_source = 'referral'
     AND NEW.referred_by IS NOT NULL
     AND NEW.referred_by <> NEW.id
     AND EXISTS (SELECT 1 FROM public.merchants m WHERE m.user_id = NEW.referred_by) THEN
    INSERT INTO public.merchant_referrals (merchant_user_id, referred_user_id)
    VALUES (NEW.referred_by, NEW.id)
    ON CONFLICT (referred_user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.capture_merchant_referral() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS capture_merchant_referral ON public.profiles;
CREATE TRIGGER capture_merchant_referral
AFTER INSERT ON public.profiles
FOR EACH ROW EXECUTE FUNCTION private.capture_merchant_referral();

ALTER TABLE public.subscription_payments
  ADD COLUMN IF NOT EXISTS base_amount numeric(10,2),
  ADD COLUMN IF NOT EXISTS referral_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS referral_discount_percent numeric(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS referral_discount_amount numeric(10,2) NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION private.merchant_referral_discount(p_user_id uuid)
RETURNS TABLE(referral_count integer, discount_percent numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $
DECLARE n integer; pct numeric;
BEGIN
  SELECT count(*)::integer INTO n FROM public.merchant_referrals r\n  JOIN public.profiles p ON p.id = r.referred_user_id\n  WHERE r.merchant_user_id = p_user_id AND p.profile_completed AND p.account_status = 'active';
  SELECT t.discount_percent INTO pct
  FROM public.merchant_referral_discount_tiers t
  WHERE t.is_active AND t.min_referrals <= n
  ORDER BY t.min_referrals DESC LIMIT 1;
  RETURN QUERY SELECT coalesce(n,0), coalesce(pct,0)::numeric;
END;
$;
REVOKE ALL ON FUNCTION private.merchant_referral_discount(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_merchant_referral_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE actor uuid := (SELECT auth.uid()); n integer; pct numeric;
BEGIN
  IF actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = actor AND p.account_type = 'merchant'
  ) THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT d.referral_count, d.discount_percent INTO n, pct
  FROM private.merchant_referral_discount(actor) d;
  RETURN jsonb_build_object('total', coalesce(n,0), 'confirmed', coalesce(n,0),
    'discount_percent', coalesce(pct,0));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_merchant_referral_counts()
RETURNS TABLE(merchant_id uuid, merchant_user_id uuid, store_name text, referral_count bigint, discount_percent numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  RETURN QUERY
  WITH counts AS (
    SELECT m.id, m.user_id, coalesce(m.business_name, m.display_name, 'متجر') AS label,
           count(r.referred_user_id)::bigint AS n
    FROM public.merchants m
    LEFT JOIN public.merchant_referrals r ON r.merchant_user_id = m.user_id
    GROUP BY m.id, m.user_id, m.business_name, m.display_name
  )
  SELECT c.id, c.user_id, c.label, c.n,
         coalesce((SELECT t.discount_percent FROM public.merchant_referral_discount_tiers t
                   WHERE t.is_active AND t.min_referrals <= c.n
                   ORDER BY t.min_referrals DESC LIMIT 1), 0)::numeric
  FROM counts c ORDER BY c.n DESC, c.label;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_referral_discount_tiers()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
    'id', id, 'min_referrals', min_referrals, 'discount_percent', discount_percent, 'is_active', is_active
  ) ORDER BY min_referrals) FROM public.merchant_referral_discount_tiers), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_save_referral_discount_tiers(p_tiers jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE item jsonb; n integer; pct numeric;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  IF jsonb_typeof(p_tiers) <> 'array' OR jsonb_array_length(p_tiers) > 50 THEN
    RAISE EXCEPTION 'invalid tiers';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_tiers) x
    WHERE coalesce((x->>'min_referrals')::integer,0) <= 0
       OR coalesce((x->>'discount_percent')::numeric,-1) < 0
       OR coalesce((x->>'discount_percent')::numeric,101) > 100
  ) THEN RAISE EXCEPTION 'invalid tier values'; END IF;
  IF (SELECT count(*) FROM (SELECT (x->>'min_referrals')::integer
       FROM jsonb_array_elements(p_tiers) x GROUP BY 1 HAVING count(*) > 1) d) > 0
    THEN RAISE EXCEPTION 'duplicate referral thresholds'; END IF;

  DELETE FROM public.merchant_referral_discount_tiers;
  FOR item IN SELECT value FROM jsonb_array_elements(p_tiers)
  LOOP
    n := (item->>'min_referrals')::integer;
    pct := (item->>'discount_percent')::numeric;
    INSERT INTO public.merchant_referral_discount_tiers(min_referrals, discount_percent, is_active)
    VALUES (n, pct, coalesce((item->>'is_active')::boolean, true));
  END LOOP;
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_subscription_plans()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE actor uuid := (SELECT auth.uid()); s public.subscription_settings%ROWTYPE;
        atype text; aud text; ref_count integer := 0; ref_pct numeric := 0;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT * INTO s FROM public.subscription_settings WHERE id = 1;
  IF private.is_platform_admin() THEN
    aud := NULL;
  ELSE
    IF NOT s.subscriptions_enabled THEN RETURN jsonb_build_object('enabled', false, 'plans', '[]'::jsonb); END IF;
    SELECT p.account_type INTO atype FROM public.profiles p WHERE p.id = actor;
    aud := CASE atype WHEN 'service_provider' THEN 'provider' WHEN 'merchant' THEN 'merchant' ELSE 'none' END;
    IF atype = 'merchant' THEN
      SELECT d.referral_count, d.discount_percent INTO ref_count, ref_pct
      FROM private.merchant_referral_discount(actor) d;
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'enabled', s.subscriptions_enabled,
    'bank', jsonb_build_object('name', s.bank_name, 'holder', s.bank_holder, 'iban', s.bank_iban, 'note', s.bank_note),
    'referral', jsonb_build_object('count', ref_count, 'discount_percent', ref_pct),
    'plans', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.audience, t.sort), '[]'::jsonb)
      FROM (
        SELECT id, audience, code, name_ar, months, price, price AS base_price,
          CASE WHEN aud = 'merchant' AND code = 'yearly'
            THEN round(price * (1 - ref_pct / 100), 2) ELSE price END AS final_price,
          CASE WHEN aud = 'merchant' AND code = 'yearly' THEN ref_pct ELSE 0 END AS referral_discount_percent,
          CASE WHEN aud = 'merchant' AND code = 'yearly'
            THEN round(price * ref_pct / 100, 2) ELSE 0 END AS referral_discount_amount,
          CASE WHEN aud = 'merchant' AND code = 'yearly' THEN ref_count ELSE 0 END AS referral_count,
          currency, features, badge, sort, is_active
        FROM public.subscription_plans
        WHERE aud IS NULL OR (is_active AND audience = aud)
      ) t
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_subscription_payment(p_plan_id uuid, p_receipt_path text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE actor uuid := (SELECT auth.uid()); s public.subscription_settings%ROWTYPE;
        pl public.subscription_plans%ROWTYPE; atype text; pid uuid; pname text;
        ref_count integer := 0; ref_pct numeric := 0; final_amount numeric(10,2);
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'سجّلي الدخول أولاً'; END IF;
  SELECT * INTO s FROM public.subscription_settings WHERE id = 1;
  IF NOT s.subscriptions_enabled THEN RAISE EXCEPTION 'الاشتراكات غير مفعلة حالياً'; END IF;
  SELECT * INTO pl FROM public.subscription_plans WHERE id = p_plan_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'الباقة غير متاحة'; END IF;
  SELECT p.account_type, p.full_name INTO atype, pname FROM public.profiles p WHERE p.id = actor;
  IF (CASE atype WHEN 'service_provider' THEN 'provider' WHEN 'merchant' THEN 'merchant' ELSE 'none' END) <> pl.audience
    THEN RAISE EXCEPTION 'هذه الباقة لا تناسب نوع حسابك'; END IF;
  IF p_receipt_path IS NULL OR left(p_receipt_path, length(actor::text) + 1) <> actor::text || '/'
    THEN RAISE EXCEPTION 'ملف الإيصال غير صالح'; END IF;

  IF atype = 'merchant' AND pl.code = 'yearly' THEN
    SELECT d.referral_count, d.discount_percent INTO ref_count, ref_pct
    FROM private.merchant_referral_discount(actor) d;
  END IF;
  final_amount := round(pl.price * (1 - ref_pct / 100), 2);
  INSERT INTO public.subscription_payments
    (user_id, plan_id, months, amount, base_amount, referral_count,
     referral_discount_percent, referral_discount_amount, currency, receipt_path, note)
  VALUES
    (actor, pl.id, pl.months, final_amount, pl.price, ref_count,
     ref_pct, round(pl.price - final_amount, 2), pl.currency, p_receipt_path, left(p_note, 500))
  RETURNING id INTO pid;

  BEGIN
    INSERT INTO public.admin_notifications (kind, title, body, ref_user_id)
    VALUES ('subscription_payment', 'إيصال اشتراك جديد: ' || coalesce(pname, ''),
      pl.name_ar || ' - ' || final_amount || ' ' || pl.currency, actor);
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN jsonb_build_object('id', pid, 'base_amount', pl.price, 'amount', final_amount,
    'referral_count', ref_count, 'discount_percent', ref_pct);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_subscription_payments()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE r jsonb;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO r FROM (
    SELECT sp.id, sp.amount, sp.base_amount, sp.referral_count, sp.referral_discount_percent,
           sp.referral_discount_amount, sp.currency, sp.months, sp.receipt_path, sp.note,
           sp.status, sp.admin_note, sp.created_at, p.full_name AS user_name,
           p.email AS user_email, p.account_type, pl.name_ar AS plan_name
    FROM public.subscription_payments sp
    LEFT JOIN public.profiles p ON p.id = sp.user_id
    LEFT JOIN public.subscription_plans pl ON pl.id = sp.plan_id
    ORDER BY (sp.status = 'pending') DESC, sp.created_at DESC LIMIT 500
  ) t;
  RETURN r;
END;
$$;

REVOKE ALL ON FUNCTION public.my_merchant_referral_stats(),
  public.admin_merchant_referral_counts(), public.admin_get_referral_discount_tiers(),
  public.admin_save_referral_discount_tiers(jsonb), public.get_subscription_plans(),
  public.submit_subscription_payment(uuid,text,text), public.admin_list_subscription_payments()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_merchant_referral_stats(),
  public.get_subscription_plans(), public.submit_subscription_payment(uuid,text,text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_merchant_referral_counts(),
  public.admin_get_referral_discount_tiers(), public.admin_save_referral_discount_tiers(jsonb),
  public.admin_list_subscription_payments() TO authenticated;
