# Historial de cambios

## v1.19.3

- Simplificamos la portada para que se adapte a la pantalla sin desplazamiento y mantuvimos la ayuda en una única ventana flotante, conservando el contenido SEO.

## v1.19.2

- Mejoramos el contenido público de la portada, su presentación al compartir y la validación SEO, sin cambiar la privacidad de los sorteos.

## v1.19.1

- Distinguimos las acciones de crear y unirse a un sorteo y ampliamos los controles del carrusel de la portada.

## v1.19.0

- Agregamos animaciones con el regalo de Amigo Invisible al abrir la app y al cargar sorteos, Soporte y Administración.

## v1.18.60

- Mejoramos la visibilidad del sitio público en buscadores, sin cambiar la privacidad de los sorteos.

## v1.18.59

- El inicio de sesión espera la confirmación del acceso antes de cargar tus sorteos y actualiza la pantalla si cerrás sesión en otra pestaña.

## v1.18.58

- Administración puede revisar y entregar una copia individual desde el pedido de datos personales.

## v1.18.57

- Agregamos en Soporte un tipo de pedido para solicitar una copia de tus datos personales.

## v1.18.56

- Aclaramos cómo interviene Administración cuando pedís recuperar el acceso a tu cuenta.

## v1.18.55

- Precisamos la región de Supabase, la conservación de los registros y el contacto de privacidad.

## v1.18.54

- Actualizamos la política de privacidad para explicar el acceso a cuentas, los sorteos, las notificaciones, el soporte y los respaldos.

## v1.18.53

- El historial de Administración registra cuándo el usuario completa el restablecimiento con su contraseña temporal.

## v1.18.52

- Al revelar tu amigo invisible, mostramos el nombre visible de su perfil. Si no está disponible, usamos el nombre registrado en el sorteo.

## v1.18.51

- Los reportes automáticos incluyen la etapa del fallo, el código de error sanitizado y la versión de JavaScript cargada.

## v1.18.50

- Generamos contraseñas temporales de 12 caracteres, válidas durante 24 horas para un solo cambio.

## v1.18.49

- Las tarjetas de sorteos muestran la cantidad de inscriptos y el total al cerrar la inscripción.

## v1.18.48

- Exigimos un correo válido y disponible al reactivar cuentas, y abrimos la edición del perfil cuando hay que corregir el correo de contacto.

## v1.18.47

- Liberamos el correo de las cuentas deshabilitadas para nuevas altas locales o con Google.
- Conservamos los sorteos, participantes y resultados de la cuenta anterior separados del alta nueva.
- Validamos la disponibilidad del correo antes de reactivar una cuenta.

## v1.18.46

- Centramos los títulos y unificamos la tipografía de los textos del carrusel en todos los tamaños de pantalla.

## v1.18.45

- Agrega recuperación de contraseña desde el ingreso, con solicitud de Soporte para cuentas locales y acceso a la recuperación oficial de Google.

## v1.18.44

- Reorganiza las acciones del perfil, permite cambiar la contraseña local con la sesión iniciada y abre la configuración de contraseña para cuentas de Google.
- Muestra el formulario de eliminación de cuenta al presionar su botón y conserva la confirmación con ELIMINAR.

## v1.18.43

- Abre la lista de participantes desplegada para ambos roles y unifica la cuadrícula en escritorio y la lista en celular.

## v1.18.42

- Muestra el correo debajo del nombre en las listas de participantes, con puntos suspensivos cuando no entra.

## v1.18.41

- Muestra los nombres de perfil actuales en la gestión de participantes del sorteo.

## v1.18.40

- Usa correo electrónico y contraseña para cuentas locales y conserva el ingreso por Google.
- Muestra en los sorteos el nombre elegido en el perfil de cada participante vinculado.

## v1.18.39

- Ubica Inscribirme junto a Agregar persona y mejora el contraste del ícono de Crear sorteo.
- Muestra el estado de carga del Historial de acciones y permite reintentar si falla.

## v1.18.38

- Permite configurar el cierre por inactividad entre 5 y 120 minutos desde Seguridad. Informa cuando un enlace de Administración requiere permisos y evita registrar errores de operaciones canceladas al cerrar sesión.

## v1.18.37

- Aplica la paleta clara del sitio a las tarjetas móviles de Administración y mejora el contraste de la información secundaria.

## v1.18.36

- Adapta a celulares los listados de usuarios, sorteos, opiniones y acciones. Muestra el avatar de cada usuario y oculta la paginación cuando solo hay una página.

## v1.18.35

- Simplifica los pedidos de soporte de Administración en el celular. Muestra los casos abiertos por defecto, permite filtrar por estado y carga el detalle al desplegar un pedido.

## v1.18.34

- Agrega una cruz a los avisos emergentes y conserva el cierre automático.

## v1.18.33

- Aclara requisitos de los formularios y muestra avisos de validación en español, sin abrir pedidos automáticos por datos que el usuario puede corregir.

## v1.18.32

- Comprueba la inactividad antes de solicitar sorteos y descarta los errores tardíos de listados que ya no corresponden a la sesión o vista activa.

## v1.18.31

- Conserva los avisos de validación sin crear pedidos automáticos y agrega la operación y el código sanitizado a los reportes de permisos.

## v1.18.30

- Supabase vuelve a sanitizar los diagnósticos antes de guardarlos y descarta errores de conexión. Los reportes anónimos conservan el máximo de 120 por 10 minutos y suman un cupo global de 480 por 24 horas, sin registrar IPs.

## v1.18.29

- Permite elegir en privado a quién evitar antes del sorteo. Cada inscripto puede excluir a una persona si hay al menos tres participantes. El servidor comprueba que exista una asignación completa.

## v1.18.28

- El detalle del sorteo indica si hay una asignación personal sin enviar el nombre del destinatario. El nombre se consulta al revelar y la lista completa se habilita desde el día de la entrega en horario argentino.

## v1.18.27

- Ajusta la iconografía y el listado de notificaciones. Abrir un aviso registra su lectura.

## v1.18.26

- Agrega notificaciones de inscripción, sorteo y entrega de regalos con lecturas sincronizadas en Supabase.

## v1.18.25

- Abre pedidos de soporte automáticamente cuando la aplicación muestra un error, con la pantalla y la versión. Excluye los problemas de conexión.
- Muestra la cantidad de pedidos abiertos en el ícono de Soporte y permite a Administración consultar los avisos anteriores al inicio de sesión.

## v1.18.24

- Separa Administración en una vista independiente y generaliza el ensamblado de múltiples vistas sin solicitudes adicionales al navegador.

## v1.18.23

- Agrega una descripción fija de la app a la portada.
- Genera un sitemap con la URL canónica de cada instalación de GitHub Pages.

## v1.18.22

- Ubica el ícono de Ayuda a la izquierda de Iniciar sesión en la portada.

## v1.18.21

- Mueve «Cómo funciona» a una ventana de ayuda accesible desde el encabezado.

## v1.18.20

- Agrega metadatos para buscadores y vistas previas al compartir la portada.
- Genera la URL canónica desde la configuración de GitHub Pages de cada instalación.
- Explica cómo organizar un sorteo en la portada pública.

## v1.18.19

- Separa la vista de Soporte y la ensambla al publicar el sitio.
- Organiza las guías de implementación y contribución, y agrega formularios y bienvenida en GitHub.

## v1.18.18

- Mueve «Compartinos tu opinión» al menú Mi cuenta, justo arriba de «Cerrar sesión».

## v1.18.17

- Agrega una invitación de feedback por cuenta y por cada ejecución de un sorteo, con cuatro reacciones, comentario opcional y opción para desactivar las invitaciones automáticas.
- Permite enviar opiniones desde el perfil y consultarlas en Administración.

## v1.18.16

- Usa JPG como alternativa para avatares cuando WebP no está disponible o supera el límite después de la compresión.
- Mantiene el límite de 5 MB para el original y distingue los errores de conversión de los de tamaño.

## v1.18.15

- Coordina la publicación de `main` con las migraciones y el despliegue nativo de Edge Functions.
- Confirma el commit alojado en las tres funciones antes de publicar GitHub Pages.
- Documenta activación, diagnóstico y reversión sin agregar proyectos ni reemplazar el token de migraciones.

## v1.18.14

- Reduce automáticamente la calidad y la resolución del avatar cuando hace falta y explica los errores de carga.
- Permite adjuntar una captura a un pedido de soporte y descargarla desde la cuenta solicitante o Administración.

## v1.18.13

- Instala Supabase desde GitHub Actions e inicializa el correo del administrador global cuando todavía no hay uno configurado.
- Conserva la configuración existente y detiene el despliegue si el correo de GitHub difiere.
- Despliega y verifica el registro local, la compactación y el restablecimiento administrativo de contraseñas antes de publicar en GitHub Pages.
- Documenta la instalación y actualización de un fork independiente.

## 1.18.12

- Agrega un utilitario para preparar respaldos cifrados con UUID de cuenta remapeados y migrar sorteos, participantes, perfiles, soporte y auditoría entre proyectos Supabase sin copiar credenciales.
- Incluye pruebas automatizadas y un [procedimiento de migración](docs/migracion-supabase.md) para cuentas locales y Google.

## 1.18.11

- Centra los botones de formularios y las acciones del sorteo en pantallas anchas y angostas.

## 1.18.10

- Muestra el identificador de auditoría en cada fila del historial y conserva la referencia al registro afectado.
- Aplicá `supabase/identificadores-auditoria.sql` antes de publicar GitHub Pages.

## 1.18.9

- Corrige la restauración en proyectos que exigen una cláusula WHERE en las operaciones de borrado. Los respaldos anteriores siguen siendo compatibles.
- Aplicá `supabase/restauracion-borrado-explicito.sql` antes de publicar GitHub Pages.

## 1.18.8

- Permite elegir un mínimo de 4 a 64 caracteres para contraseñas locales y frases de respaldo. El mínimo inicial sigue siendo 8.
- Agrega respaldo cifrado de esquema y registros, y restauración con vista previa y confirmación.
- Aplicá `supabase/respaldo-aplicacion.sql` y actualizá `registrar-usuario` antes de publicar GitHub Pages.

## 1.18.7

- Agrega política de contraseñas locales configurable, restablecimiento de un solo uso con vencimiento de 24 horas y bloqueo de ingreso por cuenta.
- Aplicá `supabase/seguridad-cuentas.sql` y desplegá `registrar-usuario` antes de publicar GitHub Pages. Retirá `restablecer-contrasena` del proyecto si ya estaba desplegada. El restablecimiento se realiza ahora mediante las funciones SQL versionadas.

## 1.18.6

- Agrega inscripción con un toque al crear, editar o abrir un sorteo por invitación.
- Aplicá `supabase/autoinscripcion.sql` después de `supabase/usuario-participantes.sql` y antes de publicar el sitio.

## 1.18.5

- Separa el encabezado de la barra de estado del iPhone y muestra las novedades de actualización con el botón centrado.

## 1.18.4

- Respeta el área segura del iPhone para el encabezado, el contenido, la navegación y el pie de la app instalada.

## 1.18.3

- Agrega un instalador SQL transaccional, documenta la configuración completa de un fork y mueve el historial a este archivo.

## 1.18.2

- El registro y las funciones de administración admiten el dominio de cada instalación.

## 1.18.1

- La sincronización del administrador global durante la publicación pasa a ser opcional.

## 1.18.0

- Cada instalación puede configurar su administrador global mediante un correo de autenticación verificado.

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
