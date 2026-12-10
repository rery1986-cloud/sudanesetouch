-- Separate account access from consent to approved legal versions.
-- Draft/missing catalogue entries are never login-gate requirements.
-- Existing acceptance rows are read only and are never backfilled or rewritten.
begin;

set local role legal_consent_writer;
create or replace function legal_consent_writer.record_legal_acceptances(
  p_document_types text[],
  p_source text default 'login_gate'
)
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
  v_role_required text[];
  v_outstanding text[];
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
    raise exception 'staff roles do not use the ordinary consent gate' using errcode = '42501';
  elsif v_role = 'client' then
    v_role_required := array['terms','privacy','returns','aup','complaints'];
  elsif v_role = 'merchant' then
    v_role_required := array['terms','privacy','returns','aup','complaints','merchant'];
  elsif v_role = 'provider' then
    v_role_required := array['terms','privacy','returns','aup','complaints','provider'];
  else
    raise exception 'unsupported profile role' using errcode = '42501';
  end if;

  -- Only current, approved versions without an exact prior acceptance are outstanding.
  -- Legacy rows lacking a matching version/hash remain historical evidence only.
  select coalesce(array_agg(req.document_type order by array_position(v_role_required, req.document_type)), array[]::text[])
    into v_outstanding
    from unnest(v_role_required) as req(document_type)
    join public.legal_document_current cur on cur.document_type = req.document_type
    join public.legal_document_catalog c
      on c.document_type = cur.document_type
     and c.document_version = cur.document_version
     and c.document_status = 'approved'
    where not exists (
      select 1 from public.terms_acceptances a
       where a.user_id = v_uid
         and (a.doc_type = req.document_type
              or (req.document_type = 'merchant' and a.doc_type = 'merchant_terms'))
         and a.version = c.document_version
         and a.document_hash = c.content_hash
    );

  if cardinality(v_outstanding) = 0 then
    raise exception 'no approved legal documents are awaiting consent' using errcode = '55000';
  end if;
  if p_document_types is null
     or cardinality(p_document_types) <> cardinality(v_outstanding)
     or cardinality(array(select distinct unnest(p_document_types))) <> cardinality(p_document_types)
     or not (p_document_types @> v_outstanding and v_outstanding @> p_document_types) then
    raise exception 'document selection must match all outstanding approved documents' using errcode = '22023';
  end if;

  foreach v_key in array v_outstanding loop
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
reset role;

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
  v_role_required text[];
  v_required_json jsonb;
  v_accepted_json jsonb;
  v_missing_json jsonb;
begin
  if v_uid is null then
    raise exception 'authenticated JWT subject required' using errcode = '28000';
  end if;
  select role into v_role from public.profiles where id = v_uid;
  if v_role is null then
    raise exception 'profile role unavailable' using errcode = '42501';
  end if;

  if v_role in ('admin','moderator') then
    v_role_required := array[]::text[];
  elsif v_role = 'client' then
    v_role_required := array['terms','privacy','returns','aup','complaints'];
  elsif v_role = 'merchant' then
    v_role_required := array['terms','privacy','returns','aup','complaints','merchant'];
  elsif v_role = 'provider' then
    v_role_required := array['terms','privacy','returns','aup','complaints','provider'];
  else
    raise exception 'unsupported profile role' using errcode = '42501';
  end if;

  -- The status endpoint reports only current approved versions. A draft or absent
  -- document is not presented to the user and cannot block account access.
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', c.document_type,
    'version', c.document_version,
    'title', c.document_title,
    'status', c.document_status,
    'document_hash', c.content_hash,
    'content', c.canonical_content
  ) order by array_position(v_role_required, c.document_type)), '[]'::jsonb)
    into v_required_json
    from unnest(v_role_required) as req(document_type)
    join public.legal_document_current cur on cur.document_type = req.document_type
    join public.legal_document_catalog c
      on c.document_type = cur.document_type
     and c.document_version = cur.document_version
     and c.document_status = 'approved';

  select coalesce(jsonb_agg(jsonb_build_object(
    'doc_type', a.doc_type, 'version', a.version, 'document_title', a.document_title,
    'document_hash', a.document_hash, 'accepted_at', a.accepted_at
  ) order by a.doc_type), '[]'::jsonb)
    into v_accepted_json
    from public.terms_acceptances a
   where a.user_id = v_uid
     and (a.doc_type = any(v_role_required)
          or (v_role = 'merchant' and a.doc_type = 'merchant_terms'));

  select coalesce(jsonb_agg(jsonb_build_object(
    'key', req.key, 'version', req.version, 'title', req.title,
    'status', req.status, 'document_hash', req.document_hash, 'content', req.content
  ) order by array_position(v_role_required, req.key)), '[]'::jsonb)
    into v_missing_json
    from jsonb_to_recordset(v_required_json)
      as req(key text, version text, title text, status text, document_hash text, content text)
   where not exists (
      select 1 from public.terms_acceptances a
       where a.user_id = v_uid
         and (a.doc_type = req.key or (req.key = 'merchant' and a.doc_type = 'merchant_terms'))
         and a.version = req.version
         and a.document_hash = req.document_hash
   );

  return jsonb_build_object(
    'role', v_role,
    'required', v_required_json,
    'accepted', v_accepted_json,
    'missing', v_missing_json,
    'consent_gate_exempt', cardinality(v_role_required) = 0
  );
end;
$status$;
reset role;

-- Preserve the existing invoker wrappers and their grants; rebind their bodies
-- to the replacement restricted-owner implementations.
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

create or replace function public.get_legal_consent_status()
returns jsonb
language sql
security invoker
set search_path = ''
as $status_rpc$
  select legal_consent_writer.get_legal_consent_status();
$status_rpc$;

commit;
