# Project Manager

**V0.1.1 — General Project Management Foundation**

Gestor privado de proyectos de propósito general. Organiza el alcance, los entregables y los
criterios de aceptación en una estructura de desglose del trabajo (WBS). Sirve para proyectos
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
base vacía que se crea por primera vez; los proyectos guardados no se reemplazan ni se renombran.

## Qué puedes hacer

- **Proyectos.** Crea un proyecto en **Configuración → Nuevo proyecto**, edita su nombre y
  descripción o cambia de proyecto en el selector lateral.
- **Plantilla de software.** Para usar el WBS completo de la demostración en un navegador que
  ya tiene datos, abre [la plantilla JSON](docs/examples/software-project.json) desde **WBS →
  Importar WBS** y elige **Proyecto nuevo**. No reemplaza ningún proyecto existente.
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
- **Intercambio y recuperación.** Exporta el WBS o ramas en JSON, o un CSV del proyecto, la
  selección o los resultados filtrados. Importa JSON con vista previa. Usa **Configuración →
  Copias del proyecto** para descargar o recuperar una copia completa sin sobrescribir el
  proyecto existente.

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
- Para probar la importación de una rama, usa el [ejemplo de validación de software](docs/examples/wbs-demo.json).
  Revisa [formatos, límites y recuperación](docs/WBS_IMPORT_EXPORT.md) antes de importar datos reales.

No se implementan estados de ejecución, porcentajes de avance, cronograma ni módulos de
planificación. El WBS distingue **Activos** y **Archivados** y permite seguir cambios mediante
el historial. No se importan CSV ni se restaura una versión arbitraria del historial.

## Supabase: modo conectado preparado, no habilitado

Se conservan el adaptador, la autenticación de usuarios autorizados, los roles por proyecto
(owner, editor y viewer), RLS, auditoría y las [migraciones versionadas](supabase/migrations).
No se ha configurado una instancia remota ni aplicado cambios en ella.

Para una futura validación autorizada, se necesita un esquema con todas las migraciones,
registro público desactivado, una cuenta de pruebas y la URL y clave pública indicadas en
[.env.example](.env.example). No se necesitan claves administrativas en el frontend. Si la
configuración del modo conectado es incompleta o falla la conexión, la aplicación no pasa al
modo local automáticamente. Consulta la [base de datos](docs/DATABASE.md) para los detalles.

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
Para revisar la compilación en el navegador, usa `npm.cmd run preview`.

Consulta [estado y lista de aprobación](docs/DEVELOPMENT_STATUS.md),
[arquitectura](docs/ARCHITECTURE.md), [visión de producto](docs/PRODUCT_VISION.md),
[decisiones](docs/DECISIONS.md) y [roadmap](docs/ROADMAP.md).
