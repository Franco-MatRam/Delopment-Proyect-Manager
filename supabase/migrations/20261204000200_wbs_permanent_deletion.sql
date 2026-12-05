-- Reserve only the former slot, not the deleted content. Parent-owned reservations
-- disappear if that parent is deleted; root-level reservations belong to the project.
create table fpm_private.wbs_reserved_positions (
  project_id uuid not null references public.projects(id) on delete cascade,
  parent_id uuid,
  position integer not null check (position >= 0),
  unique nulls not distinct (project_id, parent_id, position),
  foreign key (project_id, parent_id) references public.wbs_items(project_id, id) on delete cascade
);
alter table fpm_private.wbs_reserved_positions enable row level security;
revoke all on fpm_private.wbs_reserved_positions from public, anon, authenticated;

create view fpm_private.wbs_slots as
  select project_id, parent_id, position from public.wbs_items
  union all
  select project_id, parent_id, position from fpm_private.wbs_reserved_positions;
revoke all on fpm_private.wbs_slots from public, anon, authenticated;

create function fpm_private.check_reserved_wbs_position()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from fpm_private.wbs_reserved_positions as slot
    where slot.project_id = new.project_id and slot.parent_id is not distinct from new.parent_id
      and slot.position = new.position
  ) then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;
  return new;
end;
$$;
revoke all on function fpm_private.check_reserved_wbs_position() from public, anon, authenticated;
create trigger check_reserved_wbs_position before insert or update of parent_id, position
  on public.wbs_items for each row execute function fpm_private.check_reserved_wbs_position();

alter table public.activity_log drop constraint activity_log_action_check,
  add constraint activity_log_action_check check (action in (
    'created', 'updated', 'renamed', 'moved', 'reordered', 'duplicated', 'archived', 'restored',
    'reference_created', 'reference_updated', 'reference_deleted', 'imported', 'deleted'
  ));

create function public.delete_wbs_branch(
  in_project_id uuid, in_root_id uuid, in_code text, in_targets jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  root public.wbs_items;
  current_code text;
  is_archived boolean;
  ids uuid[];
  reviewed_count integer;
  matching_count integer;
begin
  perform fpm_private.lock_editable_project(in_project_id);
  if jsonb_typeof(in_targets) is distinct from 'array' or in_code is null then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;

  select * into root from public.wbs_items where project_id = in_project_id and id = in_root_id;
  if not found then raise exception 'delete_conflict' using errcode = 'PT409'; end if;

  with recursive ancestors as (
    select root.parent_id, root.position, root.archived_at, 0 as distance
    union all
    select parent.parent_id, parent.position, parent.archived_at, ancestors.distance + 1
    from ancestors join public.wbs_items as parent on parent.id = ancestors.parent_id
    where parent.project_id = in_project_id
  ), segments as (
    select (position::bigint + 1)::text as code, distance, archived_at from ancestors
  )
  select string_agg(lpad(code, greatest(2, length(code)), '0'), '.' order by distance desc),
    bool_or(archived_at is not null)
  into current_code, is_archived from segments;

  if not is_archived then raise exception 'delete_active' using errcode = 'PT422'; end if;
  if current_code <> in_code then raise exception 'delete_conflict' using errcode = 'PT409'; end if;

  with recursive branch as (
    select root.id as id, root.version as version
    union all
    select child.id, child.version from branch
    join public.wbs_items as child on child.parent_id = branch.id
    where child.project_id = in_project_id
  ), reviewed as (
    select * from jsonb_to_recordset(in_targets) as target("itemId" uuid, "expectedVersion" integer)
  )
  select array_agg(branch.id), (select count(*) from reviewed),
    (select count(distinct reviewed."itemId") from reviewed join branch
      on branch.id = reviewed."itemId" and branch.version = reviewed."expectedVersion")
  into ids, reviewed_count, matching_count from branch;

  if cardinality(ids) <> reviewed_count or matching_count <> reviewed_count then
    raise exception 'delete_conflict' using errcode = 'PT409';
  end if;

  -- Links belong to the deleted items. Other dependencies protected by a restrictive
  -- foreign key abort the entire operation (including these link deletes and their audit).
  delete from public.wbs_references where wbs_item_id = any(ids);
  with removed as (
    delete from public.wbs_items where project_id = in_project_id and id = any(ids)
    returning id, name, parent_id, position
  )
  insert into public.activity_log (
    project_id, item_id, actor_id, entity_type, entity_id, action, previous_data, created_at
  )
  select in_project_id, id, auth.uid(), 'wbs_item', id, 'deleted',
    jsonb_build_object('name', name, 'parent_id', parent_id, 'position', position), clock_timestamp()
  from removed;

  insert into fpm_private.wbs_reserved_positions (project_id, parent_id, position)
  values (in_project_id, root.parent_id, root.position);
  return null;
exception when foreign_key_violation then
  raise exception 'delete_dependency' using errcode = 'PT422';
end;
$$;
revoke all on function public.delete_wbs_branch(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.delete_wbs_branch(uuid, uuid, text, jsonb) to authenticated;

-- Every append path must observe reserved slots; explicit moves skip them when assigning ranks.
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
  from fpm_private.wbs_slots as sibling
  where sibling.project_id = in_project_id and sibling.parent_id is not distinct from in_parent_id;

  insert into public.wbs_items (id, project_id, parent_id, name, position, created_by)
    values (in_item_id, in_project_id, in_parent_id, btrim(in_name), next_position, auth.uid())
    returning * into item;
  return to_jsonb(item);
end;
$$;

create or replace function fpm_private.move_wbs_branches(in_project_id uuid, roots uuid[], destination jsonb)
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
  ), reserved_ranks as (
    select slot.parent_id, slot.position + 1::bigint
      - row_number() over (partition by slot.parent_id order by slot.position) as first_rank
    from fpm_private.wbs_reserved_positions as slot
    where slot.project_id = in_project_id and exists (
      select 1 from affected where affected.parent_id is not distinct from slot.parent_id
    )
  ), ranked as (
    select id, parent_id,
      row_number() over (partition by parent_id order by ordered.sort_position, side, ordinal) - 1 as rank
    from ordered
  ), positions as (
    select ranked.id, ranked.parent_id,
      (ranked.rank + (select count(*) from reserved_ranks as slot
        where slot.parent_id is not distinct from ranked.parent_id and slot.first_rank <= ranked.rank))::integer as position
    from ranked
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

create or replace function fpm_private.copy_wbs_branches(in_project_id uuid, targets jsonb, copies jsonb)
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
      coalesce((select max(sibling.position) from fpm_private.wbs_slots as sibling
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

create or replace function public.import_wbs_structure(in_project_id uuid, in_request_id uuid, in_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  destination jsonb := in_command->'destination';
  placement text := destination->>'kind';
  data_items jsonb := in_command->'items';
  data_refs jsonb := in_command->'references';
  project public.projects;
  member_role public.project_role;
  receipt fpm_private.wbs_imports;
  payload_hash bytea;
  target_parent uuid;
  target_version integer;
  parent_depth integer := 0;
  parent_archived boolean;
  first_position bigint;
  reachable integer;
  import_depth integer;
  item_ids uuid[];
begin
  if actor is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if not coalesce(fpm_private.valid_portable_uuid(in_request_id::text), false)
    or not coalesce(fpm_private.valid_portable_uuid(in_project_id::text), false) or placement is null
    or placement not in ('new', 'root', 'branch')
    or jsonb_typeof(data_items) is distinct from 'array'
    or jsonb_typeof(data_refs) is distinct from 'array' then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;
  if jsonb_array_length(data_items) > 2000 or jsonb_array_length(data_refs) > 4000
    or octet_length(in_command::text) > 10485760 then
    raise exception 'import_limit' using errcode = 'PT422';
  end if;
  if placement <> 'new' and jsonb_array_length(data_items) = 0 then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;

  -- Serialize retries with the same request ID, without exposing or trusting client audit data.
  perform pg_advisory_xact_lock(hashtextextended(in_request_id::text, 0));
  if placement <> 'new' then member_role := fpm_private.lock_editable_project(in_project_id); end if;
  payload_hash := sha256(convert_to(in_command::text, 'UTF8'));
  select * into receipt from fpm_private.wbs_imports where id = in_request_id;
  if found then
    if receipt.actor_id <> actor or receipt.project_id <> in_project_id or receipt.fingerprint <> payload_hash then
      raise exception 'invalid_input' using errcode = 'PT422';
    end if;
    member_role := fpm_private.lock_editable_project(in_project_id);
    select * into strict project from public.projects where id = in_project_id;
    return to_jsonb(project) || jsonb_build_object('role', member_role);
  end if;

  if not fpm_private.valid_json_records(data_items, '{
    "id": ["string"], "parent_id": ["string", "null"], "name": ["string"],
    "description": ["string"], "deliverable": ["string"], "acceptance_notes": ["string"],
    "position": ["number"], "color": ["string", "null"], "archived_at": ["string", "null"],
    "created_at": ["string"], "updated_at": ["string"]
  }'::jsonb) or not fpm_private.valid_json_records(data_refs, '{
    "id": ["string"], "wbs_item_id": ["string"], "title": ["string"], "type": ["string"],
    "url": ["string"], "created_at": ["string"], "updated_at": ["string"]
  }'::jsonb) then raise exception 'invalid_input' using errcode = 'PT422'; end if;

  if exists (
    select 1 from jsonb_array_elements(data_items || data_refs) as entry(record)
    where not fpm_private.valid_portable_uuid(record->>'id')
      or (record->>'parent_id' is not null and not fpm_private.valid_portable_uuid(record->>'parent_id'))
      or (record->>'wbs_item_id' is not null and not fpm_private.valid_portable_uuid(record->>'wbs_item_id'))
      or not fpm_private.valid_import_date(record->>'created_at')
      or not fpm_private.valid_import_date(record->>'updated_at')
      or (record->>'archived_at' is not null and not fpm_private.valid_import_date(record->>'archived_at'))
  ) then raise exception 'invalid_input' using errcode = 'PT422'; end if;

  if placement = 'branch' then
    if jsonb_typeof(destination->'parentId') is distinct from 'string'
      or not fpm_private.valid_portable_uuid(destination->>'parentId')
      or jsonb_typeof(destination->'expectedVersion') is distinct from 'number' then
      raise exception 'invalid_input' using errcode = 'PT422';
    end if;
    target_parent := (destination->>'parentId')::uuid;
    select version into target_version from public.wbs_items
      where project_id = in_project_id and id = target_parent;
    if not found then raise exception 'invalid_parent' using errcode = 'PT422'; end if;
    if target_version is distinct from (destination->>'expectedVersion')::integer then
      raise exception 'conflict' using errcode = 'PT409';
    end if;
    select count(*), bool_or(archived_at is not null) into parent_depth, parent_archived
    from fpm_private.wbs_ancestors(in_project_id, target_parent);
    if parent_archived then raise exception 'parent_archived' using errcode = 'PT422'; end if;
  end if;

  -- Make the incoming graph self-contained even when the supplied IDs exist elsewhere.
  if exists (
    with incoming as (
      select * from jsonb_to_recordset(data_items) as item(id uuid, parent_id uuid, position integer)
    )
    select 1 from incoming group by id having count(*) > 1
    union all select 1 from incoming group by parent_id, position having count(*) > 1
    union all select 1 from incoming where position < 0 or (parent_id is not null
      and not exists (select 1 from incoming as parent where parent.id = incoming.parent_id))
    union all select 1 from jsonb_to_recordset(data_refs) as ref(id uuid) group by id having count(*) > 1
    union all select 1 from jsonb_to_recordset(data_refs) as ref(wbs_item_id uuid, url text)
      where not fpm_private.valid_web_url(ref.url)
        or not exists (select 1 from incoming where incoming.id = ref.wbs_item_id)
  ) then raise exception 'invalid_input' using errcode = 'PT422'; end if;

  with recursive incoming as (
    select * from jsonb_to_recordset(data_items) as item(id uuid, parent_id uuid)
  ), structure as (
    select id, 1 as depth from incoming where parent_id is null
    union all
    select child.id, structure.depth + 1 from incoming as child
    join structure on child.parent_id = structure.id where structure.depth < 5
  )
  select count(*), coalesce(max(depth), 0) into reachable, import_depth from structure;
  if parent_depth + import_depth > 4 then raise exception 'invalid_depth' using errcode = 'PT422'; end if;
  if reachable <> jsonb_array_length(data_items) then raise exception 'invalid_cycle' using errcode = 'PT422'; end if;

  if placement = 'new' then
    if jsonb_typeof(destination->'project'->'name') is distinct from 'string'
      or jsonb_typeof(destination->'project'->'description') is distinct from 'string' then
      raise exception 'invalid_input' using errcode = 'PT422';
    end if;
    insert into public.projects (id, name, description, created_by)
      values (in_project_id, btrim(destination->'project'->>'name'), destination->'project'->>'description', actor)
      returning * into project;
    member_role := 'owner';
    insert into public.project_members (project_id, user_id, role) values (project.id, actor, member_role);
  else
    select * into strict project from public.projects where id = in_project_id;
  end if;

  select coalesce(max(sibling.position)::bigint + 1, 0) into first_position
  from fpm_private.wbs_slots as sibling
  where sibling.project_id = in_project_id and sibling.parent_id is not distinct from target_parent;

  with inserted as (
    insert into public.wbs_items (
      id, project_id, parent_id, position, name, description, deliverable, acceptance_notes,
      color, archived_at, created_at, updated_at, created_by
    )
    select id, in_project_id, coalesce(parent_id, target_parent),
      (row_number() over (partition by parent_id order by position) - 1
        + case when parent_id is null then first_position else 0 end)::integer,
      btrim(name), description, deliverable, acceptance_notes, color,
      archived_at, created_at, updated_at, actor
    from jsonb_to_recordset(data_items) as imported(
      id uuid, parent_id uuid, position integer, name text, description text, deliverable text,
      acceptance_notes text, color text, archived_at timestamptz, created_at timestamptz, updated_at timestamptz
    )
    returning id
  )
  select array_agg(id) into item_ids from inserted;

  insert into public.wbs_references (id, wbs_item_id, title, type, url, created_at, updated_at, created_by)
  select id, wbs_item_id, btrim(title), type, url, created_at, updated_at, actor
  from jsonb_to_recordset(data_refs) as imported(
    id uuid, wbs_item_id uuid, title text, type text, url text, created_at timestamptz, updated_at timestamptz
  );
  perform fpm_private.label_wbs_creations(in_project_id, item_ids, 'imported');

  insert into public.activity_log (project_id, actor_id, entity_type, entity_id, action, new_data, created_at)
  values (in_project_id, actor, 'project', in_project_id, 'imported', jsonb_build_object(
    'name', project.name,
    'item_count', jsonb_array_length(data_items),
    'reference_count', jsonb_array_length(data_refs),
    'parent_id', target_parent
  ), clock_timestamp());
  insert into fpm_private.wbs_imports (id, project_id, actor_id, fingerprint)
    values (in_request_id, in_project_id, actor, payload_hash);
  return to_jsonb(project) || jsonb_build_object('role', member_role);
exception when unique_violation then
  raise exception 'import_collision' using errcode = 'PT409';
end;
$$;
