-- 1) Delete the admin bell notices created by TEST accounts (title or body contains the capital word TEST).
-- 2) Add a read-only admin function that lists storage files no table refers to. Changes no other data.
-- Run as one migration, exactly as written.
DELETE FROM public.admin_notifications WHERE title ~ 'TEST' OR coalesce(body,'') ~ 'TEST';

CREATE OR REPLACE FUNCTION public.admin_orphan_media()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE o record; c record; found boolean; res jsonb := '[]'::jsonb;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  FOR o IN SELECT bucket_id, name, created_at FROM storage.objects WHERE bucket_id IN ('media','chat-images') LOOP
    found := false;
    FOR c IN
      SELECT cl.table_name, cl.column_name FROM information_schema.columns cl
      JOIN information_schema.tables tb ON tb.table_schema = cl.table_schema AND tb.table_name = cl.table_name
      WHERE cl.table_schema = 'public' AND tb.table_type = 'BASE TABLE'
        AND cl.data_type IN ('text','character varying','jsonb','json','ARRAY')
    LOOP
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE position(%L in %I::text) > 0)', c.table_name, o.name, c.column_name) INTO found;
      EXIT WHEN found;
    END LOOP;
    IF NOT found THEN
      SELECT EXISTS (SELECT 1 FROM auth.users u WHERE position(o.name in u.raw_user_meta_data::text) > 0) INTO found;
    END IF;
    IF NOT found THEN
      res := res || jsonb_build_array(jsonb_build_object('bucket', o.bucket_id, 'name', o.name, 'created_at', o.created_at));
    END IF;
  END LOOP;
  RETURN res;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_orphan_media() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_orphan_media() TO authenticated;
