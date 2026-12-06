# Development Proyect Manager

**V0.1.3 — Project Backlog** · Pendiente de validación manual y despliegue.

Gestor privado de proyectos de propósito general. Organiza el alcance, los entregables y los
criterios de aceptación en una estructura de desglose del trabajo (WBS) y los hitos de alto nivel
en el Roadmap; administra las tareas operativas en el Backlog. Sirve para proyectos
de distintos sectores: cada uno empieza vacío, con ramas de nombre libre y sin una plantilla
obligatoria. La demostración «Proyecto de software» muestra entregables de diseño, desarrollo,
pruebas y puesta en producción de una aplicación.

## Ejecutar en modo local

Necesitas Node.js LTS (22.13+ o 24+) y npm. Desde la raíz, sin variables de Supabase configuradas:

```powershell
npm.cmd ci
npm.cmd run dev
```

Abre **http://127.0.0.1:5173** (o la dirección que indique Vite). El modo local conserva los
datos en IndexedDB por origen, navegador y perfil. Usa la misma dirección y puerto para volver
a tus datos. No se sincronizan entre dispositivos. La nueva demostración solo se carga en una
base IndexedDB nueva y usa la misma plantilla de software con WBS, Roadmap y Backlog. Los
proyectos guardados no se reemplazan, completan ni renombran automáticamente.

## Qué puedes hacer

- **Proyectos.** Crea un proyecto en **Configuración → Nuevo proyecto**, edita su nombre y
  descripción o cambia de proyecto en el selector lateral.
- **Plantilla de software.** Abre la [plantilla única JSON](docs/examples/software-project.json)
  en **Configuración → Copias del proyecto → Recuperar copia**. Crea un proyecto separado con
  el WBS original, cuatro fases, seis hitos y cuatro tareas vinculadas. En **Temporal**, ve a
  diciembre de 2026 para ver el inicio del ejemplo; un hito queda sin fecha.
- **WBS.** Usa **Nuevo elemento** para crear una rama raíz y **Subelemento** para extenderla
  hasta el nivel 4. Nombra las ramas según el trabajo de tu proyecto. Los UUID no cambian al
  mover elementos; los códigos WBS se calculan a partir de su posición.
- **Árbol, Diagrama y Tabla.** Comparten selección, búsqueda y borrador de propiedades. El
  diagrama tiene orientación, estilos de conexión, zoom y minimapa. La tabla admite orden,
  filtros, columnas configurables y edición de nombre. Nada de eso reordena el WBS guardado.
- **Ramas y archivos.** Puedes mover, duplicar, archivar y restaurar, incluso por lotes. El menú
  de **Archivados** permite eliminar permanentemente una rama con confirmación por nombre.
- **Referencias e historial.** Vincula documentación u otros enlaces HTTP(S) a un elemento y
  elige un tipo general o **Personalizado…** para escribir una categoría. Consulta los cambios
  por elemento o proyecto, con filtros y valores anteriores y posteriores.
- **Roadmap.** Crea fases e hitos con fechas opcionales, objetivos y entregables. Usa **Lista**
  para ordenar y filtrar y **Temporal** para recorrer intervalos y fechas objetivo por meses o
  trimestres. Las dos vistas comparten selección y borrador en **Propiedades**. Los hitos sin
  fecha siguen accesibles en su propia sección. El historial registra cambios por hito, fase y proyecto.
- **Vínculos del Roadmap.** Vincula un hito a uno o más elementos WBS del mismo proyecto y añade
  referencias HTTP(S). Mover, renombrar o archivar el WBS conserva los vínculos. Para eliminar
  definitivamente una rama vinculada, primero quita los vínculos en los hitos correspondientes.
- **Backlog.** Crea, duplica, archiva y restaura tareas por proyecto. Busca por ID `BL-…`,
  nombre o descripción, combina filtros y selecciona filas para cambiar su estado o prioridad
  y archivar en lote. En **Propiedades** puedes cambiar el responsable, el esfuerzo y la fecha
  límite, añadir referencias y vincular el WBS y un hito. En WBS y Roadmap, abre **Tareas
  relacionadas** para consultarlas sin cambiar el alcance ni el avance.
- **Intercambio y recuperación.** Exporta el WBS o ramas en JSON, o un CSV del proyecto, la
  selección o los resultados filtrados. Importa JSON con vista previa. Usa **Configuración →
  Copias del proyecto** para descargar o recuperar una copia completa sin sobrescribir el
  proyecto existente. El Backlog exporta un CSV de todas sus tareas. Las copias nuevas incluyen
  los tres módulos; los JSON anteriores siguen siendo recuperables. El intercambio WBS no
  incluye Roadmap ni Backlog.

### Atajos y comprobaciones rápidas

- Usa **Ctrl + clic** o **Mayús + clic** para seleccionar varias filas. En el árbol,
  **Ctrl + A** selecciona las visibles y **Escape** limpia la selección. Busca por nombre, código
  o descripción; en la demostración puedes probar `prototipo` o `restriccion`.
- Arrastra el asa del árbol para colocar una rama antes, dentro o después de otra, o al nivel
  raíz. También puedes abrir el menú con clic derecho o **Mayús + F10** y elegir
  **Mover a otra rama**. Las operaciones masivas no cuentan dos veces un descendiente.
- En tabla, **F2** abre la edición de nombre y **Intro** guarda. **Escape** cierra la celda sin
  descartar el borrador. Puedes usar las flechas al enfocar un separador de columna para cambiar
  la anchura. La última vista, orientación y configuración de columnas se guardan por proyecto.
- Para probar la importación de una rama, recupera la plantilla de software y exporta una rama
  como JSON desde WBS.
  Revisa [formatos, límites y recuperación](docs/WBS_IMPORT_EXPORT.md) antes de importar datos reales.

El estado, la prioridad y el progreso manual del Roadmap no modifican el WBS. La vista temporal
no es un Gantt. No se incluyen Kanban, Gantt, sprints, dependencias avanzadas, Mi jornada ni
Dashboard. El modo conectado sincroniza los cambios guardados entre equipos
cuando la instancia tiene habilitada la migración de Realtime; no transmite borradores.

## Supabase: modo conectado

El indicador **En tiempo real** confirma la conexión de sincronización. Si no está disponible,
**Actualización periódica** indica que se consulta cada cinco segundos mientras la página esté
visible. La demostración IndexedDB no se sincroniza entre equipos.

Sigue la [guía de configuración y validación](docs/SUPABASE_SETUP.md) para usar un Supabase
independiente desde dos PCs. El modo conectado requiere la URL del proyecto y una clave
publishable, o la clave `anon` heredada, en `.env.local` a partir de [.env.example](.env.example). El
inicio de sesión usa correo y contraseña de usuarios autorizados. Las políticas de la
[base de datos](docs/DATABASE.md) aplican los roles owner, editor y viewer en cada proyecto.

La demostración y Supabase no comparten datos. Una configuración incompleta o una conexión
fallida no cambia a IndexedDB. **V0.1.3 necesita la novena migración** para Backlog y las
copias v3 en modo conectado. El WBS y Roadmap mantienen sus contratos. Consulta el
[procedimiento para un destino autorizado](docs/SUPABASE_SETUP.md#2-aplicar-las-migraciones-en-orden).

## Verificación

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run format:check
npm.cmd test
npx.cmd playwright install chromium
npm.cmd run test:e2e
npm.cmd run build
```

En Windows también puedes usar Microsoft Edge instalado: establece
`$env:PM_PW_CHANNEL = 'msedge'` antes de ejecutar Playwright y omite la instalación de Chromium.
Playwright inicia un servidor local en modo demostración. Las pruebas SQL ejecutan las migraciones
reales en PostgreSQL efímero (PGlite), con roles y `auth.uid()` simulados; no contactan Supabase.
La suite optativa `test:e2e:supabase` prueba Auth y PostgREST contra un Supabase Docker o una
instancia alojada de pruebas configurada explícitamente; consulta
[cómo ejecutarla](docs/SUPABASE_SETUP.md#6-validar-la-infraestructura).
Para revisar la compilación en el navegador, usa `npm.cmd run preview`.

Consulta [estado y lista de aprobación](docs/DEVELOPMENT_STATUS.md),
[arquitectura](docs/ARCHITECTURE.md), [visión de producto](docs/PRODUCT_VISION.md),
[decisiones](docs/DECISIONS.md) y [roadmap](docs/ROADMAP.md).
