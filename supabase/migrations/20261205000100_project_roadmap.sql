-- Planning is independent from the WBS. The type participates in both foreign
-- keys so a phase cannot become a child, or become the source of a WBS link.
create function fpm_private.roadmap_trim(value text)
returns text language sql immutable strict set search_path = '' as $$
  select btrim(value, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
$$;

create function fpm_private.roadmap_text_length(value text)
returns integer language sql immutable strict set search_path = '' as $$
  -- HTML and the existing JavaScript reference validator count UTF-16 units.
  select char_length(value) + char_length(regexp_replace(value, U&'[^\+010000-\+10FFFF]', '', 'g'))
$$;

create function fpm_private.valid_roadmap_references(value jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(value) is distinct from 'array' then return false; end if;
  if jsonb_array_length(value) > 50 or not fpm_private.valid_json_records(value,
    '{"title":["string"],"type":["string"],"url":["string"]}') then return false; end if;
  return not exists (
    select 1 from jsonb_array_elements(value) as reference(fields)
    where fields - array['title','type','url'] <> '{}'::jsonb
      or fields->>'title' <> fpm_private.roadmap_trim(fields->>'title')
      or fpm_private.roadmap_text_length(fields->>'title') not between 1 and 160
      or not fpm_private.valid_web_url(fields->>'url')
      or fpm_private.roadmap_text_length(fields->>'url') > 2048
      or fields->>'url' ~ U&'[\0001-\0020\007F-\009F\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
      or not (
        fields->>'type' in ('link','document','technical','asset','gameplay','code','video','other')
        or (
          starts_with(fields->>'type', 'custom:')
          and char_length(fields->>'type') between 8 and 87
          and fields->>'type' !~ U&'[\0001-\001F\007F-\009F]'
          and substring(fields->>'type' from 8) = fpm_private.roadmap_trim(substring(fields->>'type' from 8))
        )
      )
  );
end;
$$;

create table public.roadmap_entries (
  id uuid primary key,
  project_id uuid not null references public.projects(id) on delete cascade,
  entity_type text not null check (entity_type in ('phase','milestone')),
  phase_id uuid,
  phase_type text not null default 'phase' check (phase_type = 'phase'),
  position integer not null check (position >= 0),
  name text not null check (name = fpm_private.roadmap_trim(name) and fpm_private.roadmap_text_length(name) between 1 and 120),
  description text not null check (fpm_private.roadmap_text_length(description) <= 4000),
  objective text not null check (fpm_private.roadmap_text_length(objective) <= 4000),
  deliverable text not null check (fpm_private.roadmap_text_length(deliverable) <= 4000),
  start_on date check (start_on between date '0001-01-01' and date '9999-12-31'),
  end_on date check (end_on between date '0001-01-01' and date '9999-12-31'),
  target_on date check (target_on between date '0001-01-01' and date '9999-12-31'),
  priority text check (priority in ('low','normal','high')),
  status text check (status in ('planned','in_progress','blocked','completed')),
  progress integer check (progress between 0 and 100),
  acceptance_notes text check (fpm_private.roadmap_text_length(acceptance_notes) <= 4000),
  notes text check (fpm_private.roadmap_text_length(notes) <= 4000),
  web_references jsonb check (web_references is null or fpm_private.valid_roadmap_references(web_references)),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  version integer not null default 1 check (version > 0),
  unique (project_id, entity_type, id),
  unique nulls not distinct (project_id, entity_type, phase_id, position) deferrable initially immediate,
  foreign key (project_id, phase_type, phase_id) references public.roadmap_entries(project_id, entity_type, id),
  check (start_on <= end_on),
  check (
    (entity_type = 'phase' and phase_id is null and target_on is null and priority is null
      and status is null and progress is null and acceptance_notes is null and notes is null and web_references is null)
    or
    (entity_type = 'milestone' and start_on is null and end_on is null and priority is not null
      and status is not null and progress is not null and acceptance_notes is not null and notes is not null and web_references is not null)
  )
);

create table public.roadmap_wbs_links (
  project_id uuid not null,
  milestone_id uuid not null,
  milestone_type text not null default 'milestone' check (milestone_type = 'milestone'),
  wbs_item_id uuid not null,
  primary key (project_id, milestone_id, wbs_item_id),
  foreign key (project_id, milestone_type, milestone_id)
    references public.roadmap_entries(project_id, entity_type, id) on delete cascade,
  -- No implicit unlinking, even for archived entries in either module.
  foreign key (project_id, wbs_item_id) references public.wbs_items(project_id, id)
);
create index roadmap_links_wbs_idx on public.roadmap_wbs_links (project_id, wbs_item_id);

create table public.roadmap_activity (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  actor_id uuid references auth.users(id) on delete set null,
  entity_type text not null,
  entity_id uuid not null,
  action text not null check (action in ('created','updated','archived','restored','reordered','imported')),
  previous_data jsonb,
  new_data jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (project_id, entity_type, entity_id)
    references public.roadmap_entries(project_id, entity_type, id) on delete cascade
);
create index roadmap_activity_project_idx on public.roadmap_activity (project_id, created_at desc, id desc);
create index roadmap_activity_target_idx
  on public.roadmap_activity (project_id, entity_type, entity_id, created_at desc, id desc);

alter table public.roadmap_entries enable row level security;
alter table public.roadmap_wbs_links enable row level security;
alter table public.roadmap_activity enable row level security;
revoke all on public.roadmap_entries, public.roadmap_wbs_links, public.roadmap_activity
  from public, anon, authenticated;
grant select on public.roadmap_entries, public.roadmap_wbs_links, public.roadmap_activity to authenticated;
create policy read_member_roadmap on public.roadmap_entries for select to authenticated
  using (project_id in (select id from public.projects where archived_at is null));
create policy read_member_roadmap_links on public.roadmap_wbs_links for select to authenticated
  using (project_id in (select id from public.projects where archived_at is null));
create policy read_member_roadmap_activity on public.roadmap_activity for select to authenticated
  using (project_id in (select id from public.projects where archived_at is null));

create function fpm_private.roadmap_entry_json(entry public.roadmap_entries)
returns jsonb language sql stable set search_path = '' as $$
  select (to_jsonb(entry) - array['entity_type','phase_type','web_references'] ||
    case when entry.entity_type = 'phase' then '{}'::jsonb else jsonb_build_object(
      'references', entry.web_references,
      'wbs_item_ids', coalesce((
        select jsonb_agg(link.wbs_item_id order by link.wbs_item_id)
        from public.roadmap_wbs_links as link
        where link.project_id = entry.project_id and link.milestone_id = entry.id
      ), '[]'::jsonb)
    ) end)
    - case when entry.entity_type = 'phase'
        then array['phase_id','target_on','status','priority','progress','notes','acceptance_notes']
        else array['start_on','end_on'] end
$$;

create function fpm_private.require_roadmap_member(in_project_id uuid)
returns void language plpgsql stable set search_path = '' as $$
begin
  if not exists (
    select 1 from public.project_members as member
    join public.projects as project on project.id = member.project_id
    where member.project_id = in_project_id and member.user_id = auth.uid()
      and project.archived_at is null
  ) then raise exception 'forbidden' using errcode = '42501'; end if;
end;
$$;

create function fpm_private.roadmap_snapshot(in_project_id uuid, in_ids uuid[] default null)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'phases', coalesce(jsonb_agg(fpm_private.roadmap_entry_json(entry) order by position, id)
      filter (where entity_type = 'phase'), '[]'::jsonb),
    'milestones', coalesce(jsonb_agg(fpm_private.roadmap_entry_json(entry) order by position, id)
      filter (where entity_type = 'milestone'), '[]'::jsonb)
  )
  from public.roadmap_entries as entry
  where project_id = in_project_id and (in_ids is null or id = any(in_ids))
$$;

create function public.read_roadmap(in_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform fpm_private.require_roadmap_member(in_project_id);
  return fpm_private.roadmap_snapshot(in_project_id);
end;
$$;

create function public.read_project_backup(in_project_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  -- A single MVCC snapshot covers both modules, including archived WBS link targets.
  select public.read_wbs_snapshot(in_project_id)
    || jsonb_build_object('roadmap', public.read_roadmap(in_project_id))
$$;

create function fpm_private.roadmap_save_fields(entity text, fields jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  field_types jsonb := '{"name":["string"],"description":["string"],"objective":["string"],"deliverable":["string"]}';
  normalized jsonb;
  links jsonb;
begin
  if entity = 'phase' then
    field_types := field_types || '{"start_on":["string","null"],"end_on":["string","null"]}';
  else
    field_types := field_types || '{
      "phase_id":["string","null"],"target_on":["string","null"],"priority":["string"],"status":["string"],
      "progress":["number"],"acceptance_notes":["string"],"notes":["string"],
      "references":["array"],"wbs_item_ids":["array"]
    }';
  end if;
  if jsonb_typeof(fields) is distinct from 'object'
    or not fpm_private.valid_json_records(jsonb_build_array(fields), field_types)
    or exists (
      select 1 from jsonb_each_text(fields) as field(key, value)
      where field.key in ('start_on','end_on','target_on') and value is not null
        and value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    ) then raise exception 'invalid_input' using errcode = 'PT422'; end if;

  select jsonb_object_agg(key, fields->key) into normalized from jsonb_object_keys(field_types) as keys(key);
  normalized := normalized || jsonb_build_object('name', fpm_private.roadmap_trim(fields->>'name'));
  if entity = 'milestone' then
    if not coalesce(fpm_private.valid_portable_uuid(fields->>'phase_id'), fields->>'phase_id' is null)
      or fields->>'progress' !~ '^[0-9]+$'
      or jsonb_array_length(fields->'wbs_item_ids') > 2000
      or exists (
        select 1 from jsonb_array_elements(fields->'wbs_item_ids') as link(value)
        where jsonb_typeof(value) <> 'string' or not fpm_private.valid_portable_uuid(value #>> '{}')
      ) then raise exception 'invalid_input' using errcode = 'PT422'; end if;

    select coalesce(jsonb_agg(distinct lower(link) order by lower(link)), '[]'::jsonb) into links
    from jsonb_array_elements_text(fields->'wbs_item_ids') as ids(link);
    if jsonb_array_length(links) <> jsonb_array_length(fields->'wbs_item_ids') then
      raise exception 'invalid_input' using errcode = 'PT422';
    end if;
    normalized := normalized || jsonb_build_object('wbs_item_ids', links, 'phase_id', lower(fields->>'phase_id'));
  end if;
  return normalized;
end;
$$;

create function fpm_private.require_active_roadmap_phase(in_project_id uuid, in_phase_id uuid)
returns void language plpgsql set search_path = '' as $$
declare archived timestamptz;
begin
  if in_phase_id is null then return; end if;
  select archived_at into archived from public.roadmap_entries
    where project_id = in_project_id and entity_type = 'phase' and id = in_phase_id;
  if not found then raise exception 'roadmap_phase' using errcode = 'PT422'; end if;
  if archived is not null then raise exception 'phase_archived' using errcode = 'PT422'; end if;
end;
$$;

create function fpm_private.set_roadmap_links(in_project_id uuid, in_milestone_id uuid, ids jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from jsonb_array_elements_text(ids) as links(id)
    where not exists (select 1 from public.wbs_items where project_id = in_project_id and id = links.id::uuid)
  ) then raise exception 'roadmap_link' using errcode = 'PT422'; end if;

  delete from public.roadmap_wbs_links
    where project_id = in_project_id and milestone_id = in_milestone_id;
  insert into public.roadmap_wbs_links (project_id, milestone_id, wbs_item_id)
    select in_project_id, in_milestone_id, id::uuid from jsonb_array_elements_text(ids) as links(id);
end;
$$;

create function fpm_private.insert_roadmap_entry(entry public.roadmap_entries)
returns void language sql set search_path = '' as $$
  insert into public.roadmap_entries (
    id, project_id, entity_type, phase_id, position, name, description, objective, deliverable,
    start_on, end_on, target_on, priority, status, progress, acceptance_notes, notes, web_references,
    created_by, created_at, updated_at, archived_at, version
  ) values (
    entry.id, entry.project_id, entry.entity_type, entry.phase_id, entry.position, entry.name,
    entry.description, entry.objective, entry.deliverable, entry.start_on, entry.end_on,
    entry.target_on, entry.priority, entry.status, entry.progress, entry.acceptance_notes, entry.notes,
    entry.web_references, entry.created_by, entry.created_at, entry.updated_at, entry.archived_at, 1
  )
$$;

create function fpm_private.record_roadmap_event(in_project_id uuid, in_id uuid, in_action text, before jsonb)
returns void language sql set search_path = '' as $$
  insert into public.roadmap_activity (project_id, actor_id, entity_type, entity_id, action, previous_data, new_data)
    select project_id, auth.uid(), entity_type, id, in_action, before, fpm_private.roadmap_entry_json(entry)
    from public.roadmap_entries as entry where project_id = in_project_id and id = in_id
$$;

create function public.change_roadmap(in_project_id uuid, in_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  operation text := in_command->>'kind';
  entity text := in_command->>'entity';
  entry_id uuid;
  expected integer;
  previous public.roadmap_entries;
  proposed public.roadmap_entries;
  peer public.roadmap_entries;
  before jsonb;
  fields jsonb;
  event_action text;
  archived boolean;
  now_at timestamptz;
begin
  perform fpm_private.lock_editable_project(in_project_id);
  now_at := clock_timestamp();
  if operation is null or operation not in ('save','archive','reorder')
    or entity is null or entity not in ('phase','milestone')
    or not coalesce(fpm_private.valid_portable_uuid(in_command->>'id'), false)
    or not (
      coalesce(jsonb_typeof(in_command->'expectedVersion') = 'number'
        and in_command->>'expectedVersion' ~ '^[1-9][0-9]*$', false)
      or coalesce(operation = 'save' and in_command->'expectedVersion' = 'null'::jsonb, false)
    ) then raise exception 'invalid_input' using errcode = 'PT422'; end if;
  entry_id := (in_command->>'id')::uuid;
  expected := (in_command->>'expectedVersion')::integer;
  select * into previous from public.roadmap_entries
    where project_id = in_project_id and id = entry_id and entity_type = entity;
  if expected is not null and previous.version is distinct from expected then
    raise exception 'conflict' using errcode = 'PT409';
  end if;
  if previous.id is not null then before := fpm_private.roadmap_entry_json(previous); end if;

  if operation = 'save' then
    fields := fpm_private.roadmap_save_fields(entity, in_command->'fields');
    if expected is null and previous.id is not null then
      if previous.version = 1 and previous.created_by = auth.uid() and before @> fields
        and before->'references' is not distinct from fields->'references'
        and before->'wbs_item_ids' is not distinct from fields->'wbs_item_ids' then
        return fpm_private.roadmap_snapshot(in_project_id, array[entry_id]);
      end if;
      raise exception 'conflict' using errcode = 'PT409';
    end if;
    if previous.archived_at is not null then raise exception 'item_archived' using errcode = 'PT422'; end if;
    proposed := jsonb_populate_record(null::public.roadmap_entries,
      fields || jsonb_build_object('web_references', fields->'references'));
    perform fpm_private.require_active_roadmap_phase(in_project_id, previous.phase_id);
    perform fpm_private.require_active_roadmap_phase(in_project_id, proposed.phase_id);

    proposed.position := previous.position;
    if previous.id is null or proposed.phase_id is distinct from previous.phase_id then
      select coalesce(max(position)::bigint + 1, 0)::integer into proposed.position
        from public.roadmap_entries where project_id = in_project_id and entity_type = entity
          and phase_id is not distinct from proposed.phase_id;
    end if;
    if previous.id is null then
      proposed.id := entry_id;
      proposed.project_id := in_project_id;
      proposed.entity_type := entity;
      proposed.created_by := auth.uid();
      proposed.created_at := now_at;
      proposed.updated_at := now_at;
      perform fpm_private.insert_roadmap_entry(proposed);
      event_action := 'created';
    else
      if before @> fields and before->'references' is not distinct from fields->'references'
        and before->'wbs_item_ids' is not distinct from fields->'wbs_item_ids' then
        return fpm_private.roadmap_snapshot(in_project_id, array[entry_id]);
      end if;
      update public.roadmap_entries set
        name = proposed.name, description = proposed.description, objective = proposed.objective,
        deliverable = proposed.deliverable, start_on = proposed.start_on, end_on = proposed.end_on,
        phase_id = proposed.phase_id, position = proposed.position, target_on = proposed.target_on,
        priority = proposed.priority, status = proposed.status, progress = proposed.progress,
        acceptance_notes = proposed.acceptance_notes, notes = proposed.notes, web_references = proposed.web_references,
        updated_at = now_at, version = version + 1
        where id = entry_id;
      event_action := 'updated';
    end if;
    if entity = 'milestone' and before->'wbs_item_ids' is distinct from fields->'wbs_item_ids' then
      perform fpm_private.set_roadmap_links(in_project_id, entry_id, fields->'wbs_item_ids');
    end if;
  elsif operation = 'archive' then
    if jsonb_typeof(in_command->'archived') is distinct from 'boolean' then
      raise exception 'invalid_input' using errcode = 'PT422';
    end if;
    perform fpm_private.require_active_roadmap_phase(in_project_id, previous.phase_id);
    archived := (in_command->>'archived')::boolean;
    if (previous.archived_at is not null) = archived then
      return fpm_private.roadmap_snapshot(in_project_id, array[entry_id]);
    end if;
    update public.roadmap_entries set archived_at = case when archived then now_at end,
      updated_at = now_at, version = version + 1 where id = entry_id;
    event_action := case when archived then 'archived' else 'restored' end;
  else
    if not coalesce(fpm_private.valid_portable_uuid(in_command->>'peerId'), false)
      or not coalesce(jsonb_typeof(in_command->'peerVersion') = 'number'
        and in_command->>'peerVersion' ~ '^[1-9][0-9]*$', false) then
      raise exception 'invalid_input' using errcode = 'PT422';
    end if;
    select * into peer from public.roadmap_entries where project_id = in_project_id
      and entity_type = entity and id = (in_command->>'peerId')::uuid;
    if peer.version is distinct from (in_command->>'peerVersion')::integer then
      raise exception 'conflict' using errcode = 'PT409';
    end if;
    if peer.id = entry_id or peer.phase_id is distinct from previous.phase_id then
      raise exception 'invalid_input' using errcode = 'PT422';
    end if;
    perform fpm_private.require_active_roadmap_phase(in_project_id, previous.phase_id);
    if previous.archived_at is not null or peer.archived_at is not null then
      raise exception 'item_archived' using errcode = 'PT422';
    end if;
    fields := fpm_private.roadmap_entry_json(peer);
    update public.roadmap_entries
      set position = case when id = entry_id then peer.position else previous.position end,
        updated_at = now_at, version = version + 1 where id in (entry_id, peer.id);
    perform fpm_private.record_roadmap_event(in_project_id, peer.id, 'reordered', fields);
    event_action := 'reordered';
  end if;

  perform fpm_private.record_roadmap_event(in_project_id, entry_id, event_action, before);
  return fpm_private.roadmap_snapshot(in_project_id, array[entry_id, peer.id]);
exception when unique_violation or check_violation or invalid_text_representation
  or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
  raise exception 'invalid_input' using errcode = 'PT422';
end;
$$;

create function public.list_roadmap_activity(
  in_project_id uuid, in_entity_type text, in_entity_id uuid, in_before_at timestamptz, in_before_id uuid
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform fpm_private.require_roadmap_member(in_project_id);
  if (in_entity_type is null) <> (in_entity_id is null)
    or in_entity_type not in ('phase','milestone')
    or (in_before_at is null) <> (in_before_id is null) then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;
  return (
    with page as (
      select event.*, coalesce(nullif(profile.display_name, ''),
        case when event.actor_id is null then 'Sistema' else 'Usuario' end) as actor_name
      from public.roadmap_activity as event
      left join public.profiles as profile on profile.id = event.actor_id
      where event.project_id = in_project_id
        and (in_entity_id is null or (event.entity_type, event.entity_id) = (in_entity_type, in_entity_id))
        and (in_before_at is null or (event.created_at, event.id) < (in_before_at, in_before_id))
      order by event.created_at desc, event.id desc limit 31
    )
    select jsonb_build_object(
      'events', coalesce((select jsonb_agg(to_jsonb(event) order by created_at desc, id desc)
        from (select * from page order by created_at desc, id desc limit 30) as event), '[]'::jsonb),
      'next', (select jsonb_build_object('created_at', created_at, 'id', id)
        from page where (select count(*) from page) > 30 order by created_at desc, id desc offset 29 limit 1)
    )
  );
end;
$$;

create function fpm_private.import_roadmap(in_project_id uuid, data jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  source jsonb;
  entity text;
  fields jsonb;
  entry public.roadmap_entries;
begin
  if jsonb_typeof(data->'phases') is distinct from 'array'
    or jsonb_typeof(data->'milestones') is distinct from 'array' then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;
  if jsonb_array_length(data->'phases') > 2000 or jsonb_array_length(data->'milestones') > 2000 then
    raise exception 'import_limit' using errcode = 'PT422';
  end if;
  foreach entity in array array['phase','milestone'] loop
    for source in select value from jsonb_array_elements(data->(entity || 's')) loop
      if not fpm_private.valid_json_records(jsonb_build_array(source),
        '{"id":["string"],"position":["number"],"created_at":["string"],"updated_at":["string"],"archived_at":["string","null"]}')
        or not fpm_private.valid_portable_uuid(source->>'id')
        or source->>'position' !~ '^[0-9]+$'
        or not fpm_private.valid_import_date(source->>'created_at')
        or not fpm_private.valid_import_date(source->>'updated_at')
        or (source->>'archived_at' is not null and not fpm_private.valid_import_date(source->>'archived_at')) then
        raise exception 'invalid_input' using errcode = 'PT422';
      end if;
      fields := fpm_private.roadmap_save_fields(entity, source);
      entry := jsonb_populate_record(null::public.roadmap_entries, fields || jsonb_build_object(
        'id', source->'id', 'position', source->'position', 'created_at', source->'created_at',
        'updated_at', source->'updated_at', 'archived_at', source->'archived_at', 'web_references', fields->'references'
      ));
      entry.project_id := in_project_id;
      entry.created_by := auth.uid();
      entry.entity_type := entity;
      perform fpm_private.insert_roadmap_entry(entry);
      if entity = 'milestone' then
        perform fpm_private.set_roadmap_links(in_project_id, entry.id, fields->'wbs_item_ids');
      end if;
      perform fpm_private.record_roadmap_event(in_project_id, entry.id, 'imported', null);
    end loop;
  end loop;
end;
$$;

-- Preserve the WBS importer and its receipts. Use a distinct public RPC for
-- V2 so a V0.1.1 instance cannot silently restore only the WBS.
alter function public.import_wbs_structure(uuid, uuid, jsonb) set schema fpm_private;
alter function fpm_private.import_wbs_structure(uuid, uuid, jsonb) rename to import_wbs_core;

create function public.import_wbs_structure(in_project_id uuid, in_request_id uuid, in_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if in_command ? 'roadmap' then raise exception 'invalid_input' using errcode = 'PT422'; end if;
  return fpm_private.import_wbs_core(in_project_id, in_request_id, in_command);
end;
$$;

create function public.import_project_backup(in_project_id uuid, in_request_id uuid, in_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  already_imported boolean;
  project jsonb;
begin
  if auth.uid() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if in_command->'destination'->>'kind' is distinct from 'new'
    or jsonb_typeof(in_command->'roadmap') is distinct from 'object' then
    raise exception 'invalid_input' using errcode = 'PT422';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(in_request_id::text, 0));
  select exists(select 1 from fpm_private.wbs_imports where id = in_request_id) into already_imported;
  project := fpm_private.import_wbs_core(in_project_id, in_request_id, in_command);
  if not already_imported then
    begin
      perform fpm_private.import_roadmap(in_project_id, in_command->'roadmap');
    exception when unique_violation then
      raise exception 'import_collision' using errcode = 'PT409';
    when check_violation or foreign_key_violation or invalid_text_representation or invalid_datetime_format
      or datetime_field_overflow or numeric_value_out_of_range then
      raise exception 'invalid_input' using errcode = 'PT422';
    end;
  end if;
  return project;
end;
$$;

revoke all on all functions in schema fpm_private from public, anon, authenticated;
revoke all on function public.read_roadmap(uuid), public.read_project_backup(uuid),
  public.change_roadmap(uuid, jsonb), public.list_roadmap_activity(uuid, text, uuid, timestamptz, uuid),
  public.import_wbs_structure(uuid, uuid, jsonb), public.import_project_backup(uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.read_roadmap(uuid), public.read_project_backup(uuid),
  public.change_roadmap(uuid, jsonb), public.list_roadmap_activity(uuid, text, uuid, timestamptz, uuid),
  public.import_wbs_structure(uuid, uuid, jsonb), public.import_project_backup(uuid, uuid, jsonb)
  to authenticated;
