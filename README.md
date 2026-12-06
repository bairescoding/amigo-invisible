# Amigo invisible

Aplicación web para organizar intercambios de regalos. GitHub Pages aloja el sitio y Supabase gestiona el acceso, los sorteos, los perfiles y el soporte.

## Configurar una copia desde un fork

### 1. Crear el fork y su proyecto Supabase

Creá un fork, clonalo y trabajá desde su rama `main`. Creá un proyecto Supabase independiente con **Data API** habilitada. Usá las credenciales de ese proyecto en todos los pasos.

La URL de Pages para un fork típico es `https://TU-CUENTA.github.io/amigo-invisible/`. Si cambiaste el nombre del repositorio o usás un dominio propio, adaptá la URL y el origen HTTPS de los ejemplos.

### 2. Preparar el esquema

Para instalaciones automáticas, GitHub Actions aplica la línea base y las migraciones en un proyecto vacío. Para una instalación manual, desde la raíz del fork, con Node.js instalado, ejecutá:

```sh
node supabase/instalar.cjs > esquema-amigo.sql
```

Abrí **SQL Editor → New query** en el proyecto Supabase nuevo, pegá el contenido completo de `esquema-amigo.sql` y ejecutalo. El instalador toma los scripts versionados de `supabase/`, los ordena por dependencia e instala el esquema en una sola transacción. Si la consulta falla antes del commit, la instalación se revierte. El instalador es para proyectos nuevos. Para actualizar una instalación existente, aplicá las migraciones pendientes según el [historial de cambios](CHANGELOG.md).

### 3. Configurar Auth y el administrador global

En **Supabase → Authentication → URL Configuration**, cargá la URL completa de Pages como **Site URL** y en **Redirect URLs**, incluida la barra final.

Si vas a habilitar Google, configurá un cliente OAuth de tipo **Aplicación web** en Google Auth Platform:

| Campo en Google | Valor de ejemplo |
| --- | --- |
| Orígenes autorizados de JavaScript | `https://TU-CUENTA.github.io` |
| URI de redireccionamiento autorizado | `https://TU-PROYECTO.supabase.co/auth/v1/callback` |

En **Supabase → Authentication → Sign In / Providers → Google**, activá el proveedor, cargá el **Client ID** y el **Client Secret** de ese cliente y guardá. Si el cliente está en modo de prueba, agregá las cuentas de prueba que correspondan en **Público** de Google Auth Platform. [Guía de Supabase para Google OAuth](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

En **SQL Editor**, registrá el correo real del administrador. El usuario debe iniciar sesión con una identidad cuyo correo de autenticación esté verificado.

```sql
insert into amigo.global_admin_config (singleton, email)
values (true, lower('admin@example.com'))
on conflict (singleton) do update set email = excluded.email;
```

### 4. Desplegar las Edge Functions

Desde el clon del fork, con la [CLI de Supabase](https://supabase.com/docs/guides/local-development/cli/getting-started) autenticada, reemplazá `TU-PROYECTO` por la referencia del proyecto y usá el origen HTTPS de Pages sin la ruta del repositorio.

```sh
supabase secrets set AMIGO_SITE_ORIGIN=https://TU-CUENTA.github.io --project-ref TU-PROYECTO
supabase functions deploy registrar-usuario --project-ref TU-PROYECTO --no-verify-jwt
supabase functions deploy compactar-base --project-ref TU-PROYECTO
```

El registro debe estar disponible antes del inicio de sesión. La compactación comprueba la sesión y el rol de administrador. Si usás la función de compactación, configurá `AMIGO_DB_URL` como secreto de Edge Functions con la URI PostgreSQL del mismo proyecto. El código de las funciones y sus dependencias compartidas está en `supabase/functions/`.

### 5. Configurar GitHub Actions y publicar

En el fork, habilitá **Actions**. En **Settings → Secrets and variables → Actions** cargá los valores del proyecto nuevo.

| Tipo | Nombre | Valor |
| --- | --- | --- |
| Variable | `SUPABASE_URL` | URL del proyecto, por ejemplo `https://TU-PROYECTO.supabase.co` |
| Variable | `SUPABASE_PUBLISHABLE_KEY` | Clave publicable del mismo proyecto, con prefijo `sb_publishable_` |
| Secreto | `GLOBAL_ADMIN_EMAIL` | El mismo correo verificado que configuraste en SQL |
| Secreto | `SUPABASE_ACCESS_TOKEN` | Token limitado al proyecto, con lectura de base y lectura y escritura de migraciones |

Cargá las variables en el repositorio para que los jobs de Supabase y Pages usen el mismo destino. Los secretos se pueden cargar en el repositorio. Para aislar el acceso a PostgreSQL, también podés guardar `SUPABASE_ACCESS_TOKEN` en el entorno de GitHub `supabase`. El workflow genera `config.js` únicamente con los valores públicos.

El workflow prueba la app y genera un artefacto con `schema.sql`, la línea base y las migraciones del commit. Supabase descarga y verifica ese artefacto, aplica las migraciones pendientes y comprueba la API. Pages publica el sitio con el mismo esquema únicamente si Supabase pasó. El identificador remoto se asigna por la API. El workflow identifica cada migración por el nombre del archivo y un resumen de su contenido.

Si querés desplegar también las Edge Functions con el sitio, configurá la variable `SUPABASE_DEPLOY_EDGE_FUNCTIONS=true` y otorgá también permiso de despliegue de Edge Functions al token. El job despliega `registrar-usuario` y `compactar-base` por API, una vez aplicadas las migraciones y antes de publicar Pages. Configurá previamente los secretos de las funciones en Supabase como indica el paso 4.

#### Primera ejecución con una base existente

Verificá que el proyecto tenga instalados todos los cambios hasta la v1.18.10 y que el historial de migraciones esté vacío. Ejecutá manualmente **Publicar en GitHub Pages** desde `main` con `adopt_baseline` activado. Después de comprobar los objetos requeridos, el workflow registra la línea base en Supabase sin volver a ejecutar su SQL. Si ya hay migraciones registradas de otra fuente, el workflow se detiene para evitar mezclar historiales. En siguientes ejecuciones dejá la opción desactivada. Para bases vacías, el workflow ejecuta la línea base automáticamente. Configurá luego el administrador global mediante el paso 3 antes de publicar el sitio. El workflow verifica que coincida con GLOBAL_ADMIN_EMAIL y no guarda ese valor en el historial de migraciones.

Para cambios de base posteriores, agregá scripts `YYYYMMDDHHMMSS_descripcion.sql` en `supabase/migrations/`, con fecha UTC única posterior a `20261206220000`. Los SQL históricos de la raíz de `supabase/` componen la línea base y deben quedar fijos. Las migraciones nuevas se agregan al instalador completo automáticamente.

En **Settings → Pages → Build and deployment**, elegí **GitHub Actions**. En **Actions → Publicar en GitHub Pages**, ejecutá el workflow desde `main` y abrí el enlace publicado.

### 6. Verificar la instalación

- Iniciá sesión con Google y confirmá que volvés a la URL del fork.
- Abrí **Mis sorteos**. Una base nueva muestra un listado vacío.
- Ingresá con el correo del administrador y comprobá que aparece **Administración**. Con una cuenta común, comprobá que el menú no ofrece esa opción.
- Probá crear un sorteo. Si habilitaste el registro local, verificá también el alta y el acceso con una cuenta de prueba.

## Desarrollo y publicación

Para una copia local, creá `config.js` a partir de `config.example.js` con los valores públicos del Supabase de desarrollo y serví el sitio por HTTP. Si usás Google en local, configurá también el origen local y su URL de retorno.

Ejecutá las pruebas con `node --test tests/*.test.cjs`. Al preparar una versión, actualizá el número visible del pie de `index.html`, sus notas en `#current-release` y los parámetros de versión de los recursos modificados. GitHub Pages genera `version.json` con la versión y las notas actuales. El histórico vive en [CHANGELOG.md](CHANGELOG.md).

## Respaldar y restaurar

En **Administración → Respaldo y restauración**, elegí una frase de paso y descargá el archivo `.amigobak`. Contiene el esquema versionado y los registros de la aplicación, cifrados en el navegador. La frase sigue la política vigente al crear el respaldo. Para abrirlo se usa la frase original, incluso si la política cambió.

Para restaurar, abrí el archivo, revisá el resumen y confirmá con `RESTAURAR`. Los datos de la app se reemplazan en una sola transacción. Las cuentas referenciadas deben existir con el mismo UUID en destino. Los proyectos nuevos requieren instalar el esquema de forma previa. El botón **Descargar esquema SQL** permite extraer el instalador del archivo; revisalo y contrastalo con `node supabase/instalar.cjs` antes de usarlo. La restauración web carga los registros en el esquema instalado y jamás ejecuta SQL del archivo.

El respaldo incluye sorteos, participantes, perfiles, soporte, auditoría y política de contraseñas. Las identidades de Supabase Auth, contraseñas, sesiones, enlaces de recuperación y secretos del proyecto se gestionan en Supabase por separado.
