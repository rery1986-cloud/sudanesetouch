-- Booking counts per provider for the admin (bookings made through the platform). Read-only: adds one function, changes no data.
-- Run as one migration, exactly as written.
CREATE OR REPLACE FUNCTION public.admin_booking_stats()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE res jsonb;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.total DESC, t.provider_name), '[]'::jsonb) INTO res
  FROM (
    SELECT sp.id AS provider_id, sp.display_name AS provider_name,
           count(b.id) AS total,
           count(b.id) FILTER (WHERE (b.created_at AT TIME ZONE 'Asia/Riyadh')::date = (now() AT TIME ZONE 'Asia/Riyadh')::date) AS today,
           count(b.id) FILTER (WHERE b.created_at > now() - interval '7 days') AS d7,
           count(b.id) FILTER (WHERE b.created_at > now() - interval '30 days') AS d30,
           count(b.id) FILTER (WHERE b.status = 'pending') AS pending,
           count(b.id) FILTER (WHERE b.status IN ('confirmed', 'in_progress')) AS confirmed,
           count(b.id) FILTER (WHERE b.status = 'completed') AS completed,
           count(b.id) FILTER (WHERE b.status IN ('cancelled', 'rejected', 'no_show')) AS cancelled,
           max(b.created_at) AS last_booking_at
    FROM public.service_providers sp
    LEFT JOIN public.bookings b ON b.provider_id = sp.id
    GROUP BY sp.id, sp.display_name
  ) t;
  RETURN res;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_booking_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_booking_stats() TO authenticated;
