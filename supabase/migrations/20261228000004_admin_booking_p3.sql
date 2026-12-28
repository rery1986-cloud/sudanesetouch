-- Sudanese Touch completion P3 (2026-12-28) — REVIEWED, NOT applied to production.
-- Applied to TEST project fdizivsvvvszvaqswfpj only; production application
-- requires رؤي's explicit approval.
--
-- Admin booking cancel/reschedule:
--   * public.booking_admin_history: audit/history table (actor, action,
--     reason, old/new status, old/new scheduled_at, timestamp). RLS on,
--     no direct grants — read only through the super-admin RPC below.
--   * public.admin_cancel_booking(p_booking_id, p_reason)
--   * public.admin_reschedule_booking(p_booking_id, p_new_scheduled_at, p_reason)
--   * public.admin_list_booking_history(p_booking_id)
-- Guards: super admin only; reason required; cancel only from
-- pending/confirmed; reschedule only pending/confirmed and to a future,
-- different time. Notifications reuse public.merchant_notifications
-- (kind 'booking_update', ref_booking_id) — the same table/pattern the
-- existing booking trigger uses, so push wiring applies unchanged.
-- Note: the existing private.notify_booking_events trigger already notifies
-- the CLIENT on an admin status change (actor <> client), so cancel only
-- adds the provider notification explicitly (no duplicate to the client).
-- Reschedule changes no status, so the trigger stays silent and the RPC
-- notifies both client and provider.
-- Additive: admin_list_bookings gains b.id so the UI can act on a row.
-- No women's-privacy change (no audience/visibility exposure added),
-- no WhatsApp change.

begin;

create table if not exists public.booking_admin_history (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  actor_user_id uuid,
  action text not null check (action in ('cancelled', 'rescheduled')),
  reason text not null,
  old_status text,
  new_status text,
  old_scheduled_at timestamptz,
  new_scheduled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists booking_admin_history_booking_idx
  on public.booking_admin_history (booking_id, created_at desc);
alter table public.booking_admin_history enable row level security;
revoke all on table public.booking_admin_history from public, anon, authenticated;

create or replace function public.admin_cancel_booking(
  p_booking_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_b public.bookings%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_provider_uid uuid;
  v_svc text;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_reason is null then raise exception 'reason required'; end if;
  if char_length(v_reason) > 600 then raise exception 'reason too long'; end if;

  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'booking not found'; end if;
  if v_b.status not in ('pending', 'confirmed') then
    raise exception 'booking status does not allow admin cancel: %', v_b.status;
  end if;

  -- Status update fires private.notify_booking_events -> notifies the client.
  update public.bookings set status = 'cancelled', updated_at = now()
   where id = p_booking_id;

  insert into public.booking_admin_history
    (booking_id, actor_user_id, action, reason, old_status, new_status,
     old_scheduled_at, new_scheduled_at)
  values (p_booking_id, v_actor, 'cancelled', v_reason, v_b.status, 'cancelled',
          v_b.scheduled_at, v_b.scheduled_at);

  -- Provider is not notified by the trigger on admin cancel; notify here.
  select sp.user_id into v_provider_uid
    from public.service_providers sp where sp.id = v_b.provider_id;
  select o.title into v_svc from public.service_offers o where o.id = v_b.offer_id;
  if v_provider_uid is not null then
    insert into public.merchant_notifications
      (merchant_user_id, kind, title, body, ref_booking_id)
    values (v_provider_uid, 'booking_update', 'ألغت الإدارة حجزاً',
      'ألغت إدارة المنصة الحجز #' || coalesce(v_b.booking_number::text, '') ||
      ' (' || coalesce(v_svc, 'خدمة') || '). السبب: ' || v_reason,
      p_booking_id);
  end if;

  return jsonb_build_object('booking_id', p_booking_id, 'status', 'cancelled',
                            'previous_status', v_b.status);
end;
$function$;

revoke all on function public.admin_cancel_booking(uuid, text) from public, anon;
grant execute on function public.admin_cancel_booking(uuid, text) to authenticated;

create or replace function public.admin_reschedule_booking(
  p_booking_id uuid,
  p_new_scheduled_at timestamptz,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_b public.bookings%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_provider_uid uuid;
  v_client_uid uuid;
  v_svc text;
  v_when text;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_reason is null then raise exception 'reason required'; end if;
  if char_length(v_reason) > 600 then raise exception 'reason too long'; end if;
  if p_new_scheduled_at is null then raise exception 'new time required'; end if;
  if p_new_scheduled_at <= now() then
    raise exception 'new time must be in the future';
  end if;

  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'booking not found'; end if;
  if v_b.status not in ('pending', 'confirmed') then
    raise exception 'booking status does not allow admin reschedule: %', v_b.status;
  end if;
  if p_new_scheduled_at = v_b.scheduled_at then
    raise exception 'new time is the same as current';
  end if;

  update public.bookings set scheduled_at = p_new_scheduled_at, updated_at = now()
   where id = p_booking_id;

  insert into public.booking_admin_history
    (booking_id, actor_user_id, action, reason, old_status, new_status,
     old_scheduled_at, new_scheduled_at)
  values (p_booking_id, v_actor, 'rescheduled', v_reason, v_b.status, v_b.status,
          v_b.scheduled_at, p_new_scheduled_at);

  select sp.user_id into v_provider_uid
    from public.service_providers sp where sp.id = v_b.provider_id;
  select c.user_id into v_client_uid
    from public.customers c where c.id = v_b.customer_id;
  select o.title into v_svc from public.service_offers o where o.id = v_b.offer_id;
  v_when := to_char(p_new_scheduled_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD HH24:MI');

  if v_client_uid is not null then
    insert into public.merchant_notifications
      (merchant_user_id, kind, title, body, ref_booking_id)
    values (v_client_uid, 'booking_update', 'تمت إعادة جدولة حجزك',
      'غيّرت إدارة المنصة موعد الحجز #' || coalesce(v_b.booking_number::text, '') ||
      ' (' || coalesce(v_svc, 'خدمة') || ') إلى ' || v_when ||
      '. السبب: ' || v_reason,
      p_booking_id);
  end if;
  if v_provider_uid is not null and v_provider_uid is distinct from v_client_uid then
    insert into public.merchant_notifications
      (merchant_user_id, kind, title, body, ref_booking_id)
    values (v_provider_uid, 'booking_update', 'تمت إعادة جدولة حجز',
      'غيّرت إدارة المنصة موعد الحجز #' || coalesce(v_b.booking_number::text, '') ||
      ' (' || coalesce(v_svc, 'خدمة') || ') إلى ' || v_when ||
      '. السبب: ' || v_reason,
      p_booking_id);
  end if;

  return jsonb_build_object('booking_id', p_booking_id, 'status', v_b.status,
                            'old_scheduled_at', v_b.scheduled_at,
                            'new_scheduled_at', p_new_scheduled_at);
end;
$function$;

revoke all on function public.admin_reschedule_booking(uuid, timestamptz, text) from public, anon;
grant execute on function public.admin_reschedule_booking(uuid, timestamptz, text) to authenticated;

create or replace function public.admin_list_booking_history(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(t) order by t.created_at desc)
      from (
        select h.id, h.booking_id, h.action, h.reason, h.old_status,
               h.new_status, h.old_scheduled_at, h.new_scheduled_at,
               h.created_at, h.actor_user_id, p.full_name as actor_name
          from public.booking_admin_history h
          left join public.profiles p on p.id = h.actor_user_id
         where h.booking_id = p_booking_id
         order by h.created_at desc
         limit 100
      ) t
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.admin_list_booking_history(uuid) from public, anon;
grant execute on function public.admin_list_booking_history(uuid) to authenticated;

-- Additive: row id so the admin UI can cancel/reschedule a listed booking.
-- Same body as the live function, plus b.id in the output.
create or replace function public.admin_list_bookings()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
DECLARE r jsonb;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO r FROM (
    SELECT b.id, b.booking_number, b.status, b.scheduled_at, b.total_amount, b.currency, b.created_at,
           cp.full_name AS client_name, cp.email AS client_email,
           sp.display_name AS provider_name, o.title AS service, o.category
    FROM public.bookings b
    LEFT JOIN public.customers c ON c.id = b.customer_id
    LEFT JOIN public.profiles cp ON cp.id = c.user_id
    LEFT JOIN public.service_providers sp ON sp.id = b.provider_id
    LEFT JOIN public.service_offers o ON o.id = b.offer_id
    ORDER BY b.created_at DESC LIMIT 1000
  ) t;
  RETURN r;
END;
$function$;

revoke all on function public.admin_list_bookings() from public, anon;
grant execute on function public.admin_list_bookings() to authenticated;

commit;
