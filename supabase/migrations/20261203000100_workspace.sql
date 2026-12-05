create schema fpm_private;
revoke all on schema fpm_private from public, anon, authenticated;

create type public.project_role as enum ('owner', 'editor', 'viewer');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 100),
  preferences jsonb not null default '{}' check (jsonb_typeof(preferences) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name ~ '[^[:space:]]' and char_length(name) <= 100),
  description text not null default '' check (char_length(description) <= 4000),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create table public.project_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.project_role not null,
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_members_user_idx on public.project_members (user_id, project_id);

create table public.wbs_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete restrict,
  parent_id uuid,
  name text not null check (name ~ '[^[:space:]]' and char_length(name) <= 120),
  description text not null default '' check (char_length(description) <= 8000),
  deliverable text not null default '' check (char_length(deliverable) <= 8000),
  acceptance_notes text not null default '' check (char_length(acceptance_notes) <= 8000),
  position integer not null check (position >= 0),
  color text check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  version integer not null default 1 check (version > 0),
  unique (project_id, id),
  unique nulls not distinct (project_id, parent_id, position),
  foreign key (project_id, parent_id) references public.wbs_items(project_id, id) on delete restrict,
  check (id <> parent_id)
);

create table public.wbs_references (
  id uuid primary key default gen_random_uuid(),
  wbs_item_id uuid not null references public.wbs_items(id) on delete restrict,
  title text not null check (title ~ '[^[:space:]]' and char_length(title) <= 160),
  type text not null default 'link' check (type in ('link', 'document', 'asset', 'other')),
  url text not null check (
    char_length(url) <= 2048
    and url ~* '^https?://([a-z0-9]([a-z0-9.-]*[a-z0-9])?|\[[0-9a-f:]+\])(:[0-9]{1,5})?([/?#][^[:space:][:cntrl:]]*)?$'
    and strpos(url, chr(92)) = 0
  ),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index wbs_references_item_idx on public.wbs_references (wbs_item_id);

create table public.activity_log (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete restrict,
  actor_id uuid references auth.users(id) on delete set null,
  entity_type text not null check (entity_type in ('project', 'wbs_item')),
  entity_id uuid not null,
  action text not null check (action in ('created', 'updated', 'archived', 'restored')),
  previous_data jsonb,
  new_data jsonb not null,
  created_at timestamptz not null default now()
);
create index activity_log_entity_idx
  on public.activity_log (project_id, entity_type, entity_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.wbs_items enable row level security;
alter table public.wbs_references enable row level security;
alter table public.activity_log enable row level security;

revoke all on table public.profiles, public.projects, public.project_members, public.wbs_items,
  public.wbs_references, public.activity_log from public, anon, authenticated;
grant select on table public.profiles, public.projects, public.project_members, public.wbs_items,
  public.wbs_references, public.activity_log to authenticated;
grant update (display_name, preferences) on public.profiles to authenticated;

create policy read_own_profile on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy update_own_profile on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy read_own_memberships on public.project_members
  for select to authenticated using (user_id = (select auth.uid()));
create policy read_member_projects on public.projects
  for select to authenticated using (
    id in (select project_id from public.project_members where user_id = (select auth.uid()))
  );
create policy read_member_wbs on public.wbs_items
  for select to authenticated using (
    project_id in (select project_id from public.project_members where user_id = (select auth.uid()))
  );
create policy read_member_references on public.wbs_references
  for select to authenticated using (
    wbs_item_id in (select id from public.wbs_items)
  );
create policy read_member_activity on public.activity_log
  for select to authenticated using (
    project_id in (select project_id from public.project_members where user_id = (select auth.uid()))
  );

create function fpm_private.add_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function fpm_private.add_profile();

insert into public.profiles (id) select id from auth.users on conflict (id) do nothing;

create function fpm_private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;

create trigger touch_profile before update on public.profiles
  for each row execute function fpm_private.touch_updated_at();
create trigger touch_project before update on public.projects
  for each row execute function fpm_private.touch_updated_at();
create trigger touch_reference before update on public.wbs_references
  for each row execute function fpm_private.touch_updated_at();

create function fpm_private.bump_wbs_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  new.version := old.version + 1;
  return new;
end;
$$;

create trigger bump_wbs_version before update on public.wbs_items
  for each row execute function fpm_private.bump_wbs_version();

create function fpm_private.record_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target_project uuid;
  change_action text;
  previous_row jsonb;
begin
  if tg_table_name = 'projects' then
    target_project := new.id;
  else
    target_project := new.project_id;
  end if;

  change_action := 'created';
  if tg_op = 'UPDATE' then
    previous_row := to_jsonb(old);
    change_action := case
      when old.archived_at is null and new.archived_at is not null then 'archived'
      when old.archived_at is not null and new.archived_at is null then 'restored'
      else 'updated'
    end;
  end if;

  insert into public.activity_log (
    project_id, actor_id, entity_type, entity_id, action, previous_data, new_data
  ) values (
    target_project, auth.uid(), tg_argv[0], new.id, change_action, previous_row, to_jsonb(new)
  );
  return new;
end;
$$;

create trigger audit_project after insert or update on public.projects
  for each row execute function fpm_private.record_activity('project');
create trigger audit_wbs after insert or update on public.wbs_items
  for each row execute function fpm_private.record_activity('wbs_item');

revoke all on all functions in schema fpm_private from public, anon, authenticated;
