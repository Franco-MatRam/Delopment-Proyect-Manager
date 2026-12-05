-- The browser demo is seeded separately in src/lib/demo/seed.ts.
-- No accounts, credentials, or projects are created by a database reset.
-- To opt in locally, set fpm.demo_user_id in this session to the UUID of an
-- existing, authorized Auth user, then run this file as the local DB admin.
do $$
declare
  actor uuid := nullif(current_setting('fpm.demo_user_id', true), '')::uuid;
  demo_name constant text := 'Proyecto de software';
  demo_description constant text := 'Ejemplo de alcance y entregables para crear y publicar una aplicación.';
  demo_project uuid;
  preparation uuid;
begin
  if actor is null then return; end if;
  if not exists (select 1 from auth.users where id = actor) then
    raise exception 'Set fpm.demo_user_id to an existing Auth user';
  end if;
  if exists (
    select 1 from public.projects
    where created_by = actor and name = demo_name and description = demo_description
  ) then return; end if;

  insert into public.projects (name, description, created_by)
  values (demo_name, demo_description, actor)
  returning id into demo_project;
  insert into public.project_members (project_id, user_id, role)
  values (demo_project, actor, 'owner');

  insert into public.wbs_items (project_id, name, position, created_by)
  values (demo_project, 'Diseño de la solución', 0, actor) returning id into preparation;
  insert into public.wbs_items (project_id, parent_id, name, position, created_by)
  values
    (demo_project, preparation, 'Arquitectura de la aplicación', 0, actor),
    (demo_project, preparation, 'Prototipo de interfaz', 1, actor),
    (demo_project, null, 'Desarrollo de software', 1, actor),
    (demo_project, null, 'Pruebas y validación', 2, actor),
    (demo_project, null, 'Salida a producción', 3, actor);
end;
$$;
