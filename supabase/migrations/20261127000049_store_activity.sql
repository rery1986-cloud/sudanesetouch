-- Store activity: contact clicks and store views, plus last merchant login for the admin. Stores no client details except an internal account id.
-- Run as one migration, exactly as written. Adds one table and three functions. Changes no existing data.
CREATE TABLE IF NOT EXISTS public.store_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  merchant_id uuid NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('view', 'contact')),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS store_events_merchant_idx ON public.store_events (merchant_id, kind, created_at);
ALTER TABLE public.store_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.store_events FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.log_store_event(p_merchant_id uuid, p_product_id uuid, p_kind text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor uuid := (SELECT auth.uid()); v_user uuid; v_pid uuid := p_product_id;
BEGIN
  IF actor IS NULL THEN RETURN; END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('view', 'contact') THEN RETURN; END IF;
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
  SELECT coalesce(jsonb_agg(jsonb_build_object('merchant_id', m.id, 'views', coalesce(a.views, 0), 'contacts', coalesce(a.contacts, 0), 'contacts_7d', coalesce(a.c7, 0), 'last_contact_at', a.lc, 'last_login_at', u.last_sign_in_at)), '[]'::jsonb) INTO res
  FROM public.merchants m
  LEFT JOIN (SELECT e.merchant_id AS mid, count(*) FILTER (WHERE e.kind = 'view') AS views, count(*) FILTER (WHERE e.kind = 'contact') AS contacts,
                    count(*) FILTER (WHERE e.kind = 'contact' AND e.created_at > now() - interval '7 days') AS c7,
                    max(e.created_at) FILTER (WHERE e.kind = 'contact') AS lc
             FROM public.store_events e GROUP BY e.merchant_id) a ON a.mid = m.id
  LEFT JOIN auth.users u ON u.id = m.user_id;
  RETURN res;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_product_activity(p_merchant_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE res jsonb;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('product_id', t.pid, 'contacts', t.c)), '[]'::jsonb) INTO res
  FROM (SELECT e.product_id AS pid, count(*) AS c FROM public.store_events e WHERE e.merchant_id = p_merchant_id AND e.kind = 'contact' AND e.product_id IS NOT NULL GROUP BY e.product_id) t;
  RETURN res;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_store_event(uuid, uuid, text), public.admin_store_activity(), public.admin_product_activity(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_store_event(uuid, uuid, text), public.admin_store_activity(), public.admin_product_activity(uuid) TO authenticated;
