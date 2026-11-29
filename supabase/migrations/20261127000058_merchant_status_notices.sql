-- Merchant notices when an ad or the store is approved, rejected or paused. Run as one migration, exactly as written.
-- Changes no existing data. Adds two allowed notice kinds and two triggers.
ALTER TABLE public.merchant_notifications DROP CONSTRAINT IF EXISTS merchant_notifications_kind_check;
ALTER TABLE public.merchant_notifications ADD CONSTRAINT merchant_notifications_kind_check
  CHECK (kind IN ('product_sold', 'new_message', 'ad_status', 'store_status'));

CREATE OR REPLACE FUNCTION private.notify_merchant_ad_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('active', 'rejected', 'paused') THEN
    BEGIN
      INSERT INTO public.merchant_notifications (merchant_user_id, kind, title, body)
      SELECT m.user_id, 'ad_status',
        CASE NEW.status WHEN 'active' THEN 'تم اعتماد إعلانك ونشره' WHEN 'rejected' THEN 'تم رفض طلب إعلانك' ELSE 'تم إيقاف إعلانك مؤقتاً' END,
        coalesce(NEW.title, '')
      FROM public.merchants m
      WHERE m.user_id = NEW.advertiser_user_id AND m.user_id IS NOT NULL;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.notify_merchant_ad_status() FROM PUBLIC;
DROP TRIGGER IF EXISTS notify_merchant_ad_status ON public.advertisements;
CREATE TRIGGER notify_merchant_ad_status
  AFTER UPDATE OF status ON public.advertisements
  FOR EACH ROW EXECUTE FUNCTION private.notify_merchant_ad_status();

CREATE OR REPLACE FUNCTION private.notify_merchant_store_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.verification_status IS DISTINCT FROM OLD.verification_status AND NEW.verification_status IN ('approved', 'rejected') AND NEW.user_id IS NOT NULL THEN
    BEGIN
      INSERT INTO public.merchant_notifications (merchant_user_id, kind, title, body)
      VALUES (NEW.user_id, 'store_status',
        CASE NEW.verification_status WHEN 'approved' THEN 'تم اعتماد متجرك' ELSE 'تم رفض طلب متجرك' END,
        coalesce(NEW.business_name, ''));
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.notify_merchant_store_status() FROM PUBLIC;
DROP TRIGGER IF EXISTS notify_merchant_store_status ON public.merchants;
CREATE TRIGGER notify_merchant_store_status
  AFTER UPDATE OF verification_status ON public.merchants
  FOR EACH ROW EXECUTE FUNCTION private.notify_merchant_store_status();

