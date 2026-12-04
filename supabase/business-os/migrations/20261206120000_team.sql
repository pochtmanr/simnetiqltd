-- Team: invite links and the member list for the Account page.
-- An owner creates a single-use link that gives admin or read-only access. Only the
-- SHA-256 of the link's token is stored, so a link can be copied once, at creation.
-- Everything goes through the functions below (service role); signed-in users have no
-- table grants.

create table business_os.invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references business_os.organizations (id),
  role text not null check (role in ('admin', 'read_only')),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id),
  revoked_at timestamptz,
  check (expires_at > created_at)
);

create index invites_pending_idx
  on business_os.invites (organization_id, created_at desc)
  where accepted_at is null and revoked_at is null;

alter table business_os.invites enable row level security;
alter table business_os.invites force row level security;
revoke all on business_os.invites from public, anon, authenticated;

-- The organization the actor owns, or an error.
create function business_os.team_owner_org(actor_id uuid) returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  org uuid;
begin
  select m.organization_id into org
  from business_os.memberships m
  where m.user_id = actor_id and m.role = 'owner' and m.revoked_at is null
  limit 1;
  if org is null then
    raise exception 'owner_required' using errcode = '42501';
  end if;
  return org;
end;
$fn$;

create function business_os.create_invite(
  actor_id uuid,
  invite_role text,
  invite_token_hash text,
  invite_expires_at timestamptz
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org uuid := business_os.team_owner_org(actor_id);
  created uuid;
begin
  if invite_role not in ('admin', 'read_only') then
    raise exception 'invite_role_invalid' using errcode = '22023';
  end if;
  if invite_expires_at <= now() or invite_expires_at > now() + interval '30 days' then
    raise exception 'invite_expiry_invalid' using errcode = '22023';
  end if;

  insert into business_os.invites (organization_id, role, token_hash, created_by, expires_at)
  values (org, invite_role, invite_token_hash, actor_id, invite_expires_at)
  returning id into created;

  insert into business_os.identity_events (organization_id, actor_user_id, action, subject)
  values (org, actor_id, 'create_invite', created::text || ':' || invite_role);
  return created;
end;
$fn$;

create function business_os.revoke_invite(actor_id uuid, invite_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org uuid := business_os.team_owner_org(actor_id);
begin
  update business_os.invites i
  set revoked_at = clock_timestamp()
  where i.id = invite_id
    and i.organization_id = org
    and i.accepted_at is null
    and i.revoked_at is null;
  if not found then
    raise exception 'invite_invalid' using errcode = '42501';
  end if;

  insert into business_os.identity_events (organization_id, actor_user_id, action, subject)
  values (org, actor_id, 'revoke_invite', invite_id::text);
end;
$fn$;

-- Public facts about a pending invite, for the join page. Nothing when the link is unknown,
-- used, cancelled or expired.
create function business_os.peek_invite(invite_token_hash text)
returns table (role text, expires_at timestamptz, organization_name text)
language sql
stable
security definer
set search_path = ''
as $fn$
  select i.role, i.expires_at, o.legal_name
  from business_os.invites i
  join business_os.organizations o on o.id = i.organization_id
  where i.token_hash = invite_token_hash
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > now();
$fn$;

-- Uses the invite for this user: adds a membership, or brings back a removed one with the
-- invite's role. An owner's existing membership is never downgraded.
create function business_os.accept_invite(invite_token_hash text, member_id uuid) returns text
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  invite business_os.invites%rowtype;
  existing business_os.memberships%rowtype;
begin
  select * into invite
  from business_os.invites i
  where i.token_hash = invite_token_hash
  for update;

  if invite.id is null or invite.accepted_at is not null or invite.revoked_at is not null or invite.expires_at <= now() then
    raise exception 'invite_invalid' using errcode = '42501';
  end if;

  select * into existing
  from business_os.memberships m
  where m.organization_id = invite.organization_id and m.user_id = member_id
  for update;

  if existing.id is null then
    insert into business_os.memberships (organization_id, user_id, role)
    values (invite.organization_id, member_id, invite.role);
  elsif existing.revoked_at is not null then
    update business_os.memberships
    set role = invite.role, revoked_at = null, updated_at = clock_timestamp()
    where id = existing.id;
  elsif existing.role <> 'owner' then
    update business_os.memberships
    set role = invite.role, updated_at = clock_timestamp()
    where id = existing.id;
  end if;

  update business_os.invites
  set accepted_at = clock_timestamp(), accepted_by = member_id
  where id = invite.id;

  insert into business_os.identity_events (organization_id, actor_user_id, action, subject)
  values (invite.organization_id, member_id, 'accept_invite', invite.id::text);
  return invite.role;
end;
$fn$;

-- Everyone with access, for any active member. Pending invites only for owners.
create function business_os.list_team(actor_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  actor business_os.memberships%rowtype;
  members jsonb;
  pending jsonb := '[]'::jsonb;
begin
  select * into actor
  from business_os.memberships m
  where m.user_id = actor_id and m.revoked_at is null
  limit 1;
  if actor.id is null then
    raise exception 'membership_missing' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id,
      'userId', m.user_id,
      'email', u.email,
      'role', m.role,
      'joinedAt', m.created_at,
      'lastSignInAt', u.last_sign_in_at
    ) order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, m.created_at), '[]'::jsonb)
    into members
  from business_os.memberships m
  join auth.users u on u.id = m.user_id
  where m.organization_id = actor.organization_id and m.revoked_at is null;

  if actor.role = 'owner' then
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id,
        'role', i.role,
        'createdAt', i.created_at,
        'expiresAt', i.expires_at
      ) order by i.created_at desc), '[]'::jsonb)
      into pending
    from business_os.invites i
    where i.organization_id = actor.organization_id
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at > now();
  end if;

  return jsonb_build_object('members', members, 'invites', pending);
end;
$fn$;

-- Whether this address belongs to someone with access (for the forgot-password email).
create function business_os.member_user_by_email(lookup_email text) returns uuid
language sql
stable
security definer
set search_path = ''
as $fn$
  select u.id
  from auth.users u
  join business_os.memberships m on m.user_id = u.id and m.revoked_at is null
  where lower(u.email) = lower(btrim(lookup_email))
  limit 1;
$fn$;

-- The address of an active member in the owner's organization (for an owner-made reset link).
create function business_os.member_email_for_owner(actor_id uuid, membership_id uuid) returns text
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  org uuid := business_os.team_owner_org(actor_id);
  found_email text;
begin
  select u.email into found_email
  from business_os.memberships m
  join auth.users u on u.id = m.user_id
  where m.id = membership_id and m.organization_id = org and m.revoked_at is null;
  if found_email is null then
    raise exception 'membership_missing' using errcode = '42501';
  end if;
  return found_email;
end;
$fn$;

revoke all on function business_os.team_owner_org(uuid) from public, anon, authenticated;
revoke all on function business_os.create_invite(uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function business_os.revoke_invite(uuid, uuid) from public, anon, authenticated;
revoke all on function business_os.peek_invite(text) from public, anon, authenticated;
revoke all on function business_os.accept_invite(text, uuid) from public, anon, authenticated;
revoke all on function business_os.list_team(uuid) from public, anon, authenticated;
revoke all on function business_os.member_user_by_email(text) from public, anon, authenticated;
revoke all on function business_os.member_email_for_owner(uuid, uuid) from public, anon, authenticated;
grant execute on function business_os.create_invite(uuid, text, text, timestamptz) to service_role;
grant execute on function business_os.revoke_invite(uuid, uuid) to service_role;
grant execute on function business_os.peek_invite(text) to service_role;
grant execute on function business_os.accept_invite(text, uuid) to service_role;
grant execute on function business_os.list_team(uuid) to service_role;
grant execute on function business_os.member_user_by_email(text) to service_role;
grant execute on function business_os.member_email_for_owner(uuid, uuid) to service_role;
