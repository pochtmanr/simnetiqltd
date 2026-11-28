-- Google Drive connector for Files: browse the owner's Drive and import chosen files.
--
-- The refresh token is sealed by the server and kept in provider_tokens, as the
-- bank's is. An imported file is a normal central document; import_source and
-- import_ref remember where it came from (source_provenance is reserved for
-- project documents), so the same Drive file is not stored twice.
-- Recovery: drop the three functions, the two indexes and the two columns below,
-- then restore the provider check to ('revolut') once no google_drive token is left.

alter table business_os.provider_tokens drop constraint provider_tokens_provider_check;
alter table business_os.provider_tokens
  add constraint provider_tokens_provider_check check (provider in ('revolut', 'google_drive'));

alter table business_os.documents
  add column import_source text check (import_source is null or import_source in ('google_drive')),
  add column import_ref text check (import_ref is null or import_ref ~ '^[A-Za-z0-9_-]{1,200}$'),
  add constraint documents_import_pair_check check ((import_source is null) = (import_ref is null));

create index documents_org_checksum_idx on business_os.documents (organization_id, checksum_sha256);
create index documents_org_import_idx on business_os.documents (organization_id, import_source, import_ref);

-- The sealed token of the actor's organisation, or null when the provider is not connected.
create function business_os.provider_token_for(actor_id uuid, target_provider text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  org_id uuid;
begin
  org_id := business_os.assert_operations_writer(actor_id);
  return (
    select t.sealed
    from business_os.provider_tokens t
    where t.organization_id = org_id and t.provider = target_provider
  );
end;
$fn$;

-- A stored document that came from the same place, or has the same bytes. Either test may be left null.
create function business_os.find_document_duplicate(actor_id uuid, checksum text, import_source text, import_ref text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $fn$
#variable_conflict use_variable
declare
  org_id uuid;
begin
  org_id := business_os.assert_operations_writer(actor_id);
  return (
    select d.id
    from business_os.documents d
    where d.organization_id = org_id
      and d.origin = 'central'
      and d.upload_status = 'stored'
      and (
        (import_ref is not null and d.import_source = import_source and d.import_ref = import_ref)
        or (checksum is not null and d.checksum_sha256 = checksum)
      )
    order by d.created_at
    limit 1
  );
end;
$fn$;

create function business_os.mark_document_import(actor_id uuid, document_id uuid, import_source text, import_ref text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_variable
declare
  org_id uuid;
begin
  org_id := business_os.assert_operations_writer(actor_id);
  update business_os.documents d
  set import_source = mark_document_import.import_source,
      import_ref = mark_document_import.import_ref,
      updated_at = now()
  where d.id = document_id
    and d.organization_id = org_id
    and d.origin = 'central';
  if not found then
    raise exception 'document_missing' using errcode = '42501';
  end if;
  return document_id;
end;
$fn$;

revoke all on function business_os.provider_token_for(uuid, text) from public, anon, authenticated;
revoke all on function business_os.find_document_duplicate(uuid, text, text, text) from public, anon, authenticated;
revoke all on function business_os.mark_document_import(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function business_os.provider_token_for(uuid, text) to service_role;
grant execute on function business_os.find_document_duplicate(uuid, text, text, text) to service_role;
grant execute on function business_os.mark_document_import(uuid, uuid, text, text) to service_role;
