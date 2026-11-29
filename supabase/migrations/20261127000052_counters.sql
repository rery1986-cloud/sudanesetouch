-- Store counters: add "today" and 30 days, and count real WhatsApp taps. Run as one migration, exactly as written.
-- Changes two functions and one allowed-value check. Changes no data.
ALTER TABLE public.store_events DROP CONSTRAINT IF EXISTS store_events_kind_check;
ALTER TABLE public.store_events ADD CONSTRAINT store_events_kind_check CHECK (kind IN ('view', 'contact', 'whatsapp'));

CREATE OR REPLACE FUNCTION public.log_store_event(p_merchant_id uuid, p_product_id uuid, p_kind text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor uuid := (SELECT auth.uid()); v_user uuid; v_pid uuid := p_product_id;
BEGIN
  IF actor IS NULL THEN RETURN; END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('view', 'contact', 'whatsapp') THEN RETURN; END IF;
  SELECT m.user_id INTO v_user FROM public.merchants m WHERE m.id = p_merchant_id AND m.verification_status = 'approved' AND m.is_available;
  IF NOT FOUND THEN RETURN; END IF;
  IF v_user IS NOT DISTINCT FROM actor THEN RETURN; END IF;
  IF private.is_platform_admin() THEN RETURN; END IF;
  IF v_pid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id = v_pid AND p.merchant_id = p_merchant_id) THEN v_pid := NULL; END IF;
  IF EXISTS (SELECT 1 FROM public.store_events e WHERE e.actor_id = actor AND e.merchant_id = p_merchant_id AND e.kind = p_kind
             AND e.product_id IS NOT DISTINCT FROM v_pid
             AND e.created_at > now() - (CASE WHEN p_kind = 'view' THEN interval '30 minutes' ELSE interval '1 minute' END)) THEN RETURN; END IF;
  INSERT INTO public.store_events (merchant_id, product_id, kind, actor_id) VALUES (p_merchant_id, v_pid, p_kind, actor);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_store_activity()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE res jsonb;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'merchant_id', m.id, 'views', coalesce(a.views, 0), 'contacts', coalesce(a.contacts, 0),
    'contacts_today', coalesce(a.ct, 0), 'contacts_7d', coalesce(a.c7, 0), 'contacts_30d', coalesce(a.c30, 0),
    'whatsapp', coalesce(a.wa, 0), 'whatsapp_7d', coalesce(a.wa7, 0),
    'last_contact_at', a.lc, 'last_login_at', u.last_sign_in_at)), '[]'::jsonb) INTO res
  FROM public.merchants m
  LEFT JOIN (SELECT e.merchant_id AS mid,
                    count(*) FILTER (WHERE e.kind = 'view') AS views,
                    count(*) FILTER (WHERE e.kind = 'contact') AS contacts,
                    count(*) FILTER (WHERE e.kind = 'contact' AND (e.created_at AT TIME ZONE 'Asia/Riyadh')::date = (now() AT TIME ZONE 'Asia/Riyadh')::date) AS ct,
                    count(*) FILTER (WHERE e.kind = 'contact' AND e.created_at > now() - interval '7 days') AS c7,
                    count(*) FILTER (WHERE e.kind = 'contact' AND e.created_at > now() - interval '30 days') AS c30,
                    count(*) FILTER (WHERE e.kind = 'whatsapp') AS wa,
                    count(*) FILTER (WHERE e.kind = 'whatsapp' AND e.created_at > now() - interval '7 days') AS wa7,
                    max(e.created_at) FILTER (WHERE e.kind = 'contact') AS lc
             FROM public.store_events e GROUP BY e.merchant_id) a ON a.mid = m.id
  LEFT JOIN auth.users u ON u.id = m.user_id;
  RETURN res;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.log_store_event(uuid, uuid, text), public.admin_store_activity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_store_event(uuid, uuid, text), public.admin_store_activity() TO authenticated;
