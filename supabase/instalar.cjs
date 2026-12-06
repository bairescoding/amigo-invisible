const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');

// SQL scripts in the order required for a new Supabase project.
const migrationFiles = [
  'sorteos.sql',
  'perfil.sql',
  'historico.sql',
  'correo-de-contacto.sql',
  'asignacion.sql',
  'registro-usuarios.sql',
  'administracion.sql',
  'detalle-sorteo.sql',
  'avatares-participantes.sql',
  'codigos-de-sorteo.sql',
  'mejoras-administracion.sql',
  'sorteos-paginados.sql',
  'editar-sorteo-vigente.sql',
  'ajustar-cupo-vigente.sql',
  'unificar-edicion-sorteos.sql',
  'correos-unicos.sql',
  'correos-unicos-alta-diferida.sql',
  'panel-administracion.sql',
  'auditoria-alta-perfil.sql',
  'columnas-administracion.sql',
  'participantes-manuales.sql',
  'modalidad-inscripcion.sql',
  'gestion-sorteos.sql',
  'avatares-gestion-participantes.sql',
  'usuario-participantes.sql',
  'sorteo-aleatorio-y-repeticion.sql',
  'aviso-correo-sorteo.sql',
  'fechas-avisos-sorteo.sql',
  'acciones-aviso-sorteo.sql',
  'administrador-global.sql',
  'autoinscripcion.sql',
  'seguridad-cuentas.sql',
  'respaldo-aplicacion.sql',
  'restauracion-borrado-explicito.sql',
  'identificadores-auditoria.sql',
];

const sqlFiles = readdirSync(__dirname).filter((name) => name.endsWith('.sql'));
if (sqlFiles.length !== new Set(migrationFiles).size ||
    sqlFiles.some((name) => !migrationFiles.includes(name))) {
  throw new Error('Actualizá el orden de instalación para incluir todos los archivos SQL.');
}

const migrations = migrationFiles.map((name) => {
  const source = readFileSync(join(__dirname, name), 'utf8').trim();
  const transaction = source.match(/^(?<preamble>(?:--[^\n]*\n)*)begin;\r?\n(?<sql>[\s\S]*)\r?\ncommit;$/i);
  const body = transaction ? transaction.groups.preamble + transaction.groups.sql : source;
  if (/^[ \t]*(?:begin|commit|rollback);[ \t]*\r?$/im.test(body)) {
    throw new Error(`Revisá los límites de transacción de ${name}.`);
  }
  return `-- ${name}\n${body}`;
});

const requireNewDatabase = `do $fresh_install$
begin
  if to_regnamespace('amigo') is not null
     or to_regclass('public.amigo_profiles') is not null then
    raise exception 'La base ya tiene un esquema de Amigo invisible. Aplicá solo las migraciones pendientes.';
  end if;
end
$fresh_install$;`;

const verifySchema = `do $verify_install$
begin
  if to_regprocedure('public.amigo_list_page(text,integer)') is null
     or to_regprocedure('public.amigo_is_admin()') is null
     or to_regclass('amigo.global_admin_config') is null then
    raise exception 'La instalación no creó el listado y la configuración del administrador.';
  end if;
end
$verify_install$;`;

process.stdout.write(['begin;', requireNewDatabase, ...migrations, verifySchema, 'commit;', ''].join('\n\n'));
