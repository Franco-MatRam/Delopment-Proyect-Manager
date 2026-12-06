-- Operational tasks own their workflow, identity and audit independently of WBS and Roadmap.
create table public.backlog_tasks (
  id uuid primary key,
  project_id uuid not null references public.projects(id) on delete cascade,
  task_number integer not null check (task_number > 0),
  position integer not null check (position >= 0),
  name text not null check (name = fpm_private.roadmap_trim(name) and fpm_private.roadmap_text_length(name) between 1 and 120),
  description text not null check (fpm_private.roadmap_text_length(description) <= 4000),
  type text not null check (type in ('task', 'feature', 'bug', 'improvement', 'research')),
  status text not null check (status in ('backlog', 'todo', 'in_progress', 'in_review', 'done')),
  priority text not null check (priority in ('critical', 'high', 'medium', 'low', 'none')),
  assignee_id uuid,
  estimated_hours numeric check (estimated_hours between 0 and 999999.99 and estimated_hours = round(estimated_hours, 2)),
  due_on date check (due_on between date '0001-01-01' and date '9999-12-31'),
  acceptance_notes text not null check (fpm_private.roadmap_text_length(acceptance_notes) <= 4000),
  milestone_id uuid,
  milestone_type text not null default 'milestone' check (milestone_type = 'milestone'),
  "references" jsonb not null check (fpm_private.valid_roadmap_references("references")),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  archived_at timestamptz,
  archived_by uuid references auth.users(id) on delete set null,
  version integer not null check (version > 0),
  unique (project_id, id),
  unique (project_id, task_number),
  unique (project_id, position) deferrable initially immediate,
  foreign key (project_id, assignee_id) references public.project_members(project_id, user_id)
    deferrable initially deferred,
  foreign key (project_id, milestone_type, milestone_id)
    references public.roadmap_entries(project_id, entity_type, id) deferrable initially immediate,
  check (archived_at is not null or archived_by is null)
);
create index backlog_assignee_idx on public.backlog_tasks(project_id, assignee_id) where assignee_id is not null;
create index backlog_milestone_idx on public.backlog_tasks(project_id, milestone_id) where milestone_id is not null;

create table public.backlog_wbs_links (
  project_id uuid not null,
  task_id uuid not null,
  wbs_item_id uuid not null,
  primary key (project_id, task_id, wbs_item_id),
  foreign key (project_id, task_id) references public.backlog_tasks(project_id, id) on delete cascade,
  foreign key (project_id, wbs_item_id) references public.wbs_items(project_id, id)
);
create index backlog_wbs_reverse_idx on public.backlog_wbs_links(project_id, wbs_item_id);

create table public.backlog_activity (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  task_id uuid not null,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (action in (
    'created', 'updated', 'duplicated', 'reordered', 'archived', 'restored', 'wbs_unlinked', 'assignee_removed', 'imported'
  )),
  operation_id uuid not null,
  previous_data jsonb,
  new_data jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (project_id, task_id) references public.backlog_tasks(project_id, id) on delete cascade
);
create index backlog_activity_project_idx on public.backlog_activity(project_id, created_at desc, id desc);
create index backlog_activity_task_idx on public.backlog_activity(project_id, task_id, created_at desc, id desc);

create table fpm_private.backlog_numbers (
  project_id uuid primary key references public.projects(id) on delete cascade,
  last_number integer not null check (last_number >= 0)
);

alter table public.backlog_tasks enable row level security;
alter table public.backlog_wbs_links enable row level security;
alter table public.backlog_activity enable row level security;
alter table fpm_private.backlog_numbers enable row level security;
revoke all on public.backlog_tasks, public.backlog_wbs_links, public.backlog_activity,
  fpm_private.backlog_numbers from public, anon, authenticated;
grant select on public.backlog_tasks, public.backlog_wbs_links, public.backlog_activity to authenticated;
create policy read_member_backlog on public.backlog_tasks for select to authenticated
  using (project_id in (select id from public.projects where archived_at is null));
create policy read_member_backlog_links on public.backlog_wbs_links for select to authenticated
  using (project_id in (select id from public.projects where archived_at is null));
create policy read_member_backlog_activity on public.backlog_activity for select to authenticated
  using (project_id in (select id from public.projects where archived_at is null));

create function fpm_private.backlog_task_json(task public.backlog_tasks)
returns jsonb language sql stable set search_path = '' as $$
  select (to_jsonb(task) - 'milestone_type') || jsonb_build_object('wbs_item_ids', coalesce((
    select jsonb_agg(link.wbs_item_id order by link.wbs_item_id)
    from public.backlog_wbs_links link where (link.project_id, link.task_id) = (task.project_id, task.id)
  ), '[]'::jsonb))
$$;

create function fpm_private.backlog_tasks_json(in_project_id uuid, ids uuid[] default null)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(fpm_private.backlog_task_json(task) order by task.position), '[]'::jsonb)
  from public.backlog_tasks task where task.project_id = in_project_id and (ids is null or task.id = any(ids))
$$;

create function public.read_backlog(in_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform fpm_private.require_roadmap_member(in_project_id);
  return jsonb_build_object(
    'tasks', fpm_private.backlog_tasks_json(in_project_id),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', member.user_id, 'label',
        coalesce(nullif(profile.display_name, ''), account.email, member.user_id::text))
        order by coalesce(nullif(profile.display_name, ''), account.email), member.user_id)
      from public.project_members member
      join auth.users account on account.id = member.user_id
      left join public.profiles profile on profile.id = member.user_id
      where member.project_id = in_project_id
    ), '[]'::jsonb)
  );
end;
$$;

create function fpm_private.record_backlog_event(task public.backlog_tasks, action text, before jsonb, op uuid)
returns void language sql set search_path = '' as $$
  insert into public.backlog_activity(project_id, task_id, actor_id, action, operation_id, previous_data, new_data)
  values (task.project_id, task.id, auth.uid(), action, op, before, fpm_private.backlog_task_json(task))
$$;

create function fpm_private.backlog_fields(fields jsonb)
returns public.backlog_tasks language plpgsql set search_path = '' as $$
declare entry public.backlog_tasks;
begin
  if jsonb_typeof(fields) is distinct from 'object' or not fpm_private.valid_json_records(jsonb_build_array(fields), '{
    "name":["string"],"description":["string"],"type":["string"],"status":["string"],"priority":["string"],
    "estimated_hours":["number","null"],"due_on":["string","null"],"acceptance_notes":["string"],
    "milestone_id":["string","null"],"references":["array"],"wbs_item_ids":["array"]
  }') then raise exception 'invalid_input' using errcode = 'PT422'; end if;
  if (fields->>'milestone_id' is not null and not fpm_private.valid_portable_uuid(fields->>'milestone_id'))
    or (fields->>'due_on' is not null and (fields->>'due_on' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or left(fields->>'due_on', 4) = '0000'))
    or jsonb_array_length(fields->'wbs_item_ids') > 2000 or exists (
      select 1 from jsonb_array_elements_text(fields->'wbs_item_ids') as link(id)
      where id is null or not fpm_private.valid_portable_uuid(id)
    ) then raise exception 'invalid_input' using errcode = 'PT422'; end if;

  entry := jsonb_populate_record(null::public.backlog_tasks, fields - array[
    'id', 'project_id', 'task_number', 'position', 'version', 'assignee_id', 'archived_by',
    'archived_at', 'created_at', 'created_by', 'updated_at', 'milestone_type'
  ]);
  entry.name := fpm_private.roadmap_trim(entry.name);
  -- Keep only portable reference data, including for direct RPC callers.
  select coalesce(jsonb_agg(jsonb_build_object(
    'title', case when jsonb_typeof(ref->'title') = 'string'
      then to_jsonb(fpm_private.roadmap_trim(ref->>'title')) else ref->'title' end,
    'type', ref->'type', 'url', ref->'url'
  ) order by ord), '[]'::jsonb) into entry."references"
  from jsonb_array_elements(fields->'references') with ordinality as refs(ref, ord);
  entry.milestone_type := 'milestone';
  return entry;
end;
$$;

create function fpm_private.set_backlog_links(task public.backlog_tasks, links jsonb)
returns void language plpgsql set search_path = '' as $$
declare ids uuid[];
begin
  select coalesce(array_agg(link.id::uuid), '{}'::uuid[]) into ids from jsonb_array_elements_text(links) link(id);
  if cardinality(ids) <> (select count(distinct id) from unnest(ids) link(id))
    then raise exception 'invalid_input' using errcode = 'PT422'; end if;
  if exists (
    select 1 from unnest(ids) as link(id) where not exists (
      select 1 from public.wbs_items item where item.project_id = task.project_id and item.id = link.id
    )
  ) then raise exception 'backlog_link' using errcode = 'PT422'; end if;
  delete from public.backlog_wbs_links where project_id = task.project_id and task_id = task.id
    and not (wbs_item_id = any(ids));
  insert into public.backlog_wbs_links(project_id, task_id, wbs_item_id)
    select task.project_id, task.id, unnest(ids) on conflict do nothing;
end;
$$;

create function fpm_private.versioned_backlog_task(in_project_id uuid, target jsonb)
returns public.backlog_tasks language plpgsql set search_path = '' as $$
declare task public.backlog_tasks;
begin
  if jsonb_typeof(target->'id') is distinct from 'string' or not fpm_private.valid_portable_uuid(target->>'id')
    or jsonb_typeof(target->'expectedVersion') is distinct from 'number' then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;
  select * into task from public.backlog_tasks where project_id = in_project_id and id = (target->>'id')::uuid
    for update;
  if not found or task.version is distinct from (target->>'expectedVersion')::integer then
    raise exception 'conflict' using errcode = 'PT409';
  end if;
  return task;
end;
$$;

create function public.change_backlog(in_project_id uuid, in_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  command text := in_command->>'kind';
  actor uuid := auth.uid();
  op uuid := gen_random_uuid();
  fields jsonb;
  entry public.backlog_tasks;
  task public.backlog_tasks;
  before jsonb;
  target jsonb;
  id_value uuid;
  ids uuid[] := '{}'::uuid[];
  changed_ids uuid[] := '{}'::uuid[];
  position_a integer;
  position_b integer;
  before_b jsonb;
  change_field text := in_command->'change'->>'field';
  change_value text := in_command->'change'->>'value';
  action text;
  now_at timestamptz;
begin
  perform fpm_private.lock_editable_project(in_project_id);
  now_at := clock_timestamp();
  if command in ('save', 'duplicate') then
    if jsonb_typeof(in_command->'id') is distinct from 'string' or not fpm_private.valid_portable_uuid(in_command->>'id')
      or (command = 'save' and coalesce(jsonb_typeof(in_command->'expectedVersion'), '') not in ('null', 'number'))
      or (command = 'duplicate' and (in_command->'id') = (in_command->'source'->'id')) then
      raise exception 'invalid_input' using errcode = 'PT422';
    end if;
    id_value := (in_command->>'id')::uuid;
    if command = 'duplicate' or in_command->>'expectedVersion' is null then
      -- Create/duplicate retries carry the same new UUID and never overwrite a committed task.
      if exists (select 1 from public.backlog_tasks where id = id_value and project_id = in_project_id and created_by = actor)
        then return fpm_private.backlog_tasks_json(in_project_id, array[id_value]); end if;
    else
      task := fpm_private.versioned_backlog_task(in_project_id, in_command);
      if task.archived_at is not null then raise exception 'item_archived' using errcode = 'PT422'; end if;
      before := fpm_private.backlog_task_json(task);
    end if;

    if command = 'duplicate' then
      entry := fpm_private.versioned_backlog_task(in_project_id, in_command->'source');
      fields := fpm_private.backlog_task_json(entry);
      while fpm_private.roadmap_text_length(entry.name) > 112 loop
        entry.name := left(entry.name, -1);
      end loop;
      fields := jsonb_set(fields, '{name}', to_jsonb(entry.name || ' (copia)'));
    else
      fields := in_command->'fields';
    end if;

    entry := fpm_private.backlog_fields(fields);
    if jsonb_typeof(fields->'assignee_id') is distinct from 'null' then
      if jsonb_typeof(fields->'assignee_id') is distinct from 'string'
        or not fpm_private.valid_portable_uuid(fields->>'assignee_id') then
        raise exception 'invalid_input' using errcode = 'PT422';
      end if;
      entry.assignee_id := (fields->>'assignee_id')::uuid;
      -- Lock the membership while writing, including when the assignee is a viewer.
      perform 1 from public.project_members where project_id = in_project_id and user_id = entry.assignee_id for key share;
      if not found then raise exception 'backlog_assignee' using errcode = 'PT422'; end if;
    end if;

    if before is null then
      entry.id := id_value;
      entry.project_id := in_project_id;
      insert into fpm_private.backlog_numbers as counter(project_id, last_number) values (in_project_id, 1)
        on conflict (project_id) do update set last_number = counter.last_number + 1
        returning last_number into entry.task_number;
      select coalesce(max(position) + 1, 0) into entry.position from public.backlog_tasks where project_id = in_project_id;
      entry.created_by := actor;
      entry.created_at := now_at;
      entry.updated_at := now_at;
      entry.version := 1;
      insert into public.backlog_tasks select (entry).* returning * into task;
      action := case when command = 'duplicate' then 'duplicated' else 'created' end;
    else
      -- Compare normalized scalars and the WBS set, not the order of link input.
      if (task.name, task.description, task.type, task.status, task.priority, task.assignee_id,
          task.estimated_hours, task.due_on, task.acceptance_notes, task.milestone_id, task."references")
        is not distinct from (entry.name, entry.description, entry.type, entry.status, entry.priority, entry.assignee_id,
          entry.estimated_hours, entry.due_on, entry.acceptance_notes, entry.milestone_id, entry."references")
        and before->'wbs_item_ids' = (
          select coalesce(jsonb_agg(id::uuid order by id::uuid), '[]'::jsonb)
          from jsonb_array_elements_text(fields->'wbs_item_ids') as link(id)
        ) then return '[]'::jsonb;
      end if;
      update public.backlog_tasks set
        name = entry.name, description = entry.description, type = entry.type, status = entry.status,
        priority = entry.priority, assignee_id = entry.assignee_id, estimated_hours = entry.estimated_hours,
        due_on = entry.due_on, acceptance_notes = entry.acceptance_notes, milestone_id = entry.milestone_id,
        "references" = entry."references", version = task.version + 1, updated_at = now_at
      where id = task.id returning * into task;
      action := 'updated';
    end if;
    perform fpm_private.set_backlog_links(task, fields->'wbs_item_ids');
    perform fpm_private.record_backlog_event(task, action, before, op);
    ids := array[task.id];

  elsif command in ('bulk', 'reorder') then
    if jsonb_typeof(in_command->'targets') is distinct from 'array' then
      raise exception 'invalid_input' using errcode = 'PT422';
    end if;
    -- Check the entire reviewed selection before touching any row.
    for target in select value from jsonb_array_elements(in_command->'targets') loop
      task := fpm_private.versioned_backlog_task(in_project_id, target);
      if task.id = any(ids) then raise exception 'invalid_input' using errcode = 'PT422'; end if;
      if task.archived_at is not null and (command = 'reorder' or change_field is distinct from 'archived')
        then raise exception 'item_archived' using errcode = 'PT422'; end if;
      ids := array_append(ids, task.id);
    end loop;
    if cardinality(ids) = 0 then raise exception 'invalid_input' using errcode = 'PT422'; end if;

    if command = 'reorder' then
      if cardinality(ids) <> 2 then raise exception 'invalid_input' using errcode = 'PT422'; end if;
      select position, fpm_private.backlog_task_json(t) into position_a, before from public.backlog_tasks t where id = ids[1];
      select position, fpm_private.backlog_task_json(t) into position_b, before_b from public.backlog_tasks t where id = ids[2];
      if exists (
        select 1 from public.backlog_tasks where project_id = in_project_id and archived_at is null
          and position > least(position_a, position_b) and position < greatest(position_a, position_b)
      ) then raise exception 'conflict' using errcode = 'PT409'; end if;
      for task in update public.backlog_tasks
        set position = case when id = ids[1] then position_b else position_a end,
          version = version + 1, updated_at = now_at
        where id = any(ids) returning *
      loop
        perform fpm_private.record_backlog_event(task, 'reordered',
          case when task.id = ids[1] then before else before_b end, op);
      end loop;
    else
      if not coalesce(
        (change_field = 'archived' and jsonb_typeof(in_command->'change'->'value') = 'boolean')
        or (change_field = 'status' and change_value in ('backlog','todo','in_progress','in_review','done'))
        or (change_field = 'priority' and change_value in ('critical','high','medium','low','none')), false
      ) then raise exception 'invalid_input' using errcode = 'PT422'; end if;
      for task in select * from public.backlog_tasks where id = any(ids) loop
        if (change_field = 'status' and task.status = change_value)
          or (change_field = 'priority' and task.priority = change_value)
          or (change_field = 'archived' and (task.archived_at is not null) = (change_value = 'true'))
          then continue; end if;
        before := fpm_private.backlog_task_json(task);
        update public.backlog_tasks set
          status = case when change_field = 'status' then change_value else status end,
          priority = case when change_field = 'priority' then change_value else priority end,
          archived_at = case when change_field <> 'archived' then archived_at when change_value = 'true' then now_at else null end,
          archived_by = case when change_field <> 'archived' then archived_by when change_value = 'true' then actor else null end,
          version = version + 1, updated_at = now_at
        where id = task.id returning * into task;
        action := case when change_field <> 'archived' then 'updated'
          when change_value = 'true' then 'archived' else 'restored' end;
        perform fpm_private.record_backlog_event(task, action, before, op);
        changed_ids := array_append(changed_ids, task.id);
      end loop;
      ids := changed_ids;
    end if;
  else
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;
  return fpm_private.backlog_tasks_json(in_project_id, ids);
exception
  when foreign_key_violation then raise exception 'backlog_link' using errcode = 'PT422';
  when unique_violation or check_violation or not_null_violation or invalid_text_representation
    or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range
    then raise exception 'invalid_input' using errcode = 'PT422';
end;
$$;

create function public.list_backlog_activity(
  in_project_id uuid, in_task_id uuid, in_before_at timestamptz, in_before_id uuid
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform fpm_private.require_roadmap_member(in_project_id);
  if (in_before_at is null) <> (in_before_id is null) then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;
  return (
    with entries as (
      select event.*, coalesce(nullif(profile.display_name, ''),
        case when event.actor_id is null then 'Sistema' else 'Usuario' end) as actor_name,
        row_number() over (order by event.created_at desc, event.id desc) as row_num
      from public.backlog_activity event left join public.profiles profile on profile.id = event.actor_id
      where event.project_id = in_project_id and (in_task_id is null or event.task_id = in_task_id)
        and (in_before_at is null or (event.created_at, event.id) < (in_before_at, in_before_id))
      order by event.created_at desc, event.id desc limit 51
    )
    select jsonb_build_object(
      'events', coalesce(jsonb_agg(to_jsonb(entries) - 'row_num' order by row_num) filter (where row_num <= 50), '[]'::jsonb),
      'next', (select jsonb_build_object('id', edge.id, 'created_at', edge.created_at) from entries edge
        where edge.row_num = 50 and exists (select 1 from entries where row_num = 51))
    ) from entries
  );
end;
$$;

-- Revocation is a real change to the task, including archived tasks. Do not leave
-- an assignment that will silently come back if the user rejoins the project.
create function fpm_private.backlog_member_removed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare task public.backlog_tasks; before jsonb; op uuid := gen_random_uuid();
begin
  for task in select * from public.backlog_tasks
    where project_id = old.project_id and assignee_id = old.user_id for update
  loop
    before := fpm_private.backlog_task_json(task);
    update public.backlog_tasks set assignee_id = null, version = version + 1, updated_at = clock_timestamp()
      where id = task.id returning * into task;
    perform fpm_private.record_backlog_event(task, 'assignee_removed', before, op);
  end loop;
  return null;
end;
$$;
create trigger backlog_member_removed after delete on public.project_members
  for each row execute function fpm_private.backlog_member_removed();

-- Keep the reviewed WBS deletion contract. Remove only links, audit the full
-- before/after task, and roll everything back if the existing deletion fails.
alter function public.delete_wbs_branch(uuid, uuid, text, jsonb) set schema fpm_private;
alter function fpm_private.delete_wbs_branch(uuid, uuid, text, jsonb) rename to delete_wbs_branch_core;
create function public.delete_wbs_branch(in_project_id uuid, in_root_id uuid, in_code text, in_targets jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  task public.backlog_tasks;
  ids uuid[];
  before jsonb;
  op uuid := gen_random_uuid();
begin
  perform fpm_private.lock_editable_project(in_project_id);
  with recursive branch as (
    select id from public.wbs_items where project_id = in_project_id and id = in_root_id
    union all
    select child.id from branch join public.wbs_items child on child.parent_id = branch.id
    where child.project_id = in_project_id
  ) select array_agg(id) into ids from branch;

  for task in select * from public.backlog_tasks candidate
    where candidate.project_id = in_project_id and exists (
      select 1 from public.backlog_wbs_links link where (link.project_id, link.task_id) = (candidate.project_id, candidate.id)
        and link.wbs_item_id = any(ids)
    ) for update
  loop
    before := fpm_private.backlog_task_json(task);
    delete from public.backlog_wbs_links where project_id = in_project_id
      and task_id = task.id and wbs_item_id = any(ids);
    update public.backlog_tasks set version = version + 1, updated_at = clock_timestamp()
      where id = task.id returning * into task;
    perform fpm_private.record_backlog_event(task, 'wbs_unlinked', before, op);
  end loop;
  return fpm_private.delete_wbs_branch_core(in_project_id, in_root_id, in_code, in_targets);
end;
$$;

create function public.read_project_backup_v3(in_project_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.read_project_backup(in_project_id) ||
    jsonb_build_object('backlog', fpm_private.backlog_tasks_json(in_project_id))
$$;

create function fpm_private.import_backlog(in_project_id uuid, data jsonb, op uuid)
returns void language plpgsql set search_path = '' as $$
declare fields jsonb; task public.backlog_tasks; max_number integer := 0;
begin
  if not fpm_private.valid_json_records(data, '{
    "id":["string"],"task_number":["number"],"position":["number"],
    "created_at":["string"],"updated_at":["string"],"archived_at":["string","null"]
  }') then raise exception 'invalid_input' using errcode = 'PT422'; end if;
  for fields in select value from jsonb_array_elements(data) loop
    if not fpm_private.valid_portable_uuid(fields->>'id')
      or not fpm_private.valid_import_date(fields->>'created_at')
      or not fpm_private.valid_import_date(fields->>'updated_at')
      or (fields->>'archived_at' is not null and not fpm_private.valid_import_date(fields->>'archived_at'))
      then raise exception 'invalid_input' using errcode = 'PT422'; end if;
    task := fpm_private.backlog_fields(fields);
    task.id := (fields->>'id')::uuid;
    task.project_id := in_project_id;
    task.task_number := (fields->>'task_number')::integer;
    task.position := (fields->>'position')::integer;
    task.created_at := (fields->>'created_at')::timestamptz;
    task.updated_at := (fields->>'updated_at')::timestamptz;
    task.archived_at := (fields->>'archived_at')::timestamptz;
    task.created_by := auth.uid();
    task.version := 1;
    insert into public.backlog_tasks select (task).*;
    perform fpm_private.set_backlog_links(task, fields->'wbs_item_ids');
    perform fpm_private.record_backlog_event(task, 'imported', null, op);
    max_number := greatest(max_number, task.task_number);
  end loop;
  insert into fpm_private.backlog_numbers(project_id, last_number) values (in_project_id, max_number);
end;
$$;

-- Preserve old clients and prevent old import entry points from dropping a section.
alter function public.import_project_backup(uuid, uuid, jsonb) set schema fpm_private;
alter function fpm_private.import_project_backup(uuid, uuid, jsonb) rename to import_roadmap_backup;
create function public.import_project_backup(in_project_id uuid, in_request_id uuid, in_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if in_command ? 'backlog' then raise exception 'invalid_input' using errcode = 'PT422'; end if;
  return fpm_private.import_roadmap_backup(in_project_id, in_request_id, in_command);
end;
$$;

create or replace function public.import_wbs_structure(in_project_id uuid, in_request_id uuid, in_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if in_command ?| array['roadmap', 'backlog'] then raise exception 'invalid_input' using errcode = 'PT422'; end if;
  return fpm_private.import_wbs_core(in_project_id, in_request_id, in_command);
end;
$$;

create function public.import_project_backup_v3(in_project_id uuid, in_request_id uuid, in_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare already_imported boolean; project jsonb;
begin
  if auth.uid() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(in_command->'backlog') is distinct from 'array'
    then raise exception 'invalid_input' using errcode = 'PT422'; end if;
  perform pg_advisory_xact_lock(hashtextextended(in_request_id::text, 0));
  select exists(select 1 from fpm_private.wbs_imports where id = in_request_id) into already_imported;
  -- Pass the full payload: the common receipt fingerprints every section of the copy.
  project := fpm_private.import_roadmap_backup(in_project_id, in_request_id, in_command);
  if not already_imported then
    perform fpm_private.import_backlog(in_project_id, in_command->'backlog', in_request_id);
  end if;
  return project;
exception
  when unique_violation then raise exception 'import_collision' using errcode = 'PT409';
  when check_violation or not_null_violation or foreign_key_violation or invalid_text_representation
    or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range
    then raise exception 'invalid_input' using errcode = 'PT422';
end;
$$;

create trigger pm_signal_backlog after insert on public.backlog_activity
  for each row execute function fpm_private.signal_project_activity('backlog');

create function fpm_private.signal_backlog_membership()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then
    perform realtime.send('{}'::jsonb, 'backlog', 'pm:project:' || old.project_id::text, true);
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and old.project_id is distinct from new.project_id) then
    perform realtime.send('{}'::jsonb, 'backlog', 'pm:project:' || new.project_id::text, true);
  end if;
  return null;
end;
$$;
create trigger pm_signal_backlog_membership after insert or update or delete on public.project_members
  for each row execute function fpm_private.signal_backlog_membership();

revoke all on all functions in schema fpm_private from public, anon, authenticated;
revoke all on function public.read_backlog(uuid), public.change_backlog(uuid, jsonb),
  public.list_backlog_activity(uuid, uuid, timestamptz, uuid), public.delete_wbs_branch(uuid, uuid, text, jsonb),
  public.read_project_backup_v3(uuid), public.import_project_backup_v3(uuid, uuid, jsonb),
  public.import_project_backup(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.read_backlog(uuid), public.change_backlog(uuid, jsonb),
  public.list_backlog_activity(uuid, uuid, timestamptz, uuid), public.delete_wbs_branch(uuid, uuid, text, jsonb),
  public.read_project_backup_v3(uuid), public.import_project_backup_v3(uuid, uuid, jsonb),
  public.import_project_backup(uuid, uuid, jsonb) to authenticated;
