-- Support tickets of a product, pulled by the support tick (service_role) from
-- the product's own internal endpoint, and everything done with them, which
-- lives only here:
--   support_sources      per product: cursor and last pull
--   support_tickets      one per message a user sent through the product's
--                        support form, with its status and read mark
--   support_messages     the thread: the user's message (in), replies sent by
--                        email (out) and internal notes
--   support_suggestions  the AI brief and reply draft for the latest message
-- Members read through support_queue() and support_ticket(); writers answer,
-- change status and add notes, audited in identity_events.

create table business_os.support_sources (
  project_id uuid primary key references business_os.projects (id),
  organization_id uuid not null references business_os.organizations (id),
  -- created_at of the newest ticket stored: the next pull asks for tickets after it
  cursor text check (char_length(cursor) <= 40),
  last_run_at timestamptz,
  last_ok_at timestamptz,
  last_error text check (char_length(last_error) <= 300)
);

create table business_os.support_tickets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references business_os.support_sources (project_id) on delete cascade,
  organization_id uuid not null references business_os.organizations (id),
  external_id text not null check (char_length(external_id) between 1 and 80),
  -- the product's own running number; shown with the product's prefix (PX-000123)
  number bigint not null check (number >= 0),
  created_at timestamptz not null,
  email text not null check (char_length(email) between 3 and 320),
  name text check (char_length(name) <= 200),
  category text not null check (category in ('billing', 'account', 'app_problem', 'content_error', 'ask_tutor', 'other')),
  locale text check (char_length(locale) <= 10),
  source text not null check (source in ('web', 'ios')),
  -- {page_url, app_version, os_version, device, plan, billing_provider}
  context jsonb not null default '{}'::jsonb check (jsonb_typeof(context) = 'object'),
  -- the product's user id when the sender was signed in
  account_id text check (char_length(account_id) <= 80),
  status text not null default 'new' check (status in ('new', 'open', 'answered', 'closed', 'spam')),
  seen_at timestamptz,
  notified_at timestamptz,
  last_message_at timestamptz,
  last_message_direction text check (last_message_direction in ('in', 'out')),
  last_message_preview text check (char_length(last_message_preview) <= 200),
  unique (project_id, external_id)
);

create index support_tickets_status_idx on business_os.support_tickets (organization_id, status, last_message_at desc);
create index support_tickets_email_idx on business_os.support_tickets (organization_id, lower(email));

create table business_os.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references business_os.support_tickets (id) on delete cascade,
  organization_id uuid not null references business_os.organizations (id),
  direction text not null check (direction in ('in', 'out', 'note')),
  body text not null check (char_length(body) between 1 and 10000),
  -- the member who wrote a reply or a note; null for the user's message
  author uuid,
  smtp_message_id text check (char_length(smtp_message_id) <= 300),
  -- replies only: whether the mail server accepted it
  delivery text check (delivery in ('sent', 'failed')),
  created_at timestamptz not null default now()
);

create index support_messages_ticket_idx on business_os.support_messages (ticket_id, created_at);

create table business_os.support_suggestions (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references business_os.support_tickets (id) on delete cascade,
  organization_id uuid not null references business_os.organizations (id),
  based_on_message_id uuid references business_os.support_messages (id) on delete set null,
  status text not null check (status in ('ready', 'sent', 'dismissed', 'stale', 'failed')),
  -- {language, summary, english, category, urgency}
  brief jsonb check (brief is null or jsonb_typeof(brief) = 'object'),
  draft text check (char_length(draft) <= 10000),
  -- titles of the knowledge base notes the draft relies on
  citations text[] not null default '{}',
  missing_facts text[] not null default '{}',
  needs_review boolean not null default true,
  model text check (char_length(model) <= 80),
  error text check (char_length(error) <= 300),
  created_at timestamptz not null default now()
);

create index support_suggestions_ticket_idx on business_os.support_suggestions (ticket_id, created_at desc);

-- The queue shows who spoke last and their words. Notes and replies the mail
-- server refused do not count as speaking.
create function business_os.support_message_touch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if new.direction in ('in', 'out') and new.delivery is distinct from 'failed' then
    update business_os.support_tickets t
    set last_message_at = new.created_at,
        last_message_direction = new.direction,
        last_message_preview = left(regexp_replace(btrim(new.body), '\s+', ' ', 'g'), 200)
    where t.id = new.ticket_id
      and (t.last_message_at is null or t.last_message_at <= new.created_at);
  end if;
  return new;
end;
$fn$;

create trigger support_messages_touch
after insert on business_os.support_messages
for each row execute function business_os.support_message_touch();

alter table business_os.support_sources enable row level security;
alter table business_os.support_sources force row level security;
alter table business_os.support_tickets enable row level security;
alter table business_os.support_tickets force row level security;
alter table business_os.support_messages enable row level security;
alter table business_os.support_messages force row level security;
alter table business_os.support_suggestions enable row level security;
alter table business_os.support_suggestions force row level security;

create policy support_sources_select on business_os.support_sources
for select to authenticated using (business_os.is_active_member(organization_id));
create policy support_tickets_select on business_os.support_tickets
for select to authenticated using (business_os.is_active_member(organization_id));
create policy support_messages_select on business_os.support_messages
for select to authenticated using (business_os.is_active_member(organization_id));
create policy support_suggestions_select on business_os.support_suggestions
for select to authenticated using (business_os.is_active_member(organization_id));

revoke all on business_os.support_sources, business_os.support_tickets, business_os.support_messages, business_os.support_suggestions from public, anon, authenticated;
grant select on business_os.support_sources, business_os.support_tickets, business_os.support_messages, business_os.support_suggestions to authenticated, service_role;

/* ---------- Functions for the tick (service_role only) ---------- */

-- Stores one project's pull. payload:
--   project  project slug
--   ok       true when the pull succeeded
--   error    short reason when it failed; stored tickets are kept
--   tickets  new tickets: {id, number, created_at, user_id, email, name, category, message,
--            locale, source, page_url, app_version, os_version, device, plan, billing_provider}
-- A ticket already stored is left as it is. Returns the number of tickets added.
create function business_os.support_commit(payload jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.servers_org();
  v_project uuid;
  r jsonb;
  v_ticket uuid;
  v_newest text;
  added integer := 0;
begin
  select p.id into v_project
  from business_os.projects p
  where p.organization_id = org_id and p.slug = payload->>'project';
  if v_project is null then
    raise exception 'project_missing' using errcode = '22023';
  end if;

  insert into business_os.support_sources (project_id, organization_id, last_run_at)
  values (v_project, org_id, now())
  on conflict (project_id) do update set last_run_at = now();

  if not coalesce((payload->>'ok')::boolean, false) then
    update business_os.support_sources
    set last_error = left(coalesce(nullif(payload->>'error', ''), 'source_unavailable'), 300)
    where project_id = v_project;
    return 0;
  end if;
  if jsonb_typeof(payload->'tickets') is distinct from 'array' then
    raise exception 'payload_invalid' using errcode = '22023';
  end if;

  for r in
    select value from jsonb_array_elements(payload->'tickets')
    where char_length(coalesce(value->>'id', '')) between 1 and 80
      and (value->>'number') ~ '^\d{1,15}$'
      and nullif(value->>'created_at', '') is not null
      and char_length(coalesce(value->>'email', '')) between 3 and 320
      and char_length(btrim(coalesce(value->>'message', ''))) >= 1
      and value->>'source' in ('web', 'ios')
    order by (value->>'created_at')::timestamptz
  loop
    v_ticket := null;
    insert into business_os.support_tickets
      (project_id, organization_id, external_id, number, created_at, email, name, category, locale, source, context, account_id)
    values (
      v_project, org_id, r->>'id', (r->>'number')::bigint, (r->>'created_at')::timestamptz,
      r->>'email', left(nullif(r->>'name', ''), 200),
      case when r->>'category' in ('billing', 'account', 'app_problem', 'content_error', 'ask_tutor') then r->>'category' else 'other' end,
      left(nullif(r->>'locale', ''), 10), r->>'source',
      jsonb_strip_nulls(jsonb_build_object(
        'page_url', left(nullif(r->>'page_url', ''), 500),
        'app_version', left(nullif(r->>'app_version', ''), 80),
        'os_version', left(nullif(r->>'os_version', ''), 80),
        'device', left(nullif(r->>'device', ''), 80),
        'plan', left(nullif(r->>'plan', ''), 40),
        'billing_provider', left(nullif(r->>'billing_provider', ''), 40)
      )),
      left(nullif(r->>'user_id', ''), 80)
    )
    on conflict (project_id, external_id) do nothing
    returning id into v_ticket;
    if v_ticket is not null then
      insert into business_os.support_messages (ticket_id, organization_id, direction, body, created_at)
      values (v_ticket, org_id, 'in', left(btrim(r->>'message'), 10000), (r->>'created_at')::timestamptz);
      added := added + 1;
    end if;
  end loop;

  -- The cursor is the product's own text (it keeps microseconds) and only moves forward.
  select value->>'created_at' into v_newest
  from jsonb_array_elements(payload->'tickets')
  where nullif(value->>'created_at', '') is not null
  order by (value->>'created_at')::timestamptz desc limit 1;
  update business_os.support_sources s
  set cursor = case when v_newest is not null and (s.cursor is null or v_newest::timestamptz > s.cursor::timestamptz) then v_newest else s.cursor end,
      last_ok_at = now(),
      last_error = null
  where s.project_id = v_project;
  return added;
end;
$fn$;

-- What the tick still has to do: tickets waiting for a reply whose latest
-- message has no brief and draft yet (a failed attempt is not repeated; the
-- owner regenerates), and tickets the owners were not told about.
create function business_os.support_pending(max_prepare integer default 5)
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
    'prepare', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'project', x.slug, 'number', x.number, 'category', x.category, 'locale', x.locale, 'source', x.source, 'context', x.context,
        'messages', (select jsonb_agg(jsonb_build_object('id', m.id, 'direction', m.direction, 'body', m.body, 'createdAt', m.created_at) order by m.created_at)
                     from business_os.support_messages m where m.ticket_id = x.id and m.direction <> 'note' and m.delivery is distinct from 'failed')
      ) order by x.created_at)
      from (
        select t.*, p.slug
        from business_os.support_tickets t
        join business_os.projects p on p.id = t.project_id
        cross join lateral (
          select m.id from business_os.support_messages m
          where m.ticket_id = t.id and m.direction = 'in'
          order by m.created_at desc limit 1
        ) latest
        where t.organization_id = org_id
          and t.status in ('new', 'open')
          and not exists (select 1 from business_os.support_suggestions s where s.ticket_id = t.id and s.based_on_message_id = latest.id)
        order by t.created_at
        limit least(greatest(coalesce(max_prepare, 5), 0), 20)
      ) x
    ), '[]'::jsonb),
    'notify', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'project', x.slug, 'number', x.number, 'category', x.category,
        'plan', x.context->>'plan', 'preview', x.last_message_preview
      ) order by x.created_at)
      from (
        select t.*, p.slug
        from business_os.support_tickets t
        join business_os.projects p on p.id = t.project_id
        where t.organization_id = org_id and t.notified_at is null and t.status <> 'spam'
        order by t.created_at
        limit 20
      ) x
    ), '[]'::jsonb)
  );
end;
$fn$;

create function business_os.support_mark_notified(ticket_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $fn$
  update business_os.support_tickets set notified_at = now() where id = any(ticket_ids) and notified_at is null;
$fn$;

-- Stores a brief and draft and retires the ticket's earlier ones. payload:
--   {ticket_id, based_on_message_id, status ready|failed, brief{}, draft, citations[],
--    missing_facts[], needs_review, model, error}
create function business_os.support_suggestion_save(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.servers_org();
  v_ticket uuid := (payload->>'ticket_id')::uuid;
  saved business_os.support_suggestions%rowtype;
begin
  if not exists (select 1 from business_os.support_tickets t where t.id = v_ticket and t.organization_id = org_id) then
    raise exception 'support_ticket_missing' using errcode = '22023';
  end if;
  if payload->>'status' is null or payload->>'status' not in ('ready', 'failed') then
    raise exception 'support_suggestion_invalid' using errcode = '22023';
  end if;
  update business_os.support_suggestions s set status = 'stale'
  where s.ticket_id = v_ticket and s.status in ('ready', 'failed');
  insert into business_os.support_suggestions
    (ticket_id, organization_id, based_on_message_id, status, brief, draft, citations, missing_facts, needs_review, model, error)
  values (
    v_ticket, org_id, nullif(payload->>'based_on_message_id', '')::uuid, payload->>'status',
    case when jsonb_typeof(payload->'brief') = 'object' then payload->'brief' else null end,
    left(nullif(payload->>'draft', ''), 10000),
    coalesce((select array_agg(left(value, 200)) from jsonb_array_elements_text(case when jsonb_typeof(payload->'citations') = 'array' then payload->'citations' else '[]'::jsonb end) as value), '{}'),
    coalesce((select array_agg(left(value, 300)) from jsonb_array_elements_text(case when jsonb_typeof(payload->'missing_facts') = 'array' then payload->'missing_facts' else '[]'::jsonb end) as value), '{}'),
    coalesce((payload->>'needs_review')::boolean, true),
    left(nullif(payload->>'model', ''), 80),
    left(nullif(payload->>'error', ''), 300)
  )
  returning * into saved;
  return business_os.support_suggestion_json(saved);
end;
$fn$;

create function business_os.support_suggestion_json(s business_os.support_suggestions)
returns jsonb
language sql
immutable
set search_path = ''
as $fn$
  select jsonb_build_object(
    'id', s.id, 'status', s.status, 'basedOnMessageId', s.based_on_message_id, 'brief', s.brief, 'draft', s.draft,
    'citations', to_jsonb(s.citations), 'missingFacts', to_jsonb(s.missing_facts), 'needsReview', s.needs_review,
    'model', s.model, 'error', s.error, 'createdAt', s.created_at
  )
$fn$;

-- The knowledge base: notes in a folder and below it, newest first.
create function business_os.support_kb(folder_path text, max_rows integer default 200)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce(jsonb_agg(jsonb_build_object('title', n.title, 'folder', n.folder, 'body', n.body_md, 'updatedAt', n.updated_at) order by n.updated_at desc), '[]'::jsonb)
  from (
    select * from business_os.notes x
    where x.organization_id = business_os.servers_org()
      and folder_path <> ''
      and (x.folder = folder_path or left(x.folder, char_length(folder_path) + 1) = folder_path || '/')
    order by x.updated_at desc
    limit least(greatest(coalesce(max_rows, 200), 0), 500)
  ) n
$fn$;

/* ---------- Functions for members ---------- */

-- The queue of one product or all. view: needs_reply (new or open), answered,
-- closed, spam, all. Counts cover every ticket whatever the view and max_rows;
-- unread are tickets waiting for a reply that nobody has opened.
create function business_os.support_queue(actor_id uuid, target_slug text default null, view text default 'needs_reply', max_rows integer default 200)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_reader(actor_id);
  v_view text := coalesce(view, 'needs_reply');
begin
  if v_view not in ('needs_reply', 'answered', 'closed', 'spam', 'all') then
    raise exception 'support_view_invalid' using errcode = '22023';
  end if;
  return (
    with scoped as (
      select t.*, p.slug
      from business_os.support_tickets t
      join business_os.projects p on p.id = t.project_id
      where t.organization_id = org_id and (target_slug is null or p.slug = target_slug)
    )
    select jsonb_build_object(
      'counts', (select jsonb_build_object(
        'needs_reply', count(*) filter (where status in ('new', 'open')),
        'answered', count(*) filter (where status = 'answered'),
        'closed', count(*) filter (where status = 'closed'),
        'spam', count(*) filter (where status = 'spam'),
        'all', count(*),
        'unread', count(*) filter (where status in ('new', 'open') and seen_at is null)
      ) from scoped),
      'byProject', coalesce((
        select jsonb_object_agg(x.slug, jsonb_build_object('open', x.open, 'unread', x.unread))
        from (
          select slug, count(*) filter (where status in ('new', 'open')) as open,
                 count(*) filter (where status in ('new', 'open') and seen_at is null) as unread
          from scoped group by slug
        ) x
      ), '{}'::jsonb),
      'sources', coalesce((
        select jsonb_agg(jsonb_build_object('project', p.slug, 'lastRunAt', s.last_run_at, 'lastOkAt', s.last_ok_at, 'lastError', s.last_error) order by p.slug)
        from business_os.support_sources s
        join business_os.projects p on p.id = s.project_id
        where s.organization_id = org_id and (target_slug is null or p.slug = target_slug)
      ), '[]'::jsonb),
      'tickets', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', x.id, 'project', x.slug, 'number', x.number, 'createdAt', x.created_at, 'email', x.email, 'name', x.name,
          'category', x.category, 'locale', x.locale, 'source', x.source, 'status', x.status,
          'unread', x.status in ('new', 'open') and x.seen_at is null, 'plan', x.context->>'plan',
          'lastMessageAt', x.last_message_at, 'lastMessageDirection', x.last_message_direction, 'lastMessagePreview', x.last_message_preview
        ) order by x.last_message_at desc nulls last, x.created_at desc)
        from (
          select * from scoped s
          where v_view = 'all'
             or (v_view = 'needs_reply' and s.status in ('new', 'open'))
             or s.status = v_view
          order by s.last_message_at desc nulls last, s.created_at desc
          limit least(greatest(coalesce(max_rows, 200), 0), 500)
        ) x
      ), '[]'::jsonb)
    )
  );
end;
$fn$;

-- One ticket: its thread, the current brief and draft, the sender's other
-- tickets, and the sender's account when the product reported one.
create function business_os.support_ticket(actor_id uuid, ticket_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_reader(actor_id);
  t business_os.support_tickets%rowtype;
  v_slug text;
begin
  select x.* into t from business_os.support_tickets x where x.id = ticket_id and x.organization_id = org_id;
  if t.id is null then
    raise exception 'support_ticket_missing' using errcode = '22023';
  end if;
  select p.slug into v_slug from business_os.projects p where p.id = t.project_id;
  return jsonb_build_object(
    'ticket', jsonb_build_object(
      'id', t.id, 'project', v_slug, 'number', t.number, 'createdAt', t.created_at, 'email', t.email, 'name', t.name,
      'category', t.category, 'locale', t.locale, 'source', t.source, 'context', t.context, 'accountId', t.account_id,
      'status', t.status, 'seenAt', t.seen_at, 'lastMessageAt', t.last_message_at
    ),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'direction', m.direction, 'body', m.body, 'author', m.author, 'delivery', m.delivery, 'createdAt', m.created_at) order by m.created_at, m.id)
      from business_os.support_messages m where m.ticket_id = t.id
    ), '[]'::jsonb),
    'suggestion', (
      select business_os.support_suggestion_json(s)
      from business_os.support_suggestions s
      where s.ticket_id = t.id and s.status in ('ready', 'failed')
      order by s.created_at desc limit 1
    ),
    'others', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'number', o.number, 'createdAt', o.created_at, 'status', o.status, 'category', o.category, 'preview', o.last_message_preview) order by o.created_at desc)
      from (
        select * from business_os.support_tickets o
        where o.organization_id = org_id and o.project_id = t.project_id and lower(o.email) = lower(t.email) and o.id <> t.id
        order by o.created_at desc limit 20
      ) o
    ), '[]'::jsonb),
    'account', (
      select jsonb_build_object('id', a.external_id, 'email', a.email, 'provider', a.provider, 'plan', a.plan, 'status', a.status,
                                'billingProvider', a.billing_provider, 'createdAt', a.created_at, 'lastSignInAt', a.last_sign_in_at)
      from business_os.product_accounts a
      where a.project_id = t.project_id and (a.external_id = t.account_id or (t.account_id is null and lower(a.email) = lower(t.email)))
      order by (a.external_id = t.account_id) desc nulls last
      limit 1
    )
  );
end;
$fn$;

-- A writer opened the ticket: it stops counting as unread, and a new one becomes open.
create function business_os.support_seen(actor_id uuid, ticket_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_writer(actor_id);
begin
  update business_os.support_tickets t
  set seen_at = coalesce(t.seen_at, now()),
      status = case when t.status = 'new' then 'open' else t.status end
  where t.id = ticket_id and t.organization_id = org_id;
  if not found then
    raise exception 'support_ticket_missing' using errcode = '22023';
  end if;
end;
$fn$;

-- A writer sets a ticket's status. Audited.
create function business_os.support_status_save(actor_id uuid, ticket_id uuid, next_status text)
returns text
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_writer(actor_id);
  v_number bigint;
begin
  if next_status is null or next_status not in ('open', 'answered', 'closed', 'spam') then
    raise exception 'support_status_invalid' using errcode = '22023';
  end if;
  update business_os.support_tickets t
  set status = next_status, seen_at = coalesce(t.seen_at, now())
  where t.id = ticket_id and t.organization_id = org_id
  returning t.number into v_number;
  if v_number is null then
    raise exception 'support_ticket_missing' using errcode = '22023';
  end if;
  insert into business_os.identity_events (organization_id, actor_user_id, action, subject, reason)
  values (org_id, actor_id, 'update_support_ticket', 'ticket ' || v_number, next_status);
  return next_status;
end;
$fn$;

-- A writer adds an internal note to a ticket. Audited.
create function business_os.support_note_add(actor_id uuid, ticket_id uuid, body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_writer(actor_id);
  v_body text := btrim(coalesce(body, ''));
  v_number bigint;
  saved business_os.support_messages%rowtype;
begin
  if char_length(v_body) not between 1 and 5000 then
    raise exception 'support_body_invalid' using errcode = '22023';
  end if;
  select t.number into v_number from business_os.support_tickets t where t.id = ticket_id and t.organization_id = org_id;
  if v_number is null then
    raise exception 'support_ticket_missing' using errcode = '22023';
  end if;
  insert into business_os.support_messages (ticket_id, organization_id, direction, body, author)
  values (ticket_id, org_id, 'note', v_body, actor_id)
  returning * into saved;
  insert into business_os.identity_events (organization_id, actor_user_id, action, subject)
  values (org_id, actor_id, 'add_support_note', 'ticket ' || v_number);
  return jsonb_build_object('id', saved.id, 'createdAt', saved.created_at);
end;
$fn$;

-- Records a reply after the mail server answered. A sent reply marks the
-- ticket answered and its draft used; a failed one is kept in the thread and
-- changes nothing else. Audited either way.
create function business_os.support_reply_record(actor_id uuid, ticket_id uuid, body text, message_id text, delivery_state text, suggestion_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_writer(actor_id);
  v_body text := btrim(coalesce(body, ''));
  v_number bigint;
  saved business_os.support_messages%rowtype;
begin
  if char_length(v_body) not between 1 and 10000 then
    raise exception 'support_body_invalid' using errcode = '22023';
  end if;
  if delivery_state is null or delivery_state not in ('sent', 'failed') then
    raise exception 'support_delivery_invalid' using errcode = '22023';
  end if;
  select t.number into v_number from business_os.support_tickets t where t.id = ticket_id and t.organization_id = org_id;
  if v_number is null then
    raise exception 'support_ticket_missing' using errcode = '22023';
  end if;
  insert into business_os.support_messages (ticket_id, organization_id, direction, body, author, smtp_message_id, delivery)
  values (ticket_id, org_id, 'out', v_body, actor_id, left(nullif(message_id, ''), 300), delivery_state)
  returning * into saved;
  if delivery_state = 'sent' then
    update business_os.support_tickets t
    set status = 'answered', seen_at = coalesce(t.seen_at, now())
    where t.id = ticket_id;
    update business_os.support_suggestions s
    set status = case when s.id = suggestion_id then 'sent' else 'stale' end
    where s.ticket_id = support_reply_record.ticket_id and s.status in ('ready', 'failed');
  end if;
  insert into business_os.identity_events (organization_id, actor_user_id, action, subject, reason)
  values (org_id, actor_id, 'send_support_reply', 'ticket ' || v_number, delivery_state);
  return jsonb_build_object('id', saved.id, 'delivery', saved.delivery, 'createdAt', saved.created_at);
end;
$fn$;

revoke all on function business_os.support_message_touch() from public, anon, authenticated;
revoke all on function business_os.support_commit(jsonb) from public, anon, authenticated;
revoke all on function business_os.support_pending(integer) from public, anon, authenticated;
revoke all on function business_os.support_mark_notified(uuid[]) from public, anon, authenticated;
revoke all on function business_os.support_suggestion_save(jsonb) from public, anon, authenticated;
revoke all on function business_os.support_suggestion_json(business_os.support_suggestions) from public, anon, authenticated;
revoke all on function business_os.support_kb(text, integer) from public, anon, authenticated;
revoke all on function business_os.support_queue(uuid, text, text, integer) from public, anon, authenticated;
revoke all on function business_os.support_ticket(uuid, uuid) from public, anon, authenticated;
revoke all on function business_os.support_seen(uuid, uuid) from public, anon, authenticated;
revoke all on function business_os.support_status_save(uuid, uuid, text) from public, anon, authenticated;
revoke all on function business_os.support_note_add(uuid, uuid, text) from public, anon, authenticated;
revoke all on function business_os.support_reply_record(uuid, uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function business_os.support_commit(jsonb) to service_role;
grant execute on function business_os.support_pending(integer) to service_role;
grant execute on function business_os.support_mark_notified(uuid[]) to service_role;
grant execute on function business_os.support_suggestion_save(jsonb) to service_role;
grant execute on function business_os.support_suggestion_json(business_os.support_suggestions) to service_role;
grant execute on function business_os.support_kb(text, integer) to service_role;
grant execute on function business_os.support_queue(uuid, text, text, integer) to service_role;
grant execute on function business_os.support_ticket(uuid, uuid) to service_role;
grant execute on function business_os.support_seen(uuid, uuid) to service_role;
grant execute on function business_os.support_status_save(uuid, uuid, text) to service_role;
grant execute on function business_os.support_note_add(uuid, uuid, text) to service_role;
grant execute on function business_os.support_reply_record(uuid, uuid, text, text, text, uuid) to service_role;
