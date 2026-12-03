-- 20261204120000_sync_observability.sql replaced the commit functions in place,
-- which keeps their original owner, but created its new helpers under whoever
-- ran it. On the self-hosted database those are different roles, and the
-- helpers revoke execute from public, so every commit failed with
-- "permission denied for function close_sync_run". The helpers and the
-- functions that sit in the same call chain now share the commit functions' owner.

do $$
declare
  owner_name text;
begin
  select pg_get_userbyid(p.proowner) into owner_name
  from pg_proc p
  where p.oid = 'business_os.commit_snapshot_page(uuid, text, jsonb)'::regprocedure;

  execute format('alter function business_os.close_sync_run(uuid, uuid, text, text, jsonb, text, text, text) owner to %I', owner_name);
  execute format('alter function business_os.settle_sync_dataset(uuid, text, boolean, text, text, integer) owner to %I', owner_name);
  execute format('alter function business_os.begin_resync(uuid, text, text, jsonb) owner to %I', owner_name);
  execute format('alter function business_os.record_sync_failure(uuid, text, text, text, text, integer, boolean, jsonb, text) owner to %I', owner_name);
end;
$$;

-- Datasets that failed only because of this go again on the next tick.
update business_os.sync_cursors
set next_attempt_at = null
where last_error_code = 'commit_failed'
  and last_error_detail like '%permission denied for function%';
