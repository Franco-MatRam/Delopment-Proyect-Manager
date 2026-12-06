# Arquitectura

Project Manager es una SPA de React/TypeScript en un monolito modular. No requiere un backend
propio: Vite sirve el frontend; el modo conectado usa la autenticación, el SQL transaccional y la
API PostgREST de Supabase. La [guía de configuración](SUPABASE_SETUP.md) distingue la preparación
local del despliegue autorizado.

| Área                                          | Responsabilidad                                                                             |
| --------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `src/app`                                     | Arranque y configuración de ejecución, control de sesión, caché de TanStack Query y layout. |
| `src/features/projects`                       | Modelo de proyectos y roles.                                                                |
| `src/features/wbs`                            | Modelo, tres vistas, edición, referencias, historial e intercambio.                         |
| `src/features/roadmap`                        | Modelo de planificación, Lista y Temporal, borrador, filtros e historial por proyecto.      |
| `src/features/backlog`                        | Modelo operativo, tabla, acciones por lote, panel e historial de tareas.                    |
| `src/features/auth` / `src/features/settings` | Inicio de sesión, proyectos y recuperación de copias.                                       |
| `src/lib`                                     | Contrato del repositorio, validación de configuración y adaptadores de datos.               |
| `supabase`                                    | Migraciones, políticas de acceso y reglas transaccionales.                                  |

## Un modelo, dos modos

`WorkspaceRepository` define las operaciones que consume la aplicación. El repositorio demo usa
una base IndexedDB exclusiva y una transacción de lectura/escritura por mutación. No guarda
sesiones ni se mezcla con datos conectados. En modo conectado el adaptador invoca RPC tipados y
valida sus resultados con Zod. Los componentes de WBS no dependen de la tecnología de almacenamiento.
Vite solo entrega al navegador la configuración pública validada. El cliente conectado centraliza
Auth y PostgREST y conserva la sesión en el navegador por origen de la aplicación e instancia.
Las demás capas usan el repositorio y el acceso de sesión sin llamar al SDK.

TanStack Query gestiona el conjunto de proyectos del usuario y una caché WBS por UUID de proyecto.
Vuelve a leer tras una escritura o al recuperar el foco/conexión y no reejecuta mutaciones
automáticamente. La caché se reemplaza al cambiar de usuario. El espacio WBS deriva códigos,
niveles y archivado efectivo una sola vez para las tres vistas y el panel de propiedades.
Las operaciones avanzadas usan un único comando tipado por lote. Los adaptadores resuelven el
conjunto de ramas contra el estado persistido, validan versiones y aplican todo en una transacción.
La caché integra la respuesta de una vez y vuelve a consultar. Las listas de referencias,
historial y recibos se añadieron al registro de IndexedDB de forma compatible. Esta versión
conserva el nombre, clave y versión del almacén. Los registros anteriores sin esas listas
reciben listas vacías sin reinicializar la base; solo una base nueva recibe el ejemplo nuevo.

La ruta y el selector comparten el identificador de proyecto. Si un UUID solicitado no está
disponible, no se cambia a otro proyecto sin intervención. Los borradores no modifican la caché
antes de guardar; se conservan ante fallos y se protegen al abandonar la vista. Los conflictos
requieren cargar la versión actual explícitamente.

## Actividad y portabilidad

Referencias e historial tienen claves de caché propias por proyecto. El historial se consulta
por cursor de fecha y UUID, sin leer snapshots de proyectos ajenos. Las referencias verifican
la marca de modificación esperada al editar o eliminar. IndexedDB escribe los eventos junto
con la mutación; en PostgreSQL el servidor los genera con triggers y los correlaciona por
transacción. Los clientes no envían ni restauran eventos.

Las exportaciones usan una lectura coherente de proyecto, elementos y referencias. Se proyectan
campos portables de forma explícita antes de descargar el archivo, fuera de la caché de edición.
El asistente JSON valida el formato y la jerarquía, muestra la vista previa y prepara identificadores
estables para la confirmación. Ambos adaptadores vuelven a validar y aplican padres, posiciones,
referencias e historial en una transacción. Tras el guardado se invalida la consulta común de
las tres vistas. Consulta [intercambio y recuperación](WBS_IMPORT_EXPORT.md).

No hay un catálogo sectorial de ramas. Los niveles del WBS indican profundidad y las categorías de
referencia se guardan en el campo de tipo existente. El prefijo `custom:` distingue las etiquetas
escritas por el usuario de las claves predefinidas. Zod valida el contrato local y de intercambio;
PostgreSQL aplica la misma restricción al guardar. Los identificadores de JSON y los tipos
heredados se conservan para leer documentos anteriores.

## Interfaz y evolución

El diseño usa tokens CSS oscuros, Tailwind y componentes reutilizables. La navegación y el panel
de propiedades se pueden ocultar; el ancho se adapta automáticamente. En pantallas angostas el
panel se superpone a la vista activa y empieza cerrado.

dnd-kit gestiona el gesto del puntero y el desplazamiento del árbol. `WbsWorkspace` mantiene
la selección por UUID, la búsqueda, el filtro de archivado, la expansión, los diálogos y el
borrador al cambiar de vista. El menú contextual, el panel y la celda de nombre usan las mismas
mutaciones y versión esperada. Las coincidencias se calculan una vez: árbol y diagrama incluyen
los ancestros sin sobrescribir la expansión; la tabla muestra solo las coincidencias.

El diagrama carga React Flow bajo demanda. Cada subárbol visible ocupa una franja propia en
orden WBS y sus conexiones no comparten tramos con ramas vecinas. El estilo recto usa tramos
ortogonales con un tronco por padre; el estilo curvo preserva los enlaces Bézier. No se guardan coordenadas.
La raíz del proyecto
existe solo en pantalla. Las aristas se derivan de la proyección visible y no son editables.
La tabla usa HTML nativo con encabezado fijo, y ordena y filtra una proyección plana sin
escribir en la consulta. Sus anchos, columnas, vista y orientación se validan y conservan en
`localStorage` por proyecto y modo.

Las tareas se vinculan por UUID a WBS y Roadmap, sin acoplar la jerarquía ni la planificación
al estado de ejecución. No hay trabajo sin conexión sincronizado ni capa de escritorio.

## Sincronización entre equipos

En Supabase, los eventos confirmados de actividad, cambios de metadatos y membresía emiten
señales vacías por canales privados de usuario o del proyecto abierto. La política de lectura
comprueba identidad o acceso al proyecto. Los canales no transportan filas ni conceden acceso
a datos: el cliente agrupa las señales e invalida las consultas de TanStack Query pertinentes,
que vuelven a leer mediante los RPC existentes. Las reconexiones resincronizan y, si falta el
canal, una consulta periódica en primer plano cubre la desconexión. Se mantiene la revisión
esperada de los borradores; no hay edición colaborativa de un mismo campo.

## Roadmap (V0.1.2)

La ruta de Roadmap se carga bajo demanda. Lista y Temporal proyectan la consulta `roadmap`
del proyecto y comparten filtros, selección por UUID y un borrador ligado a la versión de
lectura. Cambiar de vista no guarda ni descarta. En caso de fallo de escritura se conserva
el borrador; en caso de conflicto se exige recargar explícitamente. Cambiar la escala o el
periodo no escribe datos. Los intervalos se recortan al periodo visible; si una fase tiene
solo un extremo, se marca únicamente esa fecha.

El editor de hitos consulta el WBS con la misma clave de caché del módulo WBS y muestra los
nombres, códigos y archivados efectivos actuales. Solo persiste UUID: no se copian las
propiedades WBS. El Roadmap no modifica el WBS, salvo que sus vínculos impiden la eliminación
permanente mientras exista una referencia. Comparte las reglas y el formulario de referencias HTTP(S).

IndexedDB añade el Roadmap y su actividad al mismo registro y conserva la clave, versión y
datos existentes. En Supabase, una única mutación aplica el cambio, valida la versión y los
vínculos y escribe el evento. Las copias completas usan una lectura coherente de ambos
módulos y un RPC propio para evitar restauraciones incompletas contra un esquema antiguo.

## Backlog (V0.1.3)

`BacklogTask` es el registro operativo canónico para las futuras vistas de ejecución.
`WorkspaceRepository` expone lectura del proyecto y su lista de miembros, comandos versionados e
historial paginado. La ruta Backlog carga bajo demanda. La tabla proyecta la consulta por proyecto,
sin guardar filtros u orden de columna. El panel mantiene un borrador con la revisión original.
La selección masiva conserva las revisiones revisadas; un conflicto cancela el lote entero.

IndexedDB añade tareas, contador e historial al mismo registro sin cambiar la versión de la base
ni sembrar proyectos existentes. Supabase separa tareas y relaciones WBS, conserva el hito como
FK del mismo proyecto e invalida el Backlog mediante el canal privado existente. Un corte no activa
el modo demo. Los vínculos navegan por UUID; ni la jerarquía WBS ni la planificación reciben datos
operativos. Las copias completas v3 comparten una lectura y una transacción con WBS y Roadmap.
