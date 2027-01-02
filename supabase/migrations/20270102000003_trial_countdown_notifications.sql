-- Trial countdown notifications (owner decision 2027-01-02): every store
-- gets 3 months from merchants.created_at. Notify the merchant and admin
-- 30 days and 7 days before expiry and at expiry. No commission or
-- payment activation. In-platform rows push to devices through the
-- existing push webhook (all notification types, PR #100).
-- Idempotent: a marker table guarantees each milestone fires once per store.

alter table public.merchant_notifications
  drop constraint if exists merchant_notifications_kind_check;
alter table public.merchant_notifications
  add constraint merchant_notifications_kind_check check (kind = any (array[
    'booking_update','product_rejected','welcome','new_booking','product_approved',
    'ad_status','admin_notice','store_status','product_sold','new_message',
    'new_order','order_update','trial_expiring','trial_expired'
  ]));

create table if not exists private.trial_notice_sent (
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  milestone text not null check (milestone in ('d30','d7','expired')),
  sent_at timestamptz not null default now(),
  primary key (merchant_id, milestone)
);
revoke all on private.trial_notice_sent from public, anon, authenticated;

create or replace function private.trial_countdown_notices()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  m record;
  milestone text;
  days_left integer;
  end_date date;
begin
  for m in
    select id, user_id, business_name, display_name, created_at
    from public.merchants
    where verification_status = 'approved'
  loop
    end_date := (m.created_at + interval '3 months')::date;
    days_left := end_date - current_date;
    milestone := case
      when days_left <= 0 then 'expired'
      when days_left <= 7 then 'd7'
      when days_left <= 30 then 'd30'
      else null end;
    if milestone is null then
      continue;
    end if;
    begin
      insert into private.trial_notice_sent (merchant_id, milestone)
      values (m.id, milestone)
      on conflict do nothing;
      if not found then
        continue;
      end if;
      if m.user_id is not null then
        insert into public.merchant_notifications (merchant_user_id, kind, title, body)
        values (
          m.user_id,
          case when milestone = 'expired' then 'trial_expired' else 'trial_expiring' end,
          case when milestone = 'expired'
            then 'انتهت فترتك التجريبية'
            else 'فترتك التجريبية قربت تنتهي' end,
          case when milestone = 'expired'
            then 'انتهت الفترة التجريبية لمتجرك في ' || end_date::text || '. تواصلي مع الإدارة لاختيار باقتك ومتابعة البيع.'
            else 'فضل لك ' || days_left::text || ' يوم من الفترة التجريبية لمتجرك، تنتهي في ' || end_date::text || '. بعدها تختارين باقتك.' end
        );
      end if;
      insert into public.admin_notifications (kind, title, body, ref_user_id)
      values (
        case when milestone = 'expired' then 'trial_expired' else 'trial_expiring' end,
        case when milestone = 'expired'
          then 'انتهت الفترة التجريبية لمتجر'
          else 'فترة تجريبية قربت تنتهي' end,
        'المتجر: ' || coalesce(m.business_name, m.display_name, '-') ||
          case when milestone = 'expired'
            then '، انتهت مدته في ' || end_date::text
            else '، فضل له ' || days_left::text || ' يوم، تنتهي في ' || end_date::text end,
        m.user_id
      );
    exception when others then
      null;
    end;
  end loop;
end;
$function$;
revoke all on function private.trial_countdown_notices() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'trial-countdown-notices';
    perform cron.schedule('trial-countdown-notices', '15 6 * * *',
      'select private.trial_countdown_notices()');
  end if;
end $$;
