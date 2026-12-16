-- How each product is used, pulled by the providers tick (service_role) from
-- the product's own internal usage endpoint: one row of figures per UTC day
-- (Ask messages and AI cost, practice attempts, saves, ...) and, per product,
-- the latest top lists (most practised topics, most saved items). Counts only,
-- no people. Members read through RLS.

create table business_os.usage_sources (
  project_id uuid primary key references business_os.projects (id),
  organization_id uuid not null references business_os.organizations (id),
  -- {topics_by_attempts, problems_by_attempts, saved}, as the product reported them
  top jsonb check (top is null or jsonb_typeof(top) = 'object'),
  range_from date,
  range_to date,
  last_run_at timestamptz,
  last_ok_at timestamptz,
  last_error text check (char_length(last_error) <= 300)
);

create table business_os.product_usage_daily (
  project_id uuid not null references business_os.usage_sources (project_id) on delete cascade,
  organization_id uuid not null references business_os.organizations (id),
  day date not null,
  -- figure name → number (or null where the day has no base, such as a rate with no attempts)
  metrics jsonb not null check (jsonb_typeof(metrics) = 'object'),
  primary key (project_id, day)
);

alter table business_os.usage_sources enable row level security;
alter table business_os.usage_sources force row level security;
alter table business_os.product_usage_daily enable row level security;
alter table business_os.product_usage_daily force row level security;

create policy usage_sources_select on business_os.usage_sources
for select to authenticated using (business_os.is_active_member(organization_id));
create policy product_usage_daily_select on business_os.product_usage_daily
for select to authenticated using (business_os.is_active_member(organization_id));

revoke all on business_os.usage_sources, business_os.product_usage_daily from public, anon, authenticated;
grant select on business_os.usage_sources, business_os.product_usage_daily to authenticated, service_role;

-- Stores one project's pull. payload:
--   project  project slug
--   ok       true when the pull succeeded
--   error    short reason when it failed; stored figures are kept
--   from,to  the days the pull covers (YYYY-MM-DD, inclusive)
--   daily    [{date, ...figures}]; days in from..to are replaced, older days kept
--   top      top lists object
-- Returns the number of days written.
create function business_os.usage_commit(payload jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.servers_org();
  v_project uuid;
  v_from date;
  v_to date;
  written integer := 0;
begin
  select p.id into v_project
  from business_os.projects p
  where p.organization_id = org_id and p.slug = payload->>'project';
  if v_project is null then
    raise exception 'project_missing' using errcode = '22023';
  end if;

  insert into business_os.usage_sources (project_id, organization_id, last_run_at)
  values (v_project, org_id, now())
  on conflict (project_id) do update set last_run_at = now();

  if not coalesce((payload->>'ok')::boolean, false) then
    update business_os.usage_sources
    set last_error = left(coalesce(nullif(payload->>'error', ''), 'source_unavailable'), 300)
    where project_id = v_project;
    return 0;
  end if;
  if jsonb_typeof(payload->'daily') is distinct from 'array'
     or jsonb_typeof(payload->'top') is distinct from 'object'
     or coalesce(payload->>'from', '') !~ '^\d{4}-\d{2}-\d{2}$'
     or coalesce(payload->>'to', '') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'payload_invalid' using errcode = '22023';
  end if;
  v_from := (payload->>'from')::date;
  v_to := (payload->>'to')::date;
  if v_to < v_from or v_to - v_from > 365 then
    raise exception 'payload_invalid' using errcode = '22023';
  end if;

  update business_os.usage_sources
  set top = payload->'top',
      range_from = v_from,
      range_to = v_to,
      last_ok_at = now(),
      last_error = null
  where project_id = v_project;

  delete from business_os.product_usage_daily d
  where d.project_id = v_project and d.day between v_from and v_to;

  insert into business_os.product_usage_daily (project_id, organization_id, day, metrics)
  select v_project, org_id, (r->>'date')::date, r - 'date'
  from jsonb_array_elements(payload->'daily') r
  where jsonb_typeof(r) = 'object'
    and coalesce(r->>'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
    and (r->>'date')::date between v_from and v_to
  on conflict (project_id, day) do update set metrics = excluded.metrics;
  get diagnostics written = row_count;
  return written;
end;
$fn$;

revoke all on function business_os.usage_commit(jsonb) from public, anon, authenticated;
grant execute on function business_os.usage_commit(jsonb) to service_role;
