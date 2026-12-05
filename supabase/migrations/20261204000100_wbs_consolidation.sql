-- Extend existing data in place. Historical events keep their IDs, actions and snapshots.
alter table public.wbs_references drop constraint wbs_references_type_check,
  add constraint wbs_references_type_check
    check (type in ('link', 'document', 'technical', 'asset', 'gameplay', 'code', 'video', 'other'));

alter table public.activity_log
  add column item_id uuid,
  add column operation_id text,
  alter column new_data drop not null,
  drop constraint activity_log_entity_type_check,
  drop constraint activity_log_action_check,
  add constraint activity_log_entity_type_check
    check (entity_type in ('project', 'wbs_item', 'wbs_reference')),
  add constraint activity_log_action_check check (action in (
    'created', 'updated', 'renamed', 'moved', 'reordered', 'duplicated', 'archived', 'restored',
    'reference_created', 'reference_updated', 'reference_deleted', 'imported'
  )),
  add constraint activity_log_has_snapshot check (previous_data is not null or new_data is not null);

update public.activity_log set item_id = entity_id where entity_type = 'wbs_item';
alter table public.activity_log alter column operation_id set default pg_current_xact_id()::text;
create index activity_log_project_recent_idx
  on public.activity_log (project_id, created_at desc, id desc);
create index activity_log_item_recent_idx
  on public.activity_log (project_id, item_id, created_at desc, id desc) where item_id is not null;

create table fpm_private.wbs_imports (
  id uuid primary key,
  project_id uuid not null references public.projects(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  fingerprint bytea not null
);
alter table fpm_private.wbs_imports enable row level security;
revoke all on table fpm_private.wbs_imports from public, anon, authenticated;

create or replace function fpm_private.record_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target_project uuid;
  target_item uuid;
  change_action text := 'created';
  previous_row jsonb;
  next_row jsonb;
  affected_row jsonb;
begin
  if tg_op <> 'INSERT' then previous_row := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then next_row := to_jsonb(new); end if;
  affected_row := coalesce(next_row, previous_row);

  if tg_op = 'UPDATE' and previous_row - array['version', 'updated_at'] =
      next_row - array['version', 'updated_at'] then
    return null;
  end if;
  if tg_argv[0] = 'project' then
    target_project := new.id;
  elsif tg_argv[0] = 'wbs_item' then
    target_project := new.project_id;
    target_item := new.id;
  else
    target_item := (affected_row->>'wbs_item_id')::uuid;
    select project_id into strict target_project from public.wbs_items where id = target_item;
  end if;

  if tg_argv[0] = 'wbs_reference' then
    change_action := case tg_op
      when 'INSERT' then 'reference_created'
      when 'UPDATE' then 'reference_updated'
      else 'reference_deleted'
    end;
  elsif tg_op = 'UPDATE' then
    change_action := case
      when previous_row->>'archived_at' is null and next_row->>'archived_at' is not null then 'archived'
      when previous_row->>'archived_at' is not null and next_row->>'archived_at' is null then 'restored'
      when tg_argv[0] = 'wbs_item' and previous_row->'parent_id' is distinct from next_row->'parent_id' then 'moved'
      when tg_argv[0] = 'wbs_item' and previous_row->'position' is distinct from next_row->'position' then 'reordered'
      when tg_argv[0] = 'wbs_item' and previous_row->'name' is distinct from next_row->'name' then 'renamed'
      else 'updated'
    end;
  end if;

  insert into public.activity_log (
    project_id, item_id, actor_id, entity_type, entity_id, action, previous_data, new_data, created_at
  ) values (
    target_project, target_item, auth.uid(), tg_argv[0], (affected_row->>'id')::uuid,
    change_action, previous_row, next_row, clock_timestamp()
  );
  return null;
end;
$$;

create trigger audit_wbs_reference after insert or update or delete on public.wbs_references
  for each row execute function fpm_private.record_activity('wbs_reference');

-- Only the server can specialize audit rows written by its own transaction.
create function fpm_private.label_wbs_creations(in_project_id uuid, item_ids uuid[], label text)
returns void language sql set search_path = '' as $$
  update public.activity_log set action = label
  where project_id = in_project_id and entity_type = 'wbs_item' and entity_id = any(item_ids)
    and action = 'created' and operation_id = pg_current_xact_id()::text
$$;

create or replace function public.apply_wbs_batch(in_project_id uuid, in_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  operation text := in_command->>'kind';
  roots uuid[];
  changed jsonb;
  copy_ids uuid[];
  is_retry boolean;
begin
  perform fpm_private.lock_editable_project(in_project_id);
  if operation = 'duplicate' then
    if jsonb_typeof(in_command->'copies') is distinct from 'array' then
      raise exception 'invalid_input' using errcode = 'PT422';
    end if;
    select array_agg(copy."newId"), count(item.id) > 0 into copy_ids, is_retry
    from jsonb_to_recordset(in_command->'copies') as copy("newId" uuid)
    left join public.wbs_items as item on item.id = copy."newId";

    changed := fpm_private.copy_wbs_branches(in_project_id, in_command->'targets', in_command->'copies');
    if not is_retry then
      perform fpm_private.label_wbs_creations(in_project_id, copy_ids, 'duplicated');
    end if;
    return changed;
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

create function public.list_wbs_activity(
  in_project_id uuid, in_item_id uuid, in_action text, in_since timestamptz,
  in_before_at timestamptz, in_before_id uuid
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  -- Resolve display names only for events in a project the caller can read.
  if not exists (
    select 1 from public.projects as project
    join public.project_members as member on member.project_id = project.id
    where project.id = in_project_id and project.archived_at is null and member.user_id = auth.uid()
  ) or (in_item_id is not null and not exists (
    select 1 from public.wbs_items where id = in_item_id and project_id = in_project_id
  )) then raise exception 'forbidden' using errcode = '42501'; end if;
  if (in_before_at is null) <> (in_before_id is null) then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;

  return (
    with matching as (
      select event.*, coalesce(profile.display_name, '') as actor_name
      from public.activity_log as event
      left join public.profiles as profile on profile.id = event.actor_id
      where event.project_id = in_project_id
        and (in_item_id is null or event.item_id = in_item_id)
        and (in_action is null or event.action = in_action)
        and (in_since is null or event.created_at >= in_since)
        and (in_before_at is null or (event.created_at, event.id) < (in_before_at, in_before_id))
      order by event.created_at desc, event.id desc limit 31
    ), page as (
      select * from matching order by created_at desc, id desc limit 30
    )
    select jsonb_build_object(
      'events', coalesce(jsonb_agg(to_jsonb(page) order by created_at desc, id desc), '[]'::jsonb),
      'next', case when (select count(*) from matching) > 30 then (
        select jsonb_build_object('created_at', created_at, 'id', id)
        from page order by created_at, id limit 1
      ) end
    ) from page
  );
end;
$$;

create function public.list_wbs_references(in_project_id uuid, in_item_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if not exists (
    select 1 from public.wbs_items as item join public.projects as project on project.id = item.project_id
    where project.id = in_project_id and project.archived_at is null and item.id = in_item_id
  ) then raise exception 'forbidden' using errcode = '42501'; end if;

  return coalesce((
    select jsonb_agg(to_jsonb(ref) order by ref.created_at, ref.id)
    from public.wbs_references as ref where ref.wbs_item_id = in_item_id
  ), '[]'::jsonb);
end;
$$;

-- No userinfo or non-web schemes. The existing table constraint still protects legacy writes.
create function fpm_private.valid_web_url(address text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  parts text[];
  host text;
begin
  if address is null or char_length(address) > 2048 or strpos(address, chr(92)) > 0 then
    return false;
  end if;
  parts := regexp_match(address,
    '^https?://([a-z0-9]([a-z0-9.-]*[a-z0-9])?|\[[0-9a-f:]+\])(:([0-9]{1,5}))?([/?#][^[:space:][:cntrl:]]*)?$', 'i');
  if parts is null or parts[4]::integer > 65535 then return false; end if;
  host := parts[1];
  if left(host, 1) = '[' then
    return family(substr(host, 2, char_length(host) - 2)::inet) = 6;
  end if;
  -- Disallow ambiguous numeric hosts; accept only dotted-decimal IPv4 in this case.
  if host ~* '(^|\.)([0-9]+|0x[0-9a-f]*)$' then
    return host ~ '^([0-9]{1,3}\.){3}[0-9]{1,3}$'
      and host = pg_catalog.host(host::inet);
  end if;
  return true;
exception when invalid_text_representation then
  return false;
end;
$$;

create function fpm_private.valid_portable_uuid(value text)
returns boolean language sql immutable strict set search_path = '' as $$
  select value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or lower(value) in ('00000000-0000-0000-0000-000000000000', 'ffffffff-ffff-ffff-ffff-ffffffffffff')
$$;

create function public.change_wbs_reference(
  in_project_id uuid, in_item_id uuid, in_reference_id uuid, in_command jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  operation text := in_command->>'kind';
  fields jsonb := in_command->'fields';
  item public.wbs_items;
  current_ref public.wbs_references;
begin
  perform fpm_private.lock_editable_project(in_project_id);
  select * into item from public.wbs_items where project_id = in_project_id and id = in_item_id;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if item.archived_at is not null then raise exception 'item_archived' using errcode = 'PT422'; end if;
  if exists (select 1 from fpm_private.wbs_ancestors(in_project_id, item.parent_id)
    where archived_at is not null) then raise exception 'parent_archived' using errcode = 'PT422'; end if;
  if operation is null or operation not in ('create', 'update', 'delete') then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;
  if not coalesce(fpm_private.valid_portable_uuid(in_reference_id::text), false) then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;
  if operation <> 'delete' and (
    jsonb_typeof(fields->'title') is distinct from 'string'
    or jsonb_typeof(fields->'type') is distinct from 'string'
    or jsonb_typeof(fields->'url') is distinct from 'string'
    or not fpm_private.valid_web_url(fields->>'url')
  ) then raise exception 'invalid_input' using errcode = 'PT422'; end if;

  if operation = 'create' then
    insert into public.wbs_references (id, wbs_item_id, title, type, url, created_by)
      values (in_reference_id, in_item_id, btrim(fields->>'title'), fields->>'type', fields->>'url', auth.uid())
      on conflict (id) do nothing;
    if not found then
      select * into current_ref from public.wbs_references
      where id = in_reference_id and wbs_item_id = in_item_id and created_by = auth.uid();
      if not found then raise exception 'invalid_input' using errcode = 'PT422'; end if;
      if (current_ref.title, current_ref.type, current_ref.url)
        is distinct from (btrim(fields->>'title'), fields->>'type', fields->>'url') then
        raise exception 'reference_conflict' using errcode = 'PT409';
      end if;
    end if;
    return null;
  end if;

  select * into current_ref from public.wbs_references where id = in_reference_id and wbs_item_id = in_item_id;
  if not found or current_ref.updated_at is distinct from (in_command->>'expectedUpdatedAt')::timestamptz then
    raise exception 'reference_conflict' using errcode = 'PT409';
  end if;
  if operation = 'delete' then
    delete from public.wbs_references where id = current_ref.id;
  elsif (current_ref.title, current_ref.type, current_ref.url)
    is distinct from (btrim(fields->>'title'), fields->>'type', fields->>'url') then
    update public.wbs_references set title = btrim(fields->>'title'), type = fields->>'type', url = fields->>'url'
    where id = current_ref.id;
  end if;
  return null;
end;
$$;

create function public.read_wbs_snapshot(in_project_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  metadata jsonb;
begin
  select to_jsonb(project) into metadata from public.projects as project
  where project.id = in_project_id and project.archived_at is null;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;

  return jsonb_build_object(
    'project', metadata,
    'items', public.list_wbs_items(in_project_id),
    'references', coalesce((
      select jsonb_agg(to_jsonb(ref) order by ref.created_at, ref.id)
      from public.wbs_references as ref
      join public.wbs_items as item on item.id = ref.wbs_item_id
      where item.project_id = in_project_id
    ), '[]'::jsonb)
  );
end;
$$;

create function fpm_private.valid_json_records(records jsonb, field_types jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select not exists (
    select 1 from jsonb_array_elements(records) as record(value)
    cross join jsonb_each(field_types) as field(name, types)
    where not (field.types ? coalesce(jsonb_typeof(record.value->field.name), 'missing'))
  )
$$;

create function fpm_private.valid_import_date(value text)
returns boolean language plpgsql immutable strict set search_path = '' as $$
begin
  if value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]+)?(Z|[+-](0[0-9]|1[0-5]):[0-5][0-9])$'
    or left(value, 4) = '0000' then return false; end if;
  return value::timestamptz >= timestamptz '0001-01-01T00:00:00Z'
    and value::timestamptz < timestamptz '10000-01-01T00:00:00Z';
exception when invalid_datetime_format or datetime_field_overflow then
  return false;
end;
$$;

create function public.import_wbs_structure(in_project_id uuid, in_request_id uuid, in_command jsonb)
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
  from public.wbs_items as sibling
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

revoke all on all functions in schema fpm_private from public, anon, authenticated;
revoke all on function
  public.list_wbs_activity(uuid, uuid, text, timestamptz, timestamptz, uuid),
  public.list_wbs_references(uuid, uuid),
  public.change_wbs_reference(uuid, uuid, uuid, jsonb),
  public.read_wbs_snapshot(uuid),
  public.import_wbs_structure(uuid, uuid, jsonb)
from public, anon, authenticated;
grant execute on function
  public.list_wbs_activity(uuid, uuid, text, timestamptz, timestamptz, uuid),
  public.list_wbs_references(uuid, uuid),
  public.change_wbs_reference(uuid, uuid, uuid, jsonb),
  public.read_wbs_snapshot(uuid),
  public.import_wbs_structure(uuid, uuid, jsonb)
to authenticated;
