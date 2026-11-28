-- Featured stores for the home page. Run as one migration, exactly as written.
-- Adds two columns to merchants and one admin-only function. Changes no existing data.
ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;
ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS featured_until date;
GRANT SELECT (is_featured, featured_until) ON public.merchants TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_store_featured(p_merchant_id uuid, p_featured boolean, p_until date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  UPDATE public.merchants m SET is_featured = coalesce(p_featured, false), featured_until = p_until WHERE m.id = p_merchant_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'merchant not found'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_store_featured(uuid, boolean, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_store_featured(uuid, boolean, date) TO authenticated;
