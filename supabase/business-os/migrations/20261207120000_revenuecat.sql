-- RevenueCat: daily chart points and the latest overview for each RevenueCat
-- project (one per app: doppler, smscode). Pulled read-only from the RevenueCat
-- API v2 by the providers tick (service_role); read by members through RLS.
-- These are RevenueCat's store estimates. They are shown beside the books and
-- never posted to the ledger.

create table business_os.rc_daily (
  organization_id uuid not null references business_os.organizations (id),
  project_slug text not null check (project_slug ~ '^[a-z0-9-]{1,40}$'),
  -- revenue, transactions, mrr, actives, trials, customers_new, churn_rate
  chart text not null check (chart ~ '^[a-z_]{1,40}$'),
  -- 'total', or a store id such as app_store / play_store
  segment text not null default 'total' check (segment ~ '^[a-z_]{1,40}$'),
  day date not null,
  value numeric not null,
  primary key (organization_id, project_slug, chart, segment, day)
);

create index rc_daily_day_idx on business_os.rc_daily (organization_id, day);

create table business_os.rc_status (
  organization_id uuid not null references business_os.organizations (id),
  project_slug text not null check (project_slug ~ '^[a-z0-9-]{1,40}$'),
  currency text check (currency ~ '^[A-Z]{3}$'),
  -- {active_trials, active_subscriptions, mrr, revenue, new_customers, active_users}: numbers as RevenueCat reports them
  overview jsonb not null default '{}',
  fetched_at timestamptz,
  last_run_at timestamptz,
  last_ok_at timestamptz,
  last_error text check (char_length(last_error) <= 300),
  primary key (organization_id, project_slug)
);

alter table business_os.rc_daily enable row level security;
alter table business_os.rc_daily force row level security;
alter table business_os.rc_status enable row level security;
alter table business_os.rc_status force row level security;

create policy rc_daily_select on business_os.rc_daily
for select to authenticated using (business_os.is_active_member(organization_id));
create policy rc_status_select on business_os.rc_status
for select to authenticated using (business_os.is_active_member(organization_id));

revoke all on business_os.rc_daily, business_os.rc_status from public, anon, authenticated;
grant select on business_os.rc_daily, business_os.rc_status to authenticated;

-- When each project last synced cleanly, so the tick knows whether to backfill.
create function business_os.rc_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  return coalesce((
    select jsonb_object_agg(s.project_slug, s.last_ok_at)
    from business_os.rc_status s
    where s.organization_id = business_os.servers_org()
  ), '{}'::jsonb);
end;
$fn$;

-- Stores one project's pull. payload:
--   project  slug
--   ok       true when the pull succeeded; then overview, currency and days are stored
--   error    short reason when it failed
--   overview {metric id: number}
--   currency ISO code
--   days     [{chart, segment, day, value}]
create function business_os.rc_commit(payload jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.servers_org();
  slug text := payload->>'project';
  written integer := 0;
begin
  if slug is null or slug !~ '^[a-z0-9-]{1,40}$' then
    raise exception 'invalid_project' using errcode = 'P0001';
  end if;

  if coalesce((payload->>'ok')::boolean, false) then
    insert into business_os.rc_daily (organization_id, project_slug, chart, segment, day, value)
    select org_id, slug, d->>'chart', coalesce(d->>'segment', 'total'), (d->>'day')::date, (d->>'value')::numeric
    from jsonb_array_elements(coalesce(payload->'days', '[]'::jsonb)) d
    on conflict (organization_id, project_slug, chart, segment, day) do update set value = excluded.value;
    get diagnostics written = row_count;

    insert into business_os.rc_status (organization_id, project_slug, currency, overview, fetched_at, last_run_at, last_ok_at, last_error)
    values (org_id, slug, payload->>'currency', coalesce(payload->'overview', '{}'::jsonb), now(), now(), now(), null)
    on conflict (organization_id, project_slug) do update
      set currency = excluded.currency, overview = excluded.overview, fetched_at = now(), last_run_at = now(), last_ok_at = now(), last_error = null;
  else
    insert into business_os.rc_status (organization_id, project_slug, last_run_at, last_error)
    values (org_id, slug, now(), left(coalesce(payload->>'error', 'unavailable'), 300))
    on conflict (organization_id, project_slug) do update
      set last_run_at = now(), last_error = excluded.last_error;
  end if;

  return written;
end;
$fn$;

revoke all on function business_os.rc_state() from public, anon, authenticated;
revoke all on function business_os.rc_commit(jsonb) from public, anon, authenticated;
grant execute on function business_os.rc_state() to service_role;
grant execute on function business_os.rc_commit(jsonb) to service_role;
