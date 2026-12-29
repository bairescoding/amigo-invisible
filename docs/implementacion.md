# Guía de implementación

## Instalar una instancia independiente

Necesitás permiso para administrar el fork en GitHub, habilitar Actions y GitHub Pages, y administrar un proyecto Supabase propio. Para desarrollo local necesitás Node.js 24 y Python 3. La instalación desde GitHub Actions prepara el esquema y las funciones automáticamente.

### 1. Crear el fork y el proyecto Supabase

1. Hacé un fork y habilitá **Actions** en ese repositorio. La rama fuente es `main`; la integración nativa lee solo la rama técnica `deploy/supabase-edge`.
2. En **Settings → Pages → Build and deployment → Source**, elegí **GitHub Actions**. La URL habitual es `https://TU-CUENTA.github.io/TU-REPOSITORIO/`. Si usás un dominio propio, configurá el dominio y HTTPS en Pages primero.
3. Creá un proyecto independiente en Supabase, con **Data API** habilitada y el esquema `public` expuesto. La instalación inicial usa un proyecto sin objetos ni historial de Amigo Invisible.

### 2. Configurar Auth

En **Supabase → Authentication → URL Configuration**, usá la URL completa de Pages en **Site URL** y agregala a **Redirect URLs**. Mantené habilitados el proveedor **Email** y **Confirm email**. Las cuentas con nombre de usuario las crea la función de registro con una dirección interna reservada. Esas cuentas no pueden obtener el rol de administrador global.

Si vas a usar Google, creá un cliente OAuth de tipo **Aplicación web**. Cargá como origen JavaScript el origen de Pages, sin la ruta del repositorio, y como URI de redireccionamiento `https://TU-PROYECTO.supabase.co/auth/v1/callback`. Activá **Google** en los proveedores de Supabase y guardá el Client ID y Client Secret en ese proyecto. Si el cliente está en modo de prueba, agregá las cuentas de prueba en Google Auth Platform. [Configuración oficial de Google OAuth en Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

Para administrar la instancia, elegí una cuenta con acceso al buzón y una identidad con el mismo correo confirmado en Supabase Auth. Podés iniciar sesión con Google o aprovisionar una identidad Email usando un flujo que compruebe el acceso al buzón. Evitá marcar un correo como confirmado manualmente sin verificarlo.

### 3. Cargar la configuración de GitHub

En **Settings → Secrets and variables → Actions**, cargá los valores correspondientes al proyecto nuevo.

| Tipo | Nombre | Valor |
| --- | --- | --- |
| Variable | `SUPABASE_URL` | URL base `https://TU-PROYECTO.supabase.co` |
| Variable opcional | `GOOGLE_SITE_VERIFICATION` | Token de la etiqueta HTML de Search Console de esta instalación. Si se omite, solo la URL oficial histórica conserva su token. |
| Variable | `SUPABASE_PUBLISHABLE_KEY` | Clave publicable del mismo proyecto, con prefijo `sb_publishable_` |
| Secreto recomendado, o variable | `GLOBAL_ADMIN_EMAIL` | Correo confirmado que usará el administrador. Si existen ambos, prevalece el secreto |
| Secreto | `SUPABASE_ACCESS_TOKEN` | Token de Management API con acceso limitado al proyecto, a consultas y migraciones; solo el modo de instalación `automated` requiere además permisos de proyecto y Edge Functions |

Podés guardar los secretos en el entorno `supabase` y usar sus reglas de aprobación para controlar cuándo se despliega. Los jobs de publicación solo copian la URL y la clave publicable al sitio. Verificá el alcance del token según cómo lo hayas emitido. [Supabase Management API](https://supabase.com/docs/reference/api/introduction).

El workflow obtiene el origen HTTPS de Pages y agrega `AMIGO_SITE_ORIGIN` a los secretos del proyecto solo cuando falta. Si detecta un origen diferente, se detiene para que puedas revisar el destino. La función de compactación usa la conexión `SUPABASE_DB_URL` que proporciona Supabase. Una instalación con `AMIGO_DB_URL` propio conserva ese valor y debe mantenerlo apuntando al mismo proyecto.

### 4. Ejecutar el despliegue

En **Actions → Publicar en GitHub Pages**, para un proyecto vacío ejecutá el workflow desde `main` con `supabase_mode=automated` y `adopt_baseline` desactivado. El workflow ejecuta pruebas, genera un artefacto con el esquema, las migraciones y las Edge Functions, y verifica su hash y su commit antes de usarlo. Después valida el proyecto y la configuración, aplica las migraciones pendientes, reserva el correo del administrador y despliega y verifica las tres funciones requeridas. GitHub Pages publica solo si todo lo anterior termina correctamente.

La reserva del correo no crea cuentas ni credenciales. Una sesión obtiene el rol solo si Supabase Auth identifica al usuario con ese correo confirmado. Si el correo ya está configurado, el workflow lo conserva. Si encuentra otro correo, se detiene antes de aplicar migraciones.

**Primera ejecución con una instalación manual existente.** Si tiene todos los cambios hasta v1.18.10 y el historial remoto está vacío, ejecutá el workflow con `adopt_baseline` activado. El workflow comprueba los objetos requeridos y registra la línea base sin ejecutar nuevamente su SQL. En las próximas ejecuciones, dejá esa opción desactivada. Para otro historial o una instalación parcial, revisá el esquema y el historial antes de continuar.

### Actualización de BairesCoding desde main: Edge nativo (v1.18.15)

1. GitHub Actions prueba el commit y verifica el artefacto. El token existente `SUPABASE_ACCESS_TOKEN` queda limitado al proyecto para verificar la base y aplicar las migraciones pendientes; no se reemplaza ni se configura otro token.
2. Con la variable del repositorio `AMIGO_NATIVE_EDGE_ENABLED=true`, cada push a `main` espera que termine la entrega anterior y promueve un paquete que contiene solo Edge Functions y configuración JWT a `deploy/supabase-edge`. La integración oficial de Supabase, autorizada solo para este repositorio, usa la carpeta `edge-release` y esa rama como origen. Las vistas previas quedan desactivadas. No hay migraciones, semillas ni cambios de configuración de base en ese paquete.
3. Antes de publicar, Pages exige que migraciones y Edge terminen bien. El flujo verifica el marcador `X-Amigo-Edge-Release` de las tres funciones para el mismo commit, su origen permitido, el rechazo sin autorización y que `main` no haya avanzado.
4. Si falta un marcador, no se publica Pages ni se adelanta otro paquete. Para diagnosticar, revisá **Actions → Publicar en GitHub Pages** y **Supabase → Branches → View Logs**. Para volver al circuito anterior, desactivá la variable y el despliegue de la integración después de comprobar que no quede una entrega en curso. Esto no revierte migraciones aplicadas. No borrar `deploy/supabase-edge`: es operativa.

Antes de habilitar el modo nativo en otro fork, verificar el destino, el paquete inicial y el origen `AMIGO_SITE_ORIGIN`. [Guía de activación y reversión](../supabase/ci/ENSAYO-INTEGRACION-NATIVA.md).

**Actualizaciones.** Cada push a `main` puede iniciar el mismo flujo. También podés ejecutarlo manualmente desde **Actions**. Los SQL históricos de la raíz de `supabase/` forman una línea base fija. Agregá los cambios futuros como `supabase/migrations/YYYYMMDDHHMMSS_descripcion.sql`, con una fecha UTC única posterior a `20261206220000`. Cada migración se identifica por su nombre y el hash de su contenido. Si una ejecución falla después de aplicar una migración, el siguiente intento verifica el historial y continúa con las pendientes.

### 5. Verificar el resultado

El workflow comprueba la política de contraseñas en Data API, los permisos de administración y registro, el estado activo y la configuración JWT de `registrar-usuario`, `compactar-base` y `restablecer-contrasena`, y sus respuestas a solicitudes de verificación sin cambios de datos. El registro recibe visitantes sin sesión y valida la solicitud en la función. Las otras dos funciones exigen una sesión válida y comprueban el rol de administrador en el servidor.

En una instancia de prueba, ingresá con el correo del administrador y confirmá que aparece **Administración**. Con una cuenta común, comprobá que no aparece. Verificá el retorno desde Google, si lo habilitaste, y probá el alta local, un sorteo y las operaciones administrativas con datos de prueba.

### Errores frecuentes

| Mensaje o síntoma | Qué revisar |
| --- | --- |
| Falta configuración o el proyecto no está activo | Revisá los nombres de secretos y variables, el estado del proyecto y que la clave publicable corresponda a la URL |
| HTTP 401 o 403 en Management API | Revisá la vigencia del token, su acceso al proyecto y los permisos de la operación indicada |
| El correo del administrador difiere | Revisá el proyecto de destino y `GLOBAL_ADMIN_EMAIL`, incluido el secreto si también cargaste una variable |
| El administrador no ve el panel | Revisá el correo de la sesión, su confirmación en Auth y el proveedor con el que inició sesión |
| Difiere el historial o la instalación manual no se verifica | Revisá las migraciones registradas y si corresponde adoptar la línea base. No borres el historial para volver a intentar |
| Falla CORS, JWT o la verificación de una función | Revisá el origen HTTPS de Pages, `AMIGO_SITE_ORIGIN`, el estado de las funciones y los logs de Supabase |
| No aparece un despliegue de Pages | Revisá primero el job de Supabase y confirmá que Pages use **GitHub Actions** como origen |

## Desarrollo y publicación

Para una copia local, creá `config.js` con los valores públicos de Supabase de desarrollo y prepará el sitio siguiendo la [guía de contribución](../CONTRIBUTING.md#preparar-una-copia-local). Si usás Google en local, configurá el origen local y su URL de retorno.

Ejecutá `node --test tests/*.test.cjs` y `python3 -m unittest discover -s tests -p 'test_*.py'`. El workflow también ejecuta `tools/migracion-supabase/verificar-postgres.cjs` con PGlite para verificar la instalación, administración y migración de registros en bases efímeras. `node supabase/instalar.cjs` genera el esquema consolidado para revisión y respaldos.

Al preparar una versión, actualizá el pie de `index.html`, `#current-release` y los parámetros de versión de los recursos estáticos que hayan cambiado. GitHub Pages genera `version.json` con la misma versión y sus notas. La app consulta ese archivo sin caché y recarga con la versión nueva al aceptar la actualización. El historial está en [CHANGELOG.md](../CHANGELOG.md).

### SEO y portabilidad

El workflow toma la URL real de Pages, incluidas las rutas de proyecto, y genera los metadatos de portada, la canonical de privacidad, el sitemap y la imagen social con URLs absolutas. El sitemap incluye únicamente la portada pública; ni las invitaciones, ni los resultados, ni otros recursos internos deben agregarse al sitemap.

El paso de validación comprueba la coincidencia entre canonical, Open Graph, JSON-LD y sitemap, la existencia de los recursos públicos locales y la resolución de marcadores. El archivo robots.txt se genera únicamente cuando la instalación ocupa la raíz del dominio (por ejemplo, un dominio personalizado). En una instalación bajo un subdirectorio de GitHub Pages, el robots.txt válido se controla desde el repositorio del sitio de la organización; el sitemap del proyecto puede enviarse directamente a Search Console. No se deben usar robots.txt ni canonical como mecanismos de autorización.

Para un fork, configurá el token de la propiedad propia con la variable opcional indicada arriba; no hace falta editar las URLs del HTML ni reutilizar el token oficial.

## Respaldar y restaurar

En **Administración → Respaldo y restauración**, elegí una frase de paso y descargá el archivo `.amigobak`. Contiene el esquema versionado y los registros de la aplicación, cifrados en el navegador. La frase sigue la política vigente al crear el respaldo. Para abrirlo se usa la frase original, incluso si la política cambió.

Para restaurar, abrí el archivo, revisá el resumen y confirmá con `RESTAURAR`. Los datos de la app se reemplazan en una sola transacción. Las cuentas referenciadas deben existir con el mismo UUID en destino. Los proyectos nuevos requieren instalar el esquema de forma previa. El botón **Descargar esquema SQL** permite extraer el instalador del archivo; revisalo y contrastalo con `node supabase/instalar.cjs` antes de usarlo. La restauración web carga los registros en el esquema instalado y jamás ejecuta SQL del archivo.

El respaldo incluye sorteos, participantes, perfiles, soporte, auditoría y política de contraseñas. Las identidades de Supabase Auth, contraseñas, sesiones, enlaces de recuperación y secretos del proyecto se gestionan en Supabase por separado.
