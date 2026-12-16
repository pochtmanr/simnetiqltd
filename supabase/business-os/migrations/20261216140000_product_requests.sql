-- What readers of a product ask for, pulled by the providers tick (service_role)
-- from the product's own internal endpoints (content-gaps, inbox), and the
-- triage of it, which lives only here:
--   product_gaps      snapshot of content gaps (broken links, coming-soon
--                     topics, missing translations, other missed pages) with
--                     the demand logged for each in the last 90 days
--   product_inbox     what visitors sent: contact messages, notify-me
--                     sign-ups, newsletter subscriptions, topic requests
--   request_sources   per product: inbox totals, read mark, last pull
--   product_requests  triage per gap: status, note, linked task
-- Members read through product_requests(); writers triage, audited.

create table business_os.request_sources (
  project_id uuid primary key references business_os.projects (id),
  organization_id uuid not null references business_os.organizations (id),
  -- {contact, signups, newsletter_active, newsletter_unsubscribed, requests}
  inbox_counts jsonb check (inbox_counts is null or jsonb_typeof(inbox_counts) = 'object'),
  -- created_at of the newest inbox row stored: the next pull asks for rows after it
  inbox_cursor text check (char_length(inbox_cursor) <= 40),
  inbox_read_at timestamptz,
  last_run_at timestamptz,
  last_ok_at timestamptz,
  last_error text check (char_length(last_error) <= 300)
);

create table business_os.product_gaps (
  project_id uuid not null references business_os.request_sources (project_id) on delete cascade,
  organization_id uuid not null references business_os.organizations (id),
  -- type:target[:locale]
  gap_key text not null check (char_length(gap_key) between 1 and 340),
  type text not null check (type in ('broken_link', 'planned_topic', 'missing_locale', 'demand')),
  -- a plain site path only: targets can come from visitors
  target text not null check (char_length(target) between 1 and 300 and target ~ '^/([A-Za-z0-9_.%~-]+(/[A-Za-z0-9_.%~-]+)*)?$'),
  locale text check (char_length(locale) <= 10),
  ref_count integer not null default 0 check (ref_count >= 0),
  -- pages that link to the target, at most 50
  referenced_by jsonb not null default '[]'::jsonb check (jsonb_typeof(referenced_by) = 'array'),
  -- {"404": n, "locale_fallback": n, "request": n}, last 90 days
  demand jsonb not null default '{}'::jsonb check (jsonb_typeof(demand) = 'object'),
  demand_total integer not null default 0 check (demand_total >= 0),
  primary key (project_id, gap_key)
);

create table business_os.product_inbox (
  project_id uuid not null references business_os.request_sources (project_id) on delete cascade,
  organization_id uuid not null references business_os.organizations (id),
  source text not null check (source in ('contact', 'signup', 'newsletter', 'request')),
  external_id text not null check (char_length(external_id) between 1 and 80),
  created_at timestamptz not null,
  email text check (char_length(email) <= 320),
  name text check (char_length(name) <= 200),
  message text check (char_length(message) <= 5000),
  -- branch of a sign-up, page of a topic request
  topic text check (char_length(topic) <= 300),
  unsubscribed_at timestamptz,
  primary key (project_id, source, external_id)
);

create index product_inbox_created_idx on business_os.product_inbox (project_id, created_at desc);

create table business_os.product_requests (
  project_id uuid not null references business_os.projects (id),
  organization_id uuid not null references business_os.organizations (id),
  gap_key text not null check (char_length(gap_key) between 1 and 340),
  status text not null default 'new' check (status in ('new', 'planned', 'done', 'ignored')),
  note text check (char_length(note) <= 2000),
  task_id uuid references business_os.tasks (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (project_id, gap_key)
);

alter table business_os.request_sources enable row level security;
alter table business_os.request_sources force row level security;
alter table business_os.product_gaps enable row level security;
alter table business_os.product_gaps force row level security;
alter table business_os.product_inbox enable row level security;
alter table business_os.product_inbox force row level security;
alter table business_os.product_requests enable row level security;
alter table business_os.product_requests force row level security;

create policy request_sources_select on business_os.request_sources
for select to authenticated using (business_os.is_active_member(organization_id));
create policy product_gaps_select on business_os.product_gaps
for select to authenticated using (business_os.is_active_member(organization_id));
create policy product_inbox_select on business_os.product_inbox
for select to authenticated using (business_os.is_active_member(organization_id));
create policy product_requests_select on business_os.product_requests
for select to authenticated using (business_os.is_active_member(organization_id));

revoke all on business_os.request_sources, business_os.product_gaps, business_os.product_inbox, business_os.product_requests from public, anon, authenticated;
grant select on business_os.request_sources, business_os.product_gaps, business_os.product_inbox, business_os.product_requests to authenticated, service_role;

-- Stores one project's pull. payload:
--   project  project slug
--   ok       true when the pull succeeded
--   error    short reason when it failed; stored rows are kept
--   gaps     every gap now: {type, target, locale, referencedBy[], refCount, demand{}}.
--            Gaps missing from it are removed; their triage is kept.
--   counts   inbox totals
--   inbox    new inbox rows: {source, id, created_at, email, name, message, topic, unsubscribed_at}
-- Returns the number of gaps stored.
create function business_os.requests_commit(payload jsonb)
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

  insert into business_os.request_sources (project_id, organization_id, last_run_at)
  values (v_project, org_id, now())
  on conflict (project_id) do update set last_run_at = now();

  if not coalesce((payload->>'ok')::boolean, false) then
    update business_os.request_sources
    set last_error = left(coalesce(nullif(payload->>'error', ''), 'source_unavailable'), 300)
    where project_id = v_project;
    return 0;
  end if;
  if jsonb_typeof(payload->'gaps') is distinct from 'array'
     or jsonb_typeof(payload->'inbox') is distinct from 'array'
     or jsonb_typeof(payload->'counts') is distinct from 'object' then
    raise exception 'payload_invalid' using errcode = '22023';
  end if;

  delete from business_os.product_gaps g where g.project_id = v_project;
  insert into business_os.product_gaps
    (project_id, organization_id, gap_key, type, target, locale, ref_count, referenced_by, demand, demand_total)
  select v_project, org_id,
         r->>'type' || ':' || (r->>'target') || coalesce(':' || nullif(r->>'locale', ''), ''),
         r->>'type', r->>'target', nullif(r->>'locale', ''),
         greatest(coalesce((r->>'refCount')::integer, 0), 0),
         coalesce((select jsonb_agg(x) from (select x from jsonb_array_elements(r->'referencedBy') x limit 50) s), '[]'::jsonb),
         d.demand,
         (select coalesce(sum(greatest((v.value)::integer, 0)), 0) from jsonb_each_text(d.demand) v where v.value ~ '^\d+$')
  from jsonb_array_elements(payload->'gaps') r
  cross join lateral (select case when jsonb_typeof(r->'demand') = 'object' then r->'demand' else '{}'::jsonb end as demand) d
  where r->>'type' in ('broken_link', 'planned_topic', 'missing_locale', 'demand')
    and char_length(coalesce(r->>'target', '')) between 1 and 300
    and (r->>'target') ~ '^/([A-Za-z0-9_.%~-]+(/[A-Za-z0-9_.%~-]+)*)?$'
    and char_length(coalesce(r->>'locale', '')) <= 10
    and jsonb_typeof(coalesce(r->'referencedBy', '[]'::jsonb)) = 'array'
  on conflict (project_id, gap_key) do nothing;
  get diagnostics written = row_count;

  insert into business_os.product_inbox
    (project_id, organization_id, source, external_id, created_at, email, name, message, topic, unsubscribed_at)
  select v_project, org_id, r->>'source', r->>'id', (r->>'created_at')::timestamptz,
         left(nullif(r->>'email', ''), 320), left(nullif(r->>'name', ''), 200), left(nullif(r->>'message', ''), 5000),
         left(nullif(r->>'topic', ''), 300), nullif(r->>'unsubscribed_at', '')::timestamptz
  from jsonb_array_elements(payload->'inbox') r
  where r->>'source' in ('contact', 'signup', 'newsletter', 'request')
    and char_length(coalesce(r->>'id', '')) between 1 and 80
    and nullif(r->>'created_at', '') is not null
  on conflict (project_id, source, external_id) do update
    set email = excluded.email, name = excluded.name, message = excluded.message,
        topic = excluded.topic, unsubscribed_at = excluded.unsubscribed_at;

  update business_os.request_sources
  set inbox_counts = payload->'counts',
      inbox_cursor = coalesce(
        (select r->>'created_at' from jsonb_array_elements(payload->'inbox') r
         where nullif(r->>'created_at', '') is not null
         order by (r->>'created_at')::timestamptz desc limit 1),
        inbox_cursor),
      last_ok_at = now(),
      last_error = null
  where project_id = v_project;
  return written;
end;
$fn$;

-- Requests of one product or all, as a member reads them: gaps ranked by
-- (1 + demand) x (1 + references), open ones first, with their triage; and the
-- newest inbox rows with totals and how many arrived since the last read mark.
create function business_os.product_requests(actor_id uuid, target_slug text default null, max_gaps integer default 500, max_inbox integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_reader(actor_id);
  v_gaps integer := least(greatest(coalesce(max_gaps, 500), 0), 2000);
  v_inbox integer := least(greatest(coalesce(max_inbox, 100), 0), 500);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'project', p.slug,
      'lastRunAt', s.last_run_at,
      'lastOkAt', s.last_ok_at,
      'lastError', s.last_error,
      -- open (new or planned) gaps per type, over all gaps whatever max_gaps
      'openByType', coalesce((
        select jsonb_object_agg(x.type, x.n)
        from (
          select g.type, count(*) as n
          from business_os.product_gaps g
          left join business_os.product_requests q on q.project_id = g.project_id and q.gap_key = g.gap_key
          where g.project_id = s.project_id and coalesce(q.status, 'new') in ('new', 'planned')
          group by g.type
        ) x
      ), '{}'::jsonb),
      'gaps', coalesce((
        select jsonb_agg(jsonb_build_object(
          'key', g.gap_key, 'type', g.type, 'target', g.target, 'locale', g.locale,
          'refCount', g.ref_count, 'referencedBy', g.referenced_by, 'demand', g.demand, 'demandTotal', g.demand_total,
          'score', g.score, 'status', g.status, 'note', g.note, 'taskId', g.task_id
        ) order by g.closed, g.score desc, g.target, g.locale nulls first)
        from (
          select x.*, (1 + x.demand_total) * (1 + x.ref_count) as score,
                 coalesce(q.status, 'new') as status, q.note, q.task_id,
                 coalesce(q.status, 'new') in ('done', 'ignored') as closed
          from business_os.product_gaps x
          left join business_os.product_requests q on q.project_id = x.project_id and q.gap_key = x.gap_key
          where x.project_id = s.project_id
          order by closed, score desc, x.target, x.locale nulls first
          limit v_gaps
        ) g
      ), '[]'::jsonb),
      'inbox', jsonb_build_object(
        'counts', coalesce(s.inbox_counts, '{}'::jsonb),
        'readAt', s.inbox_read_at,
        'unread', (select count(*) from business_os.product_inbox i
                   where i.project_id = s.project_id and (s.inbox_read_at is null or i.created_at > s.inbox_read_at)),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'source', i.source, 'id', i.external_id, 'createdAt', i.created_at, 'email', i.email, 'name', i.name,
            'message', i.message, 'topic', i.topic, 'unsubscribedAt', i.unsubscribed_at
          ) order by i.created_at desc)
          from (
            select * from business_os.product_inbox i
            where i.project_id = s.project_id
            order by i.created_at desc
            limit v_inbox
          ) i
        ), '[]'::jsonb)
      )
    ) order by p.slug)
    from business_os.request_sources s
    join business_os.projects p on p.id = s.project_id
    where s.organization_id = org_id
      and (target_slug is null or p.slug = target_slug)
  ), '[]'::jsonb);
end;
$fn$;

-- A writer triages one gap: status and note. Audited.
create function business_os.product_request_save(actor_id uuid, target_slug text, key text, next_status text, body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_writer(actor_id);
  v_project uuid;
  v_note text := nullif(btrim(coalesce(body, '')), '');
  saved business_os.product_requests%rowtype;
begin
  select p.id into v_project from business_os.projects p where p.organization_id = org_id and p.slug = target_slug;
  if v_project is null then
    raise exception 'project_missing' using errcode = '22023';
  end if;
  if char_length(coalesce(key, '')) not between 1 and 340 then
    raise exception 'request_invalid' using errcode = '22023';
  end if;
  if next_status is null or next_status not in ('new', 'planned', 'done', 'ignored') then
    raise exception 'request_status_invalid' using errcode = '22023';
  end if;
  if char_length(v_note) > 2000 then
    raise exception 'request_note_too_long' using errcode = '22023';
  end if;
  insert into business_os.product_requests (project_id, organization_id, gap_key, status, note, updated_at, updated_by)
  values (v_project, org_id, key, next_status, v_note, now(), actor_id)
  on conflict (project_id, gap_key) do update
    set status = excluded.status, note = excluded.note, updated_at = now(), updated_by = actor_id
  returning * into saved;
  insert into business_os.identity_events (organization_id, actor_user_id, action, subject, reason)
  values (org_id, actor_id, 'update_product_request', target_slug || ' ' || left(key, 200), next_status);
  return jsonb_build_object('key', saved.gap_key, 'status', saved.status, 'note', saved.note, 'taskId', saved.task_id);
end;
$fn$;

-- A writer turns a gap into a task on the product (through save_task), linked
-- to the gap, which becomes planned if it was new. Audited.
create function business_os.product_request_task(actor_id uuid, target_slug text, key text, task_title text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_writer(actor_id);
  v_project uuid;
  existing uuid;
  task jsonb;
begin
  select p.id into v_project from business_os.projects p where p.organization_id = org_id and p.slug = target_slug;
  if v_project is null then
    raise exception 'project_missing' using errcode = '22023';
  end if;
  if not exists (select 1 from business_os.product_gaps g where g.project_id = v_project and g.gap_key = key) then
    raise exception 'request_missing' using errcode = '22023';
  end if;
  select q.task_id into existing from business_os.product_requests q where q.project_id = v_project and q.gap_key = key;
  if existing is not null then
    raise exception 'request_has_task' using errcode = '22023';
  end if;

  task := business_os.save_task(actor_id, jsonb_build_object('title', task_title, 'project_slug', target_slug, 'notes', 'From Requests: ' || key));
  insert into business_os.product_requests (project_id, organization_id, gap_key, status, task_id, updated_at, updated_by)
  values (v_project, org_id, key, 'planned', (task->>'id')::uuid, now(), actor_id)
  on conflict (project_id, gap_key) do update
    set task_id = excluded.task_id,
        status = case when business_os.product_requests.status = 'new' then 'planned' else business_os.product_requests.status end,
        updated_at = now(), updated_by = actor_id;
  insert into business_os.identity_events (organization_id, actor_user_id, action, subject, reason)
  values (org_id, actor_id, 'create_request_task', target_slug || ' ' || left(key, 200), task->>'id');
  return task;
end;
$fn$;

-- A writer marks a product's inbox read up to now. Audited.
create function business_os.product_inbox_read(actor_id uuid, target_slug text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_writer(actor_id);
  v_at timestamptz;
begin
  update business_os.request_sources s
  set inbox_read_at = now()
  from business_os.projects p
  where p.id = s.project_id and p.organization_id = org_id and p.slug = target_slug
  returning s.inbox_read_at into v_at;
  if v_at is null then
    raise exception 'project_missing' using errcode = '22023';
  end if;
  insert into business_os.identity_events (organization_id, actor_user_id, action, subject)
  values (org_id, actor_id, 'read_product_inbox', target_slug);
  return v_at;
end;
$fn$;

revoke all on function business_os.requests_commit(jsonb) from public, anon, authenticated;
revoke all on function business_os.product_requests(uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function business_os.product_request_save(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function business_os.product_request_task(uuid, text, text, text) from public, anon, authenticated;
revoke all on function business_os.product_inbox_read(uuid, text) from public, anon, authenticated;
grant execute on function business_os.requests_commit(jsonb) to service_role;
grant execute on function business_os.product_requests(uuid, text, integer, integer) to service_role;
grant execute on function business_os.product_request_save(uuid, text, text, text, text) to service_role;
grant execute on function business_os.product_request_task(uuid, text, text, text) to service_role;
grant execute on function business_os.product_inbox_read(uuid, text) to service_role;
