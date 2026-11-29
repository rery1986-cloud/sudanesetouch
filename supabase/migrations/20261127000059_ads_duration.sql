-- Ad duration and auto-expiry. Run as one migration, exactly as written.
-- Changes no existing data. Public reads already hide an ad after its end date (policy ads_anon_select).
-- 0) ad settings (bank details and price table placement x duration). No direct access: only through the functions below.
CREATE TABLE IF NOT EXISTS public.ad_settings (
  id int PRIMARY KEY CHECK (id = 1),
  iban text NOT NULL DEFAULT '',
  holder text NOT NULL DEFAULT '',
  bank text NOT NULL DEFAULT '',
  whatsapp text NOT NULL DEFAULT '',
  prices jsonb NOT NULL DEFAULT '{}'::jsonb
);
INSERT INTO public.ad_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.ad_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ad_settings FROM anon, authenticated;

CREATE OR REPLACE FUNCTION private.ad_calc_price(p_places jsonb, p_days text)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE pr jsonb; k text; v text; total numeric := 0;
BEGIN
  SELECT prices INTO pr FROM public.ad_settings WHERE id = 1;
  IF pr IS NULL OR jsonb_typeof(pr) <> 'object' OR p_places IS NULL OR jsonb_typeof(p_places) <> 'array' OR p_days IS NULL THEN RETURN 0; END IF;
  FOR k IN SELECT jsonb_array_elements_text(p_places) LOOP
    IF jsonb_typeof(pr->k) = 'object' THEN
      v := pr->k->>p_days;
      IF v ~ '^[0-9]{1,7}(\.[0-9]{1,2})?$' THEN total := total + v::numeric; END IF;
    END IF;
  END LOOP;
  RETURN total;
END;
$$;
REVOKE ALL ON FUNCTION private.ad_calc_price(jsonb, text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.ad_price_list()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT coalesce((SELECT prices FROM public.ad_settings WHERE id = 1), '{}'::jsonb) $$;

CREATE OR REPLACE FUNCTION public.ad_payment_info()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor uuid := (SELECT auth.uid());
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'login required'; END IF;
  IF NOT (private.is_platform_admin() OR EXISTS (SELECT 1 FROM public.advertisements a WHERE a.advertiser_user_id = actor AND a.status = 'active')) THEN RAISE EXCEPTION 'not allowed'; END IF;
  RETURN (SELECT jsonb_build_object('iban', iban, 'holder', holder, 'bank', bank, 'whatsapp', whatsapp) FROM public.ad_settings WHERE id = 1);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_ad_settings()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  RETURN (SELECT to_jsonb(s) - 'id' FROM public.ad_settings s WHERE id = 1);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_ad_settings(p_iban text, p_holder text, p_bank text, p_whatsapp text, p_prices jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_iban text := upper(regexp_replace(coalesce(p_iban, ''), '\s', '', 'g')); v_wa text := regexp_replace(coalesce(p_whatsapp, ''), '[^0-9]', '', 'g');
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  IF v_iban <> '' AND v_iban !~ '^[A-Z]{2}[0-9A-Z]{13,32}$' THEN RAISE EXCEPTION 'bad iban'; END IF;
  IF length(v_wa) > 20 THEN RAISE EXCEPTION 'bad whatsapp'; END IF;
  IF p_prices IS NULL OR jsonb_typeof(p_prices) <> 'object' OR length(p_prices::text) > 3000 THEN RAISE EXCEPTION 'bad prices'; END IF;
  UPDATE public.ad_settings SET iban = v_iban, holder = left(btrim(coalesce(p_holder, '')), 120), bank = left(btrim(coalesce(p_bank, '')), 120), whatsapp = v_wa, prices = p_prices WHERE id = 1;
END;
$$;
REVOKE ALL ON FUNCTION public.ad_price_list(), public.ad_payment_info(), public.admin_get_ad_settings(), public.admin_set_ad_settings(text, text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ad_price_list() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ad_payment_info(), public.admin_get_ad_settings(), public.admin_set_ad_settings(text, text, text, text, jsonb) TO authenticated;

-- 1) advertisers cannot set dates, price or paid; the price comes from the table; place and duration are locked after approval
CREATE OR REPLACE FUNCTION public.advertisements_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor uuid := (SELECT auth.uid());
BEGIN
  IF actor IS NULL OR private.is_platform_admin() THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('draft','pending') THEN NEW.status := 'pending'; END IF;
    NEW.impressions := 0; NEW.clicks := 0; NEW.advertiser_user_id := actor;
    NEW.starts_at := NULL; NEW.ends_at := NULL;
    NEW.meta := (coalesce(NEW.meta, '{}'::jsonb) - 'price' - 'paid') || jsonb_build_object('price', private.ad_calc_price(NEW.meta->'placements', NEW.meta->>'duration_days'));
  ELSE
    NEW.impressions := OLD.impressions; NEW.clicks := OLD.clicks; NEW.advertiser_user_id := OLD.advertiser_user_id;
    NEW.starts_at := OLD.starts_at; NEW.ends_at := OLD.ends_at;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (NEW.status IN ('draft','pending') AND OLD.status IN ('draft','pending','rejected','paused')) THEN
      NEW.status := OLD.status;
    END IF;
    NEW.meta := (coalesce(NEW.meta, '{}'::jsonb) - 'price' - 'paid') || jsonb_strip_nulls(jsonb_build_object('price', OLD.meta->'price', 'paid', OLD.meta->'paid'));
    IF OLD.status = 'active' THEN
      NEW.meta := (NEW.meta - 'placements' - 'duration_days' - 'log')
        || jsonb_strip_nulls(jsonb_build_object('placements', OLD.meta->'placements', 'duration_days', OLD.meta->'duration_days', 'log', OLD.meta->'log'));
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.advertisements_guard() FROM PUBLIC;

-- 2) approving an ad starts its period: now until now plus the chosen days (only when no future end date is set)
CREATE OR REPLACE FUNCTION public.set_ad_status(p_ad_id uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  IF p_status NOT IN ('draft','pending','active','paused','rejected','ended') THEN RAISE EXCEPTION 'invalid status'; END IF;
  UPDATE public.advertisements SET status = p_status,
    starts_at = CASE WHEN p_status = 'active' AND (meta->>'duration_days') ~ '^[1-9][0-9]{0,3}$' AND (ends_at IS NULL OR ends_at < now()) THEN now() ELSE starts_at END,
    ends_at = CASE WHEN p_status = 'active' AND (meta->>'duration_days') ~ '^[1-9][0-9]{0,3}$' AND (ends_at IS NULL OR ends_at < now()) THEN now() + ((meta->>'duration_days')::int * interval '1 day') ELSE ends_at END
  WHERE id = p_ad_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'ad not found'; END IF;
END;
$$;
CREATE OR REPLACE FUNCTION public.mod_set_ad_status(p_ad_id uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT (private.mod_has_perm('manage_ads') AND private.mod_can_approve()) THEN RAISE EXCEPTION 'not allowed'; END IF;
  IF p_status NOT IN ('pending','active','paused','rejected') THEN RAISE EXCEPTION 'invalid status'; END IF;
  UPDATE public.advertisements SET status = p_status,
    starts_at = CASE WHEN p_status = 'active' AND (meta->>'duration_days') ~ '^[1-9][0-9]{0,3}$' AND (ends_at IS NULL OR ends_at < now()) THEN now() ELSE starts_at END,
    ends_at = CASE WHEN p_status = 'active' AND (meta->>'duration_days') ~ '^[1-9][0-9]{0,3}$' AND (ends_at IS NULL OR ends_at < now()) THEN now() + ((meta->>'duration_days')::int * interval '1 day') ELSE ends_at END
  WHERE id = p_ad_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'ad not found'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.set_ad_status(uuid, text), public.mod_set_ad_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_ad_status(uuid, text), public.mod_set_ad_status(uuid, text) TO authenticated;

