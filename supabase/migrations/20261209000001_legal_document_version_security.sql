begin;

-- Isolated legal-document version catalogue. Existing acceptance rows are not rewritten.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'legal_consent_writer') then
    execute 'create role legal_consent_writer nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'legal_document_approver') then
    execute 'create role legal_document_approver nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls';
  end if;
end $$;

-- Temporary SET memberships are limited to the migration executor and revoked
-- before COMMIT. They permit schema/function creation as each restricted owner;
-- no CREATE privilege is granted on public or private.
do $legal_role_setup$
declare
  v_executor name := current_user;
  v_role name;
begin
  foreach v_role in array array['legal_consent_writer'::name, 'legal_document_approver'::name]
  loop
    if not pg_catalog.pg_has_role(v_executor, v_role, 'SET') then
      execute format('grant %I to %I with set true, inherit false', v_role, v_executor);
      perform set_config('legal_consent.added_' || v_role::text, 'true', true);
    end if;
  end loop;
end
$legal_role_setup$;

-- Clear any stale direct ACL left by an earlier local iteration. The writer
-- deliberately has neither schema visibility nor EXECUTE on auth.uid().
revoke usage on schema auth from legal_consent_writer;
revoke execute on function auth.uid() from legal_consent_writer;

create schema legal_consent_writer authorization legal_consent_writer;
create schema legal_document_approver authorization legal_document_approver;
set local role legal_consent_writer;
revoke all on schema legal_consent_writer from public, anon, service_role;
grant usage on schema legal_consent_writer to authenticated;
reset role;
set local role legal_document_approver;
revoke all on schema legal_document_approver from public, anon, authenticated, service_role;
grant usage on schema legal_document_approver to postgres;
reset role;

create table if not exists public.legal_document_catalog (
  document_type text not null,
  document_version text not null,
  document_title text not null,
  document_status text not null default 'draft' check (document_status in ('draft','approved')),
  canonical_content text not null,
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  primary key (document_type, document_version),
  check ((document_status = 'draft' and approved_at is null) or
         (document_status = 'approved' and approved_at is not null))
);

create table if not exists public.legal_document_current (
  document_type text primary key,
  document_version text not null,
  changed_at timestamptz not null default now(),
  constraint legal_document_current_version_fk
    foreign key (document_type, document_version)
    references public.legal_document_catalog(document_type, document_version)
);

alter table public.legal_document_catalog enable row level security;
alter table public.legal_document_current enable row level security;
-- Deliberately do NOT enable FORCE RLS here: it would alter owner/bypass behavior
-- for existing maintenance paths. Neither table is granted to API roles.
revoke all on public.legal_document_catalog, public.legal_document_current from public, anon, authenticated, service_role;

grant usage on schema public to legal_consent_writer, legal_document_approver;
grant usage on schema extensions to legal_document_approver;
grant execute on function extensions.digest(bytea, text) to legal_document_approver;
grant select on public.legal_document_catalog, public.legal_document_current to legal_consent_writer;
grant select, insert, update on public.legal_document_catalog to legal_document_approver;
grant select, insert, update on public.legal_document_current to legal_document_approver;
grant select on public.legal_document_catalog, public.legal_document_current to service_role;

-- Writer inserts only for the verified JWT subject (request.jwt.claim.sub or request.jwt.claims.sub).
grant select (id, role) on public.profiles to legal_consent_writer;
-- Acceptance records are append-only. API roles cannot mutate or inject rows directly;
-- only the JWT-bound writer receives INSERT, through the validated RPC below.
revoke insert, update, delete, truncate, references, trigger
  on public.terms_acceptances from public, anon, authenticated, service_role;
grant select on public.terms_acceptances to legal_consent_writer;
grant insert on public.terms_acceptances to legal_consent_writer;
grant select (document_type, document_version, document_title, document_status, content_hash)
  on public.legal_document_catalog to legal_consent_writer;
grant select (document_type, document_version) on public.legal_document_current to legal_consent_writer;

drop policy if exists legal_catalog_writer_select on public.legal_document_catalog;
create policy legal_catalog_writer_select on public.legal_document_catalog
  for select to legal_consent_writer using (true);
drop policy if exists legal_current_writer_select on public.legal_document_current;
create policy legal_current_writer_select on public.legal_document_current
  for select to legal_consent_writer using (true);

drop policy if exists profiles_legal_consent_writer_select_own on public.profiles;
create policy profiles_legal_consent_writer_select_own
  on public.profiles for select to legal_consent_writer
  using (id = (select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid));

drop policy if exists legal_catalog_approver_all on public.legal_document_catalog;
create policy legal_catalog_approver_all
  on public.legal_document_catalog for all to legal_document_approver
  using (true) with check (true);

drop policy if exists legal_current_approver_all on public.legal_document_current;
create policy legal_current_approver_all
  on public.legal_document_current for all to legal_document_approver
  using (true) with check (true);

drop policy if exists terms_acceptances_writer_select_own on public.terms_acceptances;
create policy terms_acceptances_writer_select_own
  on public.terms_acceptances for select to legal_consent_writer
  using (user_id = (select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid));

drop policy if exists terms_acceptances_writer_insert_own on public.terms_acceptances;
create policy terms_acceptances_writer_insert_own
  on public.terms_acceptances for insert to legal_consent_writer
  with check (user_id = (select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid));

create or replace function private.guard_legal_document_immutability()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and old.document_status = 'approved' then
    raise exception 'approved legal document versions are immutable' using errcode = '55000';
  end if;
  if tg_op = 'UPDATE' and old.document_status = 'approved' then
    raise exception 'approved legal document versions are immutable' using errcode = '55000';
  end if;
  if tg_op = 'UPDATE'
     and old.document_status = 'draft'
     and new.document_status = 'approved' then
    if current_user <> 'legal_document_approver' then
      raise exception 'only legal_document_approver may approve a document' using errcode = '42501';
    end if;
    if new.approved_at is null
       or encode(extensions.digest(convert_to(new.canonical_content, 'UTF8'), 'sha256'), 'hex') <> new.content_hash then
      raise exception 'approved document content hash is invalid' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'INSERT' and new.document_status <> 'draft' then
    raise exception 'new legal document versions must start as draft' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_legal_document_immutability() from public, anon, authenticated;
drop trigger if exists legal_document_immutability on public.legal_document_catalog;
create trigger legal_document_immutability
before insert or update or delete on public.legal_document_catalog
for each row execute function private.guard_legal_document_immutability();

set local role legal_document_approver;
create or replace function legal_document_approver.approve_legal_document(p_document_type text, p_document_version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_content text;
  v_title text;
begin
  if current_user <> 'legal_document_approver' then
    raise exception 'approval role required' using errcode = '42501';
  end if;
  select canonical_content, content_hash, document_title
    into v_content, v_hash, v_title
    from public.legal_document_catalog
   where document_type = p_document_type
     and document_version = p_document_version
     and document_status = 'draft'
   for update;
  if not found then
    raise exception 'draft document version not found' using errcode = 'P0002';
  end if;
  -- The JSON document identity must agree with the catalogue columns before
  -- its fingerprint can be approved and later copied to a user acceptance.
  if (v_content::jsonb ->> 'document_type') is distinct from p_document_type
     or (v_content::jsonb ->> 'document_title') is distinct from v_title
     or (v_content::jsonb ->> 'document_version') is distinct from p_document_version then
    raise exception 'canonical document identity mismatch' using errcode = '23514';
  end if;
  if encode(extensions.digest(convert_to(v_content, 'UTF8'), 'sha256'), 'hex') <> v_hash then
    raise exception 'canonical content hash mismatch' using errcode = '23514';
  end if;
  update public.legal_document_catalog
     set document_status = 'approved', approved_at = now()
   where document_type = p_document_type and document_version = p_document_version;
  insert into public.legal_document_current(document_type, document_version)
  values (p_document_type, p_document_version)
  on conflict (document_type) do update
    set document_version = excluded.document_version, changed_at = now();
end;
$$;
revoke all on function legal_document_approver.approve_legal_document(text,text) from public, anon, authenticated, service_role;
grant execute on function legal_document_approver.approve_legal_document(text,text) to postgres, legal_document_approver;
reset role;

set local role legal_consent_writer;
create or replace function legal_consent_writer.record_legal_acceptances(p_document_types text[], p_source text default 'login_gate')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid;
  v_role text;
  v_required text[];
  v_key text;
  v_version text;
  v_title text;
  v_hash text;
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'authenticated JWT subject required' using errcode = '28000';
  end if;
  if p_source not in ('signup','login_gate') then
    raise exception 'invalid consent source' using errcode = '22023';
  end if;
  select role into v_role from public.profiles where id = v_uid;
  if v_role is null then
    raise exception 'profile role unavailable' using errcode = '42501';
  end if;
  if v_role in ('admin','moderator') then
    return 0;
  elsif v_role = 'client' then
    v_required := array['terms','privacy','returns','aup','complaints'];
  elsif v_role = 'merchant' then
    v_required := array['terms','privacy','returns','aup','complaints','merchant'];
  elsif v_role = 'provider' then
    v_required := array['terms','privacy','returns','aup','complaints','provider'];
  else
    raise exception 'unsupported profile role' using errcode = '42501';
  end if;
  if p_document_types is null
     or cardinality(p_document_types) <> cardinality(v_required)
     or cardinality(array(select distinct unnest(p_document_types))) <> cardinality(p_document_types)
     or not (p_document_types @> v_required and v_required @> p_document_types) then
    raise exception 'document selection does not match required documents' using errcode = '22023';
  end if;
  foreach v_key in array v_required loop
    select c.document_version, c.document_title, c.content_hash
      into v_version, v_title, v_hash
      from public.legal_document_current cur
      join public.legal_document_catalog c
        on c.document_type = cur.document_type and c.document_version = cur.document_version
     where cur.document_type = v_key and c.document_status = 'approved';
    if not found then
      raise exception 'required document is not approved: %', v_key using errcode = '55000';
    end if;
    insert into public.terms_acceptances(user_id, doc_type, version, source, accepted_at, document_title, document_hash)
    values (v_uid, v_key, v_version, p_source, now(), v_title, v_hash);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
comment on function legal_consent_writer.record_legal_acceptances(text[],text) is
  'Records consent only for the verified PostgREST JWT subject, preferring request.jwt.claim.sub and falling back to request.jwt.claims.sub; version/title/hash are resolved server-side from the current approved catalogue.';
revoke all on function legal_consent_writer.record_legal_acceptances(text[],text) from public, anon, authenticated, service_role;
grant execute on function legal_consent_writer.record_legal_acceptances(text[],text) to authenticated;
reset role;

-- Public PostgREST entry point is SECURITY INVOKER. Authenticated callers have
-- EXECUTE on this wrapper and the restricted schema; the internal SECURITY DEFINER
-- implementation alone runs as legal_consent_writer and reads the original JWT claim.
create or replace function public.record_legal_acceptances(
  p_document_types text[],
  p_source text default 'login_gate'
)
returns integer
language sql
security invoker
set search_path = ''
as $rpc$
  select legal_consent_writer.record_legal_acceptances(p_document_types, p_source);
$rpc$;
-- Ownership transfer is performed together below after all function definitions.
revoke all on function public.record_legal_acceptances(text[],text) from public, anon, service_role;
grant execute on function public.record_legal_acceptances(text[],text) to authenticated;

set local role legal_consent_writer;
create or replace function legal_consent_writer.get_legal_consent_status()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $status$
declare
  v_uid uuid := coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid;
  v_role text;
  v_required text[];
  v_required_json jsonb;
  v_accepted_json jsonb;
  v_missing_json jsonb;
begin
  if v_uid is null then raise exception 'authenticated JWT subject required' using errcode = '28000'; end if;
  select role into v_role from public.profiles where id = v_uid;
  if v_role is null then raise exception 'profile role unavailable' using errcode = '42501'; end if;
  if v_role in ('admin','moderator') then v_required := array[]::text[];
  elsif v_role = 'client' then v_required := array['terms','privacy','returns','aup','complaints'];
  elsif v_role = 'merchant' then v_required := array['terms','privacy','returns','aup','complaints','merchant'];
  elsif v_role = 'provider' then v_required := array['terms','privacy','returns','aup','complaints','provider'];
  else raise exception 'unsupported profile role' using errcode = '42501'; end if;

  -- Return every required document, including draft/missing versions, so the UI
  -- cannot treat an absent approved pointer as an empty consent requirement.
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', req.document_type,
    'version', doc.document_version,
    'title', doc.document_title,
    'status', coalesce(doc.document_status, 'missing'),
    'document_hash', doc.content_hash,
    'content', doc.canonical_content
  ) order by array_position(v_required, req.document_type)), '[]'::jsonb)
  into v_required_json
  from unnest(v_required) as req(document_type)
  left join lateral (
    select c.document_version, c.document_title, c.document_status, c.content_hash, c.canonical_content
    from public.legal_document_catalog c
    left join public.legal_document_current cur
      on cur.document_type = c.document_type and cur.document_version = c.document_version
    where c.document_type = req.document_type
    order by (cur.document_version is not null) desc, c.created_at desc
    limit 1
  ) doc on true;

  select coalesce(jsonb_agg(jsonb_build_object(
    'doc_type', a.doc_type, 'version', a.version, 'document_title', a.document_title,
    'document_hash', a.document_hash, 'accepted_at', a.accepted_at
  ) order by a.doc_type), '[]'::jsonb)
  into v_accepted_json
  from public.terms_acceptances a
  where a.user_id = v_uid and (a.doc_type = any(v_required) or (v_role = 'merchant' and a.doc_type = 'merchant_terms'));

  select coalesce(jsonb_agg(jsonb_build_object(
    'key', req.key, 'version', req.version, 'title', req.title,
    'status', req.status, 'document_hash', req.document_hash, 'content', req.content
  ) order by array_position(v_required, req.key)), '[]'::jsonb)
  into v_missing_json
  from jsonb_to_recordset(v_required_json)
    as req(key text, version text, title text, status text, document_hash text, content text)
  where not exists (
    select 1 from public.terms_acceptances a
    where a.user_id = v_uid
      and (a.doc_type = req.key or (req.key = 'merchant' and a.doc_type = 'merchant_terms'))
      and a.version = req.version and a.document_hash = req.document_hash
  );

  return jsonb_build_object('role', v_role, 'required', v_required_json,
    'accepted', v_accepted_json, 'missing', v_missing_json,
    'consent_gate_exempt', cardinality(v_required) = 0);
end;
$status$;
revoke all on function legal_consent_writer.get_legal_consent_status() from public, anon, authenticated, service_role;
grant execute on function legal_consent_writer.get_legal_consent_status() to authenticated;
reset role;

create or replace function public.get_legal_consent_status()
returns jsonb
language sql
security invoker
set search_path = ''
as $status_rpc$
  select legal_consent_writer.get_legal_consent_status();
$status_rpc$;
-- Ownership transfer is performed together below after all function definitions.
revoke all on function public.get_legal_consent_status() from public, anon, service_role;
grant execute on function public.get_legal_consent_status() to authenticated;


-- Assert the three implementation routines were created as their restricted
-- owners, then revoke only the SET memberships added by this migration.
do $legal_owner_assertions$
declare
  v_executor name := current_user;
  v_role name;
begin
  if (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where (n.nspname,p.proname) in (
        ('legal_document_approver','approve_legal_document'),
        ('legal_consent_writer','record_legal_acceptances'),
        ('legal_consent_writer','get_legal_consent_status')
      )
      and p.prosecdef
      and p.proconfig @> array['search_path=""']::text[]
      and pg_get_userbyid(p.proowner)=n.nspname) <> 3 then
    raise exception 'restricted SECURITY DEFINER ownership or search_path assertion failed'
      using errcode='42501';
  end if;
  if has_schema_privilege('legal_consent_writer','public','CREATE')
     or has_schema_privilege('legal_consent_writer','private','CREATE')
     or has_schema_privilege('legal_document_approver','public','CREATE')
     or has_schema_privilege('legal_document_approver','private','CREATE') then
    raise exception 'legal roles unexpectedly have CREATE on a shared schema'
      using errcode='42501';
  end if;
  if exists (
    select 1 from pg_auth_members m
    join pg_roles target on target.oid=m.roleid
    join pg_roles member on member.oid=m.member
    where target.rolname in ('legal_document_approver','legal_consent_writer')
      and member.rolname in ('anon','authenticated','service_role')
  ) then
    raise exception 'an API role is a member of a restricted legal role'
      using errcode='42501';
  end if;
  foreach v_role in array array['legal_consent_writer'::name, 'legal_document_approver'::name]
  loop
    if current_setting('legal_consent.added_' || v_role::text, true) = 'true' then
      execute format('revoke %I from %I', v_role, v_executor);
      if pg_catalog.pg_has_role(v_executor, v_role, 'SET') then
        raise exception 'temporary SET ROLE membership remains for executor % and role %',
          v_executor, v_role using errcode='42501';
      end if;
    end if;
  end loop;
  raise notice 'Restricted functions created as their dedicated owners; temporary SET memberships revoked; no CREATE grants issued.';
end
$legal_owner_assertions$;



-- Rebind the invoker-only public RPCs after the implementation routines have
-- moved from the bootstrap schema into their dedicated role-owned schemas.
create or replace function public.record_legal_acceptances(
  p_document_types text[],
  p_source text default 'login_gate'
)
returns integer
language sql
security invoker
set search_path = ''
as $rpc_final$
  select legal_consent_writer.record_legal_acceptances(p_document_types, p_source);
$rpc_final$;

create or replace function public.get_legal_consent_status()
returns jsonb
language sql
security invoker
set search_path = ''
as $status_rpc_final$
  select legal_consent_writer.get_legal_consent_status();
$status_rpc_final$;

-- No auth schema/function grant is issued to either internal role. In particular,
-- auth.uid() retains the platform's existing PUBLIC ACL; the writer has no auth
-- schema USAGE and therefore cannot resolve or invoke it.

comment on table public.legal_document_catalog is
  'Immutable approved versions; canonical_content is byte-exact UTF-8 JSON text from assets/js/legal-documents.js.';
comment on table public.legal_document_current is
  'One explicit current approved version per document type.';



-- A saved acceptance is a historical assertion and must never be rewritten to
-- make it appear that the user accepted a different document version. Account
-- erasure remains able to cascade-delete rows when the schema requires it.
create or replace function private.guard_legal_acceptance_immutability()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'saved legal acceptances cannot be updated' using errcode = '55000';
end;
$$;
revoke all on function private.guard_legal_acceptance_immutability() from public, anon, authenticated, service_role;
drop trigger if exists legal_acceptances_immutable on public.terms_acceptances;
create trigger legal_acceptances_immutable
before update on public.terms_acceptances
for each row execute function private.guard_legal_acceptance_immutability();
commit;
