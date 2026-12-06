# Decisiones

## 001 — WBS como base funcional de la interfaz

Se mantiene la disposición de navegación, vista de trabajo y propiedades. El panel edita nombre,
descripción, entregable y criterios sin crear otra copia del WBS. El diseño guía la disposición,
no define módulos implementados.

## 002 — Dos fuentes de datos que no se mezclan

IndexedDB mantiene la demo en el origen del navegador y sus transacciones serializan escrituras
entre pestañas. Supabase guarda los datos conectados por separado. Ambas fuentes usan el mismo
contrato; las variables públicas vacías seleccionan demo, pero una conexión remota inválida no
cambia de modo. El respaldo general de la demo es explícito; no equivale a la importación o
exportación de WBS por proyecto.

## 003 — Identidad estable y archivo derivado

Los UUID identifican nodos; los códigos son una vista de sus posiciones. Se puede reasignar un
padre sin cambiar de proyecto ni de identidad. Archivar la raíz de la rama oculta
todos sus descendientes sin alterar sus filas, enlaces, posiciones ni archivados individuales.

## 004 — Transacciones en PostgreSQL y comprobación local repetible

Las escrituras conectadas usan RPC con permisos por rol, restricciones SQL, auditoría y
versionado. Los tests de PGlite ejecutan el SQL real sin cuentas, red ni Docker. Esto verifica
comportamiento PostgreSQL/RLS, pero no reemplaza una prueba de Auth y PostgREST desplegados.

## 005 — Dependencias limitadas por la etapa

Los formularios usan controles nativos con validación Zod. El arrastre usa solo el núcleo de
dnd-kit y cuenta con una alternativa de teclado. PGlite se usa únicamente para pruebas.

## 006 — Semántica de lotes

- La selección puede incluir filas ocultas por expansión o búsqueda. El panel indica cuántas
  quedaron fuera de la vista; **Ctrl + A** solo incluye las visibles. Para un lote se reduce la
  selección a las ramas superiores y se respeta el orden del árbol.
- Mover solo modifica el padre de las raíces elegidas y las posiciones de los grupos de hermanos
  afectados. Las posiciones también cuentan a hermanos archivados. Duplicar añade «(copia)» a
  cada nombre; conserva propiedades, orden interno y marcas de archivado, con nueva autoría,
  versión y UUID. También replica las referencias existentes, no su historial.
- Solo se inicia movimiento o duplicación desde Activos. Restaurar una selección no quita un
  archivado independiente si también se eligió su antecesor. Si falta el antecesor que mantiene
  archivada una fila seleccionada, se rechaza el lote en vez de aplicarlo parcialmente.

## 007 — Proyecciones visuales

- Se incorpora `@xyflow/react` 12, compatible con React 19, por su navegación, minimapa,
  controles y selección por área. No se incorpora Dagre: el WBS es un árbol ordenado de
  profundidad acotada y basta con distribuir sus subárboles. En Archivados, la raíz virtual
  representa también las ramas cuyo padre real está activo y no aparece en el diagrama.
- La tabla nativa cubre las columnas, el orden y los filtros sin añadir TanStack Table. El
  orden por código sigue el recorrido jerárquico numérico. «Rama» incluye el elemento elegido y
  sus descendientes; el padre y la cantidad de hijos directos se calculan sobre el WBS completo
  del proyecto, independientemente de los filtros.
- La edición de nombre reutiliza el borrador, la validación y la versión esperada del panel.
  Cerrar la celda o cambiar de vista no guarda ni descarta. Los filtros y el orden son temporales;
  las preferencias de presentación viven en el navegador, fuera de IndexedDB y PostgreSQL.

## 008 — Intercambio y recuperación separada

- El intercambio (`fpm-wbs`) puede ser parcial; la copia (`fpm-project-backup`) incluye todos
  los elementos, archivados y referencias de un proyecto. La copia histórica de demostración
  sigue disponible y se recupera un proyecto por vez. No se trasladan cuentas ni auditoría.
- La recuperación no sobrescribe. Usa un proyecto con UUID nuevo y, por defecto, nuevos UUID
  de elementos y referencias. Solo una copia completa permite conservar estos últimos si están
  libres. Las posiciones entrantes se compactan preservando el orden sin renumerar lo existente.
- La auditoría PostgreSQL está protegida por RLS y permisos: registra la escritura cuando la
  transacción se completa. IndexedDB no sustituye esa protección. No se restaura una versión
  arbitraria del historial. Los enlaces siguen ligados por UUID y se conservan los tipos previos.

## 009 — Propósito general y compatibilidad

- Los cuatro niveles no imponen una clasificación. Las ramas con nombres libres hacen de
  categorías de trabajo; no se añade un catálogo de sectores ni plantillas a proyectos vacíos.
- Las referencias admiten categorías escritas por el usuario en el campo de tipo existente.
  Las claves anteriores se conservan en datos y copias; la categoría sectorial heredada no se
  ofrece en nuevas referencias. No se introduce una tabla adicional de categorías.
- El cambio de identidad no migra IndexedDB ni los ajustes locales. Los formatos JSON conservan
  sus identificadores y la migración SQL adicional amplía una restricción sin reescribir filas.
  La V0.1.1 inicia un versionado independiente y no introduce estados de ejecución ni módulos de
  planificación.

## 010 — Roadmap de alto nivel en V0.1.2

- El PDF de la V0.1.1 describe Supabase y Roadmap como futuros y agrupa Roadmap, Backlog y
  Kanban en planificación. Prima el alcance de esta entrega: la infraestructura V0.1.1 ya se
  completó y V0.1.2 incorpora solo Roadmap. No se implementan tareas, dependencias ni Gantt.
- Se mantienen un modelo y una consulta de Roadmap por proyecto para Lista y Temporal.
  Objetivo y entregable son campos de planificación en fases e hitos, no catálogos ni copias
  del WBS. Los hitos pueden estar **Sin fase**. Fecha, prioridad, estado y avance no se
  propagan a otros registros; tampoco se calculan automáticamente entre sí.
- Una fase archivada oculta efectivamente sus hitos sin cambiar sus marcas propias. Se puede
  ordenar entre hermanos activos mediante un intercambio con las dos versiones esperadas.
  Mover un hito a otra fase lo añade al final del destino.
- El vínculo N:M usa UUID de WBS y no guarda nombres ni códigos. Para preservar el historial
  y evitar pérdida silenciosa, la eliminación WBS se rechaza si cualquier elemento de la rama
  sigue vinculado a un hito; archivar en cualquiera de los módulos no quita vínculos.
- La copia completa pasa a esquema 2 y cubre ambos módulos en una sola lectura y escritura.
  El intercambio WBS y las copias anteriores se conservan. Al recuperar se remapean los UUID,
  salvo que el usuario solicite conservarlos y estén libres; no se importan permisos ni historial.

## 011 — Un ejemplo compartido entre módulos

Cada funcionalidad nueva amplía la [misma plantilla de software](examples/software-project.json)
cuando admite datos de ejemplo. La copia completa conserva el WBS original y enlaza hitos y
tareas por UUID. Se recupera explícitamente como proyecto nuevo; no sobrescribe proyectos
existentes ni precarga sus datos.

## 012 — Identidad operativa, vínculos y recuperación de Backlog

- Una tarea tiene UUID y un número creciente por proyecto (`BL-N`). Se asigna dentro de la
  transacción, no se deduce de la posición ni se recicla al archivar. La copia de una tarea
  obtiene nuevo UUID y número, nace activa y copia sus campos y vínculos, no su historial.
  El orden manual intercambia vecinas activas con ambas versiones esperadas; no cambia las
  posiciones de tareas archivadas. La vista vuelve al orden manual sin guardar orden de columna.
- Un WBS o hito archivado sigue siendo un vínculo válido. Restaurar cualquiera de ellos
  no modifica la tarea. Al eliminar una rama WBS se quitan solo los vínculos afectados: se
  conserva cada tarea, se incrementa una vez su versión y se registra el antes y el después.
  El evento conserva los UUID eliminados como datos históricos, no como enlaces navegables.
  Si la revisión de la rama es inválida o un vínculo de Roadmap bloquea la eliminación,
  también se revierten las desvinculaciones y eventos de Backlog. Completar tareas no modifica
  estado, fechas ni avance de un hito.
- El responsable puede ser cualquier miembro del proyecto, incluidos viewers; esas cuentas
  siguen sin poder escribir. Retirar una membresía desasigna sus tareas y audita el cambio.
  Las copias v3 conservan número, orden y archivo; remapean UUID de tareas y destinos de
  vínculos. No transportan responsables, autores, archivadores, roles, credenciales ni
  eventos previos. Al recuperar se crea una autoría nueva y se retoma la numeración tras
  el mayor número importado. Las copias v1/v2 dejan el Backlog vacío.
