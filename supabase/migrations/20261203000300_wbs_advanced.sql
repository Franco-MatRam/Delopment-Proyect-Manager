-- A single UPDATE can exchange positions without temporary rows, versions or audit entries.
alter table public.wbs_items
  drop constraint wbs_items_project_id_parent_id_position_key,
  add constraint wbs_items_project_id_parent_id_position_key
    unique nulls not distinct (project_id, parent_id, position) deferrable initially immediate;

create or replace function fpm_private.wbs_ancestors(in_project_id uuid, in_parent_id uuid)
returns table(id uuid, archived_at timestamptz)
language sql stable set search_path = '' as $$
  with recursive ancestors as (
    select item.id, item.parent_id, item.archived_at
    from public.wbs_items as item where item.project_id = in_project_id and item.id = in_parent_id
    union
    select parent.id, parent.parent_id, parent.archived_at
    from public.wbs_items as parent
    join ancestors on ancestors.parent_id = parent.id
    where parent.project_id = in_project_id
  )
  select ancestors.id, ancestors.archived_at from ancestors;
$$;

create or replace function fpm_private.enforce_wbs_tree()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.project_id is distinct from old.project_id or new.id is distinct from old.id then
      raise exception 'structure_locked' using errcode = 'PT422';
    end if;
    if new.parent_id is not distinct from old.parent_id then return new; end if;
  end if;

  perform 1 from public.projects where id = new.project_id for update;
  if new.id = new.parent_id then raise exception 'invalid_parent' using errcode = 'PT422'; end if;
  return new;
end;
$$;

-- Check the final graph, including descendants not named in the UPDATE.
create function fpm_private.check_wbs_hierarchy()
returns trigger language plpgsql set search_path = '' as $$
declare
  parent_depth integer;
  contains_item boolean;
  branch_height integer;
begin
  if new.parent_id is null then return null; end if;
  if tg_op = 'UPDATE' and new.parent_id is not distinct from old.parent_id then return null; end if;

  select count(*), bool_or(ancestor.id = new.id) into parent_depth, contains_item
  from fpm_private.wbs_ancestors(new.project_id, new.parent_id) as ancestor;
  if parent_depth = 0 then raise exception 'invalid_parent' using errcode = 'PT422'; end if;
  if contains_item then raise exception 'invalid_cycle' using errcode = 'PT422'; end if;

  with recursive branch as (
    select new.id as id, 1 as depth
    union all
    select child.id, branch.depth + 1
    from branch join public.wbs_items as child on child.parent_id = branch.id
    where child.project_id = new.project_id
  )
  select max(depth) into branch_height from branch;
  if parent_depth + branch_height > 4 then raise exception 'invalid_depth' using errcode = 'PT422'; end if;
  return null;
end;
$$;

create trigger check_wbs_hierarchy after insert or update of parent_id on public.wbs_items
  for each row execute function fpm_private.check_wbs_hierarchy();

-- Creation still requires an active parent. A copy, unlike creation, can reproduce archived descendants.
create or replace function public.create_wbs_item(
  in_project_id uuid, in_item_id uuid, in_parent_id uuid, in_name text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  next_position integer;
  item public.wbs_items;
  parent_depth integer;
  has_archive boolean;
begin
  perform fpm_private.lock_editable_project(in_project_id);
  select * into item from public.wbs_items
  where id = in_item_id and project_id = in_project_id and created_by = auth.uid();
  if found then return to_jsonb(item); end if;

  if in_parent_id is not null then
    select count(*), bool_or(ancestor.archived_at is not null) into parent_depth, has_archive
    from fpm_private.wbs_ancestors(in_project_id, in_parent_id) as ancestor;
    if parent_depth = 0 then raise exception 'invalid_parent' using errcode = 'PT422'; end if;
    if has_archive then raise exception 'parent_archived' using errcode = 'PT422'; end if;
  end if;

  select coalesce(max(position) + 1, 0) into next_position
  from public.wbs_items as sibling
  where sibling.project_id = in_project_id and sibling.parent_id is not distinct from in_parent_id;

  insert into public.wbs_items (id, project_id, parent_id, name, position, created_by)
    values (in_item_id, in_project_id, in_parent_id, btrim(in_name), next_position, auth.uid())
    returning * into item;
  return to_jsonb(item);
end;
$$;

create function fpm_private.resolve_wbs_targets(in_project_id uuid, in_targets jsonb)
returns uuid[] language plpgsql set search_path = '' as $$
declare
  ids uuid[];
  target_count integer;
  matching_count integer;
  roots uuid[];
begin
  if jsonb_typeof(in_targets) is distinct from 'array' then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;
  select array_agg(distinct target."itemId"), count(*), count(item.id)
    into ids, target_count, matching_count
  from jsonb_to_recordset(in_targets) as target("itemId" uuid, "expectedVersion" integer)
  left join public.wbs_items as item on item.project_id = in_project_id
    and item.id = target."itemId" and item.version = target."expectedVersion";

  if target_count = 0 or target_count <> cardinality(ids) or array_position(ids, null) is not null then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;
  if matching_count <> target_count then raise exception 'conflict' using errcode = 'PT409'; end if;

  with recursive tree as (
    select item.id, array[item.position] as path, false as covered
    from public.wbs_items as item where item.project_id = in_project_id and item.parent_id is null
    union all
    select child.id, tree.path || child.position, tree.covered or tree.id = any(ids)
    from tree join public.wbs_items as child on child.parent_id = tree.id
    where child.project_id = in_project_id
  )
  select array_agg(id order by path) into roots from tree where id = any(ids) and not covered;
  return roots;
end;
$$;

create function fpm_private.move_wbs_branches(in_project_id uuid, roots uuid[], destination jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  placement text := destination->>'placement';
  anchor_id uuid;
  anchor_version integer;
  anchor public.wbs_items;
  target_parent uuid;
  sort_position bigint := 2147483648; -- Greater than any persisted position.
  sort_side integer := 1;
  changed jsonb;
begin
  if placement is null or placement not in ('root', 'before', 'inside', 'after') then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;
  if exists (
    select 1 from public.wbs_items as item
    cross join lateral fpm_private.wbs_ancestors(in_project_id, item.id) as ancestor
    where item.project_id = in_project_id and item.id = any(roots) and ancestor.archived_at is not null
  ) then raise exception 'item_archived' using errcode = 'PT422'; end if;

  if placement <> 'root' then
    select target."itemId", target."expectedVersion" into anchor_id, anchor_version
    from jsonb_to_record(destination->'anchor') as target("itemId" uuid, "expectedVersion" integer);
    select * into anchor from public.wbs_items where project_id = in_project_id and id = anchor_id;
    if not found then raise exception 'invalid_parent' using errcode = 'PT422'; end if;
    if anchor.version is distinct from anchor_version then raise exception 'conflict' using errcode = 'PT409'; end if;
    if exists (select 1 from fpm_private.wbs_ancestors(in_project_id, anchor.id) as ancestor
      where ancestor.id = any(roots)) then raise exception 'invalid_cycle' using errcode = 'PT422'; end if;
    if exists (select 1 from fpm_private.wbs_ancestors(in_project_id, anchor.id) as ancestor
      where ancestor.archived_at is not null) then raise exception 'parent_archived' using errcode = 'PT422'; end if;

    if placement = 'inside' then
      target_parent := anchor.id;
    else
      target_parent := anchor.parent_id;
      sort_position := anchor.position;
      sort_side := case when placement = 'before' then -1 else 1 end;
    end if;
  end if;

  with affected as (
    select parent_id from public.wbs_items where project_id = in_project_id and id = any(roots)
    union select target_parent
  ), ordered as (
    select item.id, item.parent_id, item.position::bigint as sort_position, 0 as side, 0::bigint as ordinal
    from public.wbs_items as item
    where item.project_id = in_project_id and not (item.id = any(roots))
      and exists (select 1 from affected where affected.parent_id is not distinct from item.parent_id)
    union all
    select moving.id, target_parent, sort_position, sort_side, moving.ordinal
    from unnest(roots) with ordinality as moving(id, ordinal)
  ), positions as (
    select id, parent_id,
      (row_number() over (partition by parent_id order by ordered.sort_position, side, ordinal) - 1)::integer as position
    from ordered
  ), updated as (
    update public.wbs_items as item set parent_id = positions.parent_id, position = positions.position
    from positions
    where item.project_id = in_project_id and item.id = positions.id
      and (item.parent_id, item.position) is distinct from (positions.parent_id, positions.position)
    returning item.*
  )
  select coalesce(jsonb_agg(to_jsonb(updated)), '[]'::jsonb) into changed from updated;
  return changed;
end;
$$;

create function fpm_private.copy_wbs_branches(in_project_id uuid, targets jsonb, copies jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  roots uuid[];
  copy_count integer;
  existing_count integer;
  matching_count integer;
  saved jsonb;
begin
  if jsonb_typeof(copies) is distinct from 'array' then raise exception 'invalid_input' using errcode = 'PT422'; end if;
  select count(*) into copy_count from jsonb_to_recordset(copies) as copy(
    "itemId" uuid, "expectedVersion" integer, "newId" uuid, name text
  ) having count(*) = count(distinct copy."itemId") and count(*) = count(distinct copy."newId")
    and count(*) = count(copy."expectedVersion") and count(*) = count(copy.name);
  if coalesce(copy_count, 0) = 0 then raise exception 'invalid_input' using errcode = 'PT422'; end if;
  if exists (
    select 1 from jsonb_to_recordset(copies) as original("itemId" uuid)
    join jsonb_to_recordset(copies) as copy("newId" uuid) on original."itemId" = copy."newId"
  ) then raise exception 'invalid_input' using errcode = 'PT422'; end if;

  -- A retry uses the same UUIDs. Return the already committed copies, never create another set.
  select count(*), count(*) filter (where item.project_id = in_project_id and item.created_by = auth.uid()),
    jsonb_agg(to_jsonb(item)) into existing_count, matching_count, saved
  from jsonb_to_recordset(copies) as copy("newId" uuid)
  join public.wbs_items as item on item.id = copy."newId";
  if existing_count > 0 then
    if matching_count = copy_count then return saved; end if;
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;

  roots := fpm_private.resolve_wbs_targets(in_project_id, targets);
  if exists (
    select 1 from unnest(roots) as root(id)
    cross join lateral fpm_private.wbs_ancestors(in_project_id, root.id) as ancestor
    where ancestor.archived_at is not null
  ) then raise exception 'item_archived' using errcode = 'PT422'; end if;

  with recursive source as (
    select item.*, root.ordinal, true as is_root
    from unnest(roots) with ordinality as root(id, ordinal)
    join public.wbs_items as item on item.id = root.id and item.project_id = in_project_id
    union all
    select child.*, source.ordinal, false
    from source join public.wbs_items as child on child.parent_id = source.id
    where child.project_id = in_project_id
  ), mapping as (
    select * from jsonb_to_recordset(copies) as copy("itemId" uuid, "expectedVersion" integer, "newId" uuid, name text)
  ), root_positions as (
    select source.id,
      coalesce((select max(sibling.position) from public.wbs_items as sibling
        where sibling.project_id = in_project_id and sibling.parent_id is not distinct from source.parent_id), -1)
      + row_number() over (partition by source.parent_id order by source.ordinal) as position
    from source where is_root
  ), inserted as (
    insert into public.wbs_items (id, project_id, parent_id, name, position,
      description, deliverable, acceptance_notes, color, created_by, archived_at)
    select copy."newId", in_project_id,
      case when source.is_root then source.parent_id else parent_copy."newId" end,
      btrim(copy.name), coalesce(root_positions.position, source.position)::integer,
      source.description, source.deliverable, source.acceptance_notes, source.color, auth.uid(), source.archived_at
    from source join mapping as copy on copy."itemId" = source.id
    left join mapping as parent_copy on parent_copy."itemId" = source.parent_id
    left join root_positions on root_positions.id = source.id
    where (select count(*) from source) = copy_count
      and not exists (select 1 from source as node left join mapping as revision on revision."itemId" = node.id
        where node.version is distinct from revision."expectedVersion")
    returning *
  )
  select jsonb_agg(to_jsonb(inserted)) into saved from inserted;
  if saved is null then raise exception 'conflict' using errcode = 'PT409'; end if;

  insert into public.wbs_references (wbs_item_id, title, type, url, created_by)
  select copy."newId", reference.title, reference.type, reference.url, auth.uid()
  from jsonb_to_recordset(copies) as copy("itemId" uuid, "newId" uuid)
  join public.wbs_references as reference on reference.wbs_item_id = copy."itemId";
  return saved;
end;
$$;

create function public.apply_wbs_batch(in_project_id uuid, in_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  operation text := in_command->>'kind';
  roots uuid[];
  changed jsonb;
begin
  perform fpm_private.lock_editable_project(in_project_id);
  if operation = 'duplicate' then
    return fpm_private.copy_wbs_branches(in_project_id, in_command->'targets', in_command->'copies');
  end if;

  roots := fpm_private.resolve_wbs_targets(in_project_id, in_command->'targets');
  if operation = 'move' then
    return fpm_private.move_wbs_branches(in_project_id, roots, in_command->'destination');
  end if;
  if operation is null or operation not in ('archive', 'restore') then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;
  if exists (
    select 1 from public.wbs_items as item
    cross join lateral fpm_private.wbs_ancestors(in_project_id, item.parent_id) as ancestor
    where item.project_id = in_project_id and item.id = any(roots) and ancestor.archived_at is not null
  ) then raise exception 'parent_archived' using errcode = 'PT422'; end if;
  if exists (
    select 1 from public.wbs_items where project_id = in_project_id and id = any(roots)
      and (archived_at is not null) <> (operation = 'restore')
  ) then raise exception 'conflict' using errcode = 'PT409'; end if;

  with updated as (
    update public.wbs_items set archived_at = case when operation = 'archive' then clock_timestamp() else null end
    where project_id = in_project_id and id = any(roots)
    returning *
  )
  select jsonb_agg(to_jsonb(updated)) into changed from updated;
  return changed;
end;
$$;

revoke all on all functions in schema fpm_private from public, anon, authenticated;
revoke all on function public.apply_wbs_batch(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_wbs_batch(uuid, jsonb) to authenticated;
