-- Push every notification type to the recipient's devices (owner decision
-- 2027-01-02): admin notifications to all admins, user notifications
-- (merchant_notifications, the shared per-user inbox) to that user.
-- Previously only booking/order kinds were pushed; new_user,
-- product_review, new_message, welcome, product/store/ad status,
-- admin_notice, support, returns etc. stayed in-platform only.
-- Anti-spam: an identical kind+title for the same recipient within
-- 60 seconds is not pushed again (the in-platform row still exists).
-- No phone numbers or contact data are added to the payload.

create or replace function private.push_notification_webhook()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  secret text;
  target uuid;
begin
  begin
    select decrypted_secret into secret
    from vault.decrypted_secrets where name = 'push_webhook_secret' limit 1;
    if secret is null or secret = '' then
      return new;
    end if;
    if tg_table_name = 'merchant_notifications' then
      if exists (
        select 1 from public.merchant_notifications m
        where m.id <> new.id
          and m.merchant_user_id = new.merchant_user_id
          and m.kind = new.kind
          and m.title = new.title
          and m.created_at >= new.created_at - interval '60 seconds'
          and m.created_at <= new.created_at
      ) then
        return new;
      end if;
      perform net.http_post(
        url := 'https://gjoybqpjmiobsoskzlgf.supabase.co/functions/v1/send-push',
        body := jsonb_build_object('record', jsonb_build_object(
          'merchant_user_id', new.merchant_user_id,
          'title', new.title,
          'body', coalesce(new.body, ''),
          'url', 'https://www.sudanesetouch.com/dashboard'
        )),
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-push-secret', secret
        ),
        timeout_milliseconds := 5000
      );
    elsif tg_table_name = 'admin_notifications' then
      if exists (
        select 1 from public.admin_notifications a
        where a.id <> new.id
          and a.kind = new.kind
          and a.title = new.title
          and a.created_at >= new.created_at - interval '60 seconds'
          and a.created_at <= new.created_at
      ) then
        return new;
      end if;
      for target in
        select p.id from public.profiles p
        where p.role = 'admin' or p.account_type = 'admin'
      loop
        perform net.http_post(
          url := 'https://gjoybqpjmiobsoskzlgf.supabase.co/functions/v1/send-push',
          body := jsonb_build_object('record', jsonb_build_object(
            'user_id', target,
            'title', new.title,
            'body', coalesce(new.body, ''),
            'url', 'https://www.sudanesetouch.com/dashboard'
          )),
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-push-secret', secret
          ),
          timeout_milliseconds := 5000
        );
      end loop;
    end if;
  exception when others then
    null;
  end;
  return new;
end;
$function$;
