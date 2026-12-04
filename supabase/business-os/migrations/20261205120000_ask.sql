-- Ask: conversations with Claude about the company's notes, files, figures and servers.
-- Each person sees only their own threads. Rows are written and read only through the
-- functions below (service role), so there are no table grants for signed-in users.
-- The answer itself is produced by the app (lib/business-os/ask); until an API key is
-- set the app stores the question and an assistant row with status 'not_configured'.

create table business_os.ask_threads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references business_os.organizations (id),
  created_by uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index ask_threads_owner_idx on business_os.ask_threads (organization_id, created_by, updated_at desc);

create table business_os.ask_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references business_os.organizations (id),
  thread_id uuid not null references business_os.ask_threads (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  body text not null default '' check (char_length(body) <= 100000),
  status text not null default 'ok' check (status in ('ok', 'not_configured', 'failed', 'stopped')),
  scopes text[] not null default '{}' check (scopes <@ array['notes', 'files', 'money', 'servers']),
  sources jsonb not null default '[]' check (jsonb_typeof(sources) = 'array'),
  usage jsonb check (usage is null or jsonb_typeof(usage) = 'object'),
  model text check (model is null or char_length(model) <= 80),
  created_at timestamptz not null default now()
);

create index ask_messages_thread_idx on business_os.ask_messages (thread_id, created_at);

alter table business_os.ask_threads enable row level security;
alter table business_os.ask_threads force row level security;
alter table business_os.ask_messages enable row level security;
alter table business_os.ask_messages force row level security;
revoke all on business_os.ask_threads, business_os.ask_messages from public, anon, authenticated;

-- The actor's threads, newest first, with the message count.
create function business_os.ask_list_threads(actor_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  org_id uuid;
begin
  org_id := business_os.assert_operations_reader(actor_id);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'updatedAt', t.updated_at, 'messages', (
      select count(*) from business_os.ask_messages m where m.thread_id = t.id
    )) order by t.updated_at desc)
    from (
      select * from business_os.ask_threads t
      where t.organization_id = org_id and t.created_by = actor_id
      order by t.updated_at desc
      limit 200
    ) t
  ), '[]'::jsonb);
end;
$fn$;

-- One thread with its messages, oldest first.
create function business_os.ask_get_thread(actor_id uuid, p_thread_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  org_id uuid;
  thread business_os.ask_threads%rowtype;
begin
  org_id := business_os.assert_operations_reader(actor_id);
  select * into thread from business_os.ask_threads t
  where t.id = p_thread_id and t.organization_id = org_id and t.created_by = actor_id;
  if thread.id is null then
    raise exception 'thread_missing' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'id', thread.id,
    'title', thread.title,
    'updatedAt', thread.updated_at,
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'role', m.role, 'body', m.body, 'status', m.status, 'scopes', to_jsonb(m.scopes),
        'sources', m.sources, 'usage', m.usage, 'model', m.model, 'createdAt', m.created_at
      ) order by m.created_at, m.id)
      from business_os.ask_messages m where m.thread_id = thread.id
    ), '[]'::jsonb)
  );
end;
$fn$;

-- Adds a message. Without thread_id a new thread is started, titled from the question.
create function business_os.ask_add_message(actor_id uuid, payload jsonb)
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
  if not v_scopes <@ array['notes', 'files', 'money', 'servers'] then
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

create function business_os.ask_rename_thread(actor_id uuid, p_thread_id uuid, p_title text)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid;
begin
  org_id := business_os.assert_operations_reader(actor_id);
  if p_title is null or char_length(btrim(p_title)) not between 1 and 120 then
    raise exception 'title_invalid' using errcode = '22023';
  end if;
  update business_os.ask_threads t set title = btrim(p_title), updated_at = now()
  where t.id = p_thread_id and t.organization_id = org_id and t.created_by = actor_id;
  if not found then
    raise exception 'thread_missing' using errcode = '42501';
  end if;
end;
$fn$;

create function business_os.ask_delete_thread(actor_id uuid, p_thread_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid;
begin
  org_id := business_os.assert_operations_reader(actor_id);
  delete from business_os.ask_threads t
  where t.id = p_thread_id and t.organization_id = org_id and t.created_by = actor_id;
  if not found then
    raise exception 'thread_missing' using errcode = '42501';
  end if;
end;
$fn$;

revoke all on function business_os.ask_list_threads(uuid) from public, anon, authenticated;
revoke all on function business_os.ask_get_thread(uuid, uuid) from public, anon, authenticated;
revoke all on function business_os.ask_add_message(uuid, jsonb) from public, anon, authenticated;
revoke all on function business_os.ask_rename_thread(uuid, uuid, text) from public, anon, authenticated;
revoke all on function business_os.ask_delete_thread(uuid, uuid) from public, anon, authenticated;
grant execute on function business_os.ask_list_threads(uuid) to service_role;
grant execute on function business_os.ask_get_thread(uuid, uuid) to service_role;
grant execute on function business_os.ask_add_message(uuid, jsonb) to service_role;
grant execute on function business_os.ask_rename_thread(uuid, uuid, text) to service_role;
grant execute on function business_os.ask_delete_thread(uuid, uuid) to service_role;

-- On the self-hosted database the role running migrations is not the one that owns the
-- existing functions, and assert_operations_reader revokes execute from public
-- (see 20261204130000_sync_function_owner.sql). Give the new tables and functions the
-- same owner as the notes functions so the call chain works.
do $$
declare
  owner_name text;
begin
  select pg_get_userbyid(p.proowner) into owner_name
  from pg_proc p
  where p.oid = 'business_os.save_note(uuid, jsonb)'::regprocedure;

  execute format('alter table business_os.ask_threads owner to %I', owner_name);
  execute format('alter table business_os.ask_messages owner to %I', owner_name);
  execute format('alter function business_os.ask_list_threads(uuid) owner to %I', owner_name);
  execute format('alter function business_os.ask_get_thread(uuid, uuid) owner to %I', owner_name);
  execute format('alter function business_os.ask_add_message(uuid, jsonb) owner to %I', owner_name);
  execute format('alter function business_os.ask_rename_thread(uuid, uuid, text) owner to %I', owner_name);
  execute format('alter function business_os.ask_delete_thread(uuid, uuid) owner to %I', owner_name);
end;
$$;
