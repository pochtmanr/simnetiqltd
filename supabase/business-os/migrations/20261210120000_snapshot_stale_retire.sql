-- A stale snapshot stayed stale after the source recovered: a new pass retired
-- only the 'current' copy, so the old 'stale' one lived on beside the new
-- 'current' one and the Dashboard kept warning about it. commit_snapshot_page
-- now retires stale copies too (replaced in place, so it keeps its owner), and
-- the rows already left in that state are retired.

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
      and status in ('current', 'stale')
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

update business_os.imported_snapshots s
set status = 'retained'
where s.status = 'stale'
  and exists (
    select 1
    from business_os.imported_snapshots n
    where n.connection_id = s.connection_id
      and n.dataset = s.dataset
      and n.id <> s.id
      and (n.status = 'current' or (n.status = 'stale' and n.created_at > s.created_at))
  );
