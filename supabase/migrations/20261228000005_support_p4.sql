-- Sudanese Touch completion P4 (2026-12-28) — REVIEWED, NOT applied to production.
-- Applied to TEST project fdizivsvvvszvaqswfpj only; production application
-- requires رؤي's explicit approval.
--
-- Support workflow completion on the existing public.support_tickets:
--   * additive columns: assigned_to / assigned_at (moderator assignment),
--     priority (low|normal|high|urgent), sla_due_at (response/resolution
--     deadline derived from priority: urgent 4h, high 12h, normal 48h,
--     low 96h from creation; staff may set an explicit future deadline).
--   * public.support_ticket_history: processing log (created / assigned /
--     unassigned / priority_changed / status_changed / reply / sla_changed /
--     note) written by trigger, so even the legacy direct admin status
--     update is logged. RLS on, no direct grants — staff RPC read only.
--   * staff RPCs (super admin OR moderator with manage_reports, checked
--     server-side in every function):
--       staff_list_support_tickets(status, priority, assignee, overdue,
--         search, limit, offset) — overdue-first ordering + overdue and
--         unassigned counts for the follow-up view;
--       staff_list_support_assignees();
--       staff_assign_support_ticket(ticket, assignee|null);
--       staff_set_support_priority(ticket, priority, sla_due_at?);
--       staff_set_support_status(ticket, status, reply?, note?) — guarded
--         transitions: open->in_review/answered/closed,
--         in_review->open/answered/closed, answered->open/in_review/closed,
--         closed->open (reopen). A reply moves open/in_review to answered.
--       staff_list_support_history(ticket).
--   * notifications reuse public.merchant_notifications (kind
--     'admin_notice', the existing in-app pattern): assignee on assignment,
--     ticket owner on answered/closed. No WhatsApp/SMS.
--   * grant repair (additive, column-scoped): authenticated held only
--     SELECT on support_tickets, so the existing submit/admin-update paths
--     had RLS policies but no table privilege. Grant INSERT on
--     (category, subject, details) and UPDATE on (status, admin_reply,
--     replied_at, updated_at) only; RLS still decides who (insert own,
--     update super-admin only). Assignment/priority/SLA columns are NOT
--     directly writable — staff RPCs only.
-- Existing submit/list/status flows keep working unchanged; new columns
-- default safely (priority normal, SLA set by trigger on insert, existing
-- open tickets backfilled from created_at). No contact data is exposed by
-- any RPC (names only). No women's-privacy or WhatsApp change.

begin;

-- ------------------------------------------------------------ columns
alter table public.support_tickets
  add column if not exists assigned_to uuid references public.profiles(id) on delete set null,
  add column if not exists assigned_at timestamptz,
  add column if not exists priority text not null default 'normal',
  add column if not exists sla_due_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint
                 where conname = 'support_tickets_priority_check'
                   and conrelid = 'public.support_tickets'::regclass) then
    alter table public.support_tickets
      add constraint support_tickets_priority_check
      check (priority in ('low', 'normal', 'high', 'urgent'));
  end if;
end $$;

create index if not exists support_tickets_assigned_idx
  on public.support_tickets (assigned_to, status);
create index if not exists support_tickets_sla_idx
  on public.support_tickets (sla_due_at)
  where status in ('open', 'in_review');

-- ------------------------------------------------------------ history
create table if not exists public.support_ticket_history (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  actor_user_id uuid,
  action text not null check (action in (
    'created', 'assigned', 'unassigned', 'priority_changed',
    'status_changed', 'reply', 'sla_changed', 'note')),
  old_value text,
  new_value text,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists support_ticket_history_ticket_idx
  on public.support_ticket_history (ticket_id, created_at desc);
alter table public.support_ticket_history enable row level security;
revoke all on table public.support_ticket_history from public, anon, authenticated;

-- ------------------------------------------------------------ helpers
create or replace function private.is_support_staff()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select private.is_platform_admin() or private.mod_has_perm('manage_reports');
$function$;
revoke all on function private.is_support_staff() from public, anon, authenticated;

create or replace function private.support_sla_interval(p_priority text)
returns interval
language sql
immutable
set search_path to ''
as $function$
  select case p_priority
    when 'urgent' then interval '4 hours'
    when 'high' then interval '12 hours'
    when 'low' then interval '96 hours'
    else interval '48 hours' end;
$function$;
revoke all on function private.support_sla_interval(text) from public, anon, authenticated;

-- Eligible assignee: active super admin, or active moderator holding
-- manage_reports (the same permission that opens the support section).
create or replace function private.support_assignee_ok(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select p_user_id is not null and (
    exists (select 1 from public.admin_accounts a
            where a.user_id = p_user_id and a.role = 'super_admin' and a.is_active)
    or exists (select 1 from public.profiles p
               where p.id = p_user_id and p.role = 'moderator' and p.is_active
                 and p.permissions @> '["manage_reports"]'::jsonb));
$function$;
revoke all on function private.support_assignee_ok(uuid) from public, anon, authenticated;

-- Backfill SLA for still-open tickets from their creation time.
update public.support_tickets
   set sla_due_at = created_at + private.support_sla_interval(priority)
 where sla_due_at is null and status in ('open', 'in_review');

-- ------------------------------------------------------------ triggers
create or replace function private.support_ticket_before_insert()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if new.sla_due_at is null then
    new.sla_due_at := coalesce(new.created_at, now())
      + private.support_sla_interval(coalesce(new.priority, 'normal'));
  end if;
  return new;
end;
$function$;
revoke all on function private.support_ticket_before_insert() from public, anon, authenticated;

drop trigger if exists support_ticket_sla_default on public.support_tickets;
create trigger support_ticket_sla_default
  before insert on public.support_tickets
  for each row execute function private.support_ticket_before_insert();

create or replace function private.support_ticket_log()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    insert into public.support_ticket_history (ticket_id, actor_user_id, action, new_value)
    values (new.id, coalesce(v_actor, new.user_id), 'created', new.status);
    return new;
  end if;
  if new.assigned_to is distinct from old.assigned_to then
    insert into public.support_ticket_history (ticket_id, actor_user_id, action, old_value, new_value)
    values (new.id, v_actor,
            case when new.assigned_to is null then 'unassigned' else 'assigned' end,
            old.assigned_to::text, new.assigned_to::text);
  end if;
  if new.priority is distinct from old.priority then
    insert into public.support_ticket_history (ticket_id, actor_user_id, action, old_value, new_value)
    values (new.id, v_actor, 'priority_changed', old.priority, new.priority);
  end if;
  if new.sla_due_at is distinct from old.sla_due_at then
    insert into public.support_ticket_history (ticket_id, actor_user_id, action, old_value, new_value)
    values (new.id, v_actor, 'sla_changed', old.sla_due_at::text, new.sla_due_at::text);
  end if;
  if new.status is distinct from old.status then
    insert into public.support_ticket_history (ticket_id, actor_user_id, action, old_value, new_value)
    values (new.id, v_actor, 'status_changed', old.status, new.status);
  end if;
  if new.admin_reply is distinct from old.admin_reply
     and nullif(btrim(coalesce(new.admin_reply, '')), '') is not null then
    insert into public.support_ticket_history (ticket_id, actor_user_id, action, note)
    values (new.id, v_actor, 'reply', left(new.admin_reply, 2000));
  end if;
  return new;
end;
$function$;
revoke all on function private.support_ticket_log() from public, anon, authenticated;

drop trigger if exists support_ticket_history_log on public.support_tickets;
create trigger support_ticket_history_log
  after insert or update on public.support_tickets
  for each row execute function private.support_ticket_log();

-- ------------------------------------------------------------ grants repair
revoke insert, update, delete on table public.support_tickets from anon;
grant insert (category, subject, details) on table public.support_tickets to authenticated;
grant update (status, admin_reply, replied_at, updated_at) on table public.support_tickets to authenticated;

-- ------------------------------------------------------------ list (follow-up view)
create or replace function public.staff_list_support_tickets(
  p_status text default null,
  p_priority text default null,
  p_assigned_to uuid default null,
  p_overdue_only boolean default false,
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_result jsonb;
begin
  if not private.is_support_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_status is not null and p_status not in ('open', 'in_review', 'answered', 'closed') then
    raise exception 'invalid status';
  end if;
  if p_priority is not null and p_priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'invalid priority';
  end if;

  with filtered as (
    select t.*,
           (t.status in ('open', 'in_review')
            and t.sla_due_at is not null and t.sla_due_at < now()) as is_overdue
      from public.support_tickets t
     where (p_status is null or t.status = p_status)
       and (p_priority is null or t.priority = p_priority)
       and (p_assigned_to is null or t.assigned_to = p_assigned_to)
       and (not coalesce(p_overdue_only, false)
            or (t.status in ('open', 'in_review')
                and t.sla_due_at is not null and t.sla_due_at < now()))
       and (v_search is null
            or t.ticket_no ilike '%' || v_search || '%'
            or t.subject ilike '%' || v_search || '%'
            or t.details ilike '%' || v_search || '%')
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'overdue_count', (select count(*) from public.support_tickets
                       where status in ('open', 'in_review')
                         and sla_due_at is not null and sla_due_at < now()),
    'unassigned_count', (select count(*) from public.support_tickets
                          where status in ('open', 'in_review')
                            and assigned_to is null),
    'rows', coalesce((
      select jsonb_agg(to_jsonb(x))
        from (
          select f.id, f.ticket_no, f.category, f.subject, f.details,
                 f.status, f.priority, f.assigned_to, f.assigned_at,
                 f.sla_due_at, f.is_overdue,
                 case when f.is_overdue
                      then round(extract(epoch from (now() - f.sla_due_at)) / 3600.0, 1)
                      end as hours_overdue,
                 f.admin_reply, f.replied_at, f.created_at, f.updated_at,
                 rp.full_name as requester_name,
                 ap.full_name as assignee_name
            from filtered f
            left join public.profiles rp on rp.id = f.user_id
            left join public.profiles ap on ap.id = f.assigned_to
           order by f.is_overdue desc,
                    case f.priority when 'urgent' then 0 when 'high' then 1
                                    when 'normal' then 2 else 3 end,
                    f.sla_due_at asc nulls last,
                    f.created_at desc
           limit v_limit offset v_offset
        ) x
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$function$;
revoke all on function public.staff_list_support_tickets(text, text, uuid, boolean, text, integer, integer) from public, anon;
grant execute on function public.staff_list_support_tickets(text, text, uuid, boolean, text, integer, integer) to authenticated;

create or replace function public.staff_list_support_assignees()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.is_support_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.is_admin desc, x.full_name)
      from (
        select p.id, p.full_name,
               exists (select 1 from public.admin_accounts a
                       where a.user_id = p.id and a.role = 'super_admin'
                         and a.is_active) as is_admin,
               (select count(*) from public.support_tickets t
                 where t.assigned_to = p.id
                   and t.status in ('open', 'in_review')) as open_tickets
          from public.profiles p
         where p.is_active
           and (exists (select 1 from public.admin_accounts a
                        where a.user_id = p.id and a.role = 'super_admin'
                          and a.is_active)
                or (p.role = 'moderator'
                    and p.permissions @> '["manage_reports"]'::jsonb))
      ) x
  ), '[]'::jsonb);
end;
$function$;
revoke all on function public.staff_list_support_assignees() from public, anon;
grant execute on function public.staff_list_support_assignees() to authenticated;

-- ------------------------------------------------------------ assign
create or replace function public.staff_assign_support_ticket(
  p_ticket_id uuid,
  p_assigned_to uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_t public.support_tickets%rowtype;
begin
  if not private.is_support_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_assigned_to is not null and not private.support_assignee_ok(p_assigned_to) then
    raise exception 'assignee must be an active admin or a moderator with manage_reports';
  end if;
  select * into v_t from public.support_tickets where id = p_ticket_id for update;
  if not found then raise exception 'ticket not found'; end if;
  if v_t.assigned_to is not distinct from p_assigned_to then
    raise exception 'ticket already assigned to this person';
  end if;

  update public.support_tickets
     set assigned_to = p_assigned_to,
         assigned_at = case when p_assigned_to is null then null else now() end,
         updated_at = now()
   where id = p_ticket_id;

  if p_assigned_to is not null and p_assigned_to is distinct from v_actor then
    insert into public.merchant_notifications (merchant_user_id, kind, title, body)
    values (p_assigned_to, 'admin_notice', 'أُسندت إليك تذكرة دعم',
      'التذكرة ' || v_t.ticket_no || ' (' || v_t.subject || ') بانتظار معالجتك في قسم خدمة العملاء.');
  end if;

  return jsonb_build_object('ticket_id', p_ticket_id, 'ticket_no', v_t.ticket_no,
                            'assigned_to', p_assigned_to);
end;
$function$;
revoke all on function public.staff_assign_support_ticket(uuid, uuid) from public, anon;
grant execute on function public.staff_assign_support_ticket(uuid, uuid) to authenticated;

-- ------------------------------------------------------------ priority / SLA
create or replace function public.staff_set_support_priority(
  p_ticket_id uuid,
  p_priority text,
  p_sla_due_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_t public.support_tickets%rowtype;
  v_due timestamptz;
begin
  if not private.is_support_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_priority is null or p_priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'invalid priority';
  end if;
  if p_sla_due_at is not null and p_sla_due_at <= now() then
    raise exception 'sla due time must be in the future';
  end if;
  select * into v_t from public.support_tickets where id = p_ticket_id for update;
  if not found then raise exception 'ticket not found'; end if;

  v_due := coalesce(p_sla_due_at,
                    v_t.created_at + private.support_sla_interval(p_priority));
  update public.support_tickets
     set priority = p_priority, sla_due_at = v_due, updated_at = now()
   where id = p_ticket_id;

  return jsonb_build_object('ticket_id', p_ticket_id, 'ticket_no', v_t.ticket_no,
                            'priority', p_priority, 'sla_due_at', v_due);
end;
$function$;
revoke all on function public.staff_set_support_priority(uuid, text, timestamptz) from public, anon;
grant execute on function public.staff_set_support_priority(uuid, text, timestamptz) to authenticated;

-- ------------------------------------------------------------ status workflow + reply
create or replace function public.staff_set_support_status(
  p_ticket_id uuid,
  p_status text,
  p_reply text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_t public.support_tickets%rowtype;
  v_reply text := nullif(btrim(coalesce(p_reply, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_next text := p_status;
  v_allowed boolean;
begin
  if not private.is_support_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('open', 'in_review', 'answered', 'closed') then
    raise exception 'invalid status';
  end if;
  if v_reply is not null and char_length(v_reply) > 2000 then
    raise exception 'reply too long';
  end if;
  if v_note is not null and char_length(v_note) > 600 then
    raise exception 'note too long';
  end if;
  select * into v_t from public.support_tickets where id = p_ticket_id for update;
  if not found then raise exception 'ticket not found'; end if;

  -- A reply answers the ticket unless staff explicitly closes it.
  if v_reply is not null and v_next in ('open', 'in_review') then
    v_next := 'answered';
  end if;

  v_allowed := case v_t.status
    when 'open' then v_next in ('in_review', 'answered', 'closed')
    when 'in_review' then v_next in ('open', 'answered', 'closed')
    when 'answered' then v_next in ('open', 'in_review', 'closed')
    when 'closed' then v_next = 'open'
    else false end;
  -- Same-status save is allowed only to attach a reply/note.
  if v_next = v_t.status and v_reply is null and v_note is null then
    raise exception 'ticket is already %', v_t.status;
  end if;
  if v_next <> v_t.status and not v_allowed then
    raise exception 'status transition % -> % is not allowed', v_t.status, v_next;
  end if;

  update public.support_tickets
     set status = v_next,
         admin_reply = coalesce(v_reply, admin_reply),
         replied_at = case when v_reply is not null then now() else replied_at end,
         -- Reopening restarts the SLA clock from now at the same priority.
         sla_due_at = case when v_t.status = 'closed' and v_next = 'open'
                           then now() + private.support_sla_interval(priority)
                           else sla_due_at end,
         updated_at = now()
   where id = p_ticket_id;

  if v_note is not null then
    insert into public.support_ticket_history (ticket_id, actor_user_id, action, note)
    values (p_ticket_id, v_actor, 'note', v_note);
  end if;

  if v_next in ('answered', 'closed') and v_t.user_id is distinct from v_actor then
    insert into public.merchant_notifications (merchant_user_id, kind, title, body)
    values (v_t.user_id, 'admin_notice',
      case when v_next = 'answered' then 'ردّت الإدارة على تذكرتك'
           else 'أُغلقت تذكرة الدعم' end,
      'التذكرة ' || v_t.ticket_no || ' (' || v_t.subject || '). افتحي قسم الدعم لعرض التفاصيل.');
  end if;

  return jsonb_build_object('ticket_id', p_ticket_id, 'ticket_no', v_t.ticket_no,
                            'status', v_next, 'previous_status', v_t.status);
end;
$function$;
revoke all on function public.staff_set_support_status(uuid, text, text, text) from public, anon;
grant execute on function public.staff_set_support_status(uuid, text, text, text) to authenticated;

-- ------------------------------------------------------------ history
create or replace function public.staff_list_support_history(p_ticket_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.is_support_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x))
      from (
        select h.id, h.action, h.old_value, h.new_value, h.note, h.created_at,
               h.actor_user_id,
               coalesce(ap.full_name, op.full_name) as actor_name,
               np.full_name as new_assignee_name
          from public.support_ticket_history h
          left join public.profiles ap on ap.id = h.actor_user_id
          left join public.support_tickets t on t.id = h.ticket_id
          left join public.profiles op on op.id = t.user_id
                                     and h.action = 'created'
          left join public.profiles np
            on h.action = 'assigned'
           and np.id = (case when h.new_value ~ '^[0-9a-f-]{36}$'
                             then h.new_value::uuid end)
         where h.ticket_id = p_ticket_id
         order by h.created_at desc
         limit 200
      ) x
  ), '[]'::jsonb);
end;
$function$;
revoke all on function public.staff_list_support_history(uuid) from public, anon;
grant execute on function public.staff_list_support_history(uuid) to authenticated;

commit;
