-- Support for every product, not only the first one:
--   tickets may come without a number (numbered here), without an address
--   (Telegram), with the product's own category, an earlier thread and status;
--   a ticket is answered on its channel (email or the product's Telegram bot);
--   the user's later messages join the thread (read from the mailbox, or
--   pulled from the product) and bring the ticket back to the queue;
--   files attached to a mail are kept with the message;
--   a ticket can be snoozed, and the queue can be searched.

alter table business_os.support_tickets
  alter column email drop not null,
  drop constraint support_tickets_category_check,
  drop constraint support_tickets_source_check,
  add constraint support_tickets_category_check check (char_length(category) between 1 and 40),
  add constraint support_tickets_source_check check (source in ('web', 'ios', 'android', 'telegram')),
  -- how a reply reaches the user
  add column channel text not null default 'email' check (channel in ('email', 'telegram')),
  add column snoozed_until timestamptz;

alter table business_os.support_messages
  -- the mail's Message-ID or the product's message id: the same message is stored once
  add column external_id text check (char_length(external_id) <= 300);

create unique index support_messages_external_idx on business_os.support_messages (ticket_id, external_id) where external_id is not null;
create index support_messages_smtp_idx on business_os.support_messages (smtp_message_id) where smtp_message_id is not null;

alter table business_os.support_sources
  -- created_at of the newest later message stored (products that report them)
  add column messages_cursor text check (char_length(messages_cursor) <= 40);

create table business_os.support_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references business_os.support_messages (id) on delete cascade,
  ticket_id uuid not null references business_os.support_tickets (id) on delete cascade,
  organization_id uuid not null references business_os.organizations (id),
  name text not null check (char_length(name) between 1 and 200),
  mime text not null check (char_length(mime) between 1 and 120),
  size_bytes bigint not null check (size_bytes >= 0),
  -- object in the documents bucket, under support/
  object_path text not null check (char_length(object_path) between 1 and 400),
  created_at timestamptz not null default now()
);

create index support_attachments_message_idx on business_os.support_attachments (message_id);

-- The support mailbox: where reading stopped.
create table business_os.support_mailbox (
  organization_id uuid primary key references business_os.organizations (id),
  uid_validity bigint,
  last_uid bigint not null default 0,
  -- the mail a failed run stopped at, and how many runs in a row stopped there
  failed_uid bigint,
  failed_count integer not null default 0,
  last_run_at timestamptz,
  last_ok_at timestamptz,
  last_error text check (char_length(last_error) <= 300)
);

alter table business_os.support_attachments enable row level security;
alter table business_os.support_attachments force row level security;
alter table business_os.support_mailbox enable row level security;
alter table business_os.support_mailbox force row level security;

create policy support_attachments_select on business_os.support_attachments
for select to authenticated using (business_os.is_active_member(organization_id));
create policy support_mailbox_select on business_os.support_mailbox
for select to authenticated using (business_os.is_active_member(organization_id));

revoke all on business_os.support_attachments, business_os.support_mailbox from public, anon, authenticated;
grant select on business_os.support_attachments, business_os.support_mailbox to authenticated, service_role;

/* ---------- Functions for the tick (service_role only) ---------- */

-- The user wrote again. Stored once per external id; the same words at the
-- same minute are the message already in the thread. The newest message of a
-- ticket that is not spam brings it back to the queue, unread, with its draft
-- retired and the owners told again. Returns the message id, or null when
-- nothing was added.
create function business_os.support_inbound_add(v_ticket uuid, v_external text, v_body text, v_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  t business_os.support_tickets%rowtype;
  v_text text := left(btrim(coalesce(v_body, '')), 10000);
  v_when timestamptz := coalesce(v_at, now());
  v_id uuid;
begin
  select x.* into t from business_os.support_tickets x where x.id = v_ticket for update;
  if t.id is null or v_text = '' then
    return null;
  end if;
  if exists (
    select 1 from business_os.support_messages m
    where m.ticket_id = v_ticket
      and ((v_external is not null and m.external_id = v_external)
        or (m.direction = 'in' and m.body = v_text and abs(extract(epoch from (m.created_at - v_when))) < 60))
  ) then
    return null;
  end if;
  insert into business_os.support_messages (ticket_id, organization_id, direction, body, external_id, created_at)
  values (v_ticket, t.organization_id, 'in', v_text, left(v_external, 300), v_when)
  returning id into v_id;
  if t.status <> 'spam' and (t.last_message_at is null or t.last_message_at <= v_when) then
    update business_os.support_tickets x
    set status = 'open', seen_at = null, snoozed_until = null, notified_at = null
    where x.id = v_ticket;
    update business_os.support_suggestions s set status = 'stale'
    where s.ticket_id = v_ticket and s.status in ('ready', 'failed');
  end if;
  return v_id;
end;
$fn$;

-- Stores one project's pull. payload:
--   project  project slug
--   ok       true when the pull succeeded
--   error    short reason when it failed; stored tickets are kept
--   tickets  new tickets: {id, number?, created_at, user_id, account_id?, email?, name, category,
--            message, locale, source, channel?, status?, history?[{direction, body, created_at}],
--            context?{}, page_url, app_version, os_version, device, plan, billing_provider}
--   backfill true on a product's first pull: its old tickets are being imported
-- A ticket already stored is left as it is. A ticket without a number takes
-- the project's next one. A ticket the product already answered or closed, or
-- one older than a day in a backfill, is stored without telling the owners.
-- Returns the number of tickets added.
create or replace function business_os.support_commit(payload jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.servers_org();
  v_project uuid;
  r jsonb;
  h jsonb;
  v_ticket uuid;
  v_newest text;
  v_at timestamptz;
  v_channel text;
  v_status text;
  v_last text;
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
      and (value->>'number' is null or (value->>'number') ~ '^\d{1,15}$')
      and nullif(value->>'created_at', '') is not null
      and (nullif(value->>'email', '') is null or char_length(value->>'email') between 3 and 320)
      and char_length(btrim(coalesce(value->>'message', ''))) >= 1
      and value->>'source' in ('web', 'ios', 'android', 'telegram')
      and coalesce(value->>'channel', 'email') in ('email', 'telegram')
    order by (value->>'created_at')::timestamptz
  loop
    v_ticket := null;
    v_at := (r->>'created_at')::timestamptz;
    v_channel := coalesce(r->>'channel', 'email');
    select value->>'direction' into v_last
    from jsonb_array_elements(case when jsonb_typeof(r->'history') = 'array' then r->'history' else '[]'::jsonb end) with ordinality as e(value, position)
    where value->>'direction' in ('in', 'out') and char_length(btrim(coalesce(value->>'body', ''))) >= 1
    order by position desc limit 1;
    v_status := case
      when r->>'status' in ('closed', 'spam') then r->>'status'
      when v_last = 'out' then 'answered'
      else 'new'
    end;
    insert into business_os.support_tickets
      (project_id, organization_id, external_id, number, created_at, email, name, category, locale, source, channel, context, account_id, status, seen_at, notified_at)
    values (
      v_project, org_id, r->>'id',
      coalesce((r->>'number')::bigint, (select coalesce(max(x.number), 0) + 1 from business_os.support_tickets x where x.project_id = v_project)),
      v_at, nullif(r->>'email', ''), left(nullif(r->>'name', ''), 200),
      left(coalesce(nullif(r->>'category', ''), 'other'), 40),
      left(nullif(r->>'locale', ''), 10), r->>'source', v_channel,
      -- the product's own short facts first, the fixed ones on top
      coalesce((
        select jsonb_object_agg(left(e.key, 40), left(e.value #>> '{}', 200))
        from (
          select * from jsonb_each(case when jsonb_typeof(r->'context') = 'object' then r->'context' else '{}'::jsonb end)
          where jsonb_typeof(value) in ('string', 'number', 'boolean') limit 20
        ) e
      ), '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
        'page_url', left(nullif(r->>'page_url', ''), 500),
        'app_version', left(nullif(r->>'app_version', ''), 80),
        'os_version', left(nullif(r->>'os_version', ''), 80),
        'device', left(nullif(r->>'device', ''), 80),
        'plan', left(nullif(r->>'plan', ''), 40),
        'billing_provider', left(nullif(r->>'billing_provider', ''), 40)
      )),
      left(coalesce(nullif(r->>'account_id', ''), nullif(r->>'user_id', '')), 80),
      v_status,
      case when v_status <> 'new' then now() end,
      case when v_status <> 'new' or (coalesce((payload->>'backfill')::boolean, false) and v_at < now() - interval '1 day') then now() end
    )
    on conflict (project_id, external_id) do nothing
    returning id into v_ticket;
    if v_ticket is not null then
      insert into business_os.support_messages (ticket_id, organization_id, direction, body, created_at)
      values (v_ticket, org_id, 'in', left(btrim(r->>'message'), 10000), v_at);
      for h in
        select value from jsonb_array_elements(case when jsonb_typeof(r->'history') = 'array' then r->'history' else '[]'::jsonb end) with ordinality as e(value, position)
        where value->>'direction' in ('in', 'out') and char_length(btrim(coalesce(value->>'body', ''))) >= 1
        order by position limit 200
      loop
        insert into business_os.support_messages (ticket_id, organization_id, direction, body, delivery, created_at)
        values (v_ticket, org_id, h->>'direction', left(btrim(h->>'body'), 10000),
                case when h->>'direction' = 'out' then 'sent' end,
                coalesce(nullif(h->>'created_at', '')::timestamptz, v_at));
      end loop;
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

-- Stores the later messages a product reports for its tickets. payload:
--   project   project slug
--   messages  [{id, ticket_id, created_at, body}] oldest first
-- The cursor moves only when every message found its ticket, so a message
-- that arrived before its ticket is asked for again. Returns the number added.
create function business_os.support_messages_commit(payload jsonb)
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
  missing boolean := false;
  added integer := 0;
begin
  select p.id into v_project
  from business_os.projects p
  join business_os.support_sources s on s.project_id = p.id
  where p.organization_id = org_id and p.slug = payload->>'project';
  if v_project is null then
    raise exception 'project_missing' using errcode = '22023';
  end if;
  if jsonb_typeof(payload->'messages') is distinct from 'array' then
    raise exception 'payload_invalid' using errcode = '22023';
  end if;
  for r in
    select value from jsonb_array_elements(payload->'messages')
    where char_length(coalesce(value->>'id', '')) between 1 and 200
      and nullif(value->>'created_at', '') is not null
      and char_length(btrim(coalesce(value->>'body', ''))) >= 1
    order by (value->>'created_at')::timestamptz
  loop
    select t.id into v_ticket from business_os.support_tickets t where t.project_id = v_project and t.external_id = r->>'ticket_id';
    if v_ticket is null then
      missing := true;
    elsif business_os.support_inbound_add(v_ticket, 'product:' || (r->>'id'), r->>'body', (r->>'created_at')::timestamptz) is not null then
      added := added + 1;
    end if;
    if not missing then
      v_newest := r->>'created_at';
    end if;
  end loop;
  update business_os.support_sources s
  set messages_cursor = case when v_newest is not null and (s.messages_cursor is null or v_newest::timestamptz > s.messages_cursor::timestamptz) then v_newest else s.messages_cursor end
  where s.project_id = v_project;
  return added;
end;
$fn$;

-- The ticket a mail answers: by the number in its subject, else by the
-- Message-ID of a reply it refers to. byReference says the mail refers to one
-- of that ticket's replies. Null when there is none.
create function business_os.support_mail_ticket(project_slug text, ticket_number bigint, message_ids text[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $fn$
  select jsonb_build_object('id', t.id, 'email', t.email, 'project', p.slug, 'number', t.number,
    'byReference', exists (select 1 from business_os.support_messages m where m.ticket_id = t.id and m.smtp_message_id = any(coalesce(message_ids, '{}'))))
  from business_os.support_tickets t
  join business_os.projects p on p.id = t.project_id
  where t.organization_id = business_os.servers_org()
    and t.channel = 'email'
    and ((project_slug is not null and p.slug = project_slug and t.number = ticket_number)
      or exists (select 1 from business_os.support_messages m where m.ticket_id = t.id and m.smtp_message_id = any(coalesce(message_ids, '{}'))))
  order by (p.slug = project_slug and t.number = ticket_number) desc nulls last
  limit 1
$fn$;

-- Stores a mail from the user. payload:
--   {ticket_id, external_id, body, created_at, attachments[{name, mime, size, path}]}
-- Returns the message id, or null when the mail was already stored.
create function business_os.support_inbound_record(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.servers_org();
  v_ticket uuid := (payload->>'ticket_id')::uuid;
  v_message uuid;
begin
  if not exists (select 1 from business_os.support_tickets t where t.id = v_ticket and t.organization_id = org_id) then
    raise exception 'support_ticket_missing' using errcode = '22023';
  end if;
  v_message := business_os.support_inbound_add(v_ticket, nullif(payload->>'external_id', ''), payload->>'body', nullif(payload->>'created_at', '')::timestamptz);
  if v_message is not null and jsonb_typeof(payload->'attachments') = 'array' then
    insert into business_os.support_attachments (message_id, ticket_id, organization_id, name, mime, size_bytes, object_path)
    select v_message, v_ticket, org_id, left(value->>'name', 200), left(value->>'mime', 120), (value->>'size')::bigint, value->>'path'
    from jsonb_array_elements(payload->'attachments')
    where char_length(coalesce(value->>'name', '')) >= 1 and char_length(coalesce(value->>'mime', '')) >= 1
      and (value->>'size') ~ '^\d{1,12}$' and char_length(coalesce(value->>'path', '')) between 1 and 400
    limit 5;
  end if;
  return v_message;
end;
$fn$;

create function business_os.support_mailbox_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $fn$
  select jsonb_build_object('uidValidity', m.uid_validity, 'lastUid', m.last_uid, 'failedUid', m.failed_uid, 'failedCount', m.failed_count)
  from business_os.support_mailbox m where m.organization_id = business_os.servers_org()
$fn$;

-- After a mailbox read. payload: {ok, error?, uid_validity?, last_uid?, failed_uid?}
-- failed_uid is the mail a failed run stopped at; stopping there again counts up.
create function business_os.support_mailbox_save(payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.servers_org();
begin
  insert into business_os.support_mailbox (organization_id, last_run_at)
  values (org_id, now())
  on conflict (organization_id) do update set last_run_at = now();
  if coalesce((payload->>'ok')::boolean, false) then
    update business_os.support_mailbox m
    set uid_validity = coalesce((payload->>'uid_validity')::bigint, m.uid_validity),
        last_uid = coalesce((payload->>'last_uid')::bigint, m.last_uid),
        last_ok_at = now(), last_error = null,
        failed_uid = case when (payload->>'last_uid')::bigint >= m.failed_uid then null else m.failed_uid end,
        failed_count = case when (payload->>'last_uid')::bigint >= m.failed_uid then 0 else m.failed_count end
    where m.organization_id = org_id;
  else
    update business_os.support_mailbox m
    set last_error = left(coalesce(nullif(payload->>'error', ''), 'mailbox_unavailable'), 300),
        failed_count = case when payload->>'failed_uid' is null then m.failed_count
                            when m.failed_uid = (payload->>'failed_uid')::bigint then m.failed_count + 1 else 1 end,
        failed_uid = coalesce((payload->>'failed_uid')::bigint, m.failed_uid)
    where m.organization_id = org_id;
  end if;
end;
$fn$;

-- As before; each ticket to prepare says how it is answered, and each to announce whether the user is writing again.
create or replace function business_os.support_pending(max_prepare integer default 5)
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
        'id', x.id, 'project', x.slug, 'number', x.number, 'category', x.category, 'locale', x.locale, 'source', x.source, 'channel', x.channel, 'context', x.context,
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
        order by t.last_message_at desc nulls last
        limit least(greatest(coalesce(max_prepare, 5), 0), 20)
      ) x
    ), '[]'::jsonb),
    'notify', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'project', x.slug, 'number', x.number, 'category', x.category,
        'plan', x.context->>'plan', 'preview', x.last_message_preview,
        'followUp', exists (select 1 from business_os.support_messages m where m.ticket_id = x.id and m.direction = 'out')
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

/* ---------- Functions for members ---------- */

-- The queue of one product or all. view: needs_reply (new or open, not
-- snoozed), snoozed, answered (waiting on the user), closed, spam, all.
-- search narrows the rows to a number, address, name or words of the thread;
-- sort 'oldest' puts the longest wait first. Counts cover every ticket
-- whatever the view, search and max_rows.
drop function business_os.support_queue(uuid, text, text, integer);
create function business_os.support_queue(actor_id uuid, target_slug text default null, view text default 'needs_reply', max_rows integer default 200, search text default null, sort text default 'recent')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_reader(actor_id);
  v_view text := coalesce(view, 'needs_reply');
  v_search text := nullif(btrim(coalesce(search, '')), '');
  v_like text;
  v_digits text;
begin
  if v_view not in ('needs_reply', 'snoozed', 'answered', 'closed', 'spam', 'all') then
    raise exception 'support_view_invalid' using errcode = '22023';
  end if;
  if v_search is not null then
    v_like := '%' || replace(replace(replace(left(v_search, 100), '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_digits := nullif(ltrim(regexp_replace(v_search, '\D', '', 'g'), '0'), '');
  end if;
  return (
    with scoped as (
      select t.*, p.slug,
             (t.status in ('new', 'open') and t.snoozed_until is not null and t.snoozed_until > now()) as snoozed
      from business_os.support_tickets t
      join business_os.projects p on p.id = t.project_id
      where t.organization_id = org_id and (target_slug is null or p.slug = target_slug)
    )
    select jsonb_build_object(
      'counts', (select jsonb_build_object(
        'needs_reply', count(*) filter (where status in ('new', 'open') and not snoozed),
        'snoozed', count(*) filter (where snoozed),
        'answered', count(*) filter (where status = 'answered'),
        'closed', count(*) filter (where status = 'closed'),
        'spam', count(*) filter (where status = 'spam'),
        'all', count(*),
        'unread', count(*) filter (where status in ('new', 'open') and not snoozed and seen_at is null)
      ) from scoped),
      'byProject', coalesce((
        select jsonb_object_agg(x.slug, jsonb_build_object('open', x.open, 'unread', x.unread))
        from (
          select slug, count(*) filter (where status in ('new', 'open') and not snoozed) as open,
                 count(*) filter (where status in ('new', 'open') and not snoozed and seen_at is null) as unread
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
          'category', x.category, 'locale', x.locale, 'source', x.source, 'channel', x.channel, 'status', x.status,
          'unread', x.status in ('new', 'open') and x.seen_at is null, 'plan', x.context->>'plan', 'snoozedUntil', case when x.snoozed then x.snoozed_until end,
          'lastMessageAt', x.last_message_at, 'lastMessageDirection', x.last_message_direction, 'lastMessagePreview', x.last_message_preview
        ) order by x.position)
        from (
          select s.*, row_number() over (
            order by case when sort = 'oldest' then s.last_message_at end asc nulls last, s.last_message_at desc nulls last, s.created_at desc
          ) as position
          from scoped s
          where (v_view = 'all'
             or (v_view = 'needs_reply' and s.status in ('new', 'open') and not s.snoozed)
             or (v_view = 'snoozed' and s.snoozed)
             or s.status = v_view)
            and (v_search is null
             or s.email ilike v_like or s.name ilike v_like or s.last_message_preview ilike v_like
             or (v_digits is not null and s.number::text = v_digits)
             or exists (select 1 from business_os.support_messages m where m.ticket_id = s.id and m.body ilike v_like))
          order by position
          limit least(greatest(coalesce(max_rows, 200), 0), 500)
        ) x
      ), '[]'::jsonb)
    )
  );
end;
$fn$;

-- One ticket: its thread with the files of each message, the current brief
-- and draft, the sender's other tickets, and the sender's account when the
-- product reported one.
create or replace function business_os.support_ticket(actor_id uuid, ticket_id uuid)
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
      'id', t.id, 'project', v_slug, 'externalId', t.external_id, 'number', t.number, 'createdAt', t.created_at, 'email', t.email, 'name', t.name,
      'category', t.category, 'locale', t.locale, 'source', t.source, 'channel', t.channel, 'context', t.context, 'accountId', t.account_id,
      'status', t.status, 'seenAt', t.seen_at, 'lastMessageAt', t.last_message_at,
      'snoozedUntil', case when t.status in ('new', 'open') and t.snoozed_until > now() then t.snoozed_until end
    ),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'direction', m.direction, 'body', m.body, 'author', m.author, 'delivery', m.delivery, 'createdAt', m.created_at,
        'attachments', coalesce((
          select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'mime', a.mime, 'size', a.size_bytes) order by a.created_at, a.id)
          from business_os.support_attachments a where a.message_id = m.id
        ), '[]'::jsonb)
      ) order by m.created_at, m.id)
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
        where o.organization_id = org_id and o.project_id = t.project_id and o.id <> t.id
          and (lower(o.email) = lower(t.email) or o.account_id = t.account_id)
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

-- Where a stored file lives, for a member who may read the ticket.
create function business_os.support_attachment(actor_id uuid, attachment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_reader(actor_id);
  found jsonb;
begin
  select jsonb_build_object('name', a.name, 'mime', a.mime, 'path', a.object_path) into found
  from business_os.support_attachments a where a.id = attachment_id and a.organization_id = org_id;
  if found is null then
    raise exception 'support_ticket_missing' using errcode = '22023';
  end if;
  return found;
end;
$fn$;

-- A writer sets a ticket's status, which also ends a snooze. Audited.
create or replace function business_os.support_status_save(actor_id uuid, ticket_id uuid, next_status text)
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
  set status = next_status, seen_at = coalesce(t.seen_at, now()), snoozed_until = null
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

-- A writer puts a ticket aside until a time, or back (null). Only a ticket
-- waiting for a reply can be put aside, for at most 90 days.
create function business_os.support_snooze(actor_id uuid, ticket_id uuid, until timestamptz)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_writer(actor_id);
  v_number bigint;
begin
  if until is not null and (until <= now() or until > now() + interval '90 days') then
    raise exception 'support_status_invalid' using errcode = '22023';
  end if;
  update business_os.support_tickets t
  set snoozed_until = until,
      seen_at = coalesce(t.seen_at, now()),
      status = case when t.status = 'new' then 'open' else t.status end
  where t.id = ticket_id and t.organization_id = org_id and (until is null or t.status in ('new', 'open'))
  returning t.number into v_number;
  if v_number is null then
    raise exception 'support_ticket_missing' using errcode = '22023';
  end if;
  insert into business_os.identity_events (organization_id, actor_user_id, action, subject, reason)
  values (org_id, actor_id, 'update_support_ticket', 'ticket ' || v_number, case when until is null then 'unsnoozed' else 'snoozed' end);
  return until;
end;
$fn$;

revoke all on function business_os.support_inbound_add(uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function business_os.support_messages_commit(jsonb) from public, anon, authenticated;
revoke all on function business_os.support_mail_ticket(text, bigint, text[]) from public, anon, authenticated;
revoke all on function business_os.support_inbound_record(jsonb) from public, anon, authenticated;
revoke all on function business_os.support_mailbox_state() from public, anon, authenticated;
revoke all on function business_os.support_mailbox_save(jsonb) from public, anon, authenticated;
revoke all on function business_os.support_queue(uuid, text, text, integer, text, text) from public, anon, authenticated;
revoke all on function business_os.support_attachment(uuid, uuid) from public, anon, authenticated;
revoke all on function business_os.support_snooze(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function business_os.support_inbound_add(uuid, text, text, timestamptz) to service_role;
grant execute on function business_os.support_messages_commit(jsonb) to service_role;
grant execute on function business_os.support_mail_ticket(text, bigint, text[]) to service_role;
grant execute on function business_os.support_inbound_record(jsonb) to service_role;
grant execute on function business_os.support_mailbox_state() to service_role;
grant execute on function business_os.support_mailbox_save(jsonb) to service_role;
grant execute on function business_os.support_queue(uuid, text, text, integer, text, text) to service_role;
grant execute on function business_os.support_attachment(uuid, uuid) to service_role;
grant execute on function business_os.support_snooze(uuid, uuid, timestamptz) to service_role;
