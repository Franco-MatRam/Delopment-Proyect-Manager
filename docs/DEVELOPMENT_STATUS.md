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

### Infraestructura de Supabase (sin cambio de versión)

- La configuración valida la URL y la clave pública antes de incluirlas en el frontend.
  `VITE_SUPABASE_PUBLISHABLE_KEY` tiene prioridad y `VITE_SUPABASE_ANON_KEY` sigue disponible
  como alternativa heredada. Sin configuración se usa IndexedDB; con configuración inválida o
  error de conexión no se cambia de almacenamiento.
- Un cliente centralizado recupera la sesión en el mismo origen del navegador y mantiene la
  sesión de otros dispositivos al cerrar la actual. El contrato de persistencia y los formatos
  de intercambio no cambian. No existe sincronización automática entre la demo y Supabase.
- Se conservan las seis migraciones: el modelo actual, los permisos explícitos, RLS y la
  auditoría transaccional no necesitan cambios para iniciar una instancia independiente.
  La [guía de Supabase](SUPABASE_SETUP.md) contiene los pasos, la suite optativa y el checklist
  del despliegue autorizado.

### Pruebas

| Entorno                                   | Resultado                                                                                                                                                                                 |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript, compilación, ESLint, Prettier | Correctos. Vite conserva los avisos no bloqueantes de Zod y tamaño del paquete principal. Una compilación de prueba excluyó una clave administrativa ficticia y rechazó la configuración. |
| Vitest, Testing Library y simulación      | 75 pruebas aprobadas, incluidas 25 de PostgreSQL (PGlite) y pruebas del adaptador con respuestas HTTP simuladas.                                                                          |
| Playwright en modo local (IndexedDB)      | 46 pruebas aprobadas en Edge (Chromium), en 1440 × 900 y 1024 × 650.                                                                                                                      |
| Supabase local real (CLI 3.5.0, Docker)   | Se aplicaron las seis migraciones. Pasaron los dos casos de Auth/PostgREST tanto con clave publishable como con la clave `anon` heredada.                                                 |
| Supabase alojado                          | Seis migraciones aplicadas y confirmadas en el historial; dos pruebas de integración aprobadas en Edge contra Auth y PostgREST reales.                                                    |

Los flujos de navegador de demostración verifican dos proyectos de sectores distintos, la
conservación de datos en IndexedDB y la recuperación de categorías anteriores. Las pruebas
PGlite usan PostgreSQL efímero con roles y `auth.uid()` simulados. Ejecutan las migraciones
reales, comprueban sus permisos sin depender de concesiones automáticas y verifican que el seed
no crea datos por defecto ni duplica el ejemplo cuando se activa de forma explícita.

La suite con Supabase local verificó recuperación y renovación de sesión, cierre sin afectar
otro contexto, persistencia del WBS en las tres vistas, historial, referencias, copia recuperada
y rechazo de accesos no autorizados. Solo se simuló el corte de una petición de guardado. Además,
se comprobó contra el PostgREST local que un `viewer` puede leer pero no crear elementos y un
`editor` puede guardar mediante RPC. Una primera ejecución de la demo en Chromium headless
tuvo errores de acceso a localhost; la ejecución completa posterior en Edge pasó.

### Comprobación de la instancia alojada

El frontend tiene un flujo de publicación en GitHub Pages preparado. El estado de Supabase
es independiente de ese despliegue; los pasos de activación están en el [README](../README.md#publicar-el-frontend-en-github-pages).

- La CLI 3.5.0 enlazó el proyecto independiente autorizado. El historial remoto no tenía
  migraciones y no existían tablas de Project Manager. Tras revisar la simulación, se aplicaron
  las seis migraciones existentes sin semilla; el historial remoto y el local coinciden.
- Se verificaron **8 tablas con RLS**, **44 restricciones validadas**, **7 políticas**, el trigger
  de perfiles y los tres triggers de jerarquía. `authenticated` puede leer las seis tablas
  públicas bajo RLS y ejecutar los **14 RPC** con `search_path` seguro. No tiene acceso a
  `fpm_private` ni puede escribir directamente en las tablas, salvo las dos columnas
  editables del perfil propio. `anon` no tiene acceso a esas tablas ni a los RPC.
- La Data API está activa. Para las nuevas tablas del esquema `public`, no se detectaron
  concesiones automáticas de lectura o escritura a los roles de la API y el trigger
  `ensure_rls` está activo. Auth tiene Email habilitado, con registro público e inicio de
  sesión anónimo desactivados; las dos cuentas confirmadas pudieron autenticarse.
- Los dos escenarios de integración pasaron contra Auth y PostgREST alojados: inicio,
  renovación y cierre de sesión, guardados, WBS en árbol/diagrama/tabla, historial, referencias,
  recuperación de copias y rechazo de acceso sin membresía o de escritura directa. Solo se
  simuló el corte de una petición para verificar que queda el borrador. La suite dejó sus
  proyectos de prueba; no borró datos.
- En PostgreSQL alojado, una transacción de prueba confirmó que `viewer` lee pero no crea
  elementos y que `editor` puede guardarlos por RPC con su autoría. Se revirtió la transacción
  y se confirmó que el proyecto temporal no quedó guardado.
- **Pendiente:** repetir en dos PCs físicas la [comprobación de acceso y cambios](SUPABASE_SETUP.md#5-configurar-la-segunda-pc).
  Los dos contextos de Edge no sustituyen esa comprobación. Se mantiene la V0.1.1.

No existe un flujo de estados de ejecución ni un porcentaje de progreso en la base heredada:
el estado disponible es activo/archivado y el historial muestra los cambios. No se incorporan
Roadmap, Backlog, Kanban ni Gantt. Tampoco hay sincronización en tiempo real, fusión de copias,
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
