-- Sync observability and per-dataset scheduling.
--
-- Why: on 1 Dec the Doppler dataset analytics/gsc_dimension_rows was mid-paging
-- when the month rolled over. Its cursor was bound to the November window, the
-- worker asked for December with it, and the source refused every attempt. The
-- claim always picked the dataset with the oldest commit, so that one dataset
-- ran on every tick and the other twelve stopped for three days. The runs list
-- showed only "source_status" and a never-ending "Running" row per tick.
--
-- What changes:
-- * A run row is opened at claim and closed by whatever ends the tick (one row
--   per tick, not two). It keeps the HTTP status, duration and request path.
-- * Each dataset has its own failure count, backoff and last error. A failing
--   dataset waits; the rest keep running. The connection only backs off for
--   failures that affect the whole source.
-- * A cursor remembers the window it was minted for, so the worker can drop it
--   when the window moves.
-- * Paged snapshot datasets collect every page's rows and store them together
--   when the last page arrives (they used to keep only the last page).
-- * Source health is derived from the datasets, so one dataset's success no
--   longer erases another's error.
-- * State for Telegram alerts lives on source_health.

-- ---------------------------------------------------------------- columns

alter table business_os.sync_runs drop constraint sync_runs_status_check;
alter table business_os.sync_runs add constraint sync_runs_status_check
  check (status in ('leased', 'committed', 'failed', 'quarantined', 'resync', 'abandoned'));
alter table business_os.sync_runs drop constraint sync_runs_error_detail_check;
alter table business_os.sync_runs add constraint sync_runs_error_detail_check
  check (error_detail is null or char_length(error_detail) <= 1000);
alter table business_os.sync_runs
  add column http_status integer check (http_status is null or http_status between 100 and 599),
  add column duration_ms integer check (duration_ms is null or duration_ms >= 0),
  add column request_path text check (request_path is null or char_length(request_path) <= 600);

create index sync_runs_dataset_idx
  on business_os.sync_runs (connection_id, endpoint, started_at desc);

alter table business_os.sync_cursors
  add column failure_count integer not null default 0 check (failure_count >= 0),
  add column failing_since timestamptz,
  add column next_attempt_at timestamptz,
  add column last_attempt_at timestamptz,
  add column last_success_at timestamptz,
  add column last_error_code text check (last_error_code is null or last_error_code ~ '^[a-z0-9_]{1,64}$'),
  add column last_error_detail text check (last_error_detail is null or char_length(last_error_detail) <= 1000),
  add column last_error_at timestamptz,
  add column cursor_from timestamptz,
  add column cursor_to timestamptz,
  add column pending_rows jsonb;

update business_os.sync_cursors set last_success_at = last_committed_at where last_committed_at is not null;

alter table business_os.source_health
  add column last_error_detail text,
  add column failing_datasets integer not null default 0,
  add column alerted_status text check (alerted_status is null or alerted_status in ('ok', 'failing', 'stale')),
  add column alerted_at timestamptz;

-- Every tick so far left an extra 'leased' row next to its real result.
delete from business_os.sync_runs
where status = 'leased'
  and started_at < clock_timestamp() - interval '10 minutes';

-- ---------------------------------------------------------------- helpers

create or replace function business_os.touch_source_health(
  target uuid,
  org_id uuid,
  next_status text,
  error_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  conn business_os.source_connections%rowtype;
  failing integer;
  last_ok timestamptz;
  oldest timestamptz;
  err record;
  derived text;
begin
  select * into conn from business_os.source_connections where id = target;

  select
    count(*) filter (where c.failure_count > 0),
    max(c.last_success_at),
    min(c.covered_through)
  into failing, last_ok, oldest
  from business_os.sync_cursors c
  where c.connection_id = target
    and c.endpoint = any (coalesce(conn.enabled_datasets, '{}'::text[]));

  select c.last_error_code, c.last_error_detail, c.last_error_at into err
  from business_os.sync_cursors c
  where c.connection_id = target
    and c.endpoint = any (coalesce(conn.enabled_datasets, '{}'::text[]))
    and c.failure_count > 0
  order by c.last_error_at desc nulls last
  limit 1;

  derived := case
    when next_status = 'unconfigured' then 'unconfigured'
    when coalesce(conn.failure_count, 0) > 0 then 'outage'
    when failing > 0 then 'degraded'
    else 'ok'
  end;

  insert into business_os.source_health (
    connection_id, organization_id, status, last_success_at, last_error_code, last_error_detail,
    last_error_at, lag_seconds, failing_datasets
  ) values (
    target,
    org_id,
    derived,
    last_ok,
    case when derived = 'outage' then coalesce(err.last_error_code, error_code) else err.last_error_code end,
    err.last_error_detail,
    err.last_error_at,
    case
      when oldest is null then null
      else greatest(0, floor(extract(epoch from clock_timestamp() - oldest)))::integer
    end,
    coalesce(failing, 0)
  )
  on conflict on constraint source_health_pkey do update set
    status = excluded.status,
    last_success_at = coalesce(excluded.last_success_at, business_os.source_health.last_success_at),
    last_error_code = excluded.last_error_code,
    last_error_detail = excluded.last_error_detail,
    last_error_at = excluded.last_error_at,
    lag_seconds = excluded.lag_seconds,
    failing_datasets = excluded.failing_datasets;
end;
$fn$;

-- retry_seconds null: the source answered, so the connection is free to go on
-- with its other datasets at once. Not null: the whole source is backed off.
create or replace function business_os.finish_sync_lease(
  target uuid,
  worker_id text,
  next_status text,
  error_code text,
  retry_seconds integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  conn business_os.source_connections%rowtype;
begin
  select * into conn
  from business_os.source_connections
  where id = target
  for update;
  if conn.id is null then
    raise exception 'connection_missing' using errcode = '22023';
  end if;
  if conn.lease_owner is distinct from worker_id then
    return;
  end if;
  update business_os.source_connections
  set lease_owner = null,
      lease_until = null,
      next_attempt_at = case
        when retry_seconds is null then null
        else clock_timestamp() + make_interval(secs => retry_seconds)
      end,
      failure_count = case when retry_seconds is null then 0 else failure_count + 1 end,
      updated_at = clock_timestamp()
  where id = conn.id;
  perform business_os.touch_source_health(conn.id, conn.organization_id, next_status, error_code);
end;
$fn$;

-- Closes the run row the claim opened. A caller without a run id (or whose row
-- is already closed) gets a new finished row instead, so nothing is lost.
create function business_os.close_sync_run(
  conn_id uuid,
  org_id uuid,
  target_endpoint text,
  worker_id text,
  run jsonb,
  next_status text,
  error_code text,
  error_detail text
)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_variable
declare
  run_id uuid;
  http integer;
  took integer;
  path text;
begin
  if run ->> 'id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    run_id := (run ->> 'id')::uuid;
  end if;
  if run ->> 'http_status' ~ '^[1-5][0-9]{2}$' then
    http := (run ->> 'http_status')::integer;
  end if;
  if run ->> 'duration_ms' ~ '^[0-9]{1,9}$' then
    took := (run ->> 'duration_ms')::integer;
  end if;
  path := left(run ->> 'request_path', 600);

  if run_id is not null then
    update business_os.sync_runs r
    set status = next_status,
        error_code = close_sync_run.error_code,
        error_detail = left(close_sync_run.error_detail, 1000),
        http_status = http,
        duration_ms = took,
        request_path = path,
        finished_at = clock_timestamp()
    where r.id = run_id
      and r.connection_id = conn_id
      and r.status = 'leased';
    if found then
      return;
    end if;
  end if;

  insert into business_os.sync_runs (
    organization_id, connection_id, endpoint, status, attempt, error_code, error_detail,
    worker_id, finished_at, http_status, duration_ms, request_path
  ) values (
    org_id, conn_id, target_endpoint, next_status, 1, error_code, left(error_detail, 1000),
    worker_id, clock_timestamp(), http, took, path
  );
end;
$fn$;

-- Records a dataset's outcome: success clears its failures, a failure backs it
-- off on its own (60 s doubling to an hour, or longer when the caller asks).
create function business_os.settle_sync_dataset(
  conn_id uuid,
  target_endpoint text,
  ok boolean,
  error_code text,
  error_detail text,
  retry_seconds integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_variable
begin
  if ok then
    update business_os.sync_cursors
    set failure_count = 0,
        failing_since = null,
        next_attempt_at = null,
        last_success_at = clock_timestamp(),
        last_error_code = null,
        last_error_detail = null,
        last_error_at = null
    where connection_id = conn_id
      and endpoint = target_endpoint;
    return;
  end if;
  update business_os.sync_cursors
  set failure_count = failure_count + 1,
      failing_since = coalesce(failing_since, clock_timestamp()),
      next_attempt_at = clock_timestamp() + make_interval(secs => least(
        86400,
        greatest(coalesce(retry_seconds, 60), least(3600, 60 * power(2, least(failure_count, 6))::integer))
      )),
      last_error_code = settle_sync_dataset.error_code,
      last_error_detail = left(settle_sync_dataset.error_detail, 1000),
      last_error_at = clock_timestamp()
  where connection_id = conn_id
    and endpoint = target_endpoint;
end;
$fn$;

-- ---------------------------------------------------------------- claim

create or replace function business_os.claim_sync_lease(worker_id text, lease_seconds integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_variable
declare
  conn business_os.source_connections%rowtype;
  slug text;
  cursor_row business_os.sync_cursors%rowtype;
  run_id uuid;
begin
  if worker_id !~ '^[A-Za-z0-9_-]{8,64}$' then
    raise exception 'worker_invalid' using errcode = '22023';
  end if;
  if lease_seconds < 15 or lease_seconds > 300 then
    raise exception 'lease_invalid' using errcode = '22023';
  end if;

  -- Only connections with a dataset that is due, so an idle one cannot block the rest.
  select * into conn
  from business_os.source_connections c
  where c.enabled
    and (c.lease_until is null or c.lease_until <= clock_timestamp())
    and (c.next_attempt_at is null or c.next_attempt_at <= clock_timestamp())
    and exists (
      select 1 from business_os.sync_cursors k
      where k.connection_id = c.id
        and k.endpoint = any (c.enabled_datasets)
        and (k.next_attempt_at is null or k.next_attempt_at <= clock_timestamp())
    )
  order by c.next_attempt_at nulls first, c.updated_at, c.id
  limit 1
  for update skip locked;

  if conn.id is null then
    return null;
  end if;

  select p.slug into slug
  from business_os.projects p
  where p.id = conn.project_id;

  -- Round robin over due datasets: the one tried longest ago goes next.
  select * into cursor_row
  from business_os.sync_cursors k
  where k.connection_id = conn.id
    and k.endpoint = any (conn.enabled_datasets)
    and (k.next_attempt_at is null or k.next_attempt_at <= clock_timestamp())
  order by k.last_attempt_at nulls first, k.endpoint
  limit 1
  for update;

  update business_os.sync_cursors
  set last_attempt_at = clock_timestamp()
  where id = cursor_row.id;

  update business_os.source_connections
  set lease_owner = worker_id,
      lease_until = clock_timestamp() + make_interval(secs => lease_seconds),
      updated_at = clock_timestamp()
  where id = conn.id;

  insert into business_os.sync_runs (
    organization_id, connection_id, endpoint, status, attempt, worker_id
  ) values (
    conn.organization_id, conn.id, cursor_row.endpoint, 'leased', cursor_row.failure_count + 1, worker_id
  )
  returning id into run_id;

  return jsonb_build_object(
    'connection_id', conn.id,
    'run_id', run_id,
    'attempt', cursor_row.failure_count + 1,
    'project_slug', slug,
    'environment', conn.environment,
    'source_environment', conn.source_environment,
    'base_url', conn.base_url,
    'key_id', conn.key_id,
    'secret_reference', conn.secret_reference,
    'endpoint', cursor_row.endpoint,
    'cursor', cursor_row.cursor,
    'cursor_from', to_char(cursor_row.cursor_from at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'cursor_to', to_char(cursor_row.cursor_to at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'phase', cursor_row.phase,
    'initial_from', to_char(cursor_row.initial_from at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'initial_to', to_char(cursor_row.initial_to at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'snapshot_id', cursor_row.snapshot_id,
    'checkpoint', cursor_row.checkpoint,
    'page_limit', conn.page_limit,
    'actor_id', conn.enabled_by,
    'recognition_basis', conn.recognition_basis,
    'timezone', conn.timezone
  );
end;
$fn$;

-- ---------------------------------------------------------------- commits

create or replace function business_os.commit_records_page(
  target uuid,
  worker_id text,
  page jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_variable
declare
  conn business_os.source_connections%rowtype;
  slug text;
  endpoint text;
  has_more boolean;
  row record;
  payload jsonb;
  quarantine jsonb := '[]'::jsonb;
  existing_hash text;
  prev_id uuid;
  posted jsonb;
  obs_id uuid;
begin
  if worker_id !~ '^[A-Za-z0-9_-]{8,64}$' then
    raise exception 'worker_invalid' using errcode = '22023';
  end if;
  select * into conn
  from business_os.source_connections c
  where c.id = target
    and c.lease_owner = worker_id
    and c.lease_until > clock_timestamp()
  for update;
  if conn.id is null then
    raise exception 'lease_lost' using errcode = '42501';
  end if;

  endpoint := page ->> 'endpoint';
  if endpoint is null or not (endpoint = any (conn.enabled_datasets)) then
    raise exception 'dataset_invalid' using errcode = '22023';
  end if;
  if endpoint <> 'finance/records' then
    raise exception 'dataset_invalid' using errcode = '22023';
  end if;
  if jsonb_typeof(page -> 'records') <> 'array' or jsonb_typeof(page -> 'has_more') <> 'boolean' then
    raise exception 'amount_invalid' using errcode = '22023';
  end if;
  has_more := (page ->> 'has_more')::boolean;
  if has_more and nullif(page ->> 'next_cursor', '') is null then
    raise exception 'amount_invalid' using errcode = '22023';
  end if;
  if not has_more and nullif(page ->> 'checkpoint', '') is null then
    raise exception 'amount_invalid' using errcode = '22023';
  end if;

  select p.slug into slug from business_os.projects p where p.id = conn.project_id;

  if jsonb_typeof(page -> 'quarantine') = 'array' and jsonb_array_length(page -> 'quarantine') > 0 then
    quarantine := page -> 'quarantine';
  end if;

  for row in
    select item.value as payload
    from jsonb_array_elements(page -> 'records') as item(value)
    order by (item.value ->> 'change_sequence')::numeric
  loop
    payload := row.payload;
    if payload ->> 'project_slug' is distinct from slug
       or payload ->> 'environment' is distinct from conn.environment then
      quarantine := quarantine || jsonb_build_array(jsonb_build_object(
        'reason', 'binding_error',
        'record_id', payload ->> 'record_id',
        'revision', payload -> 'revision',
        'content_hash', payload ->> 'content_hash',
        'detail', case
          when payload ->> 'project_slug' is distinct from slug then 'project_mismatch'
          else 'environment_mismatch'
        end
      ));
      continue;
    end if;

    select o.content_hash into existing_hash
    from business_os.source_observations o
    where o.project_id = conn.project_id
      and o.environment = conn.environment
      and o.revision = (payload ->> 'revision')::integer
      and (
        o.source_record_id = payload ->> 'record_id'
        or (
          o.external_object_id = payload ->> 'external_object_id'
          and o.event_kind = payload ->> 'event_kind'
          and o.external_adjustment_id = coalesce(payload ->> 'external_adjustment_id', '')
        )
      )
    limit 1;
    if found and existing_hash is distinct from payload ->> 'content_hash' then
      quarantine := quarantine || jsonb_build_array(jsonb_build_object(
        'reason', 'hash_conflict',
        'record_id', payload ->> 'record_id',
        'revision', payload -> 'revision',
        'content_hash', payload ->> 'content_hash',
        'detail', 'hash_conflict'
      ));
    end if;
  end loop;

  if jsonb_array_length(quarantine) > 0 then
    insert into business_os.import_quarantine (
      organization_id, connection_id, endpoint, reason, record_id, revision, content_hash, detail
    )
    select
      conn.organization_id,
      conn.id,
      endpoint,
      item ->> 'reason',
      item ->> 'record_id',
      nullif(item ->> 'revision', '')::integer,
      item ->> 'content_hash',
      left(item ->> 'detail', 200)
    from jsonb_array_elements(quarantine) as item;
    perform business_os.close_sync_run(
      conn.id, conn.organization_id, endpoint, worker_id, page -> 'run', 'quarantined', 'quarantine',
      format('%s record(s) quarantined; page not committed', jsonb_array_length(quarantine))
    );
    perform business_os.settle_sync_dataset(conn.id, endpoint, false, 'quarantine', 'page_not_committed', 3600);
    perform business_os.finish_sync_lease(conn.id, worker_id, 'degraded', 'quarantine', null);
    return jsonb_build_object('committed', false, 'quarantined', jsonb_array_length(quarantine));
  end if;

  for row in
    select item.value as payload
    from jsonb_array_elements(page -> 'records') as item(value)
    order by (item.value ->> 'change_sequence')::numeric
  loop
    payload := row.payload;
    select o.content_hash into existing_hash
    from business_os.source_observations o
    where o.project_id = conn.project_id
      and o.environment = conn.environment
      and o.source_record_id = payload ->> 'record_id'
      and o.revision = (payload ->> 'revision')::integer;
    if found and existing_hash = payload ->> 'content_hash' then
      continue;
    end if;

    if payload ->> 'status' = 'void' then
      prev_id := null;
      select o.id into prev_id
      from business_os.source_observations o
      where o.project_id = conn.project_id
        and o.environment = conn.environment
        and o.source_record_id = payload ->> 'record_id'
        and o.revision = nullif(payload ->> 'supersedes_revision', '')::integer
        and o.status <> 'void';
      if prev_id is not null then
        perform business_os.void_source_observation(conn.enabled_by, prev_id, 'source_revision_void');
      end if;
      posted := business_os.post_source_observation(
        conn.enabled_by,
        payload || jsonb_build_object('posting', false)
      );
      obs_id := (posted ->> 'observation_id')::uuid;
      update business_os.source_observations
      set status = 'void',
          source_record_id = payload ->> 'record_id'
      where id = obs_id;
    elsif coalesce((payload ->> 'revision')::integer, 1) > 1 then
      prev_id := null;
      select o.id into prev_id
      from business_os.source_observations o
      where o.project_id = conn.project_id
        and o.environment = conn.environment
        and o.source_record_id = payload ->> 'record_id'
        and o.revision = nullif(payload ->> 'supersedes_revision', '')::integer
        and o.status <> 'void';
      if prev_id is not null then
        posted := business_os.replace_source_observation(conn.enabled_by, prev_id, payload);
      else
        posted := business_os.post_source_observation(conn.enabled_by, payload);
      end if;
      update business_os.source_observations
      set source_record_id = payload ->> 'record_id'
      where id = (posted ->> 'observation_id')::uuid
        and source_record_id is null;
    else
      posted := business_os.post_source_observation(conn.enabled_by, payload);
      update business_os.source_observations
      set source_record_id = payload ->> 'record_id'
      where id = (posted ->> 'observation_id')::uuid
        and source_record_id is null;
    end if;
  end loop;

  -- The phase only moves forward, as in commit_snapshot_page.
  update business_os.sync_cursors
  set cursor = case when has_more then page ->> 'next_cursor' else null end,
      phase = case when has_more then phase else 'incremental' end,
      snapshot_id = page ->> 'snapshot_id',
      high_watermark = page ->> 'high_watermark',
      query_sha256 = page ->> 'query_binding_sha256',
      checkpoint = case when has_more then checkpoint else page ->> 'checkpoint' end,
      covered_through = nullif(page ->> 'data_as_of', '')::timestamptz,
      last_committed_at = clock_timestamp()
  where connection_id = conn.id
    and sync_cursors.endpoint = endpoint;

  perform business_os.close_sync_run(conn.id, conn.organization_id, endpoint, worker_id, page -> 'run', 'committed', null, null);
  perform business_os.settle_sync_dataset(conn.id, endpoint, true, null, null, null);
  perform business_os.finish_sync_lease(conn.id, worker_id, 'ok', null, null);
  return jsonb_build_object('committed', true);
end;
$fn$;

create or replace function business_os.commit_snapshot_page(
  target uuid,
  worker_id text,
  page jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_variable
declare
  conn business_os.source_connections%rowtype;
  cursor_row business_os.sync_cursors%rowtype;
  slug text;
  endpoint text;
  has_more boolean;
  first_page boolean;
  body jsonb;
  page_rows jsonb;
  earlier jsonb;
begin
  if worker_id !~ '^[A-Za-z0-9_-]{8,64}$' then
    raise exception 'worker_invalid' using errcode = '22023';
  end if;
  select * into conn
  from business_os.source_connections c
  where c.id = target
    and c.lease_owner = worker_id
    and c.lease_until > clock_timestamp()
  for update;
  if conn.id is null then
    raise exception 'lease_lost' using errcode = '42501';
  end if;

  endpoint := page ->> 'endpoint';
  body := page -> 'body';
  if endpoint is null or endpoint = 'finance/records' or not (endpoint = any (conn.enabled_datasets)) then
    raise exception 'dataset_invalid' using errcode = '22023';
  end if;
  if jsonb_typeof(body) <> 'object' or body ->> 'posting' is distinct from 'false' then
    raise exception 'summary_non_posting' using errcode = '22023';
  end if;
  select p.slug into slug from business_os.projects p where p.id = conn.project_id;
  if body ->> 'project_id' is distinct from slug
     or body ->> 'environment' is distinct from conn.source_environment then
    insert into business_os.import_quarantine (
      organization_id, connection_id, endpoint, reason, detail
    ) values (
      conn.organization_id, conn.id, endpoint, 'binding_error',
      case
        when body ->> 'project_id' is distinct from slug then 'project_mismatch'
        else 'environment_mismatch'
      end
    );
    perform business_os.close_sync_run(
      conn.id, conn.organization_id, endpoint, worker_id, page -> 'run', 'quarantined', 'quarantine',
      format('Snapshot is for %s/%s, expected %s/%s', body ->> 'project_id', body ->> 'environment', slug, conn.source_environment)
    );
    perform business_os.settle_sync_dataset(conn.id, endpoint, false, 'quarantine', 'snapshot_binding', 3600);
    perform business_os.finish_sync_lease(conn.id, worker_id, 'degraded', 'quarantine', null);
    return jsonb_build_object('committed', false, 'quarantined', 1);
  end if;

  has_more := coalesce((page ->> 'has_more')::boolean, false);
  if has_more and nullif(page ->> 'next_cursor', '') is null then
    raise exception 'amount_invalid' using errcode = '22023';
  end if;

  select * into cursor_row
  from business_os.sync_cursors k
  where k.connection_id = conn.id
    and k.endpoint = endpoint
  for update;

  -- A page fetched without a cursor starts a new pass; rows from an earlier pass are dropped.
  first_page := coalesce((page ->> 'first_page')::boolean, cursor_row.cursor is null);
  page_rows := case when jsonb_typeof(body -> 'rows') = 'array' then body -> 'rows' else null end;
  earlier := case when first_page then '[]'::jsonb else coalesce(cursor_row.pending_rows, '[]'::jsonb) end;

  if not has_more then
    if page_rows is not null and jsonb_array_length(earlier) > 0 then
      body := jsonb_set(body, '{rows}', earlier || page_rows);
    end if;

    update business_os.imported_snapshots
    set status = 'retained'
    where connection_id = conn.id
      and dataset = endpoint
      and status = 'current'
      and snapshot_id is distinct from body ->> 'snapshot_id';

    insert into business_os.imported_snapshots (
      organization_id, connection_id, dataset, snapshot_id, body, grain, timezone, coverage,
      data_as_of, cutoff_from, cutoff_to, status
    ) values (
      conn.organization_id,
      conn.id,
      endpoint,
      body ->> 'snapshot_id',
      body,
      page ->> 'grain',
      page ->> 'timezone',
      page ->> 'coverage',
      nullif(body ->> 'data_as_of', '')::timestamptz,
      nullif(page ->> 'cutoff_from', '')::timestamptz,
      nullif(page ->> 'cutoff_to', '')::timestamptz,
      'current'
    )
    on conflict on constraint imported_snapshots_identity_key do update set
      body = excluded.body,
      grain = excluded.grain,
      timezone = excluded.timezone,
      coverage = excluded.coverage,
      data_as_of = excluded.data_as_of,
      cutoff_from = excluded.cutoff_from,
      cutoff_to = excluded.cutoff_to,
      status = 'current';
  end if;

  update business_os.sync_cursors
  set cursor = case when has_more then page ->> 'next_cursor' else null end,
      cursor_from = case when has_more then nullif(page ->> 'window_from', '')::timestamptz else null end,
      cursor_to = case when has_more then nullif(page ->> 'window_to', '')::timestamptz else null end,
      pending_rows = case
        when has_more and page_rows is not null then earlier || page_rows
        else null
      end,
      phase = case when has_more then phase else 'incremental' end,
      snapshot_id = body ->> 'snapshot_id',
      covered_through = nullif(body ->> 'data_as_of', '')::timestamptz,
      last_committed_at = clock_timestamp()
  where id = cursor_row.id;

  perform business_os.close_sync_run(conn.id, conn.organization_id, endpoint, worker_id, page -> 'run', 'committed', null, null);
  perform business_os.settle_sync_dataset(conn.id, endpoint, true, null, null, null);
  perform business_os.finish_sync_lease(conn.id, worker_id, 'ok', null, null);
  return jsonb_build_object('committed', true);
end;
$fn$;

-- ---------------------------------------------------------------- resync and failure

drop function business_os.begin_resync(uuid, text, text);

create function business_os.begin_resync(
  target uuid,
  worker_id text,
  target_endpoint text,
  run jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_variable
declare
  conn business_os.source_connections%rowtype;
  kept_from timestamptz;
  kept_to timestamptz;
  code text;
begin
  if worker_id !~ '^[A-Za-z0-9_-]{8,64}$' then
    raise exception 'worker_invalid' using errcode = '22023';
  end if;
  select * into conn
  from business_os.source_connections c
  where c.id = target
    and c.lease_owner = worker_id
    and c.lease_until > clock_timestamp()
  for update;
  if conn.id is null then
    raise exception 'lease_lost' using errcode = '42501';
  end if;

  update business_os.sync_cursors
  set cursor = null,
      cursor_from = null,
      cursor_to = null,
      pending_rows = null,
      phase = 'backfill',
      snapshot_id = null,
      high_watermark = null,
      query_sha256 = null,
      checkpoint = null,
      next_attempt_at = null
  where connection_id = conn.id
    and endpoint = target_endpoint
  returning initial_from, initial_to into kept_from, kept_to;
  if kept_from is null then
    raise exception 'dataset_invalid' using errcode = '22023';
  end if;

  code := coalesce(nullif(run ->> 'code', ''), 'cursor_expired');
  if code !~ '^[a-z0-9_]{1,64}$' then
    code := 'cursor_expired';
  end if;
  perform business_os.close_sync_run(
    conn.id, conn.organization_id, target_endpoint, worker_id, run, 'resync', code,
    coalesce(nullif(run ->> 'detail', ''), 'Source dropped the cursor; starting the dataset again from its original range')
  );
  perform business_os.finish_sync_lease(conn.id, worker_id, 'degraded', code, null);
  return jsonb_build_object(
    'resync', true,
    'initial_from', to_char(kept_from at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'initial_to', to_char(kept_to at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  );
end;
$fn$;

drop function business_os.record_sync_failure(uuid, text, text, text, text, integer, boolean);

-- scope 'dataset': only this dataset backs off. 'connection': the whole source
-- does (it could not be reached, refused the key, or is rate limiting us).
create function business_os.record_sync_failure(
  target uuid,
  worker_id text,
  target_endpoint text,
  error_code text,
  error_detail text,
  retry_seconds integer,
  mark_stale boolean,
  run jsonb default null,
  scope text default 'dataset'
)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_variable
declare
  conn business_os.source_connections%rowtype;
begin
  if error_code !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'amount_invalid' using errcode = '22023';
  end if;
  if retry_seconds is null or retry_seconds < 1 or retry_seconds > 86400 then
    raise exception 'amount_invalid' using errcode = '22023';
  end if;
  if scope is null or scope not in ('dataset', 'connection') then
    raise exception 'amount_invalid' using errcode = '22023';
  end if;
  select * into conn
  from business_os.source_connections
  where id = target
  for update;
  if conn.id is null then
    raise exception 'connection_missing' using errcode = '22023';
  end if;

  perform business_os.close_sync_run(
    conn.id, conn.organization_id, target_endpoint, worker_id, run, 'failed', error_code,
    coalesce(nullif(error_detail, ''), error_code)
  );
  -- Another worker holds the connection now: keep the record, leave its state alone.
  if conn.lease_owner is distinct from worker_id then
    return;
  end if;

  if mark_stale then
    update business_os.imported_snapshots
    set status = 'stale'
    where connection_id = conn.id
      and dataset = target_endpoint
      and status = 'current';
  end if;

  perform business_os.settle_sync_dataset(
    conn.id, target_endpoint, false, error_code, coalesce(nullif(error_detail, ''), error_code), retry_seconds
  );
  perform business_os.finish_sync_lease(
    conn.id,
    worker_id,
    case when mark_stale then 'outage' else 'degraded' end,
    error_code,
    case when scope = 'connection' then retry_seconds else null end
  );
end;
$fn$;

-- ---------------------------------------------------------------- retention

create or replace function business_os.prune_sync_history(keep_days integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  cutoff timestamptz;
  snapshots integer;
  runs integer;
  abandoned integer;
begin
  if keep_days is null or keep_days < 7 or keep_days > 3650 then
    raise exception 'retention_invalid' using errcode = '22023';
  end if;
  cutoff := clock_timestamp() - make_interval(days => keep_days);

  -- A tick that died before closing its run (crash, deploy, database error).
  update business_os.sync_runs
  set status = 'abandoned',
      error_code = 'abandoned',
      error_detail = 'The worker stopped before it recorded a result',
      finished_at = clock_timestamp()
  where status = 'leased'
    and started_at < clock_timestamp() - interval '10 minutes';
  get diagnostics abandoned = row_count;

  delete from business_os.imported_snapshots
  where status = 'retained'
    and created_at < cutoff;
  get diagnostics snapshots = row_count;

  delete from business_os.sync_runs
  where started_at < cutoff;
  get diagnostics runs = row_count;

  return jsonb_build_object('snapshots', snapshots, 'runs', runs, 'abandoned', abandoned);
end;
$fn$;

-- ---------------------------------------------------------------- alerts

-- What the alert job needs per enabled connection: health, failing datasets and
-- what was last announced. The job decides; mark_sync_alerted records it.
create function business_os.sync_alert_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce(jsonb_agg(jsonb_build_object(
    'connection_id', c.id,
    'project', p.name,
    'environment', c.environment,
    'status', h.status,
    'last_success_at', h.last_success_at,
    'alerted_status', h.alerted_status,
    'alerted_at', h.alerted_at,
    'failing', coalesce((
      select jsonb_agg(jsonb_build_object(
        'endpoint', k.endpoint,
        'failure_count', k.failure_count,
        'failing_since', k.failing_since,
        'error_code', k.last_error_code,
        'error_detail', k.last_error_detail
      ) order by k.failing_since)
      from business_os.sync_cursors k
      where k.connection_id = c.id
        and k.endpoint = any (c.enabled_datasets)
        and k.failure_count > 0
    ), '[]'::jsonb)
  ) order by p.name, c.environment), '[]'::jsonb)
  from business_os.source_connections c
  join business_os.projects p on p.id = c.project_id
  join business_os.source_health h on h.connection_id = c.id
  where c.enabled;
$fn$;

create function business_os.mark_sync_alerted(target uuid, next_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if next_status is null or next_status not in ('ok', 'failing', 'stale') then
    raise exception 'amount_invalid' using errcode = '22023';
  end if;
  update business_os.source_health
  set alerted_status = next_status,
      alerted_at = clock_timestamp()
  where connection_id = target;
end;
$fn$;

-- ---------------------------------------------------------------- grants

revoke all on function business_os.close_sync_run(uuid, uuid, text, text, jsonb, text, text, text) from public, anon, authenticated;
revoke all on function business_os.settle_sync_dataset(uuid, text, boolean, text, text, integer) from public, anon, authenticated;
revoke all on function business_os.begin_resync(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function business_os.record_sync_failure(uuid, text, text, text, text, integer, boolean, jsonb, text) from public, anon, authenticated;
revoke all on function business_os.sync_alert_state() from public, anon, authenticated;
revoke all on function business_os.mark_sync_alerted(uuid, text) from public, anon, authenticated;

grant execute on function business_os.begin_resync(uuid, text, text, jsonb) to service_role;
grant execute on function business_os.record_sync_failure(uuid, text, text, text, text, integer, boolean, jsonb, text) to service_role;
grant execute on function business_os.sync_alert_state() to service_role;
grant execute on function business_os.mark_sync_alerted(uuid, text) to service_role;
