-- 20261201000002: official admin notice for incomplete merchant or expert accounts. Run as one migration, exactly as written. Deletes nothing, sends nothing by itself.
ALTER TABLE public.merchant_notifications DROP CONSTRAINT IF EXISTS merchant_notifications_kind_check;
ALTER TABLE public.merchant_notifications ADD CONSTRAINT merchant_notifications_kind_check
  CHECK (kind IN ('product_sold', 'new_message', 'ad_status', 'store_status', 'welcome', 'admin_notice'));
CREATE OR REPLACE FUNCTION private.official_notice_info(p_user_id uuid, p_merchant_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  uid uuid := p_user_id;
  prof record; mer record; sp record;
  gaps text[] := ARRAY[]::text[];
  nm text; kind text; n int; np int; body text;
BEGIN
  IF uid IS NULL AND p_merchant_id IS NOT NULL THEN
    SELECT m.user_id INTO uid FROM public.merchants m WHERE m.id = p_merchant_id;
  END IF;
  IF uid IS NULL THEN RAISE EXCEPTION 'user not found'; END IF;
  SELECT p.id, p.full_name, p.city, coalesce(p.phone_private, p.phone) AS phone INTO prof FROM public.profiles p WHERE p.id = uid;
  IF prof.id IS NULL THEN RAISE EXCEPTION 'user not found'; END IF;
  SELECT m.id, coalesce(m.business_name, m.display_name) AS nm, m.avatar_url INTO mer FROM public.merchants m WHERE m.user_id = uid LIMIT 1;
  IF mer.id IS NOT NULL THEN
    kind := 'merchant'; nm := mer.nm;
    IF coalesce(btrim(mer.avatar_url), '') = '' THEN gaps := array_append(gaps, 'شعار المتجر'::text); END IF;
    SELECT count(*) INTO n FROM public.products x WHERE x.merchant_id = mer.id AND x.status IN ('published', 'sold');
    IF n = 0 THEN
      gaps := array_append(gaps, 'المنتجات بصورها وأسعارها'::text);
    ELSE
      SELECT count(*) INTO np FROM public.products x WHERE x.merchant_id = mer.id AND x.status IN ('published', 'sold') AND coalesce(btrim(x.image_url), '') <> '';
      IF np = 0 THEN gaps := array_append(gaps, 'صور المنتجات'::text); END IF;
    END IF;
  ELSE
    SELECT s.id, s.display_name, s.avatar_url INTO sp FROM public.service_providers s WHERE s.user_id = uid LIMIT 1;
    IF sp.id IS NULL THEN RAISE EXCEPTION 'not a merchant or expert account'; END IF;
    kind := 'provider'; nm := sp.display_name;
    IF coalesce(btrim(sp.avatar_url), '') = '' THEN gaps := array_append(gaps, 'صورة الملف الشخصي'::text); END IF;
    SELECT count(*) INTO n FROM public.portfolio_items x WHERE x.provider_id = sp.id;
    IF n = 0 THEN gaps := array_append(gaps, 'صور الأعمال'::text); END IF;
    SELECT count(*) INTO n FROM public.service_offers v WHERE v.provider_id = sp.id AND v.status = 'published';
    IF n = 0 THEN gaps := array_append(gaps, 'الخدمات وأسعارها'::text); END IF;
  END IF;
  IF array_length(gaps, 1) IS NULL THEN
    RETURN jsonb_build_object('user_id', uid, 'kind', kind, 'name', nm, 'phone', prof.phone, 'city', prof.city, 'gaps', '[]'::jsonb, 'text', NULL);
  END IF;
  IF kind = 'merchant' THEN
    body := 'السلام عليكم ورحمة الله وبركاته. سجّلتِ متجر «' || coalesce(nm, '') || '» في منصتنا ولم يكتمل إعداده بعد، وينقصه: ' || array_to_string(gaps, '، ') || '. نرجو استكمال ذلك خلال 7 أيام، وفي حال عدم الاستكمال سيُوقَف المتجر مؤقتاً لإتاحة المكان لغيرك. نحن بخدمتك لأي مساعدة. إدارة سودانيز تاتش';
  ELSE
    body := 'السلام عليكم ورحمة الله وبركاته. سجّلتِ ملفكِ كمقدمة خدمة في منصتنا ولم يكتمل بعد، وينقصه: ' || array_to_string(gaps, '، ') || '. نرجو استكمال ذلك خلال 7 أيام، وفي حال عدم الاستكمال سيُوقَف الملف مؤقتاً لإتاحة المكان لغيرك. نحن بخدمتك لأي مساعدة. إدارة سودانيز تاتش';
  END IF;
  RETURN jsonb_build_object('user_id', uid, 'kind', kind, 'name', nm, 'phone', prof.phone, 'city', prof.city, 'gaps', to_jsonb(gaps), 'text', body);
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_official_text(p_user_id uuid DEFAULT NULL, p_merchant_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  RETURN private.official_notice_info(p_user_id, p_merchant_id);
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_send_official_notice(p_user_id uuid DEFAULT NULL, p_merchant_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE info jsonb;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  info := private.official_notice_info(p_user_id, p_merchant_id);
  IF info->>'text' IS NULL THEN RAISE EXCEPTION 'account is complete'; END IF;
  INSERT INTO public.merchant_notifications (merchant_user_id, kind, title, body)
  VALUES ((info->>'user_id')::uuid, 'admin_notice', 'إدارة سودانيز تاتش', info->>'text');
  RETURN info;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_official_text(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_send_official_notice(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_official_text(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_send_official_notice(uuid, uuid) TO authenticated;

