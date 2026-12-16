-- Audit row for an account action Business OS took in a product (grant a plan,
-- reset the free quota, delete the account). The route calls the product first,
-- then records what it asked and what came back. Owner only. The subject is the
-- product's account id, never the email; the product keeps its own log
-- (physics: bos_action_log).

create function business_os.account_action_record(
  actor_id uuid,
  target_project text,
  account_id uuid,
  action_name text,
  outcome text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_owner(actor_id);
  v_outcome text := left(btrim(coalesce(outcome, '')), 300);
  v_event uuid;
begin
  if action_name not in ('grant_plan', 'reset_free_quota', 'delete_account') then
    raise exception 'action_invalid' using errcode = '22023';
  end if;
  if account_id is null or v_outcome = '' then
    raise exception 'action_invalid' using errcode = '22023';
  end if;
  if not exists (select 1 from business_os.projects p where p.organization_id = org_id and p.slug = target_project) then
    raise exception 'project_missing' using errcode = '22023';
  end if;
  insert into business_os.identity_events (organization_id, actor_user_id, action, subject, reason)
  values (org_id, actor_id, target_project || '_' || action_name, account_id::text, v_outcome)
  returning id into v_event;
  return jsonb_build_object('event', v_event);
end;
$fn$;

revoke all on function business_os.account_action_record(uuid, text, uuid, text, text) from public, anon, authenticated;
grant execute on function business_os.account_action_record(uuid, text, uuid, text, text) to service_role;
