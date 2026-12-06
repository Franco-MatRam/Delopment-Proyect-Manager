# Project Manager — instrucciones del repositorio

## Producto y alcance

- Project Manager es un gestor privado de propósito general. Cada proyecto define libremente
  los nombres de sus ramas WBS y las categorías de sus referencias; no hay una plantilla sectorial.
- El WBS organiza alcance y entregables; Roadmap organiza planificación de alto nivel. Backlog
  gestiona las tareas operativas y será la fuente común de las futuras vistas de ejecución.
- Consulta [el estado](docs/DEVELOPMENT_STATUS.md), [el roadmap](docs/ROADMAP.md) y
  [las decisiones](docs/DECISIONS.md) antes de empezar. Valida el WBS antes de pasar a otros módulos.
- Implementa cambios pequeños y verificables. No simules capacidades no implementadas: indícalas
  como futuras o no las muestres. Los datos de ejemplo nunca son el WBS oficial.
- Con cada funcionalidad nueva, amplía la [plantilla única de software](docs/examples/software-project.json)
  con datos de ejemplo cuando corresponda. Conserva su WBS y sus UUID; vincula los registros por
  UUID cuando sea posible. No crees plantillas por módulo ni precargues proyectos nuevos.

## Arquitectura y convenciones

- Trabaja solo en el worktree principal; no crees ni uses worktrees adicionales.
- Monolito modular: React, TypeScript estricto, Vite, Tailwind, React Router, Lucide y TanStack
  Query. Usa Zod en los límites de entrada y persistencia. npm y su archivo de bloqueo son
  obligatorios. Introduce dependencias solo cuando un caso de uso lo justifique.
- Interfaz y mensajes de usuario en español; nombres de código, entidades y contratos en inglés.
  Mantén componentes pequeños, tipos explícitos donde aporten información y errores recuperables.
- `src/app`: rutas, marco, sesión y caché. `src/features`: modelos y lógica por funcionalidad
  (auth, projects, wbs, roadmap, backlog, settings). `src/components/ui`: controles comunes. `src/lib`: contrato de
  persistencia e implementaciones. `src/styles`: tokens y reglas compartidas.
- Los componentes no llaman directamente al cliente Supabase. Los repositorios comparten un
  contrato; PostgreSQL es la fuente conectada e IndexedDB la demostración aislada. No añadas
  microservicios ni Tauri sin un cambio de alcance explícito.

## Datos y seguridad

- En Supabase, Auth sin registro público, RLS en todas las tablas privadas y acceso por proyecto.
  Respeta owner/editor/viewer. Los RPC de escritura deben autorizar explícitamente, usar un
  `search_path` seguro y reservar sus permisos para las funciones previstas.
- Conserva el UUID de cada elemento. El código WBS deriva de la posición y no se persiste como
  clave. Máximo cuatro niveles; impide ciclos, huérfanos y relaciones entre proyectos en la
  aplicación y en la base. No añadas fechas de ejecución, progreso, estados ni prioridades al WBS.
- Mantén operaciones relacionadas en una transacción y no sobrescribas una edición si la versión
  esperada cambió. Respeta los archivos y descendientes existentes; añade migraciones versionadas
  que preserven los datos, no reescribas una migración ya aplicada.
- El historial conectado se registra en la transacción de escritura; el cliente no lo modifica.
  Las referencias admiten solo HTTP(S) validado. Separa las copias recuperables de exportaciones
  parciales y no importes historial, permisos o credenciales ni sobrescribas registros existentes.
  Nunca incluyas secretos administrativos en código, frontend, registros o archivos compartidos.
  No publiques ni apliques migraciones remotas sin autorización. Ante errores remotos, no cambies
  automáticamente al modo local.

## Interfaz y calidad

- Tema oscuro, colores fríos, diseño compacto, tokens CSS, accesibilidad por teclado y paneles
  contraíbles. Prioriza la legibilidad a distintas resoluciones y evita decoración redundante.
- Las vistas WBS comparten selección por UUID, borrador y comandos. Sus filtros, orden visual
  y coordenadas no escriben en la jerarquía; las preferencias visuales locales no requieren SQL.
- Lista y Temporal del Roadmap comparten selección y borrador. Sus vínculos WBS usan UUID
  del mismo proyecto y no transfieren fechas, estados ni progreso entre módulos.
- Ejecuta las pruebas pertinentes después de cada cambio. Antes de declarar una versión lista,
  ejecuta compilación, tipado, lint, pruebas unitarias/de componentes, integridad/RLS y E2E cuando
  apliquen. Declara qué se ejecutó y qué está pendiente o bloqueado. Actualiza la documentación
  y el changelog sin afirmar que lo no verificado funciona en producción.
