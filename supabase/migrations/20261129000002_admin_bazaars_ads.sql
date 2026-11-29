CREATE OR REPLACE FUNCTION public.admin_list_bazaars()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE r jsonb;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC), '[]'::jsonb) INTO r FROM (
    SELECT z.name::text AS name, z.venue::text AS venue, z.city::text AS city, z.starts_at::timestamptz AS starts_at, z.ends_at::timestamptz AS ends_at, z.status::text AS status, z.created_at::timestamptz AS created_at, op.full_name::text AS organizer_name
    FROM public.bazaars z
    LEFT JOIN public.profiles op ON op.id = z.organizer_user_id
    UNION ALL
    SELECT a.title::text, NULL::text, NULL::text, a.starts_at::timestamptz, a.ends_at::timestamptz, a.status::text, a.created_at::timestamptz, coalesce(ap.full_name, 'إدارة لمسة')::text
    FROM public.advertisements a
    LEFT JOIN public.profiles ap ON ap.id = a.advertiser_user_id
    WHERE a.meta ->> 'ad_type' = 'bazaar'
  ) t;
  RETURN r;
END;
$$;
