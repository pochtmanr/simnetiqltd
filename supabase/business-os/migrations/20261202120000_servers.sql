-- Servers: every Azure VM (and a few VPN nodes elsewhere), what state they are in,
-- incidents raised from Azure metrics and probes, and cloud spend. Written by the
-- servers tick (service_role); read by members through row-level security.
-- No IP address or hostname is ever stored here.

/* ---------- Tables ---------- */

create table business_os.servers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references business_os.organizations (id),
  source text not null check (source in ('azure', 'external')),
  -- Azure resource id (lower case), or "external:<key>" for a node outside Azure.
  external_key text not null check (char_length(external_key) between 1 and 400),
  name text not null check (char_length(name) between 1 and 120),
  resource_group text check (char_length(resource_group) <= 120),
  location text check (char_length(location) <= 60),
  flag text check (char_length(flag) <= 16),
  size text check (char_length(size) <= 60),
  provider text check (char_length(provider) <= 60),
  power_state text check (char_length(power_state) <= 40),
  status text not null default 'unknown' check (status in ('live', 'warning', 'down', 'off', 'missing', 'unknown')),
  expected_off boolean not null default false,
  tags text[] not null default '{}',
  cpu numeric,
  mem_free_pct numeric,
  net_in numeric,
  flows_rate numeric,
  cpu_credits numeric,
  probe_ok boolean,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, external_key)
);

create table business_os.server_samples (
  server_id uuid not null references business_os.servers (id) on delete cascade,
  at timestamptz not null,
  cpu numeric,
  mem_free_pct numeric,
  net_in numeric,
  flows_rate numeric,
  cpu_credits numeric,
  probe_ok boolean,
  ddos boolean,
  primary key (server_id, at)
);

create table business_os.server_incidents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references business_os.organizations (id),
  -- Null for incidents about the whole account (cost, the collector itself).
  server_id uuid references business_os.servers (id) on delete cascade,
  kind text not null check (kind in ('down', 'ddos', 'flood', 'overload', 'throttle', 'cost', 'collector')),
  severity text not null check (severity in ('warning', 'critical')),
  params jsonb not null default '{}',
  opened_at timestamptz not null default now(),
  resolved_at timestamptz,
  last_notified_at timestamptz
);

create unique index server_incidents_one_open
  on business_os.server_incidents (organization_id, coalesce(server_id, '00000000-0000-0000-0000-000000000000'::uuid), kind)
  where resolved_at is null;
create index server_incidents_recent_idx on business_os.server_incidents (organization_id, opened_at desc);

create table business_os.cloud_costs (
  organization_id uuid not null references business_os.organizations (id),
  day date not null,
  resource_group text not null check (char_length(resource_group) between 1 and 120),
  amount numeric not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  primary key (organization_id, day, resource_group)
);

-- One row per organization: when the tick last ran, how it went, and the cost roll-up.
create table business_os.server_watch (
  organization_id uuid primary key references business_os.organizations (id),
  last_run_at timestamptz,
  last_ok_at timestamptz,
  failures integer not null default 0,
  last_error text check (char_length(last_error) <= 300),
  costs_at timestamptz,
  currency text check (currency ~ '^[A-Z]{3}$'),
  month_to_date numeric,
  forecast numeric,
  last_month numeric,
  digest_on date
);

alter table business_os.servers enable row level security;
alter table business_os.servers force row level security;
alter table business_os.server_samples enable row level security;
alter table business_os.server_samples force row level security;
alter table business_os.server_incidents enable row level security;
alter table business_os.server_incidents force row level security;
alter table business_os.cloud_costs enable row level security;
alter table business_os.cloud_costs force row level security;
alter table business_os.server_watch enable row level security;
alter table business_os.server_watch force row level security;

create policy servers_select on business_os.servers
for select to authenticated using (business_os.is_active_member(organization_id));
create policy server_samples_select on business_os.server_samples
for select to authenticated using (
  exists (select 1 from business_os.servers s where s.id = server_id and business_os.is_active_member(s.organization_id))
);
create policy server_incidents_select on business_os.server_incidents
for select to authenticated using (business_os.is_active_member(organization_id));
create policy cloud_costs_select on business_os.cloud_costs
for select to authenticated using (business_os.is_active_member(organization_id));
create policy server_watch_select on business_os.server_watch
for select to authenticated using (business_os.is_active_member(organization_id));

revoke all on business_os.servers, business_os.server_samples, business_os.server_incidents, business_os.cloud_costs, business_os.server_watch
  from public, anon, authenticated;
grant select on business_os.servers, business_os.server_samples, business_os.server_incidents, business_os.cloud_costs, business_os.server_watch
  to authenticated;

/* ---------- Functions for the tick (service_role only) ---------- */

create function business_os.servers_org()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  org_id uuid;
begin
  select o.id into org_id from business_os.organizations o where o.slug = 'simnetiq';
  if org_id is null then
    raise exception 'organization_missing' using errcode = 'P0001';
  end if;
  return org_id;
end;
$fn$;

-- What the tick needs before it evaluates rules: known servers, their last sample,
-- a 7-day baseline, open incidents and the watch row.
create function business_os.servers_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.servers_org();
begin
  return jsonb_build_object(
    'servers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'key', s.external_key, 'tags', to_jsonb(s.tags), 'expectedOff', s.expected_off,
        'last', (
          select jsonb_build_object('at', x.at, 'netIn', x.net_in, 'flowsRate', x.flows_rate, 'probeOk', x.probe_ok)
          from business_os.server_samples x where x.server_id = s.id order by x.at desc limit 1
        ),
        'baseline', (
          select case when count(*) >= 288 then jsonb_build_object(
            'netIn', percentile_cont(0.95) within group (order by x.net_in),
            'flowsRate', percentile_cont(0.95) within group (order by x.flows_rate)
          ) end
          from business_os.server_samples x
          where x.server_id = s.id and x.at < now() - interval '1 hour' and x.at > now() - interval '7 days'
        )
      ))
      from business_os.servers s where s.organization_id = org_id
    ), '[]'::jsonb),
    'open', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'key', s.external_key, 'kind', i.kind))
      from business_os.server_incidents i
      left join business_os.servers s on s.id = i.server_id
      where i.organization_id = org_id and i.resolved_at is null
    ), '[]'::jsonb),
    'watch', (
      select jsonb_build_object('failures', w.failures, 'costsAt', w.costs_at, 'digestOn', w.digest_on, 'forecast', w.forecast, 'lastMonth', w.last_month)
      from business_os.server_watch w where w.organization_id = org_id
    )
  );
end;
$fn$;

-- Stores one tick. payload keys (all optional):
--   servers  [{key, source, name, resourceGroup, location, flag, size, provider, powerState, status,
--              cpu, memFree, netIn, flowsRate, cpuCredits, probeOk, ddos, tags, expectedOff}]
--   complete true when servers holds every Azure VM, so ones not listed are marked missing
--   open     [{key|null, kind, severity, params}]
--   resolve  [incident id]
--   ok, error   collector outcome
--   costs    {currency, monthToDate, forecast, lastMonth, days: [{day, resourceGroup, amount}]}
--   digestOn date the daily digest was sent
-- Returns the incidents to announce and who to tell.
create function business_os.servers_commit(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.servers_org();
  item jsonb;
  sid uuid;
  iid uuid;
  now_at timestamptz := date_trunc('minute', clock_timestamp());
  notify jsonb := '[]'::jsonb;
  costs jsonb := payload -> 'costs';
begin
  for item in select * from jsonb_array_elements(coalesce(payload -> 'servers', '[]'::jsonb)) loop
    insert into business_os.servers as s (
      organization_id, source, external_key, name, resource_group, location, flag, size, provider, power_state, status,
      expected_off, tags, cpu, mem_free_pct, net_in, flows_rate, cpu_credits, probe_ok, last_seen_at
    ) values (
      org_id, item ->> 'source', item ->> 'key', item ->> 'name', item ->> 'resourceGroup', item ->> 'location', item ->> 'flag',
      item ->> 'size', item ->> 'provider', item ->> 'powerState', item ->> 'status',
      coalesce((item ->> 'expectedOff')::boolean, false),
      coalesce(array(select jsonb_array_elements_text(item -> 'tags')), '{}'),
      (item ->> 'cpu')::numeric, (item ->> 'memFree')::numeric, (item ->> 'netIn')::numeric,
      (item ->> 'flowsRate')::numeric, (item ->> 'cpuCredits')::numeric, (item ->> 'probeOk')::boolean, now_at
    )
    on conflict (organization_id, external_key) do update set
      name = excluded.name, resource_group = excluded.resource_group, location = excluded.location, flag = excluded.flag,
      size = excluded.size, provider = excluded.provider, power_state = excluded.power_state, status = excluded.status,
      cpu = excluded.cpu, mem_free_pct = excluded.mem_free_pct, net_in = excluded.net_in, flows_rate = excluded.flows_rate,
      cpu_credits = excluded.cpu_credits, probe_ok = excluded.probe_ok, last_seen_at = excluded.last_seen_at,
      updated_at = clock_timestamp()
      -- tags and expected_off are only set on first insert; after that the owner edits them.
    returning s.id into sid;

    insert into business_os.server_samples (server_id, at, cpu, mem_free_pct, net_in, flows_rate, cpu_credits, probe_ok, ddos)
    values (sid, now_at, (item ->> 'cpu')::numeric, (item ->> 'memFree')::numeric, (item ->> 'netIn')::numeric,
            (item ->> 'flowsRate')::numeric, (item ->> 'cpuCredits')::numeric, (item ->> 'probeOk')::boolean, (item ->> 'ddos')::boolean)
    on conflict (server_id, at) do nothing;
  end loop;

  if coalesce((payload ->> 'complete')::boolean, false) then
    update business_os.servers s set status = 'missing', updated_at = clock_timestamp()
    where s.organization_id = org_id and s.source = 'azure' and s.status <> 'missing'
      and s.external_key not in (
        select x ->> 'key' from jsonb_array_elements(coalesce(payload -> 'servers', '[]'::jsonb)) x
      );
  end if;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'resolve', '[]'::jsonb)) loop
    update business_os.server_incidents i set resolved_at = clock_timestamp()
    where i.id = (item #>> '{}')::uuid and i.organization_id = org_id and i.resolved_at is null
    returning i.id into iid;
    if iid is not null then
      -- Only announce a recovery if the problem itself was announced.
      notify := notify || coalesce((
        select jsonb_build_array(jsonb_build_object(
          'id', i.id, 'event', 'resolved', 'kind', i.kind, 'severity', i.severity, 'params', i.params,
          'server', s.name, 'openedAt', i.opened_at
        ))
        from business_os.server_incidents i left join business_os.servers s on s.id = i.server_id
        where i.id = iid and i.last_notified_at is not null
      ), '[]'::jsonb);
    end if;
    iid := null;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'open', '[]'::jsonb)) loop
    sid := null;
    if nullif(item ->> 'key', '') is not null then
      select s.id into sid from business_os.servers s where s.organization_id = org_id and s.external_key = item ->> 'key';
      if sid is null then continue; end if;
    end if;
    if exists (
      select 1 from business_os.server_incidents i
      where i.organization_id = org_id and i.server_id is not distinct from sid and i.kind = item ->> 'kind' and i.resolved_at is null
    ) then
      continue;
    end if;
    -- Closed less than 30 minutes ago: reopen it quietly instead of announcing a flap.
    update business_os.server_incidents i set resolved_at = null, last_notified_at = null, params = coalesce(item -> 'params', '{}')
    where i.id = (
      select j.id from business_os.server_incidents j
      where j.organization_id = org_id and j.server_id is not distinct from sid and j.kind = item ->> 'kind'
        and j.resolved_at > clock_timestamp() - interval '30 minutes'
      order by j.resolved_at desc limit 1
    )
    returning i.id into iid;
    if iid is null then
      insert into business_os.server_incidents (organization_id, server_id, kind, severity, params)
      values (org_id, sid, item ->> 'kind', item ->> 'severity', coalesce(item -> 'params', '{}'))
      returning id into iid;
      notify := notify || jsonb_build_array(jsonb_build_object(
        'id', iid, 'event', 'opened', 'kind', item ->> 'kind', 'severity', item ->> 'severity',
        'params', coalesce(item -> 'params', '{}'), 'server', (select s.name from business_os.servers s where s.id = sid),
        'openedAt', clock_timestamp()
      ));
    end if;
    iid := null;
  end loop;

  if costs is not null then
    insert into business_os.cloud_costs (organization_id, day, resource_group, amount, currency)
    select org_id, (d ->> 'day')::date, d ->> 'resourceGroup', (d ->> 'amount')::numeric, costs ->> 'currency'
    from jsonb_array_elements(coalesce(costs -> 'days', '[]'::jsonb)) d
    on conflict (organization_id, day, resource_group) do update set amount = excluded.amount, currency = excluded.currency;
    delete from business_os.cloud_costs c where c.organization_id = org_id and c.day < (current_date - interval '400 days');
  end if;

  insert into business_os.server_watch as w (organization_id, last_run_at, last_ok_at, failures, last_error)
  values (org_id, clock_timestamp(), case when (payload ->> 'ok')::boolean then clock_timestamp() end,
          case when (payload ->> 'ok')::boolean then 0 else 1 end, left(payload ->> 'error', 300))
  on conflict (organization_id) do update set
    last_run_at = excluded.last_run_at,
    last_ok_at = coalesce(excluded.last_ok_at, w.last_ok_at),
    failures = case when (payload ->> 'ok')::boolean then 0 else w.failures + 1 end,
    last_error = excluded.last_error;

  update business_os.server_watch w set
    costs_at = case when costs is not null then clock_timestamp() else w.costs_at end,
    currency = coalesce(costs ->> 'currency', w.currency),
    month_to_date = coalesce((costs ->> 'monthToDate')::numeric, w.month_to_date),
    forecast = coalesce((costs ->> 'forecast')::numeric, w.forecast),
    last_month = coalesce((costs ->> 'lastMonth')::numeric, w.last_month),
    digest_on = coalesce((payload ->> 'digestOn')::date, w.digest_on)
  where w.organization_id = org_id;

  delete from business_os.server_samples x
  where x.at < clock_timestamp() - interval '7 days'
    and x.server_id in (select s.id from business_os.servers s where s.organization_id = org_id);
  delete from business_os.server_incidents i
  where i.organization_id = org_id and i.resolved_at < clock_timestamp() - interval '90 days';

  return jsonb_build_object(
    'notify', notify,
    'recipients', coalesce((
      select jsonb_agg(distinct r.telegram_user_id::text)
      from business_os.reminder_recipients r
      join business_os.telegram_identities t
        on t.organization_id = r.organization_id and t.telegram_user_id = r.telegram_user_id and t.revoked_at is null
      join business_os.memberships m
        on m.user_id = t.user_id and m.organization_id = r.organization_id and m.revoked_at is null
      where r.organization_id = org_id and r.enabled
    ), '[]'::jsonb)
  );
end;
$fn$;

create function business_os.servers_mark_notified(incident_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $fn$
  update business_os.server_incidents i set last_notified_at = clock_timestamp()
  where i.id = any (incident_ids) and i.organization_id = business_os.servers_org();
$fn$;

/* ---------- Owner edits: tags and "normally off" ---------- */

create function business_os.set_server_tags(actor_id uuid, server_id uuid, tags text[], expected_off boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid;
  clean text[];
  s business_os.servers;
begin
  org_id := business_os.assert_operations_writer(actor_id);
  select coalesce(array_agg(distinct btrim(t)), '{}') into clean from unnest(coalesce(tags, '{}')) t where btrim(t) <> '';
  if cardinality(clean) > 8 or exists (select 1 from unnest(clean) t where char_length(t) > 24) then
    raise exception 'server_tags_invalid' using errcode = '22023';
  end if;
  update business_os.servers x
  set tags = clean, expected_off = coalesce(set_server_tags.expected_off, x.expected_off), updated_at = clock_timestamp()
  where x.id = set_server_tags.server_id and x.organization_id = org_id
  returning * into s;
  if s.id is null then
    raise exception 'server_missing' using errcode = '22023';
  end if;
  return jsonb_build_object('id', s.id, 'tags', to_jsonb(s.tags), 'expectedOff', s.expected_off);
end;
$fn$;

revoke all on function business_os.servers_org() from public, anon, authenticated;
revoke all on function business_os.servers_state() from public, anon, authenticated;
revoke all on function business_os.servers_commit(jsonb) from public, anon, authenticated;
revoke all on function business_os.servers_mark_notified(uuid[]) from public, anon, authenticated;
revoke all on function business_os.set_server_tags(uuid, uuid, text[], boolean) from public, anon, authenticated;
grant execute on function business_os.servers_org() to service_role;
grant execute on function business_os.servers_state() to service_role;
grant execute on function business_os.servers_commit(jsonb) to service_role;
grant execute on function business_os.servers_mark_notified(uuid[]) to service_role;
grant execute on function business_os.set_server_tags(uuid, uuid, text[], boolean) to service_role;
