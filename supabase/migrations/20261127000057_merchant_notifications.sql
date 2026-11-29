-- Merchant in-app notifications for sold products and incoming messages.
CREATE TABLE IF NOT EXISTS public.merchant_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('product_sold', 'new_message')),
  title text NOT NULL,
  body text,
  ref_product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  ref_conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);

CREATE INDEX IF NOT EXISTS merchant_notifications_user_created_idx
  ON public.merchant_notifications (merchant_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS merchant_notifications_unread_idx
  ON public.merchant_notifications (merchant_user_id, created_at DESC)
  WHERE read_at IS NULL;

ALTER TABLE public.merchant_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.merchant_notifications FROM anon, authenticated;
GRANT SELECT ON public.merchant_notifications TO authenticated;
GRANT UPDATE (read_at) ON public.merchant_notifications TO authenticated;

DROP POLICY IF EXISTS merchant_notifications_select ON public.merchant_notifications;
CREATE POLICY merchant_notifications_select ON public.merchant_notifications
  FOR SELECT TO authenticated
  USING (merchant_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS merchant_notifications_update ON public.merchant_notifications;
CREATE POLICY merchant_notifications_update ON public.merchant_notifications
  FOR UPDATE TO authenticated
  USING (merchant_user_id = (SELECT auth.uid()))
  WITH CHECK (merchant_user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION private.notify_merchant_product_sold()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'sold' AND (TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM 'sold')) THEN
    BEGIN
      INSERT INTO public.merchant_notifications (
        merchant_user_id, kind, title, body, ref_product_id
      )
      SELECT m.user_id, 'product_sold', 'تم بيع منتجك',
        'تم تسجيل بيع المنتج «' || coalesce(NEW.name, '') || '».', NEW.id
      FROM public.merchants m
      WHERE m.id = NEW.merchant_id AND m.user_id IS NOT NULL;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.notify_merchant_product_sold() FROM PUBLIC;
DROP TRIGGER IF EXISTS notify_merchant_product_sold ON public.products;
CREATE TRIGGER notify_merchant_product_sold
  AFTER INSERT OR UPDATE OF status ON public.products
  FOR EACH ROW EXECUTE FUNCTION private.notify_merchant_product_sold();

CREATE OR REPLACE FUNCTION private.notify_merchant_message()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  BEGIN
    INSERT INTO public.merchant_notifications (
      merchant_user_id, kind, title, body, ref_conversation_id
    )
    SELECT m.user_id, 'new_message', 'رسالة جديدة',
      CASE WHEN c.kind = 'staff' THEN 'وصلتك رسالة جديدة من فريق الإدارة.' ELSE 'وصلتك رسالة جديدة داخل لمسة.' END,
      c.id
    FROM public.conversations c
    JOIN public.merchants m
      ON m.user_id IN (c.customer_user_id, c.provider_user_id)
     AND m.user_id <> NEW.sender_id
    WHERE c.id = NEW.conversation_id AND m.user_id IS NOT NULL;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.notify_merchant_message() FROM PUBLIC;
DROP TRIGGER IF EXISTS notify_merchant_message ON public.messages;
CREATE TRIGGER notify_merchant_message
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION private.notify_merchant_message();

ALTER PUBLICATION supabase_realtime ADD TABLE public.merchant_notifications;
