# Estado de desarrollo

**V0.1.1 — General Project Management Foundation.** Primera entrega de Project Manager de
propósito general, basada en las funcionalidades de la V0.1.4 de origen. Esta versión no inicia
la planificación ni la ejecución.

## Implementado

- Alta, selección y edición de proyectos. Un proyecto nuevo empieza con el WBS vacío; el sector
  no añade restricciones. La demostración inicial organiza los entregables de un proyecto de software.
  La [plantilla JSON](examples/software-project.json) permite importar el mismo WBS como proyecto nuevo.
- WBS de cuatro niveles identificados por profundidad, con ramas de nombre libre, UUID estables y
  códigos derivados de la posición. Incluye búsqueda, selección simple y múltiple, arrastre,
  movimiento por teclado, duplicación, archivado y restauración. La eliminación permanente solo
  se ofrece desde Archivados, con confirmación por nombre y reserva de la posición eliminada.
- Árbol, diagrama y tabla sincronizados por UUID, con los mismos borradores y comandos. Las
  preferencias visuales por proyecto siguen en el navegador; no cambian la jerarquía.
- Referencias HTTP(S) con tipos generales, categorías personalizadas y compatibilidad con las
  categorías anteriores. Historial por elemento y proyecto con actor, fecha, filtros, valores
  anteriores y posteriores y paginación.
- Exportación de WBS completo o parcial a JSON y exportación CSV de proyecto, filtros o
  selección. Importación JSON con vista previa y guardado transaccional. Recuperación de copias
  completas, incluidas copias anteriores de la demostración, en un proyecto separado.
- IndexedDB conserva los proyectos, elementos, referencias e historial existentes sin reiniciar
  el almacén. Se mantiene el adaptador para PostgreSQL/Supabase, con roles, RLS y auditoría.
  La migración adicional de categorías no reescribe filas ni cambia los RPC.

## Verificación y límites

| Comprobación local                        | Resultado                                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------------- |
| TypeScript, compilación, ESLint, Prettier | Correctos. Vite mantiene avisos no bloqueantes de Zod y tamaño del paquete principal. |
| Vitest y Testing Library                  | 65 pruebas aprobadas, incluidas 24 de PostgreSQL: migraciones, RLS y transacciones.   |
| Playwright con Chromium                   | 46 pruebas aprobadas en 1440 × 900 y 1024 × 650.                                      |

Los flujos de navegador comprueban, entre otros, dos proyectos de sectores distintos con ramas
propias, la conservación de datos de IndexedDB y la recuperación de categorías anteriores.
En Chromium, la prueba de un WBS amplio en escritorio superó el tiempo límite en la ejecución
conjunta y pasó al repetirla de forma aislada.
También se verificó que el seed SQL no crea datos sin petición y no duplica la demostración al
ejecutarlo dos veces tras activarlo.

Consulta los comandos en el [README](../README.md) y el
[formato de intercambio](WBS_IMPORT_EXPORT.md). Las pruebas SQL son locales, con PostgreSQL
efímero (PGlite) y roles de Auth simulados. No se configuró ni se conectó ningún Supabase remoto.
Queda pendiente probar Auth, PostgREST y el acceso desde distintos equipos cuando haya una
instancia de pruebas autorizada.

No existe un flujo de estados de ejecución ni un porcentaje de progreso en la base heredada:
el estado disponible es activo/archivado y el historial muestra los cambios. No se incorporan
Roadmap, Backlog, Kanban ni Gantt. Tampoco hay sincronización entre navegadores, fusión de copias,
importación CSV, copias automáticas ni restauración de versiones individuales.

## Lista de aprobación manual

- [ ] Abre el modo local con un perfil nuevo. Comprueba la marca **Project Manager**, la
      versión **v0.1.1** y el ejemplo «Proyecto de software». Si tienes datos anteriores, abre la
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
