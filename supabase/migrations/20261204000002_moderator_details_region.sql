CREATE OR REPLACE FUNCTION public.admin_list_moderator_details()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE r jsonb;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO r FROM (
    SELECT p.id, p.full_name, p.email,
           coalesce(p.phone_private, p.phone) AS phone,
           p.city, p.country_name, p.scope_country, p.scope_city, p.scope_region, p.region, p.is_active
    FROM public.profiles p
    WHERE p.role = 'moderator'
    ORDER BY p.full_name
  ) t;
  RETURN r;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_list_moderator_details() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_moderator_details() TO authenticated;
