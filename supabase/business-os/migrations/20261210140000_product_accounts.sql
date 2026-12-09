-- Registered accounts of each product, pulled by the providers tick
-- (service_role) from the product's own internal endpoint. One summary row per
-- project, overwritten on each pull, and one row per account. Members read
-- through RLS.

create table business_os.account_sources (
  project_id uuid primary key references business_os.projects (id),
  organization_id uuid not null references business_os.organizations (id),
  -- counts, splits and sign-ups per day, as the product reported them
  summary jsonb check (summary is null or jsonb_typeof(summary) = 'object'),
  -- {open, methods}: whether new accounts can be created and how
  registration jsonb check (registration is null or jsonb_typeof(registration) = 'object'),
  last_run_at timestamptz,
  last_ok_at timestamptz,
  last_error text check (char_length(last_error) <= 300)
);

create table business_os.product_accounts (
  project_id uuid not null references business_os.account_sources (project_id) on delete cascade,
  organization_id uuid not null references business_os.organizations (id),
  external_id text not null check (char_length(external_id) between 1 and 80),
  email text check (char_length(email) <= 320),
  provider text check (char_length(provider) <= 40),
  plan text check (char_length(plan) <= 40),
  status text check (char_length(status) <= 40),
  billing_provider text check (char_length(billing_provider) <= 40),
  created_at timestamptz,
  last_sign_in_at timestamptz,
  primary key (project_id, external_id)
);

create index product_accounts_created_idx on business_os.product_accounts (project_id, created_at desc);

alter table business_os.account_sources enable row level security;
alter table business_os.account_sources force row level security;
alter table business_os.product_accounts enable row level security;
alter table business_os.product_accounts force row level security;

create policy account_sources_select on business_os.account_sources
for select to authenticated using (business_os.is_active_member(organization_id));
create policy product_accounts_select on business_os.product_accounts
for select to authenticated using (business_os.is_active_member(organization_id));

revoke all on business_os.account_sources, business_os.product_accounts from public, anon, authenticated;
grant select on business_os.account_sources, business_os.product_accounts to authenticated, service_role;

-- Stores one project's pull. payload:
--   project       project slug
--   ok            true when the pull succeeded
--   error         short reason when it failed; stored figures and rows are kept
--   summary       counts object
--   registration  {open, methods}
--   rows          every account: {id, email, provider, plan, status,
--                 billing_provider, created_at, last_sign_in_at}. Accounts
--                 missing from rows are removed (they were deleted in the product).
create function business_os.accounts_commit(payload jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.servers_org();
  v_project uuid;
  written integer := 0;
begin
  select p.id into v_project
  from business_os.projects p
  where p.organization_id = org_id and p.slug = payload->>'project';
  if v_project is null then
    raise exception 'project_missing' using errcode = '22023';
  end if;

  insert into business_os.account_sources (project_id, organization_id, last_run_at)
  values (v_project, org_id, now())
  on conflict (project_id) do update set last_run_at = now();

  if not coalesce((payload->>'ok')::boolean, false) then
    update business_os.account_sources
    set last_error = left(coalesce(nullif(payload->>'error', ''), 'source_unavailable'), 300)
    where project_id = v_project;
    return 0;
  end if;
  if jsonb_typeof(payload->'summary') is distinct from 'object' or jsonb_typeof(payload->'rows') is distinct from 'array' then
    raise exception 'payload_invalid' using errcode = '22023';
  end if;

  update business_os.account_sources
  set summary = payload->'summary',
      registration = case when jsonb_typeof(payload->'registration') = 'object' then payload->'registration' end,
      last_ok_at = now(),
      last_error = null
  where project_id = v_project;

  delete from business_os.product_accounts a
  where a.project_id = v_project
    and a.external_id <> all (array(select r->>'id' from jsonb_array_elements(payload->'rows') r where r->>'id' is not null));

  insert into business_os.product_accounts
    (project_id, organization_id, external_id, email, provider, plan, status, billing_provider, created_at, last_sign_in_at)
  select v_project, org_id, r->>'id',
         left(nullif(r->>'email', ''), 320),
         left(nullif(r->>'provider', ''), 40),
         left(nullif(r->>'plan', ''), 40),
         left(nullif(r->>'status', ''), 40),
         left(nullif(r->>'billing_provider', ''), 40),
         nullif(r->>'created_at', '')::timestamptz,
         nullif(r->>'last_sign_in_at', '')::timestamptz
  from jsonb_array_elements(payload->'rows') r
  where char_length(coalesce(r->>'id', '')) between 1 and 80
  on conflict (project_id, external_id) do update
    set email = excluded.email, provider = excluded.provider, plan = excluded.plan, status = excluded.status,
        billing_provider = excluded.billing_provider, created_at = excluded.created_at, last_sign_in_at = excluded.last_sign_in_at;
  get diagnostics written = row_count;
  return written;
end;
$fn$;

revoke all on function business_os.accounts_commit(jsonb) from public, anon, authenticated;
grant execute on function business_os.accounts_commit(jsonb) to service_role;

-- Ask can read account figures too.
alter table business_os.ask_messages drop constraint ask_messages_scopes_check;
alter table business_os.ask_messages add constraint ask_messages_scopes_check
  check (scopes <@ array['notes', 'files', 'money', 'servers', 'traffic', 'accounts']);

create or replace function business_os.ask_add_message(actor_id uuid, payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid;
  v_thread_id uuid := nullif(payload ->> 'thread_id', '')::uuid;
  v_role text := payload ->> 'role';
  v_body text := coalesce(payload ->> 'body', '');
  v_scopes text[] := coalesce((select array_agg(value) from jsonb_array_elements_text(coalesce(payload -> 'scopes', '[]'::jsonb)) as value), '{}');
  message_id uuid;
begin
  org_id := business_os.assert_operations_reader(actor_id);
  if v_role not in ('user', 'assistant') then
    raise exception 'role_invalid' using errcode = '22023';
  end if;
  if v_role = 'user' and char_length(btrim(v_body)) not between 1 and 8000 then
    raise exception 'question_invalid' using errcode = '22023';
  end if;
  if not v_scopes <@ array['notes', 'files', 'money', 'servers', 'traffic', 'accounts'] then
    raise exception 'scope_invalid' using errcode = '22023';
  end if;

  if v_thread_id is null then
    if v_role <> 'user' then
      raise exception 'thread_missing' using errcode = '42501';
    end if;
    insert into business_os.ask_threads (organization_id, created_by, title)
    values (org_id, actor_id, left(regexp_replace(btrim(v_body), '\s+', ' ', 'g'), 120))
    returning id into v_thread_id;
  else
    update business_os.ask_threads t set updated_at = now()
    where t.id = v_thread_id and t.organization_id = org_id and t.created_by = actor_id;
    if not found then
      raise exception 'thread_missing' using errcode = '42501';
    end if;
  end if;

  insert into business_os.ask_messages (organization_id, thread_id, role, body, status, scopes, sources, usage, model)
  values (
    org_id,
    v_thread_id,
    v_role,
    v_body,
    coalesce(payload ->> 'status', 'ok'),
    v_scopes,
    coalesce(payload -> 'sources', '[]'::jsonb),
    payload -> 'usage',
    payload ->> 'model'
  )
  returning id into message_id;

  return jsonb_build_object('threadId', v_thread_id, 'messageId', message_id);
end;
$fn$;
