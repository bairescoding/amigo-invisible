const { existsSync, readFileSync, readdirSync } = require('node:fs');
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

function readMigration(directory, name) {
  const source = readFileSync(join(directory, name), 'utf8').trim();
  const transaction = source.match(/^(?<preamble>(?:--[^\n]*\n)*)begin;\r?\n(?<sql>[\s\S]*)\r?\ncommit;$/i);
  const body = transaction ? transaction.groups.preamble + transaction.groups.sql : source;
  if (/^[ \t]*(?:begin|commit|rollback);[ \t]*\r?$/im.test(body)) {
    throw new Error(`Revisá los límites de transacción de ${name}.`);
  }
  return `-- ${name}\n${body}`;
}

const migrations = migrationFiles.map(name => readMigration(__dirname, name));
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

const baseline = [requireNewDatabase, ...migrations, verifySchema];
if (process.argv[2] === '--baseline') {
  process.stdout.write([...baseline, ''].join('\n\n'));
} else {
  const directory = join(__dirname, 'migrations');
  const pending = existsSync(directory)
    ? readdirSync(directory).filter(name => name.endsWith('.sql')).sort() : [];
  for (const name of pending) {
    const version = name.split('_')[0];
    if (!/^\d{14}_[a-z0-9_]+\.sql$/.test(name) || version <= '20261206220000' ||
        pending.filter(file => file.startsWith(version + '_')).length !== 1) {
      throw new Error(`Nombrá ${name} con una fecha única posterior a la línea base.`);
    }
  }
  process.stdout.write(['begin;', ...baseline, ...pending.map(name => readMigration(directory, name)),
    'commit;', ''].join('\n\n'));
}
