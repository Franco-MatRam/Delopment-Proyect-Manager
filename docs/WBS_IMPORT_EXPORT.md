# Intercambio del WBS y copias del proyecto

## Elegir el archivo correcto

| Formato                                  | Dónde se descarga                            | Qué conserva                                                                    | Dónde se importa                                      |
| ---------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------- |
| JSON `fpm-wbs` v1                        | WBS → Exportar WBS                           | Todo el WBS o ramas, propiedades, referencias y opción de incluir archivados    | WBS → Importar WBS                                    |
| JSON `fpm-project-backup` v3             | Configuración → Descargar copia del proyecto | Metadatos, WBS, Roadmap y Backlog completos, referencias, vínculos y archivados | Configuración → Recuperar copia, o WBS → Importar WBS |
| JSON `fpm-project-backup` v2             | Descargadas en V0.1.2                        | WBS y Roadmap; se recuperan con Backlog vacío                                   | Recuperar copia                                       |
| CSV de Backlog                           | Backlog → Exportar Backlog CSV               | Todas las tareas, activas y archivadas, en orden manual                         | No se importa en Project Manager                      |
| JSON de demostración v2                  | Configuración → Descargar copia JSON         | Copias completas de los proyectos del navegador                                 | Recuperar copia; elige un proyecto por vez            |
| Copias del proyecto y de demostración v1 | Descargadas en la V0.1.1 o anterior          | WBS y referencias compatibles; se recuperan con Roadmap vacío                   | Recuperar copia                                       |
| CSV UTF-8                                | WBS → Exportar WBS                           | Vista plana para consulta, análisis o informes                                  | No se importa en Project Manager                      |

Una exportación de ramas no es una copia recuperable de todo el proyecto. Ninguno de los formatos
nuevos contiene historial, miembros, roles, perfiles, credenciales, preferencias visuales ni
sesiones. Los textos y enlaces seleccionados se copian tal como se guardaron; no uses enlaces con
tokens privados en la URL si vas a compartir el archivo.

## Esquema JSON v1

Usa UTF-8 (se acepta BOM al leer JSON). Para obtener un ejemplo en formato v1, recupera la
[plantilla de software](examples/software-project.json) y exporta una rama desde WBS. Los identificadores
`fpm-wbs` y `fpm-project-backup` no cambian con el nombre de la aplicación para admitir las
exportaciones y copias anteriores.

La raíz contiene:

| Campo           | Tipo o valor                                              |
| --------------- | --------------------------------------------------------- |
| `format`        | `"fpm-wbs"` o `"fpm-project-backup"`                      |
| `schemaVersion` | Número entero `1`                                         |
| `exportedAt`    | Fecha ISO 8601 con segundos y zona (`Z` recomendado)      |
| `project`       | `{ "id": "<UUID>", "name": "...", "description": "..." }` |
| `items`         | Matriz de elementos, incluso si está vacía                |
| `references`    | Matriz de referencias, incluso si está vacía              |

Todos los campos de estas tablas son obligatorios, incluidos los que permiten `null`. `project.name`
debe tener 1–100 caracteres; `project.description`, hasta 4000 (puede ser `""`).

**Cada elemento**:

| Campo              | Tipo o regla                                                           |
| ------------------ | ---------------------------------------------------------------------- |
| `id`               | UUID único entre elementos de este archivo                             |
| `parent_id`        | UUID de otro elemento del archivo o `null` para las raíces             |
| `position`         | Entero entre 0 y 2 147 483 647; no se repite entre hermanos            |
| `name`             | Texto no vacío de hasta 120 caracteres                                 |
| `description`      | Texto de hasta 8000 caracteres; puede ser `""`                         |
| `deliverable`      | Texto de hasta 8000 caracteres; puede ser `""`                         |
| `acceptance_notes` | Texto de hasta 8000 caracteres; puede ser `""`                         |
| `color`            | `null` o color HTML con seis dígitos hexadecimales, p. ej. `"#82a8dc"` |
| `created_at`       | ISO 8601 con segundos y zona                                           |
| `updated_at`       | ISO 8601 con segundos y zona                                           |
| `archived_at`      | `null` o ISO 8601 con segundos y zona para archivado propio            |

**Cada referencia**:

| Campo         | Tipo o regla                                                                                        |
| ------------- | --------------------------------------------------------------------------------------------------- |
| `id`          | UUID único entre referencias de este archivo                                                        |
| `wbs_item_id` | UUID de un elemento del archivo, aunque esté archivado                                              |
| `title`       | Texto no vacío de hasta 160 caracteres                                                              |
| `type`        | Una clave de tipo predefinida o `custom:<etiqueta>`                                                 |
| `url`         | HTTP o HTTPS, hasta 2048 caracteres, sin credenciales en el host, espacios ni caracteres de control |
| `created_at`  | ISO 8601 con segundos y zona                                                                        |
| `updated_at`  | ISO 8601 con segundos y zona                                                                        |

Las claves predefinidas son `document`, `technical`, `asset` (Recurso), `code`, `video`, `other` y
`link`. La clave heredada `gameplay` se lee y exporta sin cambios, pero no se ofrece al crear
referencias. Una categoría personalizada, como `custom:Protocolo de atención`, admite de 1 a 80
caracteres en su etiqueta, sin espacios exteriores ni caracteres de control. Los importadores
anteriores que solo admitían los tipos predefinidos no pueden leer las nuevas categorías.

Usa nombres de host ASCII (Punycode si hace falta), IPv4 decimal completa o IPv6 entre corchetes y un
puerto válido si corresponde. Las fechas pueden usar desfase horario compatible con PostgreSQL o
`Z`, con año UTC de 0001 a 9999. Para generar datos nuevos, usa UUID v4 sin reutilizarlos y declara
fechas UTC como `"2026-12-04T00:00:00Z"`. No incluyas `project_id`, `created_by`, `version`, códigos
WBS ni un estado de ejecución en los elementos. El importador solo lee los campos definidos.

### Reglas jerárquicas e identificadores

- Un elemento tiene un solo padre o es raíz. No puede ser su propio padre, tener un padre ausente,
  formar ciclos ni quedar más profundo que el nivel 4; la raíz está en el nivel 1.
- La posición ordena hermanos (también raíces). Se aceptan huecos; al importar se compactan los
  grupos entrantes manteniendo su orden relativo. Al añadir al proyecto se continúa después
  del último hermano existente, sin renumerar los ya guardados.
- El código WBS se deriva de la ruta y la posición; puede cambiar al exportar parcialmente e
  importar en otro destino. No identifica de forma permanente a un elemento.
- Se preserva el archivado propio. Si un padre está archivado, sus descendientes aparecen en
  Archivados sin cambiar sus marcas propias. Al exportar una raíz parcial bajo un ancestro
  archivado que no viaja en el archivo, esa nueva raíz conserva el archivado efectivo como propio.
- Por defecto se generan UUID nuevos para el proyecto nuevo, elementos y referencias, remapeando
  el padre y el vínculo de cada referencia. Solo al recuperar una copia completa en un proyecto
  separado se pueden conservar UUID de elementos y referencias si están libres. El UUID del
  proyecto siempre es nuevo; una colisión cancela la transacción. No hay fusión ni reemplazo.
- Se conservan fechas de los elementos y referencias; las fechas del proyecto se crean de nuevo,
  las versiones comienzan en 1 y la autoría corresponde a la cuenta que importa o al actor local.
  La operación crea historial nuevo, no reconstituye el previo.

## Exportar e importar

1. Desde **WBS → Exportar WBS** elige CSV o JSON. Para JSON puedes exportar todo el proyecto, una
   rama o varias ramas seleccionadas con sus descendientes. También puedes abrir **Exportar rama**
   en el menú contextual. Se deduplican las selecciones que incluyen al padre y a su descendiente.
   Desmarca **Incluir elementos archivados** si solo quieres los activos.
2. Para CSV elige proyecto completo, elementos seleccionados exactamente o resultados de filtros.
   En árbol y diagrama, la búsqueda exporta las coincidencias sin ancestros de contexto, y la
   expansión no afecta el resultado. En tabla se usan sus filtros y orden. Los códigos, padres,
   rutas y cantidades de hijos se calculan sobre todo el proyecto. CSV usa coma, comillas dobles,
   filas CRLF y BOM UTF-8; las celdas que una hoja podría interpretar como fórmula se escapan como
   texto. En Excel, si no se separan las columnas, importa como UTF-8 delimitado por coma.
3. Desde **WBS → Importar WBS**, elige un JSON. El límite es 8 MiB, 2000 elementos y 4000
   referencias WBS por proyecto. También se aplican a las copias. Para intercambio WBS de
   estructuras mayores puedes usar exportaciones de ramas, que no incluyen Roadmap ni Backlog.
4. Revisa el origen, la estructura, las cantidades por nivel, las referencias, los archivados y
   las advertencias. Los errores críticos bloquean la confirmación. Selecciona un proyecto nuevo,
   nuevas ramas en el actual o una rama activa que admita la profundidad entrante. Añadir exige
   permisos de edición en el proyecto de destino.
5. Pulsa **Revisar importación** y, tras confirmar el destino, **Importar ahora**. El guardado es
   atómico. Si se corta la conexión durante la confirmación, reintenta sin cerrar el diálogo:
   se reutiliza la solicitud para evitar otra copia. Tras un conflicto de rama, vuelve a la vista
   previa y revisa el destino actualizado. No se transfieren los borradores sin guardar.

## Recuperar una copia

En **Configuración → Copias del proyecto**, descarga la copia v3 del proyecto activo. Usa
**Recuperar copia** para previsualizarla y restaurarla como proyecto nuevo; puedes cambiar el nombre
antes de confirmar. Las copias de demostración con `formatVersion: 1` (con o sin referencias)
siguen siendo recuperables eligiendo un proyecto activo. Las nuevas usan `formatVersion: 2`
con `projects: [{ archived, backup }]`, donde cada `backup` es una copia completa v2 o v3. Si la
copia general supera 8 MiB, descarga las copias por proyecto. No se sobrescribe el original
ni se vuelven a asignar accesos de equipo.

### Esquema 2: extensión de la copia completa

Además de los campos del esquema 1, `fpm-project-backup` con `schemaVersion: 2` exige
`roadmap: { phases: [], milestones: [] }`, incluso cuando no hay planificación. Admite
hasta 2000 fases y 2000 hitos por proyecto, con un máximo de 2000 vínculos WBS y 50 referencias
web por hito. El límite total de 8 MiB sigue aplicándose.

| Ámbito              | Campos portables                                                                                                                                                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fase e hito         | `id`, `position`, `name`, `description`, `objective`, `deliverable`, `created_at`, `updated_at`, `archived_at`                                                                                                                          |
| Fase                | `start_on`, `end_on`: fechas ISO `AAAA-MM-DD` o `null`                                                                                                                                                                                  |
| Hito                | `phase_id` (UUID de fase de la copia o `null`), `target_on` (fecha o `null`), `priority` (`low`, `normal`, `high`), `status` (`planned`, `in_progress`, `blocked`, `completed`), `progress` (entero 0–100), `acceptance_notes`, `notes` |
| Relaciones del hito | `wbs_item_ids` (UUID únicos de elementos de la misma copia), `references` (lista ordenada de `{ title, type, url }`)                                                                                                                    |

Los UUID de Roadmap y posiciones de cada grupo no se repiten. El orden y el archivado propio se
preservan. Por defecto se generan UUID nuevos y se remapean `phase_id` y `wbs_item_ids` a la
copia, no al proyecto original. Conservar IDs exige que estén libres; ante un conflicto o una
copia malformada se revierte todo, incluido el alta de proyecto. Se restablecen las versiones a 1
y la autoría a la cuenta que recupera. Se registra un historial nuevo, no se importa el anterior.

## Local y conectado

En la demostración, el archivo se lee en el navegador y se guarda en el IndexedDB de ese
origen (la dirección y el puerto importan). El historial es operativo y no es una auditoría
inviolable. En modo conectado, el servidor comprueba pertenencia y permisos, valida de nuevo
los datos, aplica las restricciones del árbol y registra auditoría en la transacción. Ambos
modos producen el mismo formato portable; importar en un modo no sincroniza el otro. No hay
copias automáticas en la nube, importación CSV ni restauración de versiones individuales.

### Esquema 3: Backlog en la copia completa

`fpm-project-backup` con `schemaVersion: 3` mantiene WBS y Roadmap y exige `backlog: []`,
aunque no haya tareas. Cada tarea incluye `id`, `task_number` (visible como `BL-N`),
`position`, `name`, `description`, `type`, `status`, `priority`, `estimated_hours`,
`due_on`, `acceptance_notes`, `wbs_item_ids`, `milestone_id`, `references` y fechas
`created_at`, `updated_at`, `archived_at`. Los UUID, números y posiciones de tareas no pueden
repetirse. Los vínculos deben apuntar a elementos e hitos presentes en el mismo documento,
incluso si están archivados. Se admiten hasta 50 referencias HTTP(S) por tarea.

Se recupera exclusivamente como proyecto nuevo. Por defecto se remapean los UUID y se
conservan los ID visibles en la copia. Si se solicitan los UUID originales, una colisión
cancela el proyecto entero. Las tareas restauradas quedan sin responsable; no se importan
cuentas ni historial. Un vínculo inválido, duplicado o ajeno revierte toda la transacción.
Las copias v1 y v2 se siguen leyendo con Backlog vacío. El límite de 8 MiB es del documento
completo. Si lo supera, el CSV de Backlog sirve para análisis, pero no para restaurar datos.
