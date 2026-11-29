-- 20261129000003 supervisor access to merchants/stores plus approval of new registrations, for Mawada only. Run as one migration, exactly as written. Deletes nothing.
CREATE OR REPLACE FUNCTION public.mod_list_merchants()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE r jsonb;
BEGIN
  IF NOT private.mod_has_perm('manage_merchants') THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO r FROM (
    SELECT p.id, p.email, p.full_name, p.city, p.district, p.country_name, p.approval_status, p.created_at,
           m.id AS merchant_id, m.verification_status AS merchant_status, coalesce(m.business_name, m.display_name) AS merchant_name
    FROM public.profiles p JOIN public.merchants m ON m.user_id = p.id
    WHERE p.account_type = 'merchant' ORDER BY p.created_at DESC LIMIT 1000
  ) t;
  RETURN r;
END;
$$;
CREATE OR REPLACE FUNCTION public.mod_set_merchant_status(p_merchant_id uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT (private.mod_has_perm('manage_merchants') AND private.mod_has_perm('approve_registrations')) THEN RAISE EXCEPTION 'not allowed'; END IF;
  IF p_status NOT IN ('pending','approved','rejected') THEN RAISE EXCEPTION 'invalid status'; END IF;
  UPDATE public.merchants SET verification_status = p_status WHERE id = p_merchant_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'merchant not found'; END IF;
END;
$$;
CREATE OR REPLACE FUNCTION public.mod_set_provider_status(p_provider_id uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT (private.mod_has_perm('manage_providers') AND (private.mod_can_approve() OR private.mod_has_perm('approve_registrations'))) THEN RAISE EXCEPTION 'not allowed'; END IF;
  IF p_status NOT IN ('pending','approved','rejected') THEN RAISE EXCEPTION 'invalid status'; END IF;
  UPDATE public.service_providers SET verification_status = p_status WHERE id = p_provider_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'provider not found'; END IF;
END;
$$;
CREATE OR REPLACE FUNCTION public.mod_dashboard_flags()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_moderator() THEN RAISE EXCEPTION 'not allowed'; END IF;
  RETURN jsonb_build_object('can_approve', (private.mod_can_approve() OR private.mod_has_perm('approve_registrations')));
END;
$$;
REVOKE ALL ON FUNCTION public.mod_list_merchants(), public.mod_set_merchant_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mod_list_merchants(), public.mod_set_merchant_status(uuid, text) TO authenticated;
CREATE OR REPLACE FUNCTION public.mod_get_user_detail(p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE r jsonb;
BEGIN
  IF NOT (private.is_moderator() AND private.mod_has_perm('approve_registrations')) THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT to_jsonb(t) INTO r FROM (
    SELECT p.id, p.email, p.full_name, p.account_type, p.role,
           NULL::text AS phone, p.city, p.district, p.country_name, p.specialty,
           p.approval_status, p.account_status, p.registration_source, p.created_at, p.last_login_at,
           sp.id AS provider_id, sp.verification_status AS provider_status,
           m.id AS merchant_id, coalesce(m.business_name, m.display_name) AS merchant_name, m.verification_status AS merchant_status,
           0 AS bookings_as_client, 0 AS bookings_as_provider
    FROM public.profiles p
    LEFT JOIN public.service_providers sp ON sp.user_id = p.id
    LEFT JOIN public.merchants m ON m.user_id = p.id
    WHERE p.id = p_user_id AND p.account_type IN ('service_provider', 'merchant')
  ) t;
  IF r IS NULL THEN RAISE EXCEPTION 'user not found'; END IF;
  RETURN r;
END;
$$;
REVOKE ALL ON FUNCTION public.mod_get_user_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mod_get_user_detail(uuid) TO authenticated;
DROP POLICY IF EXISTS admin_notifications_select ON public.admin_notifications;
CREATE POLICY admin_notifications_select ON public.admin_notifications FOR SELECT TO authenticated
  USING (private.is_platform_admin() OR private.mod_has_perm('approve_registrations'));
DROP POLICY IF EXISTS admin_notifications_update ON public.admin_notifications;
CREATE POLICY admin_notifications_update ON public.admin_notifications FOR UPDATE TO authenticated
  USING (private.is_platform_admin() OR private.mod_has_perm('approve_registrations')) WITH CHECK (private.is_platform_admin() OR private.mod_has_perm('approve_registrations'));
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.profiles WHERE role = 'moderator' AND is_active
    AND (lower(coalesce(email, '')) = 'mawada1628@gmail.com');
  IF n <> 1 THEN RAISE EXCEPTION 'expected exactly one supervisor with the email mawada1628, found %', n; END IF;
  UPDATE public.profiles SET permissions = (SELECT jsonb_agg(DISTINCT v) FROM jsonb_array_elements_text(permissions || '["manage_providers","manage_merchants","approve_registrations"]'::jsonb) x(v))
  WHERE role = 'moderator' AND is_active
    AND (lower(coalesce(email, '')) = 'mawada1628@gmail.com');
END;
$$;
