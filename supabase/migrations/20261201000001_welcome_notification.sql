-- 20261201000001: welcome notification for every new account (once per user). Run as one migration, exactly as written. Deletes nothing and does not touch existing users.
ALTER TABLE public.merchant_notifications DROP CONSTRAINT IF EXISTS merchant_notifications_kind_check;
ALTER TABLE public.merchant_notifications ADD CONSTRAINT merchant_notifications_kind_check
  CHECK (kind IN ('product_sold', 'new_message', 'ad_status', 'store_status', 'welcome'));
CREATE UNIQUE INDEX IF NOT EXISTS merchant_notifications_welcome_once ON public.merchant_notifications (merchant_user_id) WHERE kind = 'welcome';
CREATE OR REPLACE FUNCTION private.send_welcome_notification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.account_type IN ('client', 'service_provider', 'merchant') THEN
    BEGIN
      INSERT INTO public.merchant_notifications (merchant_user_id, kind, title, body)
      VALUES (NEW.id, 'welcome', 'رسالة ترحيب', 'مرحباً بك في سودانيز تاتش، سعداء بانضمامك إلى أسرتنا من كل أنحاء العالم')
      ON CONFLICT DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_welcome_notification ON public.profiles;
CREATE TRIGGER trg_welcome_notification AFTER INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.send_welcome_notification();

