begin;

-- Legacy acceptances have document_hash IS NULL. Preserve those rows exactly,
-- while allowing a new hash-backed acceptance for the same user/type/version.
-- The previous table-level unique constraint covered both classes and would
-- otherwise block a fresh, verifiable acceptance when a legacy row exists.
do $$
declare
  v_constraint name;
begin
  for v_constraint in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.terms_acceptances'::regclass
       and c.contype = 'u'
       and (
         select array_agg(a.attname order by k.ordinality)
           from unnest(c.conkey) with ordinality as k(attnum, ordinality)
           join pg_attribute a
             on a.attrelid = c.conrelid
            and a.attnum = k.attnum
       ) = array['user_id'::name, 'doc_type'::name, 'version'::name]
  loop
    execute format(
      'alter table public.terms_acceptances drop constraint %I',
      v_constraint
    );
  end loop;
end
$$;

-- At most one historical hashless row and one hash-backed row for each
-- user/document/version. No historical row is updated or deleted.
create unique index if not exists terms_acceptances_legacy_unique
  on public.terms_acceptances (user_id, doc_type, version)
  where document_hash is null;

create unique index if not exists terms_acceptances_verified_unique
  on public.terms_acceptances (user_id, doc_type, version)
  where document_hash is not null;

comment on index public.terms_acceptances_legacy_unique is
  'Preserves uniqueness of existing historical acceptances without a document hash.';
comment on index public.terms_acceptances_verified_unique is
  'Prevents duplicate verified acceptances for the same user, document type and version.';

commit;
