# Amigo invisible

Aplicación en español para organizar intercambios de regalos. El sitio se publica en GitHub Pages y usa Supabase para las cuentas, los sorteos, las asignaciones y los pedidos de soporte.

## Publicación y versión

GitHub Pages publica desde `main` mediante GitHub Actions. Antes de integrar un cambio, actualizá la versión semántica del pie de `index.html` y usá ese mismo valor en el parámetro de versión de los recursos modificados. Subí el parche para correcciones, la versión menor para funciones compatibles y la mayor para cambios incompatibles.

## Soporte y administración

Desde **Soporte**, las personas con sesión pueden enviar una consulta general o asociarla con un sorteo vigente propio. Desde **Administración**, una cuenta habilitada puede revisar pedidos, responder, consultar usuarios, sorteos y actividad, y editar los datos permitidos de un sorteo vigente.

El rol de administración se asigna desde Supabase al identificador de la cuenta. El panel muestra actividad de autenticación disponible y cambios de datos auditados desde la instalación del esquema. Nunca muestra las asignaciones individuales ni datos de acceso.

## Pruebas de regresión

Ejecutá `node --test tests/*.test.cjs` desde la raíz. Las pruebas usan respuestas ficticias para verificar la navegación por hash, la actualización de sorteos y el aislamiento entre sesiones.

Para habilitar el calendario del sorteo y su lista de participantes, aplicar `supabase/detalle-sorteo.sql` después de instalar `supabase/sorteos.sql` y antes de desplegar el frontend. La lista devuelve únicamente nombres y solo a la persona organizadora o a quienes ya están inscriptos.

Para mostrar avatares de perfil a las mismas personas autorizadas, aplicar después `supabase/avatares-participantes.sql` con `supabase/perfil.sql` ya instalado.

Antes de publicar el cliente con listados paginados, aplicá `supabase/sorteos-paginados.sql` después de `supabase/codigos-de-sorteo.sql`. La RPC anterior sigue disponible para clientes previos.

## Conexión de una copia propia

Para ejecutar una copia local, creá `config.js` a partir de `config.example.js` y cargá la URL y la clave publicable de tu proyecto Supabase. Serví el sitio por HTTP. Instalá los scripts SQL del proyecto según las instrucciones anteriores y configurá las URL de retorno de Auth si usás Google.

Para publicar un fork, seleccioná **GitHub Actions** como origen de Pages y creá las variables de repositorio `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY` en **Settings → Secrets and variables → Actions → Variables**. Ejecutá **Publicar en GitHub Pages**. El workflow genera la configuración con los valores de ese repositorio. Usá exclusivamente una clave publicable.

## Actualización 1.6.10

Aplicar `supabase/unificar-edicion-sorteos.sql` después de `supabase/ajustar-cupo-vigente.sql`. El día de cierre ya cuenta como cerrado; cambiar el cierre de un sorteo realizado exige confirmar la anulación. GitHub Pages no aplica SQL automáticamente.

## Actualización 1.8.3

Aplicá `supabase/correos-unicos.sql` después de instalar la columna `amigo_profiles.contact_email`. Luego desplegá `supabase/functions/registrar-usuario` con la configuración de JWT existente y publicá el frontend. Las cuentas anteriores sin correo deberán ingresarlo al guardar el perfil. El correo de contacto y los correos de acceso de Google quedan reservados para una sola cuenta.

## Actualización 1.9.0

Aplicá `supabase/panel-administracion.sql` después de `supabase/mejoras-administracion.sql`, `supabase/correos-unicos.sql` y `supabase/correos-unicos-alta-diferida.sql`, antes de publicar el frontend. La migración conserva los pedidos y copia la última respuesta disponible de cada pedido al historial de conversación.

## Actualización 1.10.0

Aplicá `supabase/participantes-manuales.sql` después de `supabase/avatares-participantes.sql` y `supabase/administracion.sql`, antes de publicar el frontend. Las altas manuales respetan el cupo y solo se pueden editar antes del cierre. El correo debe corresponder al acceso verificado para que la persona pueda ver su resultado.

## Actualización 1.11.0

Aplicá `supabase/modalidad-inscripcion.sql` después de `supabase/participantes-manuales.sql` y `supabase/sorteos-paginados.sql`. Los sorteos previos conservan la inscripción por código o enlace. Los sorteos nuevos usan carga manual salvo que se marque la casilla.

## Actualización 1.12.0

Aplicá `supabase/gestion-sorteos.sql` después de `supabase/modalidad-inscripcion.sql`. La creación guarda el sorteo y sus participantes juntos. Quien organiza y Administración pueden eliminar sorteos vigentes con confirmación; los históricos quedan protegidos.

### Actualización 1.12.5

Aplicá `supabase/avatares-gestion-participantes.sql` y después `supabase/usuario-participantes.sql`. Los formularios muestran Usuario y admiten un nombre de una sola palabra.

### Actualización 1.13.0

Aplicá `supabase/sorteo-aleatorio-y-repeticion.sql` después de `supabase/usuario-participantes.sql` y `supabase/modalidad-inscripcion.sql`. Al actualizar la versión, reemplazá la lista de notas en `index.html` por las novedades de esa versión.

### Actualización 1.14.0

Aplicá `supabase/aviso-correo-sorteo.sql` después de `supabase/sorteo-aleatorio-y-repeticion.sql`. El aviso abre un borrador en el cliente de correo del organizador.

### Actualización 1.15.0

Aplicá `supabase/fechas-avisos-sorteo.sql` después de `supabase/aviso-correo-sorteo.sql`. La base marca las repeticiones desde esta versión y bloquea el aviso por correo para sorteos históricos.

### Actualización 1.15.1

Aplicá `supabase/acciones-aviso-sorteo.sql` después de `supabase/fechas-avisos-sorteo.sql`.

### Actualización 1.17.0

GitHub Pages genera `version.json` a partir de la versión visible y de `#current-release`. Al publicar, actualizá ambos valores y reemplazá las notas por las de la versión nueva. La app consulta ese archivo al abrirse o volver al primer plano.

## Administrador global (1.18.0)

1. Creá un fork y un proyecto Supabase independiente. No reutilices la base de la instalación original.
2. Instalá los scripts SQL de la aplicación según sus dependencias y finalmente `supabase/administrador-global.sql`.
3. En SQL Editor, configurá el correo real del administrador (reemplazá el ejemplo):

   ```sql
   insert into amigo.global_admin_config(singleton,email) values(true,lower('admin@example.com'))
   on conflict(singleton) do update set email=excluded.email;
   ```

4. En GitHub Settings → Secrets and variables → Actions, creá el secreto `GLOBAL_ADMIN_EMAIL` con el mismo correo y las variables `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY` de tu proyecto. El secreto es obligatorio para publicar. Para sincronizarlo automáticamente, agregá SUPABASE_DB_URL como secreto de Actions (Supabase Connect → Session pooler → URI con contraseña y sslmode=require). Si falta, mantené el correo manualmente en SQL Editor. Nunca guardes esa URI en el código.
5. En Supabase Auth configurá Site URL y Redirect URLs con la URL de Pages de tu copia. Configurá Google si lo vas a usar. El administrador debe ingresar con una identidad cuyo correo de autenticación esté verificado (no basta el correo de contacto de una cuenta local).
6. Configurá y desplegá las Edge Functions según la sección siguiente.
7. En GitHub Settings → Pages elegí GitHub Actions. Habilitá Actions en el fork y ejecutá Publicar en GitHub Pages.

Nunca publiques credenciales administrativas ni el correo del administrador en config.js. La autorización se comprueba en Supabase. La instalación limpia completa aún requiere validación.


## Edge Functions en una copia propia

En **Supabase → Edge Functions → Secrets**, configurá `AMIGO_SITE_ORIGIN` con el origen HTTPS del sitio. Para `https://mi-cuenta.github.io/amigo-invisible/`, usá `https://mi-cuenta.github.io`. Si usás un dominio propio, ingresá su origen. Las tres funciones rechazan las solicitudes si falta este valor, es inválido o el origen de la solicitud es distinto.

Desplegá `registrar-usuario`, `restablecer-contrasena` y `compactar-base` desde el repositorio, incluyendo su importación compartida en `supabase/functions/_shared/`. Conservá la configuración de verificación JWT de cada función al actualizar una instalación existente. La función de registro se usa antes de iniciar sesión y las otras dos verifican la sesión y el rol de administrador en Supabase.

Si habilitás la compactación, configurá también `AMIGO_DB_URL` como secreto de Edge Functions, con la URI de conexión de ese proyecto. La función admite la variable anterior `SUPABASE_DB_URL` como alternativa para instalaciones existentes. El secreto de GitHub Actions se configura por separado si querés sincronizar al administrador durante la publicación.
