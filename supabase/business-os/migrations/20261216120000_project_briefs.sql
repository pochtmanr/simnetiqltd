-- A priorities brief per product: what matters now, the plan, what to watch.
-- Written on the product's page, read by Ask on every question and by the
-- products_overview MCP tool, together with the product's open tasks, so the
-- AI always knows the priorities without the question having to name them.

alter table business_os.projects
  add column brief_md text not null default '' check (char_length(brief_md) <= 20000),
  add column brief_updated_at timestamptz,
  add column brief_updated_by uuid;

-- Writers (owner, admin) save a product's brief. An empty text clears it.
create function business_os.project_brief_save(actor_id uuid, target_slug text, body_md text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_writer(actor_id);
  v_body text := btrim(coalesce(body_md, ''));
  saved business_os.projects%rowtype;
begin
  if char_length(v_body) > 20000 then
    raise exception 'brief_too_long' using errcode = '22023';
  end if;
  update business_os.projects p
  set brief_md = v_body,
      brief_updated_at = now(),
      brief_updated_by = actor_id
  where p.organization_id = org_id and p.slug = target_slug
  returning * into saved;
  if saved.id is null then
    raise exception 'project_missing' using errcode = '22023';
  end if;
  insert into business_os.identity_events (organization_id, actor_user_id, action, subject)
  values (org_id, actor_id, 'update_project_brief', saved.slug);
  return jsonb_build_object('project', saved.slug, 'briefMd', saved.brief_md, 'updatedAt', saved.brief_updated_at);
end;
$fn$;

-- Every product's brief and its most pressing open tasks (urgent first, then by
-- due date), for one product or all. Products with neither are left out.
create function business_os.project_briefs(actor_id uuid, target_slug text default null, max_tasks integer default 10)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  org_id uuid := business_os.assert_operations_reader(actor_id);
  v_limit integer := least(greatest(coalesce(max_tasks, 10), 0), 50);
begin
  return coalesce((
    select jsonb_agg(item order by item->>'project')
    from (
      select jsonb_build_object(
        'project', p.slug,
        'name', p.name,
        'briefMd', p.brief_md,
        'updatedAt', p.brief_updated_at,
        'openTasks', coalesce((
          select jsonb_agg(jsonb_build_object('title', t.title, 'status', t.status, 'priority', t.priority, 'dueOn', t.due_on, 'assignee', t.assignee) order by t.rank)
          from (
            select x.*, row_number() over (
              order by case x.priority when 'urgent' then 3 when 'high' then 2 when 'low' then 1 else 0 end desc,
                       x.due_on nulls last, x.created_at desc
            ) as rank
            from business_os.tasks x
            where x.organization_id = org_id and x.project_id = p.id and x.status in ('open', 'doing')
          ) t
          where t.rank <= v_limit
        ), '[]'::jsonb)
      ) as item
      from business_os.projects p
      where p.organization_id = org_id
        and (target_slug is null or p.slug = target_slug)
    ) briefs
    where item->>'briefMd' <> '' or jsonb_array_length(item->'openTasks') > 0
  ), '[]'::jsonb);
end;
$fn$;

revoke all on function business_os.project_brief_save(uuid, text, text) from public, anon, authenticated;
revoke all on function business_os.project_briefs(uuid, text, integer) from public, anon, authenticated;
grant execute on function business_os.project_brief_save(uuid, text, text) to service_role;
grant execute on function business_os.project_briefs(uuid, text, integer) to service_role;

-- The first physics brief, from the 2026-12-16 integration plan. Only fills an empty brief.
update business_os.projects
set brief_md = $brief$## Now: make Business OS the physics admin panel (no admin panel inside the site)
1. Usage export: Ask messages and active askers, AI cost (tokens, cost per user, against revenue), diagnosis cost, practice attempts and correct rate, saves; plus an account detail view.
2. Requests: content gaps ranked by demand. Known today: 9 broken links (e.g. /dictionary/capacitance, /dictionary/electromagnetic-wave from 7 topics, /physicists/hendrik-lorentz), 9 coming-soon thermodynamics topics, Hebrew missing on 156 of 165 live topics. Add 404 and English-fallback logging, a "Request this topic" button, and the contact / notify-me / newsletter inbox (nobody reads it today).
3. Account actions: grant or extend a plan, reset the free quota, delete an account. Owner with Telegram confirmation, audited on both sides.

## Next
- RevenueCat: add physics to RC_PROJECTS so App Store revenue shows.
- Consent-gated GA events (ask sent, problem attempt, playground open, paywall view).

## Watch
- AI cost per paying user against plan price (Starter $6, Pro $20).
- Free-to-paid conversion; Ask usage after the 3 free questions.
- GA undercounts (cookie consent); registered accounts are the exact number.$brief$,
    brief_updated_at = now()
where slug = 'physics' and brief_md = '';
