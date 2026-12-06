# Estado de desarrollo

**V0.1.3 — Project Backlog.** Implementación en el worktree principal sobre la base V0.1.2.
Pendiente de validación manual por el propietario; sin merge a `main`, publicación ni cambios en Supabase remoto.

## V0.1.3: alcance y entrega

- Tabla de tareas por proyecto: crear, editar, duplicar, archivar y restaurar. ID `BL-N` estable,
  búsqueda, filtros combinables, orden por columnas, orden manual, selección y acciones por lote.
- Propiedades con responsable del proyecto, horas, vencimiento, criterios y referencias HTTP(S).
  Desde cada tarea se puede abrir su WBS o hito; ambos módulos muestran las tareas relacionadas.
- Persistencia en IndexedDB y Supabase, versiones esperadas, auditoría transaccional y
  sincronización de cambios guardados. El WBS y Roadmap conservan su semántica.
- Copias completas v3, recuperación de copias anteriores y CSV de Backlog. La
  [plantilla única de software](examples/software-project.json) reúne WBS, Roadmap y Backlog
  y se carga automáticamente solo al crear una base IndexedDB de demostración nueva.
- [Migración incremental](../supabase/migrations/20261206000100_project_backlog.sql) y
  [procedimiento posterior](SUPABASE_SETUP.md#publicar-v013-después-de-la-aprobación-manual). V0.1.2 sigue
  siendo la base desplegada confirmada por el propietario.

## V0.1.3: verificación automatizada

| Comprobación                               | Resultado                                                                                                                                                                                                                                     |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript, ESLint, Prettier y compilación | Correctos. Vite conserva los avisos no bloqueantes de Zod y tamaño del paquete principal.                                                                                                                                                     |
| Vitest                                     | 95 aprobadas. Incluyen 35 de PostgreSQL/PGlite, con actualización desde datos existentes, roles, aislamiento, transacciones y copias.                                                                                                         |
| Playwright con IndexedDB                   | 64 aprobadas en Edge, 1440 × 900 y 1024 × 650. Incluyen 8 de Backlog y 56 regresiones.                                                                                                                                                        |
| Playwright con Supabase Docker             | 10 aprobadas, con Auth, PostgREST y Realtime reales. Al repetir la suite con recuperación v2 explícita, 9 aprobaron al primer intento y 1 prueba previa de inicio de sesión aprobó al reintentar tras un fallo transitorio de conexión local. |

Las nueve migraciones se probaron solo en PostgreSQL efímero y Supabase Docker local, sin seed.
No se aplicaron migraciones ni se hicieron escrituras en Supabase remoto.

**Límites:** no hay eliminación permanente de tareas ni vistas de ejecución adicionales.
Las copias v3 no recuperan responsables o historial anterior. Durante una actualización, usa
el frontend v0.1.3 para generar copias que incluyan Backlog; una copia tomada desde v0.1.2
no contiene esos datos.

## V0.1.3: comprobaciones manuales pendientes

Usa un proyecto de prueba (puedes recuperar el ejemplo) en **demostración** y repite los puntos
de persistencia, concurrencia y permisos en un **Supabase aislado**. Ninguna casilla se marca
como completada por la suite automática.

- [ ] Crea una tarea y completa nombre, descripción, tipo, estado, prioridad, responsable, horas,
      vencimiento y criterios. Guarda y recarga. Quita el responsable y verifica el historial.
      Agrega una referencia HTTPS y prueba que se rechaza una URL no HTTP(S).
- [ ] Duplica la tarea; comprueba que la copia tiene otro UUID e ID y conserva los campos y
      vínculos. En **Activas**, sin filtros y en **Orden manual**, usa las flechas de Propiedades.
      Ordena luego por columna y comprueba que no cambia el orden manual guardado.
- [ ] Busca por ID, nombre y descripción. Combina los seis filtros y verifica recuentos y
      vista vacía. Selecciona filas individuales y visibles; cambia estado y prioridad, archiva
      en lote, abre **Archivadas** y restaura. Verifica que los IDs no cambian.
- [ ] Vincula dos elementos WBS y un hito y navega en ambos sentidos. Archiva y restaura elementos
      y un hito (también por su fase). Comprueba que los enlaces siguen y que completar tareas no
      cambia el avance del Roadmap.
- [ ] Elimina permanentemente una rama WBS archivada de prueba. Si el Roadmap la bloquea,
      verifica que no se quitó ningún vínculo; después quita el vínculo del hito y repite.
      La tarea debe conservarse con sus otros vínculos y un evento de desvinculación.
- [ ] Exporta el CSV (incluye archivadas). Descarga una copia v3, recupérala con otro nombre y
      verifica los vínculos y los IDs visibles; las tareas se recuperan sin asignación. Prueba
      una copia v1/v2 y otra v3 con un UUID de vínculo inexistente; esta última no crea proyecto.
- [ ] Con owner/editor/viewer y otra cuenta sin membresía, verifica acceso, escritura y
      asignaciones. Abre dos sesiones: guarda en una, comprueba la actualización en la otra y
      verifica que un borrador obsoleto no sobrescribe. Interrumpe y recupera la conexión sin
      que aparezcan datos de IndexedDB.
- [ ] En escritorio y portátil, recorre barra, filtros, selección, tabla y panel con teclado.
      Comprueba navegación al proyecto correcto y que cerrar Propiedades no descarta el borrador.

## Registro de V0.1.2

**V0.1.2 — Project Roadmap.** Séptima migración aplicada e integración verificada en la
instancia Supabase autorizada. El propietario confirmó después la validación y el despliegue; el siguiente registro conserva las comprobaciones de aquella etapa.

## Implementado

- El WBS conserva proyectos, árbol/diagrama/tabla sincronizados, cuatro niveles, operaciones de
  rama, referencias, historial e intercambio parcial. Se conserva el contenido previo de IndexedDB.
- Roadmap por proyecto: fases e hitos con objetivos, entregables y fechas opcionales. Los hitos
  tienen fase opcional, criterios, notas, estado, prioridad y porcentaje de avance manual. Lista y
  Temporal comparten selección y borrador, con filtros, historial y propiedades contraíbles.
- Vista temporal de seis meses o cuatro trimestres, navegación por periodo o mes, indicador de hoy
  y sección de elementos sin fecha. Las fases con una sola fecha muestran ese extremo, no un
  intervalo supuesto. No hay tareas, Gantt, Backlog, Kanban ni Dashboard.
- Sincronización de cambios guardados entre PCs en modo conectado. La migración de
  Realtime está aplicada en Supabase alojado. Los borradores permanecen locales.
- Orden manual de fases e hitos activos dentro de su grupo. Archivar una fase oculta sus hitos
  en Activos sin cambiar sus registros ni su archivado propio. Los vínculos N:M al WBS se mantienen
  al renombrar, mover o archivar y bloquean la eliminación permanente hasta que se quiten.
- Copias completas v2 atómicas que incluyen WBS y Roadmap. Las copias v1 siguen siendo legibles;
  el intercambio WBS JSON v1 y CSV no cambian. No se importan permisos, sesiones ni historial anterior.
- [Plantilla de software](examples/software-project.json): copia opcional
  recuperable como proyecto nuevo con el WBS de ejemplo y planificación vinculada.

## Verificación

Las seis migraciones y la integración de **V0.1.1** ya se habían validado en la instancia
alojada durante la etapa de infraestructura. Esa validación no cubre el Roadmap de V0.1.2.

| Comprobación                               | Resultado                                                                                                                                                                                                                                       |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript, ESLint, Prettier y compilación | Correctos. Vite conserva los avisos no bloqueantes de Zod y de tamaño del paquete principal.                                                                                                                                                    |
| Vitest                                     | 87 aprobadas. Incluyen 30 de PostgreSQL con Auth simulado (PGlite), y casos de transporte HTTP simulado.                                                                                                                                        |
| Playwright con IndexedDB                   | 54 aprobadas en Chromium (1440 × 900 y 1024 × 650), incluyendo las regresiones del WBS.                                                                                                                                                         |
| Supabase Docker real                       | Las siete migraciones aplicadas en una instancia aislada con CLI 3.5.0. Cuatro pruebas aprobadas contra Auth y PostgREST reales, con cortes de guardado simulados. Se verificó además que `viewer` no escribe y `editor` guarda con su autoría. |

- **Supabase alojado:** `read_roadmap` devolvía `404 / PGRST202` porque faltaba
  `20261205000100`. La CLI confirmó el destino, el dry-run mostró solo esa migración sin
  semillas y el listado posterior confirmó las siete versiones. El WBS y el Roadmap
  respondieron `200`. El recuento y las huellas de proyectos, membresías, elementos WBS,
  referencias e historial coincidieron antes y después de migrar, antes de la suite.
- **Integración alojada:** cuatro pruebas aprobadas en Edge contra Auth y PostgREST, con
  proyectos nuevos de prueba. Se verificaron RLS, permisos y acceso por proyecto.
- **Realtime en Docker:** siete pruebas conectadas aprobadas. Se verificaron notificaciones
  sin recarga, borradores protegidos, rechazo de canales privados ajenos y consulta periódica
  sin WebSocket.
- **Migración de Realtime en Supabase alojado:** el dry-run listó únicamente
  `20261205000200`, sin semillas. Tras aplicarla, la CLI confirmó las ocho migraciones.
  Pasaron las siete pruebas conectadas, incluidas sincronización sin recarga, protección de
  borradores, aislamiento de canales privados y actualización periódica sin WebSocket.
- Las casillas siguientes se conservan como referencia histórica; la aceptación de V0.1.2 fue confirmada por el propietario.

## Comprobaciones manuales — Roadmap

- [ ] Crea una fase sin fecha y otra con inicio y fin. Intenta guardar un fin anterior al inicio:
      debe rechazarse. Crea un hito sin fase ni fecha. Asígnalo a una fase y comprueba el orden
      al subir y bajar fases e hitos.
- [ ] Abre un hito, edita nombre, objetivo, entregable, criterios y notas. Cambia a **Temporal**
      sin guardar y verifica selección y borrador. Guarda y vuelve a **Lista**: solo debe haber
      un hito. Verifica el estado, prioridad y porcentaje; 101 % no se admite.
- [ ] En **Temporal**, alterna **Meses** y **Trimestres**. Usa anterior/siguiente, el selector de
      mes y **Hoy**. Comprueba intervalos de fase, marcadores por estado, sección sin fecha y
      combinación de búsqueda con filtros. Repite con el panel contraído y usando solo teclado.
- [ ] Vincula dos WBS a un hito y uno de ellos a otro hito. Renombra, mueve y archiva el elemento:
      sus códigos/nombres deben actualizarse en el selector, sin perder vínculos ni alterar
      estados o avance. Comprueba el rechazo de su eliminación permanente mientras esté vinculado.
- [ ] Añade/edita una referencia HTTP(S) y rechaza una URL no válida. Archiva un hito, archiva y
      restaura su fase y verifica que el hito archivado por separado no se restaura hasta pedirlo
      explícitamente. Revisa el historial por fase, hito y proyecto.
- [ ] Descarga una copia completa. Intenta importar una copia con un vínculo ausente: no debe
      crearse ningún proyecto. Recupera una copia válida con otro nombre y comprueba que los UUID
      de vínculos apuntan a la copia, no al original. Recupera además un JSON v1 sin Roadmap.
- [ ] Abre el proyecto desde dos sesiones. Guarda en una y trata de guardar un borrador anterior
      en la otra. El conflicto no debe sobreescribir el cambio; con red interrumpida el borrador se
      conserva y la aplicación no abre la demostración.
- [ ] Tras migrar el destino autorizado, inicia sesión como owner/editor/viewer y con una
      cuenta sin membresía. Comprueba permisos, historial y aislamiento de ambos módulos,
      también al recargar desde otro equipo. Ejecuta [la suite conectada](SUPABASE_SETUP.md#6-validar-la-infraestructura).

## Comprobaciones manuales — regresión WBS

- [ ] Abre el modo local con un perfil nuevo. Comprueba la marca **Project Manager**, la
      versión **v0.1.2** y el ejemplo «Proyecto de software». Si tienes datos anteriores, abre la
      misma URL con el mismo perfil (sin borrar el almacenamiento) y verifica que conservas
      proyectos, referencias, historial y preferencias.
- [ ] Crea dos proyectos de sectores distintos. Comprueba que ambos empiezan vacíos y que puedes
      dar nombres distintos a sus ramas. Renombra uno, cambia de proyecto y recarga; verifica que
      cada uno conserva solo su estructura.
- [ ] Añade una rama de cuatro niveles. Mueve y duplica elementos con el menú o arrastre. Revisa
      en el JSON que mover conserva el UUID y que duplicar genera otro. Comprueba que el código
      cambia con la posición y que no se permite un quinto nivel ni mover una rama a su descendiente.
- [ ] Edita un nombre sin guardar y alterna entre **Árbol**, **Diagrama** y **Tabla**. Comprueba
      selección y borrador compartidos. Prueba la búsqueda por código, nombre y descripción y
      combina los filtros de rama, nivel y documentación. En otra pestaña, guarda una versión
      nueva del mismo elemento y comprueba que el borrador anterior no puede sobrescribirla.
- [ ] Añade una referencia HTTPS como **Personalizado…**, edítala y recarga. Comprueba que una URL
      no HTTP(S) se rechaza. Archiva y restaura la rama y consulta **Historial del elemento** para
      verificar el tipo, el actor y los valores antes y después de la edición.
- [ ] Exporta una rama con una referencia y un elemento archivado como JSON parcial. Importa
      ese JSON y comprueba la vista previa, el enlace y el elemento en **Archivados**. Exporta
      también un CSV filtrado. Recupera una copia completa con otro nombre y verifica que el
      proyecto original sigue intacto.
- [ ] Solo en un proyecto de prueba, archiva una rama con descendientes y una referencia. Prueba
      que no se puede eliminar desde **Activos** ni confirmar con un nombre distinto. Cancela
      una vez y verifica que puedes restaurarla. Vuelve a archivar y confirma por nombre exacto:
      los descendientes desaparecen en las tres vistas y sus hermanos conservan códigos y datos.
      Comprueba el evento en **Actividad del proyecto** y que el hueco no se reutiliza al crear
      otra rama hermana.
