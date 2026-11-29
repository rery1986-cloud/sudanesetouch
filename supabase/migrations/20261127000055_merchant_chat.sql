-- Lets a platform admin open (or reuse) an in-app chat with a merchant, the same way chats with providers work. Adds one function, changes no data.
-- Run as one migration, exactly as written.
CREATE OR REPLACE FUNCTION public.admin_start_merchant_conversation(p_merchant_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor uuid := (SELECT auth.uid()); muid uuid; cid uuid;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT user_id INTO muid FROM public.merchants WHERE id = p_merchant_id;
  IF muid IS NULL THEN RAISE EXCEPTION 'merchant not found'; END IF;
  IF muid = actor THEN RAISE EXCEPTION 'cannot message yourself'; END IF;
  INSERT INTO public.conversations (customer_user_id, provider_user_id, kind)
  VALUES (actor, muid, 'direct')
  ON CONFLICT (customer_user_id, provider_user_id) DO UPDATE SET kind = 'direct'
  RETURNING id INTO cid;
  RETURN cid;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_start_merchant_conversation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_start_merchant_conversation(uuid) TO authenticated;
