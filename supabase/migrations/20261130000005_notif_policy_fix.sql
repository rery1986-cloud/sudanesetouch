-- 20261130000005 fix: admin_notifications policies must not call private.mod_has_perm directly (authenticated has no EXECUTE on it). Run as one migration, exactly as written. Deletes nothing.
CREATE OR REPLACE FUNCTION public.can_view_admin_notifications()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT private.is_platform_admin() OR private.mod_has_perm('approve_registrations') $$;
REVOKE ALL ON FUNCTION public.can_view_admin_notifications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_admin_notifications() TO authenticated;
DROP POLICY IF EXISTS admin_notifications_select ON public.admin_notifications;
CREATE POLICY admin_notifications_select ON public.admin_notifications FOR SELECT TO authenticated
  USING (public.can_view_admin_notifications());
DROP POLICY IF EXISTS admin_notifications_update ON public.admin_notifications;
CREATE POLICY admin_notifications_update ON public.admin_notifications FOR UPDATE TO authenticated
  USING (public.can_view_admin_notifications()) WITH CHECK (public.can_view_admin_notifications());
