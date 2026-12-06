-- Broadcast invalidations, not records. Reads still go through the existing authorized API.
create policy pm_read_workspace_signals on realtime.messages
  for select to authenticated
  using (
    extension = 'broadcast' and (
      (select realtime.topic()) = 'pm:user:' || (select auth.uid())::text
      or exists (
        select 1 from public.projects p
        where p.archived_at is null
          and (select realtime.topic()) = 'pm:project:' || p.id::text
      )
    )
  );

create function fpm_private.signal_project_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, tg_argv[0], 'pm:project:' || new.project_id::text, true);
  return new;
end;
$$;

create function fpm_private.signal_project_list()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'projects' then
    perform realtime.send('{}'::jsonb, 'projects', 'pm:user:' || member.user_id::text, true)
    from public.project_members member where member.project_id = new.id;
  else
    if tg_op <> 'INSERT' then
      perform realtime.send('{}'::jsonb, 'projects', 'pm:user:' || old.user_id::text, true);
    end if;
    if tg_op <> 'DELETE' then
      perform realtime.send('{}'::jsonb, 'projects', 'pm:user:' || new.user_id::text, true);
    end if;
  end if;
  return null;
end;
$$;

revoke all on function fpm_private.signal_project_activity(), fpm_private.signal_project_list()
  from public, anon, authenticated;

create trigger pm_signal_wbs after insert on public.activity_log
  for each row execute function fpm_private.signal_project_activity('wbs');
create trigger pm_signal_roadmap after insert on public.roadmap_activity
  for each row execute function fpm_private.signal_project_activity('roadmap');
create trigger pm_signal_project_metadata after update on public.projects
  for each row execute function fpm_private.signal_project_list();
create trigger pm_signal_membership after insert or update or delete on public.project_members
  for each row execute function fpm_private.signal_project_list();
