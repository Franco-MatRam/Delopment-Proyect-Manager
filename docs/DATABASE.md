# Base de datos

Las migraciones de [supabase/migrations](../supabase/migrations) apuntan a PostgreSQL 17; la
restricción `NULLS NOT DISTINCT` requiere como mínimo PostgreSQL 15.

| Tabla               | Responsabilidad                                                                         |
| ------------------- | --------------------------------------------------------------------------------------- |
| `profiles`          | Perfil vinculado a Auth. Existe para usuarios previos y se crea al añadir una cuenta.   |
| `projects`          | Datos de proyecto, creador y fechas administrativas.                                    |
| `project_members`   | Membresía única por proyecto/usuario con rol owner, editor o viewer.                    |
| `wbs_items`         | UUID permanente, padre, posición, propiedades, archivado propio y versión.              |
| `wbs_references`    | Enlaces HTTP(S) por UUID de elemento y marca de modificación para concurrencia.         |
| `activity_log`      | Auditoría con elemento, actor, valores anterior/posterior y correlación de transacción. |
| `roadmap_entries`   | Fases e hitos discriminados por tipo, orden, fechas opcionales, archivado y versión.    |
| `roadmap_wbs_links` | Relación N:M de hitos a elementos WBS, con FKs de proyecto compuesto.                   |
| `roadmap_activity`  | Auditoría separada de la planificación, con actor, fecha y valores antes/después.       |

## Modelo del Roadmap (V0.1.2)

La migración [20261205000100_project_roadmap.sql](../supabase/migrations/20261205000100_project_roadmap.sql)
se añade a las seis de V0.1.1. No altera filas, referencias, versiones ni posiciones WBS.

- `roadmap_entries`: UUID único y tipo `phase` o `milestone`. Comparten nombre, descripción,
  objetivo, entregable, orden, versión, autoría y fechas administrativas. Una fase tiene
  `start_on` y `end_on` opcionales; si están ambas, inicio ≤ fin. Un hito admite `phase_id`
  nulo, `target_on` opcional, prioridad, estado, avance entero de 0 a 100, criterios y notas.
  Las fechas de planificación son `date`, no instantes con zona.
- Las referencias web del hito son una colección ordenada de título, tipo y URL HTTP(S)
  (hasta 50). Se guardan con el hito y su versión. La FK de fase compuesta incluye tipo y
  proyecto para que un hito no pueda ser padre, referenciarse a sí mismo ni cruzar un proyecto.
- `roadmap_wbs_links` impide pares duplicados, enlaces a fases y cruces entre proyectos.
  El borrado permanente de cualquier elemento WBS vinculado se rechaza; su RPC revierte todo
  el borrado, incluidas las referencias propias y el historial generado en ese intento. Un
  archivado no elimina la relación ni cambia el destino.
- `change_roadmap` reutiliza el bloqueo transaccional y la autorización de owner/editor. Un
  reordenamiento intercambia posiciones del mismo grupo y comprueba ambas versiones. Archivar
  una fase no escribe ni cambia las versiones de sus hitos. Guardar un hito o restaurarlo
  exige una fase activa si tiene fase. Restaurar la fase no limpia archivados propios.
- `read_roadmap` y `list_roadmap_activity` requieren membresía. Las tres tablas tienen RLS
  y lectura explícita para `authenticated`; ni owner ni editor escriben directamente. Los
  RPC fijan `search_path` vacío. La auditoría se escribe en la transacción y registra también
  la edición de vínculos y referencias, sin guardar ninguna credencial ni dato de sesión.
- `read_project_backup` usa una única instantánea para ambos módulos. `import_project_backup`
  reutiliza el importador WBS sin exponer su núcleo, valida el grafo de Roadmap y aplica todo
  o nada con el recibo original de la solicitud. El RPC antiguo sigue sirviendo a WBS y V1,
  pero rechaza contenido Roadmap. No se copian cuentas, roles ni eventos anteriores.

## Jerarquía y concurrencia

- La FK compuesta `(project_id, parent_id)` exige un padre del mismo proyecto. El trigger valida
  el árbol final: el UUID y el proyecto son inmutables, no hay ciclos y un cambio de padre no puede
  dejar ningún descendiente por debajo del cuarto nivel. Los RPC de creación y movimiento no
  aceptan padres efectivamente archivados.
- La posición es un entero desde cero y único entre hermanos, incluidas raíces. Los códigos
  concatenan posiciones + 1 con un mínimo de dos dígitos. La migración de operaciones avanzadas
  difiere el chequeo de unicidad hasta el final de la sentencia, permitiendo intercambiar
  posiciones con un único `UPDATE`.
  Mover reordena ambos grupos de hermanos; archivar no renumera ni elimina filas.
- Archivar marca únicamente el nodo elegido. Sus descendientes se consideran archivados al
  proyectar el árbol; no se cambian sus filas ni se pierden vínculos. Restaurar el nodo no restaura
  un descendiente archivado por separado. Los RPC impiden editar o restaurar bajo un ancestro
  archivado. No hay borrado directo desde el cliente; la eliminación permanente usa un RPC.
- Los RPC de escritura de un proyecto bloquean la fila del proyecto y comprueban versión para
  editar, archivar o restaurar. La edición de metadatos comprueba la marca `updated_at` exacta.
  Las mutaciones obsoletas responden con HTTP 409. Un reintento de creación conserva el UUID de
  la solicitud y no duplica filas. Crear un proyecto y asignar su propietario es atómico.
- `apply_wbs_batch` autoriza owner/editor y verifica la selección antes de normalizar sus raíces.
  Mover también verifica la versión del destino; duplicar comprueba el conjunto y la versión de
  todos los descendientes. Los UUID de las copias se conservan en un reintento de la misma solicitud.
  Las referencias existentes se copian con UUID nuevos en la misma transacción. Los triggers de
  versión y auditoría registran únicamente los registros que cambian o se insertan.
- Los autores de proyectos, elementos y referencias se conservan por FK; no borres desde Auth una
  cuenta creadora sin decidir antes cómo conservar o reasignar su autoría. El actor del historial
  puede ser nulo en tareas de administración y si se elimina una cuenta sin registros de autoría.

La migración [20261204000100_wbs_consolidation.sql](../supabase/migrations/20261204000100_wbs_consolidation.sql)
se aplica después de las tres anteriores. Amplía los tipos de referencia y actividad, vincula los
eventos históricos del WBS a su elemento sin reescribir sus acciones o valores, e incorpora
índices para la lectura por cursor. Los RPC anteriores conservan sus contratos.

La migración [20261204000300_wbs_reference_categories.sql](../supabase/migrations/20261204000300_wbs_reference_categories.sql)
amplía únicamente la restricción de `wbs_references.type`. Además de las claves heredadas,
acepta `custom:<etiqueta>`, con una etiqueta de 1 a 80 caracteres sin espacios exteriores ni
caracteres de control. No modifica valores existentes, funciones, roles ni auditoría. La
restricción se aplica también a la importación, dentro de la misma transacción.

## Escrituras de consolidación

- `change_wbs_reference` bloquea el proyecto, exige owner/editor, comprueba que el elemento
  pertenece al proyecto y está activo, y verifica `updated_at` para editar o eliminar.
  Los enlaces y el historial de referencias no cambian si el elemento se reorganiza o archiva.
- `import_wbs_structure` valida el grafo autocontenido, tipos, tamaños, UUID, posiciones y
  enlaces al margen del cliente. Bloquea el destino, comprueba la revisión de la rama y añade
  las raíces después de sus hermanos existentes. Los triggers y las FK verifican el árbol final.
  Alta del proyecto y membresía, elementos, referencias y auditoría son parte de la operación.
- `fpm_private.wbs_imports` guarda un recibo del servidor por solicitud confirmada (actor,
  proyecto y huella del contenido). No se expone por la API. Permite reintentar la misma
  solicitud sin insertar otro conjunto; las colisiones o reutilizaciones con otro contenido
  no modifican datos.
- `read_wbs_snapshot` lee metadatos, elementos y referencias en una sola instantánea.
  Las copias descargadas no incluyen cuentas, permisos ni historial.
- [La migración de eliminación](../supabase/migrations/20261204000200_wbs_permanent_deletion.sql)
  incorpora `delete_wbs_branch`. Autoriza a owner/editor, verifica el archivado efectivo, el código
  y las versiones de toda la rama. Elimina sus elementos y referencias propias; una dependencia
  con FK restrictiva revierte la operación completa. La actividad anterior se conserva.
- `fpm_private.wbs_reserved_positions` guarda el hueco de la rama eliminada por proyecto y padre.
  El alta, la duplicación, la importación y los movimientos omiten las posiciones reservadas.
  IndexedDB aplica la misma regla. Los códigos siguen siendo posicionales: un movimiento explícito
  de un ancestro puede cambiar el prefijo de toda su jerarquía.

## Acceso y auditoría

Todos los datos privados tienen RLS. Un miembro solo lee el proyecto y sus datos; los perfiles y
membresías se leen por usuario. Un viewer no escribe. Los proyectos, membresías y elementos no
aceptan escrituras directas del rol autenticado. Los RPC de escritura comprueban la cuenta y el rol
explícitamente. Los triggers escriben auditoría en la misma transacción; el cliente no puede
inventarla, editarla ni eliminarla. Una eliminación de referencia conserva solo el valor anterior.
`authenticated` recibe `SELECT` explícito para las lecturas protegidas por RLS y
`EXECUTE` solo para los RPC públicos del espacio de trabajo. La edición directa de metadatos
se limita a las columnas `display_name` y `preferences` del perfil propio. Ningún rol de
navegador tiene privilegios sobre `fpm_private`. No se necesita el acceso automático a
tablas nuevas. Consulta la [guía de Supabase](SUPABASE_SETUP.md) para configurar la instancia.

`list_wbs_activity` exige membresía y pagina por `(created_at, id)` descendente, opcionalmente por
elemento, acción o fecha. Solo devuelve nombres visibles de actores asociados a los eventos
autorizados, no sus correos. La duplicación se registra en la copia; una importación registra
la creación de cada elemento, las referencias y un evento resumen del proyecto.

Las referencias solo admiten HTTP(S), sin credenciales en la autoridad, espacios ni caracteres
de control. Project Manager abre enlaces validados en otra pestaña con `noopener noreferrer`. Las referencias
antiguas no se reescriben; si una no supera la validación actual, no se presenta como enlace.
La demostración no es una auditoría inviolable: IndexedDB conserva el registro operativo de esta
versión, sin inventar un historial de los cambios anteriores.

No se incluye administración de equipo en la interfaz. Si necesitas un editor o viewer **en tu
Supabase autorizado**, crea primero su cuenta en Auth y realiza la asignación desde una sesión
administrativa de SQL, con los UUID verificados:

```sql
insert into public.project_members (project_id, user_id, role)
values ('<uuid-proyecto>', '<uuid-usuario>', 'editor');
```

No es necesario usar [seed.sql](../supabase/seed.sql) para crear un proyecto real. El seed no hace
nada sin `fpm.demo_user_id`; en una instancia de pruebas local puede ejecutarse manualmente tras
establecer ese parámetro de sesión al UUID de un usuario de pruebas existente.

El `project_id` de la CLI de Supabase usa el identificador local `general-project-manager`
para instalaciones nuevas. Si ya tienes un entorno Docker creado con el identificador anterior,
conserva su configuración local para volver a acceder a sus volúmenes. Esto no cambia el
identificador de los proyectos en las tablas ni vincula una instancia remota.

## Backlog (V0.1.3)

La migración [20261206000100](../supabase/migrations/20261206000100_project_backlog.sql) añade
`backlog_tasks`, `backlog_wbs_links`, `backlog_activity` y un contador privado por proyecto.
Las tres tablas públicas tienen RLS y únicamente lectura autenticada por membresía. Las FK
compuestas restringen los vínculos WBS, el hito (no admite fases) y el responsable al mismo
proyecto. El roster de `read_backlog` se limita a miembros del proyecto consultado: usa nombre
visible o, para identificar un responsable sin nombre, correo de cuenta. No abre la API de Auth
ni modifica las políticas de perfiles o membresías.

- `change_backlog` exige owner/editor y bloquea el proyecto. Valida las versiones de todos los
  extremos de un lote, asigna numeración creciente y guarda los eventos junto con la mutación.
  El mismo UUID de alta o duplicación se puede reintentar sin insertar otra tarea. No hay RPC
  para eliminar tareas permanentemente.
- `list_backlog_activity` pagina por fecha y UUID; sus eventos notifican `backlog` por el canal
  privado del proyecto, sin transportar datos. Los cambios de membresía también invalidan el
  roster. Los historiales no se escriben desde el cliente.
- `delete_wbs_branch` mantiene su firma y validación. La envoltura desvincula y registra las
  tareas afectadas en la misma transacción; un error del contrato anterior revierte todo.
- `read_project_backup_v3` obtiene una única instantánea. `import_project_backup_v3` restaura en
  proyecto nuevo y reutiliza el recibo de importación, cuya huella cubre el Backlog. Las rutas
  antiguas siguen aceptando sus formatos y rechazan un payload con Backlog en lugar de ignorarlo.
