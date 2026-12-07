# Migración entre proyectos Supabase

Revisión de Amigo Invisible **v1.18.10** (`bafe914e`). El respaldo de aplicación contiene sorteos, participantes, perfiles, soporte, auditoría de aplicación y política de contraseñas. La restauración exige que `events.owner_id`, `amigo_profiles.user_id` y `support_requests.user_id` ya existan en Auth. Además, la auditoría guarda actores y, según la acción, cuentas afectadas. Los participantes se relacionan por sorteo y correo. El destinatario guarda el ID del participante en ese sorteo.

## Decisión

| Estrategia | Ventaja | Límite |
| --- | --- | --- |
| Conservar UUID de Auth | Mantiene las referencias de cuenta y permite consumir el respaldo original. | Una copia de Auth mediante el procedimiento de infraestructura de Supabase requiere revisar qué datos del esquema administrado se trasladan. Una copia completa puede incluir hashes y material de autenticación. Insertar selectivamente usuarios e identidades por SQL añade dependencia del esquema interno, de los triggers y del ciclo de alta OAuth. |
| Recrear Auth y remapear referencias | Supabase emite nuevos UUID y gestiona el alta, los secretos y las sesiones en destino. Mantiene los ID de sorteos, participantes y soporte. | Exige que cada titular reactive su cuenta y que un operador apruebe el mapa completo. La migración se detiene ante discrepancias. |

Usar **remapeo**. El inventario es una proyección explícita de UUID, correo de acceso, modalidad, estado y proveedores, con el identificador de Google únicamente cuando corresponde. El script usa el cifrado de la app y emite un respaldo compatible con su pantalla de restauración. No se copian contraseñas, hashes, JWT, sesiones, tokens OAuth o de recuperación, MFA, claves, roles administrativos ni metadatos completos de Auth. La auditoría interna de Supabase Auth queda en origen.

## Ensayo con dos proyectos nuevos de pruebas

1. Instalá el esquema de la versión revisada en dos proyectos descartables. Usá una instancia de prueba por proyecto, configurá las URL permitidas de Auth y el callback de Google del destino. Cargá los secretos de Google por los canales de configuración habituales. Mantené el sitio de destino fuera de uso público hasta validar. Solo un operador autorizado inicia la restauración con el administrador definido para el destino.
2. Creá datos ficticios en origen y coordiná una ventana sin escrituras de aplicación ni cambios de Auth en origen durante la captura. Generá el respaldo cifrado desde Administración y extraé el inventario con un operador PostgreSQL autorizado, verificando la referencia de la conexión. El respaldo se toma mediante la UI y el inventario por separado, por lo que ambos requieren la misma ventana de captura. La consulta lee una instantánea por ejecución, solo proyecta las columnas listadas y devuelve el inventario completo para la reconciliación. Ejecutala desde un equipo de confianza con `umask 077`, en un directorio cifrado y fuera del repositorio. Usá el perfil de conexión ya configurado y un canal privado para autenticación.

   ```bash
   psql -X -qAt -v ON_ERROR_STOP=1 -v project_ref=REFERENCIA_ORIGEN \
     -f tools/migracion-supabase/inventario.sql > origen.json
   ```

3. Reactivá las cuentas en destino. Congelá las altas y cambios al terminar y repetí la consulta con el perfil y la referencia del destino para generar `destino.json`. El operador obtiene ambos inventarios directamente de Supabase. Los usuarios nunca aportan su UUID como prueba ni comparten tokens o contraseñas.

   - **Usuario local.** Validá el control de la cuenta en origen y destino mediante sesiones autenticadas y una verificación del operador con cada titular. Pedile que se registre en el destino mediante la app con el mismo usuario y una contraseña nueva. El correo `@amigo-invisible.invalid` es sintético. El correo de contacto sirve para comunicar el cambio por un canal ya verificado, pero por sí solo no acredita titularidad ni recibe la recuperación estándar de Supabase. Para cuentas antiguas con correo real, usá un alta con verificación y contraseña nueva, con la misma validación de titularidad.
   - **Google.** Pedile a la persona que vuelva a iniciar sesión con Google. Aprobá el vínculo solo cuando coincidan el `provider_id` de Google, el correo confirmado y el conjunto de proveedores. El correo confirmado debe mantenerse porque la app lo usa para resolver el acceso de participantes. Para una cuenta con Google y correo/contraseña, validá ambos métodos en una sola cuenta del destino por los flujos soportados de Auth y configurá una contraseña nueva. Si cambió el correo, hay una colisión de contactos o falta un proveedor, detené el ensayo y revisá la pertenencia a los sorteos antes de resolver el caso.
   - **Cuentas bloqueadas, anónimas, eliminadas lógicamente o sin verificar.** El prototipo detiene la preparación si encuentra alguna en origen. Hace falta un procedimiento explícito para conservar restricciones o excluir cuentas activas sin dejar referencias huérfanas. Un UUID de auditoría de una cuenta ya eliminada físicamente se conserva para trazabilidad si no coincide con ninguna cuenta del destino.

4. Registrá en privado las aprobaciones de todos los vínculos. El operador valida una relación uno a uno y registra la evidencia de titularidad y los SHA-256 del respaldo y de los inventarios en el expediente privado de la prueba. Antes de ejecutar, verificá esos hashes para evitar mezclar capturas o usar archivos obsoletos. El programa valida las referencias declaradas y el mapa. Las referencias declaradas por sí solas no prueban de qué proyecto vino un archivo.

   ```json
   {
     "format": 1,
     "source": "aaaaaaaaaaaaaaaaaaaa",
     "destination": "bbbbbbbbbbbbbbbbbbbb",
     "accounts": [
       {
         "from": "00000000-0000-4000-8000-000000000001",
         "to": "00000000-0000-4000-8000-000000000002"
       }
     ]
   }
   ```

5. Prepará el archivo en un equipo de confianza con Node 22 o superior, desde un checkout de la rama. Pasá las frases por entrada estándar, una por línea. Este ejemplo requiere Bash, pide ambas frases sin mostrarlas y las mantiene fuera de argumentos e historial. Usá una frase nueva, generada al azar, de al menos 20 caracteres que cumpla la política. Si aparece un error, la salida no se genera. Una salida existente nunca se sobrescribe.

   ```bash
   set +x
   (
     IFS= read -r -s -p 'Frase del respaldo original: ' AMIGO_FRASE_ORIGEN || exit
     printf '\n' >&2
     IFS= read -r -s -p 'Frase nueva: ' AMIGO_FRASE_DESTINO || exit
     printf '\n' >&2
     printf '%s\n%s\n' "$AMIGO_FRASE_ORIGEN" "$AMIGO_FRASE_DESTINO" |
       node tools/migracion-supabase/preparar.cjs \
         /ruta/privada/respaldo.amigo /ruta/privada/origen.json \
         /ruta/privada/destino.json /ruta/privada/aprobaciones.json \
         /ruta/privada/migracion.amigo
   )
   ```

6. En la pantalla de restauración del proyecto descartable, abrí el archivo generado, usá la frase nueva y cotejá los conteos. Los sorteos, participantes y tickets de destino deben estar vacíos. El alta de cuentas puede haber creado perfiles y auditoría de arranque. **Confirmar `RESTAURAR` reemplaza los datos de aplicación de destino**, incluidos esos perfiles y esa auditoría, y copia la política de contraseñas. El esquema debe venir del instalador versionado. El campo de esquema del archivo se deja vacío para conservar la compatibilidad con la UI de restauración. La vista previa compara conteos y cuentas obligatorias, mientras que la ejecución real valida restricciones y triggers, incluidas las reservas de correos.

## Criterios de aceptación

- `node --test tests/backup.test.cjs tests/migracion-supabase.test.cjs` verifica el transformador y el cifrado con datos sintéticos.
- En los proyectos descartables, probá una cuenta local, una Google y, si existen en origen, una cuenta con dos métodos. Verificá que la contraseña original no funcione en destino y que el nuevo inicio de sesión OAuth genere su propia sesión.
- Incluí dos sorteos, uno con resultado y otro sin sortear, participantes manuales y registrados, un usuario ajeno, perfiles, tickets con respuestas, y auditoría con actores activos, nulos y eliminados. Compará ID, fechas, estados, destinatarios, conteos y acciones, y verificá que el UID nuevo corresponda al organizador. Comprobá que un ajeno no pueda revelar resultados y que un participante solo vea su propio resultado.
- Confirmá que soporte y auditoría reciben nuevos ID sin colisión, y que la restauración agrega `database.restored`. Verificá que un usuario corriente siga sin acceso a Administración. Los administradores se habilitan por separado en el destino.
- Forzá un correo duplicado en los datos sintéticos para comprobar que una falla al restaurar revierte todas las escrituras de aplicación. Las altas de Auth ocurren antes y fuera de esa transacción. Si falla el ensayo, conservá el origen operativo y recreá el destino descartable antes de repetir. Si se aprueba un corte real, mantené el origen disponible en modo de solo lectura durante la validación y definí cómo reconciliar escrituras antes de volver a apuntar a él.
- Eliminá los inventarios, aprobaciones y respaldos de prueba según la política de retención. Contienen datos personales y resultados de sorteos. No los subas a GitHub ni los pases por logs, correo o chats.

## Verificación local de PostgreSQL

El ensayo instala el esquema versionado en dos instancias efímeras de PostgreSQL con PGlite. Usa tablas y JWT sintéticos para simular el contrato SQL de Auth. Verifica la exportación, el inventario, la vista previa, la restauración, los destinatarios, los permisos, la secuencia de soporte y la reversión ante un duplicado. La prueba de OAuth y de sesiones reales sigue a cargo del ensayo con proyectos descartables.

```bash
amigo_deps="$(mktemp -d)"
npm install --prefix "$amigo_deps" --no-audit --no-fund @electric-sql/pglite@0.6.2
NODE_PATH="$amigo_deps/node_modules" node tools/migracion-supabase/verificar-postgres.cjs
```

## Referencias

- [Migración y restauración de Supabase](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
- [Identidades de Supabase Auth](https://supabase.com/docs/guides/auth/identities)
- [Vinculación de identidades](https://supabase.com/docs/guides/auth/auth-identity-linking)
- [Configuración de Google en Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
