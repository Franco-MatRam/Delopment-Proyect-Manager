# Estado de desarrollo

**V0.1.2 — Project Roadmap.** Séptima migración aplicada e integración verificada en la
instancia Supabase autorizada. Checklist manual pendiente; no se publicó el frontend.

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
- [Plantilla de software con Roadmap](examples/software-project-roadmap.json): copia opcional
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
- **Pendiente:** cerrar las comprobaciones manuales (incluida segunda PC, si se usa).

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
- [ ] Exporta JSON parcial y CSV filtrado. Importa el [ejemplo JSON](examples/wbs-demo.json) y
      revisa la vista previa, el enlace y la rama «Propuesta anterior» en **Archivados**. Recupera
      una copia completa con otro nombre y comprueba que el proyecto original sigue intacto.
- [ ] Solo en un proyecto de prueba, archiva una rama con descendientes y una referencia. Prueba
      que no se puede eliminar desde **Activos** ni confirmar con un nombre distinto. Cancela
      una vez y verifica que puedes restaurarla. Vuelve a archivar y confirma por nombre exacto:
      los descendientes desaparecen en las tres vistas y sus hermanos conservan códigos y datos.
      Comprueba el evento en **Actividad del proyecto** y que el hueco no se reutiliza al crear
      otra rama hermana.
