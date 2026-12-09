-- Web analytics pulled straight from Google: the GA4 Data API and the Search
-- Console API, read with one service account by the providers tick
-- (service_role). One row per site and report, overwritten on each pull, with
-- bodies in the same shape as the products' analytics/<report> snapshots.
-- Members read through RLS. Sites are edited by the owner only.

insert into business_os.projects (organization_id, slug, name, state, website, reporting_enabled)
select o.id, seed.slug, seed.name, 'unverified', seed.website, false
from business_os.organizations o
cross join (
  values
    ('physics', 'Physics.explained', 'https://physics.it.com'),
    ('visapassage', 'VisaPassage', 'https://visapassage.com')
) as seed(slug, name, website)
where o.slug = 'simnetiq'
on conflict (organization_id, slug) do nothing;

create table business_os.web_sites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references business_os.organizations (id),
  slug text not null check (slug ~ '^[a-z0-9-]{1,40}$'),
  -- null for the company site (simnetiq.com)
  project_id uuid references business_os.projects (id),
  domain text not null check (domain ~ '^[a-z0-9.-]{3,253}$'),
  -- the numeric property id the Data API needs, not the G-… tag
  ga4_property_id text check (ga4_property_id ~ '^[0-9]{6,12}$'),
  ga4_measurement_id text check (ga4_measurement_id ~ '^G-[A-Z0-9]{4,16}$'),
  gsc_site_url text check (gsc_site_url ~ '^(sc-domain:[a-z0-9.-]{3,253}|https?://[^\s]{3,250}/)$'),
  -- the GA4 property's timezone, as Google reports it
  timezone text,
  enabled boolean not null default true,
  ga4_last_run_at timestamptz,
  ga4_last_ok_at timestamptz,
  ga4_last_error text check (char_length(ga4_last_error) <= 300),
  gsc_last_run_at timestamptz,
  gsc_last_ok_at timestamptz,
  gsc_last_error text check (char_length(gsc_last_error) <= 300),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  unique (organization_id, slug)
);

create table business_os.web_snapshots (
  organization_id uuid not null references business_os.organizations (id),
  site_id uuid not null references business_os.web_sites (id) on delete cascade,
  report text not null check (report in ('ga4_overview_daily', 'ga4_breakdown', 'ga4_period_unique_users', 'gsc_daily_totals', 'gsc_dimension_rows')),
  body jsonb not null check (jsonb_typeof(body) = 'object'),
  data_as_of timestamptz,
  fetched_at timestamptz not null default now(),
  primary key (site_id, report)
);

alter table business_os.web_sites enable row level security;
alter table business_os.web_sites force row level security;
alter table business_os.web_snapshots enable row level security;
alter table business_os.web_snapshots force row level security;

create policy web_sites_select on business_os.web_sites
for select to authenticated using (business_os.is_active_member(organization_id));
create policy web_snapshots_select on business_os.web_snapshots
for select to authenticated using (business_os.is_active_member(organization_id));

revoke all on business_os.web_sites, business_os.web_snapshots from public, anon, authenticated;
grant select on business_os.web_sites, business_os.web_snapshots to authenticated, service_role;
-- The MCP tools read sites with the service client and name each site's project.
grant select on business_os.projects to service_role;

insert into business_os.web_sites (organization_id, slug, project_id, domain, ga4_measurement_id)
select o.id, seed.slug, p.id, seed.domain, seed.tag
from business_os.organizations o
cross join (
  values
    ('doppler', 'doppler', 'dopplervpn.org', null),
    ('smscode', 'smscode', 'simnetiq.xyz', 'G-Q3GF3VZ8JC'),
    ('visapassage', 'visapassage', 'visapassage.com', 'G-D3PL54BV8V'),
    ('physics', 'physics', 'physics.it.com', 'G-HPV4P355SF'),
    ('simnetiq', null, 'simnetiq.com', 'G-L59JCS3MF2')
) as seed(slug, project_slug, domain, tag)
left join business_os.projects p on p.organization_id = o.id and p.slug = seed.project_slug
where o.slug = 'simnetiq'
on conflict (organization_id, slug) do nothing;

-- The enabled sites, for the tick to decide what to pull.
create function business_os.web_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'slug', s.slug,
      'project_slug', p.slug,
      'domain', s.domain,
      'ga4_property_id', s.ga4_property_id,
      'gsc_site_url', s.gsc_site_url,
      'ga4_last_run_at', s.ga4_last_run_at,
      'gsc_last_run_at', s.gsc_last_run_at
    ) order by s.slug)
    from business_os.web_sites s
    left join business_os.projects p on p.id = s.project_id
    where s.organization_id = business_os.servers_org()
      and s.enabled
  ), '[]'::jsonb);
end;
$fn$;

-- Stores one site's pull from one provider. payload:
--   site      site slug
--   provider  ga4 | gsc
--   ok        true when the pull succeeded; then the reports are stored
--   error     short reason when it failed; stored bodies are kept
--   timezone  the GA4 property's timezone
--   reports   {report name: body}; reports of another provider are ignored
create function business_os.web_commit(payload jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.servers_org();
  v_provider text := payload->>'provider';
  v_site_id uuid;
  allowed text[];
  written integer := 0;
begin
  allowed := case v_provider
    when 'ga4' then array['ga4_overview_daily', 'ga4_breakdown', 'ga4_period_unique_users']
    when 'gsc' then array['gsc_daily_totals', 'gsc_dimension_rows']
  end;
  if allowed is null then
    raise exception 'provider_invalid' using errcode = '22023';
  end if;
  select s.id into v_site_id
  from business_os.web_sites s
  where s.organization_id = org_id and s.slug = payload->>'site'
  for update;
  if v_site_id is null then
    raise exception 'site_missing' using errcode = '22023';
  end if;

  if coalesce((payload->>'ok')::boolean, false) then
    insert into business_os.web_snapshots (organization_id, site_id, report, body, data_as_of, fetched_at)
    select org_id, v_site_id, r.key, r.value, nullif(r.value->>'data_as_of', '')::timestamptz, now()
    from jsonb_each(case when jsonb_typeof(payload->'reports') = 'object' then payload->'reports' else '{}'::jsonb end) r
    where r.key = any (allowed)
      and jsonb_typeof(r.value) = 'object'
    on conflict (site_id, report) do update
      set body = excluded.body, data_as_of = excluded.data_as_of, fetched_at = excluded.fetched_at;
    get diagnostics written = row_count;

    if v_provider = 'ga4' then
      update business_os.web_sites
      set ga4_last_run_at = now(), ga4_last_ok_at = now(), ga4_last_error = null,
          timezone = coalesce(nullif(payload->>'timezone', ''), timezone)
      where id = v_site_id;
    else
      update business_os.web_sites
      set gsc_last_run_at = now(), gsc_last_ok_at = now(), gsc_last_error = null
      where id = v_site_id;
    end if;
  elsif v_provider = 'ga4' then
    update business_os.web_sites
    set ga4_last_run_at = now(), ga4_last_error = left(coalesce(nullif(payload->>'error', ''), 'google_unavailable'), 300)
    where id = v_site_id;
  else
    update business_os.web_sites
    set gsc_last_run_at = now(), gsc_last_error = left(coalesce(nullif(payload->>'error', ''), 'google_unavailable'), 300)
    where id = v_site_id;
  end if;

  return written;
end;
$fn$;

-- The owner sets a site's GA4 property, Search Console site and whether it is
-- pulled. Only keys present in payload change; '' clears. A changed id clears
-- that provider's last error and run, so the next tick pulls it at once.
create function business_os.web_site_save(actor_id uuid, target_slug text, payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.servers_org();
  site business_os.web_sites%rowtype;
  v_property text;
  v_gsc text;
begin
  if not exists (
    select 1 from business_os.memberships m
    where m.organization_id = org_id and m.user_id = actor_id and m.role = 'owner' and m.revoked_at is null
  ) then
    raise exception 'owner_required' using errcode = '42501';
  end if;
  select * into site
  from business_os.web_sites s
  where s.organization_id = org_id and s.slug = target_slug
  for update;
  if site.id is null then
    raise exception 'site_missing' using errcode = '22023';
  end if;

  if payload ? 'ga4_property_id' then
    v_property := nullif(btrim(payload->>'ga4_property_id'), '');
    if v_property ~* '^G-' then
      raise exception 'ga4_measurement_id_not_property' using errcode = '22023';
    end if;
    if v_property !~ '^[0-9]{6,12}$' then
      raise exception 'ga4_property_invalid' using errcode = '22023';
    end if;
    if v_property is distinct from site.ga4_property_id then
      site.ga4_property_id := v_property;
      site.ga4_last_error := null;
      site.ga4_last_run_at := null;
    end if;
  end if;

  if payload ? 'gsc_site_url' then
    v_gsc := nullif(btrim(payload->>'gsc_site_url'), '');
    if v_gsc !~ '^(sc-domain:[a-z0-9.-]{3,253}|https?://[^\s]{3,250}/)$' then
      raise exception 'gsc_site_invalid' using errcode = '22023';
    end if;
    if v_gsc is distinct from site.gsc_site_url then
      site.gsc_site_url := v_gsc;
      site.gsc_last_error := null;
      site.gsc_last_run_at := null;
    end if;
  end if;

  if jsonb_typeof(payload->'enabled') = 'boolean' then
    site.enabled := (payload->>'enabled')::boolean;
  end if;

  update business_os.web_sites s
  set ga4_property_id = site.ga4_property_id,
      ga4_last_error = site.ga4_last_error,
      ga4_last_run_at = site.ga4_last_run_at,
      gsc_site_url = site.gsc_site_url,
      gsc_last_error = site.gsc_last_error,
      gsc_last_run_at = site.gsc_last_run_at,
      enabled = site.enabled,
      updated_at = now(),
      updated_by = actor_id
  where s.id = site.id
  returning * into site;

  insert into business_os.identity_events (organization_id, actor_user_id, action, subject)
  values (org_id, actor_id, 'update_web_site', site.slug);
  return to_jsonb(site);
end;
$fn$;

revoke all on function business_os.web_state() from public, anon, authenticated;
revoke all on function business_os.web_commit(jsonb) from public, anon, authenticated;
revoke all on function business_os.web_site_save(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function business_os.web_state() to service_role;
grant execute on function business_os.web_commit(jsonb) to service_role;
grant execute on function business_os.web_site_save(uuid, text, jsonb) to service_role;

-- Ask can read web traffic too.
alter table business_os.ask_messages drop constraint ask_messages_scopes_check;
alter table business_os.ask_messages add constraint ask_messages_scopes_check
  check (scopes <@ array['notes', 'files', 'money', 'servers', 'traffic']);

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
  if not v_scopes <@ array['notes', 'files', 'money', 'servers', 'traffic'] then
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
