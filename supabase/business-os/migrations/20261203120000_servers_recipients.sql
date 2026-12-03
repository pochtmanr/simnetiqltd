-- Server alerts go to every owner and admin with a linked Telegram on the current bot,
-- whether or not they turned on calendar reminders (reminder_recipients).

create function business_os.servers_recipients(bot text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce(jsonb_agg(distinct t.telegram_user_id::text), '[]'::jsonb)
  from business_os.telegram_identities t
  join business_os.memberships m
    on m.user_id = t.user_id
   and m.organization_id = t.organization_id
   and m.revoked_at is null
   and m.role in ('owner', 'admin')
  where t.organization_id = business_os.servers_org()
    and t.revoked_at is null
    and t.bot_id = bot;
$fn$;

revoke all on function business_os.servers_recipients(text) from public, anon, authenticated;
grant execute on function business_os.servers_recipients(text) to service_role;
