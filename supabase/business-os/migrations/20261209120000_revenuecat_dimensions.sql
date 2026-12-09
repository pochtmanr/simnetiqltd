-- RevenueCat, more of it: points are split by a dimension (store, product,
-- country) as well as a segment, product names are kept, and each project
-- remembers its first day with revenue so the whole history is read once.
-- Two read functions sum the points server-side for the RevenueCat tab, the
-- valuation export, the MCP tools and Ask.

alter table business_os.rc_daily drop constraint rc_daily_pkey;
alter table business_os.rc_daily drop constraint rc_daily_segment_check;
-- Measure keys such as paying_customers_7d and ltv_30d carry digits.
alter table business_os.rc_daily drop constraint rc_daily_chart_check;
alter table business_os.rc_daily add constraint rc_daily_chart_check check (chart ~ '^[a-z0-9_]{1,40}$');
alter table business_os.rc_daily add column dim text not null default 'total' check (dim in ('total', 'store', 'product', 'country'));
-- Until now the only split was by store.
update business_os.rc_daily set dim = 'store' where segment <> 'total';
-- Country names and product ids carry capitals, dots and spaces.
alter table business_os.rc_daily add constraint rc_daily_segment_check check (char_length(segment) between 1 and 120);
alter table business_os.rc_daily add primary key (organization_id, project_slug, chart, dim, segment, day);

-- {product id: display name}, e.g. {"com.simnetiq.smscode.coins20": "20 Coins"}
alter table business_os.rc_status add column labels jsonb not null default '{}';
-- The first day with revenue. Null until the full history has been read.
alter table business_os.rc_status add column first_day date;

-- Per project: when it last synced cleanly and the first day with revenue.
create or replace function business_os.rc_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  return coalesce((
    select jsonb_object_agg(s.project_slug, jsonb_build_object('last_ok_at', s.last_ok_at, 'first_day', s.first_day))
    from business_os.rc_status s
    where s.organization_id = business_os.servers_org()
  ), '{}'::jsonb);
end;
$fn$;

-- Stores one project's pull. payload:
--   project   slug
--   ok        true when the pull succeeded; then overview, currency and days are stored
--   error     short reason when it failed
--   overview  {metric id: number}
--   currency  ISO code
--   labels    {product id: display name}, merged into what is kept
--   first_day the first day with revenue, when this pull read the whole history
--   days      [{chart, dim, segment, day, value}]
create or replace function business_os.rc_commit(payload jsonb)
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
    insert into business_os.rc_daily (organization_id, project_slug, chart, dim, segment, day, value)
    select org_id, slug, d->>'chart', coalesce(d->>'dim', 'total'), coalesce(d->>'segment', 'total'), (d->>'day')::date, (d->>'value')::numeric
    from jsonb_array_elements(coalesce(payload->'days', '[]'::jsonb)) d
    on conflict (organization_id, project_slug, chart, dim, segment, day) do update set value = excluded.value;
    get diagnostics written = row_count;

    insert into business_os.rc_status (organization_id, project_slug, currency, overview, labels, first_day, fetched_at, last_run_at, last_ok_at, last_error)
    values (
      org_id, slug, payload->>'currency', coalesce(payload->'overview', '{}'::jsonb), coalesce(payload->'labels', '{}'::jsonb),
      (payload->>'first_day')::date, now(), now(), now(), null
    )
    on conflict (organization_id, project_slug) do update
      set currency = coalesce(excluded.currency, business_os.rc_status.currency),
          overview = case when excluded.overview = '{}'::jsonb then business_os.rc_status.overview else excluded.overview end,
          labels = business_os.rc_status.labels || excluded.labels,
          first_day = coalesce(excluded.first_day, business_os.rc_status.first_day),
          fetched_at = now(), last_run_at = now(), last_ok_at = now(), last_error = null;
  else
    insert into business_os.rc_status (organization_id, project_slug, last_run_at, last_error)
    values (org_id, slug, now(), left(coalesce(payload->>'error', 'unavailable'), 300))
    on conflict (organization_id, project_slug) do update
      set last_run_at = now(), last_error = excluded.last_error;
  end if;

  return written;
end;
$fn$;

-- Every figure for [p_from, p_to], totals and splits (store, product, country).
-- Flows are summed. Stocks (mrr, actives, trials) take the last day the
-- project's total has in the window: split rows of zero are not stored, so a
-- segment missing that day is 0.
create function business_os.rc_period(p_from date, p_to date)
returns table (project_slug text, chart text, dim text, segment text, value numeric)
language sql
stable
security invoker
set search_path = ''
as $fn$
  select d.project_slug, d.chart, d.dim, d.segment, sum(d.value)
  from business_os.rc_daily d
  where d.day between p_from and p_to and d.chart not in ('mrr', 'actives', 'trials')
  group by d.project_slug, d.chart, d.dim, d.segment
  union all
  select d.project_slug, d.chart, d.dim, d.segment, d.value
  from business_os.rc_daily d
  join (
    select t.organization_id, t.project_slug, t.chart, max(t.day) as day
    from business_os.rc_daily t
    where t.dim = 'total' and t.day between p_from and p_to and t.chart in ('mrr', 'actives', 'trials')
    group by t.organization_id, t.project_slug, t.chart
  ) last using (organization_id, project_slug, chart, day);
$fn$;

-- Monthly totals for [p_from, p_to]: flows summed, stocks as of the month's last day.
create function business_os.rc_monthly(p_from date, p_to date)
returns table (project_slug text, chart text, month date, value numeric)
language sql
stable
security invoker
set search_path = ''
as $fn$
  select d.project_slug, d.chart, date_trunc('month', d.day)::date,
    case when d.chart in ('mrr', 'actives', 'trials') then (array_agg(d.value order by d.day desc))[1] else sum(d.value) end
  from business_os.rc_daily d
  where d.dim = 'total' and d.day between p_from and p_to
  group by d.project_slug, d.chart, date_trunc('month', d.day);
$fn$;

revoke all on function business_os.rc_period(date, date) from public, anon;
revoke all on function business_os.rc_monthly(date, date) from public, anon;
grant execute on function business_os.rc_period(date, date) to authenticated, service_role;
grant execute on function business_os.rc_monthly(date, date) to authenticated, service_role;
-- The MCP tools and the export read with the service role.
grant select on business_os.rc_daily, business_os.rc_status to service_role;
