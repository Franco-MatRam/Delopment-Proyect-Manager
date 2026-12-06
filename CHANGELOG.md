# Historial de cambios

## 0.1.3 — Project Backlog

- La demostración inicial de IndexedDB se carga desde la plantilla completa, sin modificar
  espacios de trabajo ya guardados.

- Una sola plantilla pública de software reúne WBS, Roadmap y Backlog. El ejemplo de
  intercambio parcial se conserva únicamente como dato de prueba de compatibilidad.

- Tareas con UUID, identificador estable por proyecto, flujo operativo, responsable, esfuerzo,
  vencimiento, criterios y referencias HTTP(S). Tabla con filtros, orden y acciones masivas.
- Vínculos con WBS e hitos, navegación bidireccional y auditoría de desvinculación al eliminar
  ramas WBS. No cambia el porcentaje del Roadmap.
- Persistencia compatible en IndexedDB y migración Supabase con RLS, versiones esperadas,
  transacciones y avisos privados de Realtime. La migración no se ha aplicado en remoto.
- CSV de Backlog y copias de proyecto v3, compatibles al recuperar v1/v2. Plantilla única de software
  ampliada con tareas de ejemplo. Validación manual y despliegue pendientes.

## 0.1.2 — Project Roadmap

- Fases e hitos con fechas opcionales, objetivos, entregables, criterios, progreso manual,
  referencias seguras y vínculos N:M a elementos WBS del mismo proyecto.
- Lista y vista temporal por meses o trimestres, con filtros, selección y borrador compartidos.
  Orden manual, archivado, restauración e historial por registro y proyecto.
- IndexedDB compatible con los datos anteriores y migración incremental de Supabase con RLS,
  historial transaccional y revisión esperada. El WBS no cambia su modelo de alcance ni puede
  eliminar permanentemente una rama aún vinculada.
- Copias completas JSON v2 con Roadmap y vínculos remapeables. Siguen siendo legibles las copias
  V0.1.1; los formatos parciales del WBS no cambian.
- Plantilla opcional que reúne el WBS de software existente y un Roadmap de ejemplo vinculado.
- Séptima migración aplicada en la instancia autorizada tras un dry-run. Pasaron las cuatro
  pruebas de integración alojada y se verificó que la migración no cambió los datos del WBS.
- Sincronización de cambios guardados de proyectos, WBS y Roadmap con canales privados de
  Realtime. Migración adicional aplicada en la instancia alojada autorizada tras un dry-run.

## Infraestructura de la V0.1.1

- Infraestructura de Supabase para la V0.1.1: cliente centralizado, compatibilidad con la clave
  `anon` heredada, recuperación de sesión y errores de conexión sin cambiar al modo local.
- Guía de instalación y suite optativa de Auth/PostgREST. Las seis migraciones existentes se
  aplicaron y la suite pasó en la instancia alojada autorizada; no se incrementa la versión funcional.

- La demostración local, los datos de ejemplo de SQL y el JSON de intercambio ilustran un
  proyecto de software general sin sobrescribir datos guardados ni precargar los proyectos nuevos.
- Se incluye una plantilla JSON con el WBS completo de la demostración, importable como proyecto nuevo.

## 0.1.1 — General Project Management Foundation — 2026-12-04

- Primera entrega de Project Manager de propósito general sobre el WBS funcional heredado.
  Niveles neutros, ramas con nombres libres y una demostración nueva de un centro comunitario.
- Tipos de referencia generales y categorías escritas por el usuario. Los valores heredados se
  siguen leyendo, editando y transfiriendo, sin conversiones de datos guardados.
- Se conservan la identidad de elementos, las preferencias locales, los formatos de copia y los
  contratos de Supabase. Una migración adicional amplía los tipos de referencia, sin alterar
  las anteriores ni aplicarse a una instancia remota.
- Se retira la entrada de integración de la plataforma anterior; no se inicia ningún módulo
  de planificación o ejecución.

## Historial técnico del proyecto de origen

La numeración de las siguientes entregas pertenece a la plataforma anterior, no a esta versión.

### 0.1.4 de origen — 2026-12-04

- Eliminación permanente de ramas archivadas con confirmación escrita del nombre del elemento
  elegido, limpieza de referencias y reserva de posiciones eliminadas. El archivado y la
  restauración no cambian.

- Historial por elemento y proyecto con valores anteriores y posteriores, actor, fecha, filtros
  y carga incremental. Los lotes se correlacionan; las operaciones fallidas no generan eventos.
- Referencias HTTP(S) editables con control de concurrencia. Se vinculan por UUID y se mantienen
  al mover, archivar y restaurar; al duplicar una rama sus enlaces reciben UUID nuevos.
- Intercambio JSON versionado de proyectos y ramas, CSV protegido frente a fórmulas, importación
  atómica con vista previa y recuperación de copias en proyectos separados. Se mantiene la copia
  general de la demostración y se pueden recuperar sus archivos anteriores compatibles.
- Campos aditivos en IndexedDB y migración PostgreSQL incremental para ampliar las referencias,
  la auditoría y los permisos de las nuevas operaciones. No se aplicó a un remoto.

### 0.1.3 de origen — 2026-12-03

- Diagrama jerárquico con raíz virtual, orientación vertical y horizontal, minimapa, zoom,
  expansión de ramas y navegación entre coincidencias de búsqueda.
- Distribución por subárboles y selector de conexiones curvas o rectas, guardado por proyecto.
  Las rectas forman ángulos de 90° y comparten un tronco solo cuando salen del mismo nodo.
- Tabla con orden jerárquico inicial, columnas configurables y redimensionables, filtros de nivel,
  rama y documentación, y edición directa del nombre con guardado explícito.
- Árbol, diagrama y tabla comparten selección, búsqueda, borrador, propiedades y operaciones
  WBS. Las preferencias visuales se guardan por proyecto en el navegador.
- React Flow se carga solo al abrir el diagrama. No se cambió el formato de IndexedDB ni se
  añadieron o aplicaron migraciones.

### 0.1.2 de origen — 2026-12-03

- Arrastre de ramas con dnd-kit: destinos antes, dentro, después y al nivel raíz; expansión al
  mantener el puntero y desplazamiento del área de trabajo.
- Multiselección por clic y teclado, menú contextual y alternativa de movimiento sin arrastre.
- Búsqueda por nombre, código y descripción con contexto jerárquico y sin modificar la expansión.
- Duplicación con UUID independientes y operaciones colectivas de movimiento, archivado y
  restauración. Se preservan los descendientes y sus marcas de archivado propias.
- Transacciones compatibles con IndexedDB V0.1.1 y migración PostgreSQL incremental con RLS,
  auditoría, control de versiones y validación del árbol final. Sin despliegue remoto.

### 0.1.1 de origen — 2026-12-03

- Vista de árbol WBS con códigos por posición, expansión de ramas y navegación por teclado.
- Alta raíz y subordinada. Panel de propiedades para nombre, descripción, entregable y criterios
  de aceptación.
- Archivado/restauración de ramas, detección de conflictos y persistencia local o conectada.
- Pruebas del modelo, componentes, reglas PostgreSQL/RLS y flujos del navegador.

### 0.1.0 de origen — Fundamentos

- Repositorio independiente, tema oscuro, navegación y configuración inicial.
- Supabase Auth, migraciones versionadas, roles, RLS y auditoría de operaciones.
- Demostración IndexedDB aislada, proyecto de ejemplo, gestión básica de proyectos y copia JSON.
