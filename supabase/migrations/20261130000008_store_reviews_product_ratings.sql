-- G33: ratings and comments for stores, star ratings for products. Run as one migration, exactly as written.
-- Creates 2 tables and 9 functions. No existing data is changed. Tables are closed to direct access: everything goes through the functions.
-- Only customer accounts rate. A merchant cannot rate their own store or products. One rating per customer per store and per product (editable).
-- Hiding a comment hides only its text, the stars stay counted. Nothing is ever deleted.
CREATE TABLE IF NOT EXISTS public.store_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id uuid NOT NULL REFERENCES public.merchants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  display_name text NOT NULL,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text CHECK (comment IS NULL OR char_length(comment) <= 500),
  status text NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
  reported_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, user_id)
);
CREATE INDEX IF NOT EXISTS store_reviews_merchant_idx ON public.store_reviews (merchant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS store_reviews_user_idx ON public.store_reviews (user_id, updated_at DESC);
ALTER TABLE public.store_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_reviews FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.product_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products (id) ON DELETE CASCADE,
  merchant_id uuid NOT NULL REFERENCES public.merchants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, user_id)
);
CREATE INDEX IF NOT EXISTS product_ratings_merchant_idx ON public.product_ratings (merchant_id);
CREATE INDEX IF NOT EXISTS product_ratings_user_idx ON public.product_ratings (user_id, updated_at DESC);
ALTER TABLE public.product_ratings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_ratings FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_store_review(p_merchant_id uuid, p_rating int, p_comment text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  v_name text; v_type text; v_created timestamptz; v_comment text; v_owner uuid; v_mstatus text; v_n int; v_digits text;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT full_name, account_type, created_at INTO v_name, v_type, v_created FROM public.profiles WHERE id = actor;
  IF v_type IS DISTINCT FROM 'client' THEN RAISE EXCEPTION 'only customer accounts can rate'; END IF;
  SELECT user_id, verification_status INTO v_owner, v_mstatus FROM public.merchants WHERE id = p_merchant_id;
  IF v_mstatus IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'store not found'; END IF;
  IF v_owner = actor THEN RAISE EXCEPTION 'you cannot rate your own store'; END IF;
  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN RAISE EXCEPTION 'bad rating'; END IF;
  v_comment := nullif(btrim(coalesce(p_comment, '')), '');
  IF v_comment IS NOT NULL THEN
    IF char_length(v_comment) > 500 THEN RAISE EXCEPTION 'comment too long'; END IF;
    IF v_created > now() - interval '24 hours' THEN RAISE EXCEPTION 'new accounts can give stars only, comments open after 24 hours'; END IF;
    IF v_comment ~* '(https?:|www\.|@|\.(com|net|org|sa|me|io|co)([^a-z]|$))' THEN RAISE EXCEPTION 'links are not allowed in comments'; END IF;
    v_digits := translate(v_comment, '٠١٢٣٤٥٦٧٨٩', '0123456789');
    IF v_digits ~ '[0-9][0-9 ()+.-]{5,}[0-9]' THEN RAISE EXCEPTION 'phone numbers are not allowed in comments'; END IF;
  END IF;
  SELECT (SELECT count(*) FROM public.store_reviews WHERE user_id = actor AND updated_at > now() - interval '1 day')
       + (SELECT count(*) FROM public.product_ratings WHERE user_id = actor AND updated_at > now() - interval '1 day') INTO v_n;
  IF v_n >= 10 THEN RAISE EXCEPTION 'daily rating limit reached'; END IF;
  v_name := coalesce(nullif(left(split_part(btrim(coalesce(v_name, '')), ' ', 1), 30), ''), 'مستخدمة');
  INSERT INTO public.store_reviews (merchant_id, user_id, display_name, rating, comment)
  VALUES (p_merchant_id, actor, v_name, p_rating, v_comment)
  ON CONFLICT (merchant_id, user_id) DO UPDATE
    SET rating = EXCLUDED.rating, comment = EXCLUDED.comment, display_name = EXCLUDED.display_name, updated_at = now();
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.save_product_rating(p_product_id uuid, p_rating int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  v_type text; v_mid uuid; v_pstatus text; v_owner uuid; v_mstatus text; v_n int;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT account_type INTO v_type FROM public.profiles WHERE id = actor;
  IF v_type IS DISTINCT FROM 'client' THEN RAISE EXCEPTION 'only customer accounts can rate'; END IF;
  SELECT merchant_id, status INTO v_mid, v_pstatus FROM public.products WHERE id = p_product_id;
  IF v_mid IS NULL OR v_pstatus IS DISTINCT FROM 'published' THEN RAISE EXCEPTION 'product not found'; END IF;
  SELECT user_id, verification_status INTO v_owner, v_mstatus FROM public.merchants WHERE id = v_mid;
  IF v_mstatus IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'product not found'; END IF;
  IF v_owner = actor THEN RAISE EXCEPTION 'you cannot rate your own product'; END IF;
  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN RAISE EXCEPTION 'bad rating'; END IF;
  SELECT (SELECT count(*) FROM public.store_reviews WHERE user_id = actor AND updated_at > now() - interval '1 day')
       + (SELECT count(*) FROM public.product_ratings WHERE user_id = actor AND updated_at > now() - interval '1 day') INTO v_n;
  IF v_n >= 10 THEN RAISE EXCEPTION 'daily rating limit reached'; END IF;
  INSERT INTO public.product_ratings (product_id, merchant_id, user_id, rating)
  VALUES (p_product_id, v_mid, actor, p_rating)
  ON CONFLICT (product_id, user_id) DO UPDATE SET rating = EXCLUDED.rating, updated_at = now();
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.list_store_reviews(p_merchant_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE r jsonb;
BEGIN
  SELECT jsonb_build_object(
    'count', (SELECT count(*) FROM public.store_reviews WHERE merchant_id = p_merchant_id),
    'avg', (SELECT round(avg(rating)::numeric, 1) FROM public.store_reviews WHERE merchant_id = p_merchant_id),
    'items', coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM (
        SELECT id, display_name, rating, comment, created_at
        FROM public.store_reviews
        WHERE merchant_id = p_merchant_id AND status = 'visible' AND comment IS NOT NULL
        ORDER BY created_at DESC LIMIT 20) t), '[]'::jsonb)
  ) INTO r;
  RETURN r;
END;
$$;

CREATE OR REPLACE FUNCTION public.stores_rating_summary(p_merchant_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE r jsonb;
BEGIN
  SELECT coalesce(jsonb_object_agg(merchant_id::text, jsonb_build_object('avg', a, 'count', c)), '{}'::jsonb) INTO r
  FROM (SELECT merchant_id, round(avg(rating)::numeric, 1) AS a, count(*) AS c
        FROM public.store_reviews WHERE merchant_id = ANY (p_merchant_ids) GROUP BY merchant_id) t;
  RETURN r;
END;
$$;

CREATE OR REPLACE FUNCTION public.products_rating_summary(p_merchant_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE r jsonb;
BEGIN
  SELECT coalesce(jsonb_object_agg(product_id::text, jsonb_build_object('avg', a, 'count', c)), '{}'::jsonb) INTO r
  FROM (SELECT product_id, round(avg(rating)::numeric, 1) AS a, count(*) AS c
        FROM public.product_ratings WHERE merchant_id = p_merchant_id GROUP BY product_id) t;
  RETURN r;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_store_ratings(p_merchant_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor uuid := auth.uid();
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'not allowed'; END IF;
  RETURN jsonb_build_object(
    'store', (SELECT jsonb_build_object('rating', rating, 'comment', comment, 'status', status)
              FROM public.store_reviews WHERE merchant_id = p_merchant_id AND user_id = actor),
    'products', coalesce((SELECT jsonb_object_agg(product_id::text, rating)
              FROM public.product_ratings WHERE merchant_id = p_merchant_id AND user_id = actor), '{}'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.report_store_review(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor uuid := auth.uid(); v_mid uuid; v_name text;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT r.merchant_id, m.business_name INTO v_mid, v_name
  FROM public.store_reviews r JOIN public.merchants m ON m.id = r.merchant_id
  WHERE r.id = p_id AND m.user_id = actor;
  IF v_mid IS NULL THEN RAISE EXCEPTION 'not allowed'; END IF;
  UPDATE public.store_reviews SET reported_at = now() WHERE id = p_id;
  INSERT INTO public.admin_notifications (kind, title, body, ref_user_id)
  VALUES ('review_report', 'بلاغ على تعليق في متجر: ' || coalesce(v_name, ''), 'راجعي تقييمات المتاجر في لوحة الإدارة', actor);
END;
$$;

CREATE OR REPLACE FUNCTION public.mod_list_store_reviews()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE r jsonb;
BEGIN
  IF NOT (private.is_platform_admin() OR private.mod_has_perm('manage_merchants')) THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO r FROM (
    SELECT v.id, m.business_name AS store, v.display_name, v.rating, v.comment, v.status, v.reported_at, v.created_at
    FROM public.store_reviews v JOIN public.merchants m ON m.id = v.merchant_id
    ORDER BY (v.reported_at IS NOT NULL AND v.status = 'visible') DESC, v.created_at DESC LIMIT 200
  ) t;
  RETURN r;
END;
$$;

CREATE OR REPLACE FUNCTION public.mod_hide_store_review(p_id uuid, p_hidden boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT (private.is_platform_admin() OR private.mod_has_perm('manage_merchants')) THEN RAISE EXCEPTION 'not allowed'; END IF;
  UPDATE public.store_reviews SET status = CASE WHEN p_hidden THEN 'hidden' ELSE 'visible' END, updated_at = now() WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.save_store_review(uuid, int, text), public.save_product_rating(uuid, int), public.list_store_reviews(uuid),
  public.stores_rating_summary(uuid[]), public.products_rating_summary(uuid), public.get_my_store_ratings(uuid),
  public.report_store_review(uuid), public.mod_list_store_reviews(), public.mod_hide_store_review(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_store_reviews(uuid), public.stores_rating_summary(uuid[]), public.products_rating_summary(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_store_review(uuid, int, text), public.save_product_rating(uuid, int), public.get_my_store_ratings(uuid),
  public.report_store_review(uuid), public.mod_list_store_reviews(), public.mod_hide_store_review(uuid, boolean) TO authenticated;
