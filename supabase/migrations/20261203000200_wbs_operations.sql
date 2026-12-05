-- Lock authorization and the project before any changes to the same workspace.
create function fpm_private.lock_editable_project(in_project_id uuid)
returns public.project_role language plpgsql set search_path = '' as $$
declare
  member_role public.project_role;
begin
  select member.role into member_role
  from public.projects as project
  join public.project_members as member on member.project_id = project.id
  where project.id = in_project_id
    and project.archived_at is null
    and member.user_id = auth.uid()
    and member.role in ('owner', 'editor')
  for update of project for share of member;

  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return member_role;
end;
$$;

create function fpm_private.wbs_ancestors(in_project_id uuid, in_parent_id uuid)
returns table(id uuid, archived_at timestamptz)
language sql stable set search_path = '' as $$
  with recursive ancestors as (
    select item.id, item.parent_id, item.archived_at
    from public.wbs_items as item
    where item.id = in_parent_id and item.project_id = in_project_id
    union all
    select parent.id, parent.parent_id, parent.archived_at
    from public.wbs_items as parent
    join ancestors on ancestors.parent_id = parent.id
    where parent.project_id = in_project_id
  )
  select ancestors.id, ancestors.archived_at from ancestors;
$$;

create function fpm_private.enforce_wbs_tree()
returns trigger language plpgsql set search_path = '' as $$
declare
  parent_depth integer;
  has_archive boolean;
begin
  if tg_op = 'UPDATE' then
    if new.project_id is distinct from old.project_id or new.id is distinct from old.id
      or new.parent_id is distinct from old.parent_id then
      raise exception 'structure_locked' using errcode = 'PT422';
    end if;
    return new;
  end if;

  -- Also serialize privileged data maintenance that bypasses the client RPC.
  perform 1 from public.projects where id = new.project_id for update;
  if new.parent_id is null then return new; end if;
  if new.id = new.parent_id then
    raise exception 'invalid_parent' using errcode = 'PT422';
  end if;

  select count(*), bool_or(ancestor.archived_at is not null)
    into parent_depth, has_archive
  from fpm_private.wbs_ancestors(new.project_id, new.parent_id) as ancestor;

  if parent_depth = 0 then
    raise exception 'invalid_parent' using errcode = 'PT422';
  end if;
  if has_archive then
    raise exception 'parent_archived' using errcode = 'PT422';
  end if;

  if parent_depth >= 4 then
    raise exception 'invalid_depth' using errcode = 'PT422';
  end if;
  return new;
end;
$$;

create trigger validate_wbs_tree before insert or update of id, parent_id, project_id
  on public.wbs_items for each row execute function fpm_private.enforce_wbs_tree();

create function public.list_workspace_projects()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(
    jsonb_agg(to_jsonb(project) || jsonb_build_object('role', member.role)
      order by project.created_at, project.id),
    '[]'::jsonb
  )
  from public.projects as project
  join public.project_members as member on member.project_id = project.id
  where member.user_id = (select auth.uid()) and project.archived_at is null;
$$;

-- One snapshot, including archived ancestors; a scalar avoids PostgREST row caps.
create function public.list_wbs_items(in_project_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if not exists (
    select 1 from public.projects where id = in_project_id and archived_at is null
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce(
    (select jsonb_agg(to_jsonb(item)) from public.wbs_items as item
      where item.project_id = in_project_id),
    '[]'::jsonb
  );
end;
$$;

create function public.create_workspace_project(in_project_id uuid, in_name text, in_description text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  project public.projects;
begin
  if actor is null then raise exception 'forbidden' using errcode = '42501'; end if;

  insert into public.projects (id, name, description, created_by)
    values (in_project_id, btrim(in_name), in_description, actor)
    on conflict (id) do nothing returning * into project;
  if found then
    insert into public.project_members (project_id, user_id, role)
      values (project.id, actor, 'owner');
  else
    select existing.* into project
    from public.projects as existing
    join public.project_members as member on member.project_id = existing.id
    where existing.id = in_project_id and existing.created_by = actor
      and member.user_id = actor and member.role = 'owner' and existing.archived_at is null;
    if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  end if;

  return to_jsonb(project) || jsonb_build_object('role', 'owner');
end;
$$;

create function public.update_workspace_project(
  in_project_id uuid, in_expected_updated_at timestamptz, in_name text, in_description text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  member_role public.project_role;
  project public.projects;
begin
  member_role := fpm_private.lock_editable_project(in_project_id);
  update public.projects
  set name = btrim(in_name), description = in_description
  where id = in_project_id and updated_at = in_expected_updated_at
  returning * into project;

  if not found then raise exception 'project_conflict' using errcode = 'PT409'; end if;
  return to_jsonb(project) || jsonb_build_object('role', member_role);
end;
$$;

create function public.create_wbs_item(
  in_project_id uuid, in_item_id uuid, in_parent_id uuid, in_name text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  next_position integer;
  item public.wbs_items;
begin
  perform fpm_private.lock_editable_project(in_project_id);
  select * into item from public.wbs_items
  where id = in_item_id and project_id = in_project_id and created_by = auth.uid();
  if found then return to_jsonb(item); end if;

  select coalesce(max(position) + 1, 0) into next_position
  from public.wbs_items as sibling
  where sibling.project_id = in_project_id and sibling.parent_id is not distinct from in_parent_id;

  insert into public.wbs_items (id, project_id, parent_id, name, position, created_by)
    values (in_item_id, in_project_id, in_parent_id, btrim(in_name), next_position, auth.uid())
    returning * into item;
  return to_jsonb(item);
end;
$$;

create function fpm_private.get_wbs_item_for_write(
  in_project_id uuid, in_item_id uuid, in_expected_version integer
)
returns public.wbs_items language plpgsql set search_path = '' as $$
declare
  item public.wbs_items;
begin
  perform fpm_private.lock_editable_project(in_project_id);
  select * into item from public.wbs_items
  where project_id = in_project_id and id = in_item_id for update;

  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if item.version is distinct from in_expected_version then
    raise exception 'conflict' using errcode = 'PT409';
  end if;
  if exists (
    select 1 from fpm_private.wbs_ancestors(in_project_id, item.parent_id)
    where archived_at is not null
  ) then
    raise exception 'parent_archived' using errcode = 'PT422';
  end if;
  return item;
end;
$$;

create function public.update_wbs_item(
  in_project_id uuid, in_item_id uuid, in_expected_version integer,
  in_name text, in_description text, in_deliverable text, in_acceptance_notes text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  item public.wbs_items;
begin
  item := fpm_private.get_wbs_item_for_write(in_project_id, in_item_id, in_expected_version);
  if item.archived_at is not null then raise exception 'item_archived' using errcode = 'PT422'; end if;
  update public.wbs_items
  set name = btrim(in_name), description = in_description,
    deliverable = in_deliverable, acceptance_notes = in_acceptance_notes
  where id = item.id returning * into item;
  return to_jsonb(item);
end;
$$;

create function public.set_wbs_archived(
  in_project_id uuid, in_item_id uuid, in_expected_version integer, in_archived boolean
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  item public.wbs_items;
begin
  if in_archived is null then raise exception 'invalid_input' using errcode = 'PT422'; end if;
  item := fpm_private.get_wbs_item_for_write(in_project_id, in_item_id, in_expected_version);
  if in_archived <> (item.archived_at is not null) then
    update public.wbs_items
    set archived_at = case when in_archived then clock_timestamp() else null end
    where id = item.id returning * into item;
  end if;
  return to_jsonb(item);
end;
$$;

revoke all on all functions in schema fpm_private from public, anon, authenticated;

revoke all on function
  public.list_workspace_projects(),
  public.list_wbs_items(uuid),
  public.create_workspace_project(uuid, text, text),
  public.update_workspace_project(uuid, timestamptz, text, text),
  public.create_wbs_item(uuid, uuid, uuid, text),
  public.update_wbs_item(uuid, uuid, integer, text, text, text, text),
  public.set_wbs_archived(uuid, uuid, integer, boolean)
from public, anon, authenticated;

grant execute on function
  public.list_workspace_projects(),
  public.list_wbs_items(uuid),
  public.create_workspace_project(uuid, text, text),
  public.update_workspace_project(uuid, timestamptz, text, text),
  public.create_wbs_item(uuid, uuid, uuid, text),
  public.update_wbs_item(uuid, uuid, integer, text, text, text, text),
  public.set_wbs_archived(uuid, uuid, integer, boolean)
to authenticated;
