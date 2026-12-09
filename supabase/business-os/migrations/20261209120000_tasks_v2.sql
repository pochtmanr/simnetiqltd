-- Tasks v2: a named person (or the agent) per task, priority, a checklist,
-- repeating tasks and links to a note or a file.
-- The old app keeps working on this schema: function signatures are unchanged
-- and assignee 'owner' still means "for the owner".

/* ---------- Columns ---------- */

alter table business_os.tasks
  add column assignee_user_id uuid references auth.users (id),
  add column priority text not null default 'none' check (priority in ('none', 'low', 'high', 'urgent')),
  add column checklist jsonb not null default '[]'::jsonb
    check (jsonb_typeof(checklist) = 'array' and jsonb_array_length(checklist) <= 50),
  add column recurrence jsonb check (recurrence is null or jsonb_typeof(recurrence) = 'object'),
  add column recurred_from uuid references business_os.tasks (id) on delete set null,
  add column note_id uuid references business_os.notes (id) on delete set null,
  add column document_id uuid references business_os.documents (id) on delete set null,
  add constraint tasks_agent_has_no_user check (assignee <> 'agent' or assignee_user_id is null),
  add constraint tasks_recurrence_needs_due check (recurrence is null or due_on is not null);

-- Completing a repeating task twice (done, reopened, done) never makes two copies.
create unique index tasks_recurred_from_key on business_os.tasks (recurred_from) where recurred_from is not null;
create index tasks_org_assignee_idx on business_os.tasks (organization_id, assignee_user_id) where status in ('open', 'doing');

-- Existing "for the owner" tasks get the organisation's owner as the person.
update business_os.tasks t
set assignee_user_id = (
  select m.user_id from business_os.memberships m
  where m.organization_id = t.organization_id and m.role = 'owner' and m.revoked_at is null
  order by m.created_at
  limit 1
)
where t.assignee = 'owner' and t.assignee_user_id is null;

/* ---------- Repeat rule: {freq: daily|weekly|monthly|yearly, interval: 1..99, day: 1..31} ---------- */

-- The first date of the series after `after`, stepping from `due`. Months keep the original
-- day, so a task on the 31st lands on the 28th in February and back on the 31st in March.
create function business_os.next_task_due(due date, rule jsonb, after date)
returns date
language plpgsql
immutable
set search_path = ''
as $fn$
declare
  freq text := rule ->> 'freq';
  step integer;
  day_n integer;
  months integer := 0;
  next_on date := due;
  base_month integer;
  n integer := 0;
begin
  if due is null or jsonb_typeof(rule -> 'interval') is distinct from 'number' then
    raise exception 'task_recurrence_invalid' using errcode = '22023';
  end if;
  step := (rule ->> 'interval')::integer;
  if freq is null or freq not in ('daily', 'weekly', 'monthly', 'yearly') or step not between 1 and 99 then
    raise exception 'task_recurrence_invalid' using errcode = '22023';
  end if;
  day_n := coalesce((rule ->> 'day')::integer, extract(day from due)::integer);
  if day_n not between 1 and 31 then
    raise exception 'task_recurrence_invalid' using errcode = '22023';
  end if;
  base_month := extract(year from due)::integer * 12 + extract(month from due)::integer - 1;
  -- Days and weeks are a fixed length: jump straight past `after` so a long-overdue task can still close.
  if freq in ('daily', 'weekly') then
    step := step * (case when freq = 'weekly' then 7 else 1 end);
    return due + step * (greatest(after - due, -1) / step + 1);
  end if;
  loop
    n := n + 1;
    if n > 1000 then
      raise exception 'task_recurrence_invalid' using errcode = '22023';
    end if;
    if freq = 'daily' then
      next_on := next_on + step;
    elsif freq = 'weekly' then
      next_on := next_on + step * 7;
    else
      months := months + step * (case when freq = 'yearly' then 12 else 1 end);
      next_on := business_os.clamp_civil_date((base_month + months) / 12, (base_month + months) % 12 + 1, day_n);
    end if;
    exit when next_on > after;
  end loop;
  return next_on;
end;
$fn$;

/* ---------- JSON shape ---------- */

create or replace function business_os.task_json(t business_os.tasks)
returns jsonb
language sql
stable
set search_path = ''
as $fn$
  select jsonb_build_object(
    'id', t.id,
    'title', t.title,
    'notes', t.notes,
    'dueOn', t.due_on,
    'status', t.status,
    'assignee', t.assignee,
    'assigneeUserId', t.assignee_user_id,
    'priority', t.priority,
    'checklist', t.checklist,
    'recurrence', t.recurrence,
    'recurredFrom', t.recurred_from,
    'projectSlug', (select p.slug from business_os.projects p where p.id = t.project_id),
    'noteId', t.note_id,
    'noteTitle', (select n.title from business_os.notes n where n.id = t.note_id),
    'documentId', t.document_id,
    'documentTitle', (select d.title from business_os.documents d where d.id = t.document_id),
    'createdAt', t.created_at,
    'updatedAt', t.updated_at,
    'completedAt', t.completed_at
  );
$fn$;

/* ---------- Save ---------- */

-- Creates a task, or updates the one named by payload.id. Only the keys sent are changed on update.
-- Completing a repeating task creates the next one and returns it under "next".
-- Two people editing one checklist at the same time: the last save wins.
create or replace function business_os.save_task(actor_id uuid, payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid;
  org_tz text;
  t business_os.tasks;
  spawned business_os.tasks;
  prev_status text;
  next_title text;
  next_status text;
  next_assignee text;
  next_project uuid;
  next_user uuid;
  next_priority text;
  item jsonb;
  item_id text;
  item_text text;
  items jsonb := '[]'::jsonb;
  rule jsonb;
  link_id uuid;
begin
  org_id := business_os.assert_operations_writer(actor_id);

  if nullif(payload ->> 'id', '') is not null then
    select * into t from business_os.tasks x
    where x.id = (payload ->> 'id')::uuid and x.organization_id = org_id
    for update;
    if t.id is null then
      raise exception 'task_missing' using errcode = '22023';
    end if;
  else
    t.organization_id := org_id;
    t.status := 'open';
    t.assignee := 'owner';
    t.assignee_user_id := actor_id;
    t.priority := 'none';
    t.checklist := '[]'::jsonb;
    t.created_by := actor_id;
  end if;
  prev_status := t.status;

  if payload ? 'title' or t.id is null then
    next_title := btrim(coalesce(payload ->> 'title', ''));
    if char_length(next_title) not between 1 and 200 then
      raise exception 'task_title_invalid' using errcode = '22023';
    end if;
    t.title := next_title;
  end if;
  if payload ? 'notes' then
    t.notes := nullif(payload ->> 'notes', '');
    if char_length(t.notes) > 5000 then
      raise exception 'task_notes_invalid' using errcode = '22023';
    end if;
    perform business_os.reject_secret_notes(t.notes);
  end if;
  if payload ? 'due_on' then
    begin
      t.due_on := business_os.parse_date(nullif(payload ->> 'due_on', ''));
    exception when others then
      raise exception 'task_date_invalid' using errcode = '22023';
    end;
  end if;
  if payload ? 'status' then
    next_status := payload ->> 'status';
    if next_status is null or next_status not in ('open', 'doing', 'done', 'cancelled') then
      raise exception 'task_status_invalid' using errcode = '22023';
    end if;
    if next_status = 'done' and t.status is distinct from 'done' then
      t.completed_at := clock_timestamp();
    elsif next_status <> 'done' then
      t.completed_at := null;
    end if;
    t.status := next_status;
  end if;

  -- Who: 'agent', or a person. 'owner' alone means the organisation's owner (the old meaning).
  if payload ? 'assignee' then
    next_assignee := payload ->> 'assignee';
    if next_assignee is null or next_assignee not in ('owner', 'agent') then
      raise exception 'task_assignee_invalid' using errcode = '22023';
    end if;
    t.assignee := next_assignee;
    if next_assignee = 'agent' then
      t.assignee_user_id := null;
    elsif not (payload ? 'assignee_user_id' or payload ? 'assignee_email') then
      select m.user_id into t.assignee_user_id from business_os.memberships m
      where m.organization_id = org_id and m.role = 'owner' and m.revoked_at is null
      order by m.created_at
      limit 1;
    end if;
  end if;
  if payload ? 'assignee_user_id' or payload ? 'assignee_email' then
    next_user := null;
    if payload ? 'assignee_email' and nullif(btrim(payload ->> 'assignee_email'), '') is not null then
      select m.user_id into next_user from business_os.memberships m
      join auth.users u on u.id = m.user_id
      where m.organization_id = org_id and m.revoked_at is null and lower(u.email) = lower(btrim(payload ->> 'assignee_email'));
      if next_user is null then
        raise exception 'task_assignee_invalid' using errcode = '22023';
      end if;
    elsif nullif(payload ->> 'assignee_user_id', '') is not null then
      begin
        next_user := (payload ->> 'assignee_user_id')::uuid;
      exception when others then
        raise exception 'task_assignee_invalid' using errcode = '22023';
      end;
      if not exists (
        select 1 from business_os.memberships m
        where m.organization_id = org_id and m.user_id = next_user and m.revoked_at is null
      ) then
        raise exception 'task_assignee_invalid' using errcode = '22023';
      end if;
    end if;
    t.assignee := 'owner';
    t.assignee_user_id := next_user;
  end if;

  if payload ? 'priority' then
    next_priority := payload ->> 'priority';
    if next_priority is null or next_priority not in ('none', 'low', 'high', 'urgent') then
      raise exception 'task_priority_invalid' using errcode = '22023';
    end if;
    t.priority := next_priority;
  end if;

  if payload ? 'checklist' then
    if jsonb_typeof(payload -> 'checklist') is distinct from 'array' or jsonb_array_length(payload -> 'checklist') > 50 then
      raise exception 'task_checklist_invalid' using errcode = '22023';
    end if;
    for item in select e from jsonb_array_elements(payload -> 'checklist') e loop
      if jsonb_typeof(item) is distinct from 'object' then
        raise exception 'task_checklist_invalid' using errcode = '22023';
      end if;
      item_id := coalesce(nullif(item ->> 'id', ''), substr(md5(random()::text), 1, 8));
      item_text := btrim(coalesce(item ->> 'text', ''));
      if item_id !~ '^[a-z0-9]{1,16}$' or char_length(item_text) not between 1 and 200
         or (item ? 'done' and jsonb_typeof(item -> 'done') is distinct from 'boolean') then
        raise exception 'task_checklist_invalid' using errcode = '22023';
      end if;
      items := items || jsonb_build_array(jsonb_build_object('id', item_id, 'text', item_text, 'done', coalesce((item ->> 'done')::boolean, false)));
    end loop;
    t.checklist := items;
  end if;

  if payload ? 'project_slug' then
    if nullif(payload ->> 'project_slug', '') is null then
      t.project_id := null;
    else
      select p.id into next_project from business_os.projects p
      where p.organization_id = org_id and p.slug = payload ->> 'project_slug';
      if next_project is null then
        raise exception 'task_project_invalid' using errcode = '22023';
      end if;
      t.project_id := next_project;
    end if;
  end if;

  if payload ? 'note_id' then
    if nullif(payload ->> 'note_id', '') is null then
      t.note_id := null;
    else
      begin
        link_id := (payload ->> 'note_id')::uuid;
      exception when others then
        raise exception 'task_link_invalid' using errcode = '22023';
      end;
      if not exists (select 1 from business_os.notes n where n.id = link_id and n.organization_id = org_id) then
        raise exception 'task_link_invalid' using errcode = '22023';
      end if;
      t.note_id := link_id;
    end if;
  end if;
  if payload ? 'document_id' then
    if nullif(payload ->> 'document_id', '') is null then
      t.document_id := null;
    else
      begin
        link_id := (payload ->> 'document_id')::uuid;
      exception when others then
        raise exception 'task_link_invalid' using errcode = '22023';
      end;
      if not exists (
        select 1 from business_os.documents d
        where d.id = link_id and d.organization_id = org_id and d.upload_status <> 'orphaned'
      ) then
        raise exception 'task_link_invalid' using errcode = '22023';
      end if;
      t.document_id := link_id;
    end if;
  end if;

  if payload ? 'recurrence' then
    rule := payload -> 'recurrence';
    if rule is null or jsonb_typeof(rule) = 'null' then
      t.recurrence := null;
    else
      if jsonb_typeof(rule) is distinct from 'object' or t.due_on is null then
        raise exception 'task_recurrence_invalid' using errcode = '22023';
      end if;
      rule := jsonb_build_object(
        'freq', rule -> 'freq',
        'interval', coalesce(rule -> 'interval', '1'::jsonb),
        'day', coalesce(rule -> 'day', to_jsonb(extract(day from t.due_on)::integer))
      );
      perform business_os.next_task_due(t.due_on, rule, t.due_on); -- validates the rule
      t.recurrence := rule;
    end if;
  end if;
  -- Moving the due date moves the series with it: monthly and yearly copies follow the new day.
  if payload ? 'due_on' and not payload ? 'recurrence' and t.recurrence is not null and t.due_on is not null then
    t.recurrence := jsonb_set(t.recurrence, '{day}', to_jsonb(extract(day from t.due_on)::integer));
  end if;
  if t.recurrence is not null and t.due_on is null then
    raise exception 'task_recurrence_invalid' using errcode = '22023';
  end if;

  if t.id is null then
    insert into business_os.tasks (organization_id, project_id, title, notes, due_on, status, assignee, assignee_user_id,
      priority, checklist, recurrence, note_id, document_id, created_by, completed_at)
    values (t.organization_id, t.project_id, t.title, t.notes, t.due_on, t.status, t.assignee, t.assignee_user_id,
      t.priority, t.checklist, t.recurrence, t.note_id, t.document_id, t.created_by, t.completed_at)
    returning * into t;
    prev_status := null;
  else
    update business_os.tasks x
    set project_id = t.project_id, title = t.title, notes = t.notes, due_on = t.due_on, status = t.status,
        assignee = t.assignee, assignee_user_id = t.assignee_user_id, priority = t.priority, checklist = t.checklist,
        recurrence = t.recurrence, note_id = t.note_id, document_id = t.document_id,
        completed_at = t.completed_at, updated_at = clock_timestamp()
    where x.id = t.id
    returning * into t;
  end if;

  if t.status = 'done' and prev_status is distinct from 'done' and t.recurrence is not null then
    select o.timezone into org_tz from business_os.organizations o where o.id = org_id;
    insert into business_os.tasks (organization_id, project_id, title, notes, due_on, status, assignee, assignee_user_id,
      priority, checklist, recurrence, note_id, document_id, recurred_from, created_by)
    values (t.organization_id, t.project_id, t.title, t.notes,
      business_os.next_task_due(t.due_on, t.recurrence, (clock_timestamp() at time zone coalesce(org_tz, 'UTC'))::date),
      'open', t.assignee, t.assignee_user_id, t.priority,
      (select coalesce(jsonb_agg(e || '{"done": false}'::jsonb), '[]'::jsonb) from jsonb_array_elements(t.checklist) e),
      t.recurrence, t.note_id, t.document_id, t.id, actor_id)
    on conflict (recurred_from) where recurred_from is not null do nothing
    returning * into spawned;
  end if;

  return business_os.task_json(t)
    || case when spawned.id is not null then jsonb_build_object('next', business_os.task_json(spawned)) else '{}'::jsonb end;
end;
$fn$;

/* ---------- List ---------- */

-- Every open and in-progress task, plus the 100 most recently closed when asked.
-- Order: open first, by due date, then priority, then newest.
create or replace function business_os.list_tasks(actor_id uuid, include_closed boolean default false)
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
    select jsonb_agg(business_os.task_json(x) order by
      (x.status in ('done', 'cancelled')),
      x.due_on nulls last,
      case x.priority when 'urgent' then 3 when 'high' then 2 when 'low' then 1 else 0 end desc,
      x.created_at desc)
    from (
      select * from business_os.tasks t
      where t.organization_id = org_id and t.status in ('open', 'doing')
      union all
      (
        select * from business_os.tasks t
        where include_closed and t.organization_id = org_id and t.status in ('done', 'cancelled')
        order by coalesce(t.completed_at, t.updated_at) desc
        limit 100
      )
    ) x
  ), '[]'::jsonb);
end;
$fn$;

/* ---------- Grants: service_role only ---------- */

do $do$
declare
  fn regprocedure;
begin
  foreach fn in array array[
    'business_os.next_task_due(date, jsonb, date)'::regprocedure,
    'business_os.task_json(business_os.tasks)'::regprocedure,
    'business_os.save_task(uuid, jsonb)'::regprocedure,
    'business_os.list_tasks(uuid, boolean)'::regprocedure
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end;
$do$;
