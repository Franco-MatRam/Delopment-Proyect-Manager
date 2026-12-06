# Configurar Supabase para Project Manager

Esta guía habilita la persistencia conectada de la **V0.1.1** en un Supabase independiente. La
demostración sigue guardándose por separado en IndexedDB. No se trasladan datos locales de
forma automática. Consulta el [estado de desarrollo](DEVELOPMENT_STATUS.md) para ver qué
comprobaciones se han realizado; usa la lista de esta guía para validar cada instalación.

## 1. Crear y proteger el proyecto

1. Crea un proyecto independiente en el Dashboard de Supabase. Usa un entorno de pruebas
   sin datos reales para la primera validación. Anota su **Project ref** (el identificador de
   la URL del Dashboard) y no lo confundas con la URL del proyecto ni con el ID local de la CLI.
2. Activa **Enable Data API**. En **Integrations → Data API**, deja `public` en los esquemas
   expuestos para esta aplicación. No expongas `auth` ni `fpm_private`.
3. Mantén **Automatically expose new tables** desactivado (o verifica que el proyecto use
   el modo sin concesiones automáticas si no aparece la opción). Las migraciones conceden
   explícitamente a `authenticated` lo que la aplicación necesita; no se necesita acceso anónimo.
4. Activa **Automatically enable RLS for new tables**. Si el Dashboard no ofrece el interruptor,
   usa la [configuración oficial de RLS automático con un event trigger](https://supabase.com/docs/guides/database/postgres/event-triggers#example-trigger-function---auto-enable-row-level-security).
   Esto protege tablas futuras; las tablas actuales ya habilitan RLS desde sus migraciones.
5. En **Authentication → Sign In / Providers**, habilita **Email** y desactiva
   **Allow new users to sign up** y **Allow anonymous sign-ins**. No habilites otros proveedores
   para esta aplicación. Si configuras la URL de Auth, usa la URL real de la aplicación (no la de
   la Data API). El flujo de esta versión es correo y contraseña, sin redirecciones desde Auth.

Consulta la documentación de Supabase sobre [Data API y permisos](https://supabase.com/docs/guides/api/securing-your-api)
y [opciones de Auth](https://supabase.com/docs/guides/auth/general-configuration). La
[configuración de la CLI](../supabase/config.toml) del repositorio define el entorno Docker local;
no aplica estos ajustes al proyecto alojado.

## 2. Aplicar las migraciones en orden

Desde la raíz del repositorio, con Node.js 22.13+ o 24+. Los ejemplos usan la CLI 3.5.0 en
PowerShell. No hace falta ejecutar `supabase init`: la configuración ya existe.

```powershell
npx.cmd --yes supabase@3.5.0 login
$pmProjectRef = Read-Host 'Project ref del Supabase independiente'
npx.cmd --yes supabase@3.5.0 link --project-ref $pmProjectRef
npx.cmd --yes supabase@3.5.0 migration list --remote
npx.cmd --yes supabase@3.5.0 db push --remote --dry-run
```

Confirma que el proyecto enlazado es el correcto. En una base nueva, la simulación debe listar
las seis migraciones:

1. `20261203000100`: perfiles, proyectos, miembros, WBS, referencias, actividad y RLS.
2. `20261203000200`: operaciones WBS y validación jerárquica.
3. `20261203000300`: movimiento, duplicación y operaciones por lote.
4. `20261204000100`: referencias, historial e importación transaccional.
5. `20261204000200`: eliminación de ramas archivadas y reserva de posiciones.
6. `20261204000300`: categorías personalizadas de referencia.

La CLI aplica solo las pendientes, en orden de fecha. Si el historial remoto no coincide con el
esperado, o ya existen tablas con esos nombres pero no aparecen en el historial, revisa la
instancia y el historial antes de continuar. No uses `db reset` ni marques migraciones como
aplicadas para resolver una discrepancia.

Con la instancia identificada y el despliegue autorizado:

```powershell
npx.cmd --yes supabase@3.5.0 db push --remote
npx.cmd --yes supabase@3.5.0 migration list --remote
```

Verifica que ambas columnas del listado coincidan y que las tablas de Project Manager tengan RLS
en **Database → Policies**. No incluyas el seed en el despliegue. En un
entorno **local** nuevo, `npx.cmd --yes supabase@3.5.0 start` aplica las mismas migraciones con
Docker y abre Studio; el seed no inserta nada por defecto. Si ya tienes un entorno local con
datos, consulta [la nota sobre volúmenes](DATABASE.md#acceso-y-auditoría) antes de arrancar.

## 3. Crear la primera cuenta

1. En **Authentication → Users → Add user → Create new user**, introduce el correo y una
   contraseña exclusiva. Confirma el correo solo si ya verificaste que pertenece a la persona
   autorizada (para una cuenta de prueba propia puedes usar **Auto Confirm User**).
2. Comprueba que el usuario figura como confirmado. El trigger de Auth crea su perfil.
3. La cuenta no necesita un rol global de administrador. Al crear su primer proyecto desde
   **Configuración → Nuevo proyecto**, se asigna automáticamente como `owner` de ese proyecto.
4. Crea una segunda cuenta de prueba **sin membresía** para validar el aislamiento. Para una
   comprobación separada como `viewer` o `editor`, asigna el rol solo en un proyecto de prueba
   siguiendo [el procedimiento administrativo](DATABASE.md#acceso-y-auditoría).

## 4. Activar el modo conectado en la primera PC

1. En **Connect** o **Settings → API Keys**, toma la URL del proyecto y la
   [clave publishable](https://supabase.com/docs/guides/getting-started/api-keys). Usa la URL
   raíz, no la de Postgres ni una URL que termine en `/rest/v1` o `/auth/v1`.
2. En la raíz, crea `.env.local` a partir de [la plantilla](../.env.example), sin sobrescribir un
   archivo existente. Introduce los valores de tu instancia. Los que siguen son ficticios:

   ```dotenv
   VITE_SUPABASE_URL=https://mi-proyecto.supabase.invalid
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REEMPLAZAR
   ```

   Si solo tienes la antigua clave JWT `anon`, déjala en `VITE_SUPABASE_ANON_KEY` con
   `VITE_SUPABASE_PUBLISHABLE_KEY` vacía o ausente. La clave publishable no vacía tiene
   prioridad. No se admiten claves `sb_secret_`, `service_role`, contraseñas de la base ni
   tokens de administración en el frontend. `.env.local` está excluido de Git.

3. Ejecuta `npm.cmd ci` y `npm.cmd run dev`. Si Vite ya estaba abierto, reinícialo. Para una
   distribución estática, configura las mismas variables antes de `npm.cmd run build`;
   cambiar las variables después no actualiza una compilación existente.
4. Inicia sesión en `http://127.0.0.1:5173` con la cuenta autorizada. Comprueba el indicador
   **Supabase conectado**. Crea un proyecto de prueba con un elemento WBS, añade una referencia
   y recarga. Verifica que se conservan los datos y que no aparece el proyecto de demostración.

La sesión se conserva en el navegador de ese origen y puede compartirse con sus otras pestañas.
Si antes usabas la sesión guardada solo por pestaña, vuelve a iniciar sesión tras el cambio.
**Cerrar sesión** cierra la sesión del navegador actual, no la de otros equipos.
Para volver a la demo, deja ausentes o vacías la URL y ambas variables de clave y reinicia
Vite (o vuelve a compilar). Un fallo conectado no activa la demo. Si necesitas traer datos
locales, usa una [copia recuperable](WBS_IMPORT_EXPORT.md) e impórtala explícitamente como
proyecto nuevo; no se transfieren sesiones, miembros ni historial.

## 5. Configurar la segunda PC

Si ambas PCs abren el mismo frontend desplegado, solo deben iniciar sesión. Si ejecutas el
repositorio en cada equipo, utiliza el mismo código y las mismas **URL y clave pública de
Supabase** en el `.env.local` de cada uno. En la segunda PC ejecuta `npm.cmd ci` y
`npm.cmd run dev`; no repitas la migración. El localhost del primer equipo no es accesible
usando localhost en el segundo. El Supabase de Docker sirve para pruebas en un equipo; para
este paso usa la instancia alojada.

En la segunda PC, inicia sesión de forma independiente con la misma cuenta autorizada. Abre
el mismo proyecto y verifica lo escrito desde la primera. Cambia un elemento desde la segunda
y recarga la primera; debe aparecer el cambio. No se requiere ni se implementa tiempo real.

## 6. Validar la infraestructura

La suite conectada es optativa y escribe proyectos **nuevos de prueba**, incluida una copia
importada, sin borrar ni sobrescribir proyectos existentes. Ejecútala solo en la instancia
destinada y autorizada para pruebas. Proporciona las tres configuraciones necesarias: URL,
clave pública y credenciales de las dos cuentas (propietario y cuenta sin acceso). Por ejemplo,
crea el archivo ignorado `.env.supabase-test.local` con:

```dotenv
VITE_SUPABASE_URL=https://mi-proyecto.supabase.invalid
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REEMPLAZAR
PM_TEST_OWNER_EMAIL=propietario@example.test
PM_TEST_OWNER_PASSWORD=REEMPLAZAR
PM_TEST_OTHER_EMAIL=otra-cuenta@example.test
PM_TEST_OTHER_PASSWORD=REEMPLAZAR
```

```powershell
npx.cmd playwright install chromium
node --env-file=.env.supabase-test.local node_modules/@playwright/test/cli.js test --config playwright.supabase.config.ts
```

Si las variables ya están exportadas en el shell, usa `npm.cmd run test:e2e:supabase`.

La suite usa Auth y PostgREST de la instancia configurada. Solo simula el corte de una petición de
guardado para comprobar que la app informa del fallo sin perder el borrador. Por separado,
`npm.cmd test` corre pruebas unitarias, simulación de la conexión y PostgreSQL con Auth simulado;
`npm.cmd run test:e2e` usa únicamente IndexedDB en un navegador de prueba.

- [ ] Proyecto independiente identificado; Data API activa, acceso automático desactivado,
      RLS automático activo y registro público y anónimo desactivados.
- [ ] Las seis migraciones figuran aplicadas; todas las tablas privadas tienen RLS y
      `fpm_private` queda fuera de la Data API.
- [ ] Inicio con credenciales válidas, rechazo de credenciales erróneas, recuperación de
      sesión tras recarga y cierre en el equipo actual.
- [ ] La suite conectada pasa, incluido el rechazo a anónimos, no miembros y escritura
      directa. Además, comprueba que un `viewer` solo lee y un `editor` guarda por RPC.
- [ ] Guarda, mueve, duplica, archiva y restaura; verifica orden y contenido en árbol, diagrama
      y tabla. Revisa referencias e historial y recupera una copia como proyecto separado.
- [ ] Ambas PCs ven el mismo proyecto y sus cambios al recargar. El cierre de sesión de una no
      cierra la otra. Ante un corte de red, no se abre la demo ni se envían cambios en segundo plano.

## Errores comunes

| Síntoma                                             | Qué comprobar                                                                                                                                                                                                                                |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Configuración inválida o incompleta                 | URL raíz HTTPS y clave pública de la misma instancia; HTTP solo en loopback para Docker. Revisa variables del shell y de Vite y reinicia. Una clave preferida no válida no activa la heredada.                                               |
| Correo o contraseña incorrectos                     | Confirma que la cuenta existe y está confirmada en esa instancia, que Email está habilitado y que usas su contraseña de Auth, no la de Postgres.                                                                                             |
| Data API o función no disponible                    | Verifica que la Data API está activa y expone `public`, y que la CLI confirmó todas las migraciones. No abras permisos generales para corregirlo.                                                                                            |
| No aparece un proyecto o dice que no tienes permiso | Verifica instancia, cuenta y membresía. Un `viewer` no edita. Un no miembro no puede leer el proyecto aunque tenga su UUID.                                                                                                                  |
| No se pudo conectar o guardar                       | Restablece la conexión. Si la respuesta se perdió, comprueba el estado antes de repetir; el servidor pudo haber guardado. Reintenta desde el mismo diálogo cuando conserve la solicitud. No cambies a IndexedDB como método de recuperación. |
| Funciona en la primera PC pero no en la segunda     | Confirma la URL y clave públicas, la versión del frontend, la cuenta y el acceso a Internet. No copies la sesión de un navegador a otro.                                                                                                     |
# Configurar Supabase para Project Manager

Esta guía habilita la persistencia conectada de la **V0.1.2** en un Supabase independiente. La
demostración sigue guardándose por separado en IndexedDB. No se trasladan datos locales de
forma automática. Consulta el [estado de desarrollo](DEVELOPMENT_STATUS.md) para ver qué
comprobaciones se han realizado; usa la lista de esta guía para validar cada instalación.

## 1. Crear y proteger el proyecto

1. Crea un proyecto independiente en el Dashboard de Supabase. Usa un entorno de pruebas
   sin datos reales para la primera validación. Anota su **Project ref** (el identificador de
   la URL del Dashboard) y no lo confundas con la URL del proyecto ni con el ID local de la CLI.
2. Activa **Enable Data API**. En **Integrations → Data API**, deja `public` en los esquemas
   expuestos para esta aplicación. No expongas `auth` ni `fpm_private`.
3. Mantén **Automatically expose new tables** desactivado (o verifica que el proyecto use
   el modo sin concesiones automáticas si no aparece la opción). Las migraciones conceden
   explícitamente a `authenticated` lo que la aplicación necesita; no se necesita acceso anónimo.
4. Activa **Automatically enable RLS for new tables**. Si el Dashboard no ofrece el interruptor,
   usa la [configuración oficial de RLS automático con un event trigger](https://supabase.com/docs/guides/database/postgres/event-triggers#example-trigger-function---auto-enable-row-level-security).
   Esto protege tablas futuras; las tablas actuales ya habilitan RLS desde sus migraciones.
5. En **Authentication → Sign In / Providers**, habilita **Email** y desactiva
   **Allow new users to sign up** y **Allow anonymous sign-ins**. No habilites otros proveedores
   para esta aplicación. Si configuras la URL de Auth, usa la URL real de la aplicación (no la de
   la Data API). El flujo de esta versión es correo y contraseña, sin redirecciones desde Auth.

Consulta la documentación de Supabase sobre [Data API y permisos](https://supabase.com/docs/guides/api/securing-your-api)
y [opciones de Auth](https://supabase.com/docs/guides/auth/general-configuration). La
[configuración de la CLI](../supabase/config.toml) del repositorio define el entorno Docker local;
no aplica estos ajustes al proyecto alojado.

## 2. Aplicar las migraciones en orden

Desde la raíz del repositorio, con Node.js 22.13+ o 24+. Los ejemplos usan la CLI 3.5.0 en
PowerShell. No hace falta ejecutar `supabase init`: la configuración ya existe. Si ya enlazaste
un proyecto, confirma que es el destino autorizado antes de reutilizarlo.

```powershell
npx.cmd --yes supabase@3.5.0 login
$pmProjectRef = Read-Host 'Project ref del Supabase independiente'
npx.cmd --yes supabase@3.5.0 link --project-ref $pmProjectRef
npx.cmd --yes supabase@3.5.0 migration list --remote
npx.cmd --yes supabase@3.5.0 db push --remote --dry-run
```

Confirma que el proyecto enlazado es el correcto. Si la instancia ya tiene el Roadmap, la
simulación debe listar únicamente **`20261205000200`** si aún no tiene Realtime. En una base
nueva, lista las ocho:

1. `20261203000100`: perfiles, proyectos, miembros, WBS, referencias, actividad y RLS.
2. `20261203000200`: operaciones WBS y validación jerárquica.
3. `20261203000300`: movimiento, duplicación y operaciones por lote.
4. `20261204000100`: referencias, historial e importación transaccional.
5. `20261204000200`: eliminación de ramas archivadas y reserva de posiciones.
6. `20261204000300`: categorías personalizadas de referencia.
7. [`20261205000100`](../supabase/migrations/20261205000100_project_roadmap.sql): fases, hitos,
   vínculos WBS, auditoría, RLS y RPC para las copias completas V2. No reescribe filas del WBS
   ni invalida los recibos de importación de la V0.1.1.
8. [`20261205000200`](../supabase/migrations/20261205000200_workspace_realtime.sql): señales
   privadas de actualización para proyectos, WBS y Roadmap, sin modificar filas existentes.

La CLI aplica solo las pendientes, en orden de fecha. Si el historial remoto no coincide con el
esperado, o ya existen tablas con esos nombres pero no aparecen en el historial, revisa la
instancia y el historial antes de continuar. No uses `db reset` ni marques migraciones como
aplicadas para resolver una discrepancia.

Con la instancia identificada, una copia previa recuperable y **autorización expresa para
aplicar la migración**:

```powershell
npx.cmd --yes supabase@3.5.0 db push --remote
npx.cmd --yes supabase@3.5.0 migration list --remote
```

Verifica que ambas columnas del listado coincidan y que `roadmap_entries`, `roadmap_wbs_links`
y `roadmap_activity` tengan RLS en **Database → Policies**. No incluyas el seed. Valida la suite
conectada y el checklist antes de publicar el frontend. Si falta la migración, las operaciones
V2 informan del problema y no guardan una copia parcial. En un
entorno **local** nuevo, `npx.cmd --yes supabase@3.5.0 start` aplica las mismas migraciones con
Docker y abre Studio; el seed no inserta nada por defecto. Si ya tienes un entorno local con
datos, consulta [la nota sobre volúmenes](DATABASE.md#acceso-y-auditoría) antes de arrancar.

## 3. Crear la primera cuenta

1. En **Authentication → Users → Add user → Create new user**, introduce el correo y una
   contraseña exclusiva. Confirma el correo solo si ya verificaste que pertenece a la persona
   autorizada (para una cuenta de prueba propia puedes usar **Auto Confirm User**).
2. Comprueba que el usuario figura como confirmado. El trigger de Auth crea su perfil.
3. La cuenta no necesita un rol global de administrador. Al crear su primer proyecto desde
   **Configuración → Nuevo proyecto**, se asigna automáticamente como `owner` de ese proyecto.
4. Crea una segunda cuenta de prueba **sin membresía** para validar el aislamiento. Para una
   comprobación separada como `viewer` o `editor`, asigna el rol solo en un proyecto de prueba
   siguiendo [el procedimiento administrativo](DATABASE.md#acceso-y-auditoría).

## 4. Activar el modo conectado en la primera PC

1. En **Connect** o **Settings → API Keys**, toma la URL del proyecto y la
   [clave publishable](https://supabase.com/docs/guides/getting-started/api-keys). Usa la URL
   raíz, no la de Postgres ni una URL que termine en `/rest/v1` o `/auth/v1`.
2. En la raíz, crea `.env.local` a partir de [la plantilla](../.env.example), sin sobrescribir un
   archivo existente. Introduce los valores de tu instancia. Los que siguen son ficticios:

   ```dotenv
   VITE_SUPABASE_URL=https://mi-proyecto.supabase.invalid
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REEMPLAZAR
   ```

   Si solo tienes la antigua clave JWT `anon`, déjala en `VITE_SUPABASE_ANON_KEY` con
   `VITE_SUPABASE_PUBLISHABLE_KEY` vacía o ausente. La clave publishable no vacía tiene
   prioridad. No se admiten claves `sb_secret_`, `service_role`, contraseñas de la base ni
   tokens de administración en el frontend. `.env.local` está excluido de Git.

3. Ejecuta `npm.cmd ci` y `npm.cmd run dev`. Si Vite ya estaba abierto, reinícialo. Para una
   distribución estática, configura las mismas variables antes de `npm.cmd run build`;
   cambiar las variables después no actualiza una compilación existente.
4. Inicia sesión en `http://127.0.0.1:5173` con la cuenta autorizada. Comprueba el indicador
   **Supabase conectado**. Crea un proyecto de prueba con un elemento WBS, añade una referencia
   y recarga. Crea una fase y un hito, enlázalo al WBS y repite la recarga en **Lista** y
   **Temporal**. Verifica que se conservan los datos y no aparece el proyecto de demostración.

La sesión se conserva en el navegador de ese origen y puede compartirse con sus otras pestañas.
Si antes usabas la sesión guardada solo por pestaña, vuelve a iniciar sesión tras el cambio.
**Cerrar sesión** cierra la sesión del navegador actual, no la de otros equipos.
Para volver a la demo, deja ausentes o vacías la URL y ambas variables de clave y reinicia
Vite (o vuelve a compilar). Un fallo conectado no activa la demo. Si necesitas traer datos
locales, usa una [copia recuperable](WBS_IMPORT_EXPORT.md) e impórtala explícitamente como
proyecto nuevo; no se transfieren sesiones, miembros ni historial.

## 5. Configurar la segunda PC

Si ambas PCs abren el mismo frontend desplegado, solo deben iniciar sesión. Si ejecutas el
repositorio en cada equipo, utiliza el mismo código y las mismas **URL y clave pública de
Supabase** en el `.env.local` de cada uno. En la segunda PC ejecuta `npm.cmd ci` y
`npm.cmd run dev`; no repitas la migración. El localhost del primer equipo no es accesible
usando localhost en el segundo. El Supabase de Docker sirve para pruebas en un equipo; para
este paso usa la instancia alojada.

En la segunda PC, inicia sesión de forma independiente con la misma cuenta autorizada. Abre
el mismo proyecto y verifica lo escrito desde la primera. Cambia un elemento desde la segunda
y comprueba que aparece en la primera sin recargar cuando ambas indiquen **En tiempo real**.

### Activar la sincronización entre equipos

La migración [20261205000200](../supabase/migrations/20261205000200_workspace_realtime.sql)
usa Supabase Realtime Broadcast privado. No requiere añadir tablas a la publicación de cambios
ni desactivar RLS. Con la instancia de destino confirmada, ejecuta
`npx.cmd supabase@3.5.0 db push --remote --dry-run`: si ya tiene las siete migraciones
anteriores, solo debe mostrar esta. Aplica con `db push --remote` solo con autorización y
comprueba que ambos equipos indiquen **En tiempo real**. Para incluir las pruebas con WebSocket
real en la suite conectada, define `$env:PM_TEST_REALTIME = '1'` antes de ejecutarla en el
entorno de pruebas. Las pruebas crean proyectos separados.

## 6. Validar la infraestructura

La suite conectada es optativa y escribe proyectos **nuevos de prueba**, incluida una copia
importada, sin borrar ni sobrescribir proyectos existentes. Ejecútala solo en la instancia
destinada y autorizada para pruebas. Proporciona las tres configuraciones necesarias: URL,
clave pública y credenciales de las dos cuentas (propietario y cuenta sin acceso). Por ejemplo,
crea el archivo ignorado `.env.supabase-test.local` con:

```dotenv
VITE_SUPABASE_URL=https://mi-proyecto.supabase.invalid
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REEMPLAZAR
PM_TEST_OWNER_EMAIL=propietario@example.test
PM_TEST_OWNER_PASSWORD=REEMPLAZAR
PM_TEST_OTHER_EMAIL=otra-cuenta@example.test
PM_TEST_OTHER_PASSWORD=REEMPLAZAR
```

```powershell
npx.cmd playwright install chromium
node --env-file=.env.supabase-test.local node_modules/@playwright/test/cli.js test --config playwright.supabase.config.ts
```

Si las variables ya están exportadas en el shell, usa `npm.cmd run test:e2e:supabase`.

La suite usa Auth y PostgREST de la instancia configurada y comprueba WBS y Roadmap. Simula
puntualmente un corte de guardado en cada módulo para verificar que no se pierde el borrador. Por separado,
`npm.cmd test` corre pruebas unitarias, simulación de la conexión y PostgreSQL con Auth simulado;
`npm.cmd run test:e2e` usa únicamente IndexedDB en un navegador de prueba.

- [ ] Proyecto independiente identificado; Data API activa, acceso automático desactivado,
      RLS automático activo y registro público y anónimo desactivados.
- [ ] Las migraciones autorizadas figuran aplicadas; todas las tablas privadas tienen RLS y
      `fpm_private` queda fuera de la Data API.
- [ ] Inicio con credenciales válidas, rechazo de credenciales erróneas, recuperación de
      sesión tras recarga y cierre en el equipo actual.
- [ ] La suite conectada pasa, incluido el rechazo a anónimos, no miembros y escritura
      directa. Además, comprueba que un `viewer` solo lee y un `editor` guarda por RPC.
- [ ] Guarda, mueve, duplica, archiva y restaura; verifica orden y contenido en árbol, diagrama
      y tabla. Revisa referencias e historial y recupera una copia como proyecto separado.
- [ ] Como `owner` y como `editor`, crea y reordena fases e hitos, vincula un elemento WBS
      y revisa el historial del Roadmap. Como `viewer`, comprueba la lectura sin controles de
      escritura. Sin membresía no deben verse registros, vínculos, historial ni copias.
- [ ] Archiva un WBS vinculado y comprueba que el hito lo sigue mostrando; no se puede eliminar
      permanentemente hasta quitar el vínculo. Descarga y recupera una copia V2: el hito
      debe apuntar al WBS de la copia, no al original.
- [ ] Ambas PCs ven el mismo proyecto y sus cambios al recargar. El cierre de sesión de una no
      cierra la otra. Ante un corte de red, no se abre la demo ni se envían cambios en segundo plano.

## Errores comunes

| Síntoma                                             | Qué comprobar                                                                                                                                                                                                                                |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Configuración inválida o incompleta                 | URL raíz HTTPS y clave pública de la misma instancia; HTTP solo en loopback para Docker. Revisa variables del shell y de Vite y reinicia. Una clave preferida no válida no activa la heredada.                                               |
| Correo o contraseña incorrectos                     | Confirma que la cuenta existe y está confirmada en esa instancia, que Email está habilitado y que usas su contraseña de Auth, no la de Postgres.                                                                                             |
| Data API o función no disponible                    | Verifica que la Data API está activa y expone `public`, y que la CLI confirmó todas las migraciones. No abras permisos generales para corregirlo.                                                                                            |
| No aparece un proyecto o dice que no tienes permiso | Verifica instancia, cuenta y membresía. Un `viewer` no edita. Un no miembro no puede leer el proyecto aunque tenga su UUID.                                                                                                                  |
| No se pudo conectar o guardar                       | Restablece la conexión. Si la respuesta se perdió, comprueba el estado antes de repetir; el servidor pudo haber guardado. Reintenta desde el mismo diálogo cuando conserve la solicitud. No cambies a IndexedDB como método de recuperación. |
| Funciona en la primera PC pero no en la segunda     | Confirma la URL y clave públicas, la versión del frontend, la cuenta y el acceso a Internet. No copies la sesión de un navegador a otro.                                                                                                     |
