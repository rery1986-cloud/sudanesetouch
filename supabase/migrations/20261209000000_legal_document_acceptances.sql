begin;

-- Preserve all existing acceptance rows and their original document identifiers.
alter table public.terms_acceptances
  drop constraint if exists terms_acceptances_doc_type_check;

alter table public.terms_acceptances
  add constraint terms_acceptances_doc_type_check
  check (doc_type = any (array[
    'terms'::text,
    'privacy'::text,
    'returns'::text,
    'aup'::text,
    'complaints'::text,
    'merchant'::text,
    'provider'::text,
    'merchant_terms'::text
  ]));

alter table public.terms_acceptances
  add column if not exists document_title text,
  add column if not exists document_hash text;

alter table public.terms_acceptances
  add constraint terms_acceptances_document_hash_check
  check (document_hash is null or document_hash ~ '^[0-9a-f]{64}$');

comment on column public.terms_acceptances.document_title is
  'Human-readable title of the exact legal document accepted by the user.';
comment on column public.terms_acceptances.document_hash is
  'SHA-256 fingerprint of the rendered legal document at the time of acceptance.';

commit;
