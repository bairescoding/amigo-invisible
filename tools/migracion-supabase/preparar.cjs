'use strict';

const fs = require('node:fs');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sections = ['events', 'members', 'profiles', 'support_requests', 'support_replies', 'audit'];
const direct = {events: 'owner_id', profiles: 'user_id', support_requests: 'user_id'};
const accountTarget = /^(amigo_profiles\.(insert|update|delete|signup|admin_update)|auth\.(account_blocked|account_unblocked|password_reset_by_admin))$/;
const otherTarget = /^(events\.(insert|update|delete|draw)|members\.(insert|manual_update|manual_delete)|support_requests\.(insert|update|delete))$/;

function requireValid(condition, message) {
  if (!condition) throw new Error(message);
}

function indexAccounts(inventory) {
  requireValid(inventory?.format === 1 && /^[a-z0-9]{20}$/.test(inventory.project)
    && Array.isArray(inventory.accounts), 'Inventario inválido.');
  const accounts = new Map();
  const keys = new Set();
  for (const account of inventory.accounts) {
    const {id, email, verified, username, restricted, identities} = account;
    requireValid(typeof id === 'string' && uuid.test(id) && !accounts.has(id)
      && (email === null || typeof email === 'string')
      && [verified, username, restricted].every(value => typeof value === 'boolean')
      && Array.isArray(identities), 'Cuenta inválida o UUID duplicado.');
    requireValid(identities.every(identity => typeof identity?.provider === 'string'
      && (identity.provider === 'google'
        ? typeof identity.subject === 'string' && identity.subject.length > 0
        : identity.subject === null)), 'Identidad inválida.');
    const providers = identities.map(identity => identity.provider).sort().join(',');
    let google = null;
    if (!username && ['email,google', 'google'].includes(providers)) {
      google = identities.find(identity => identity.provider === 'google').subject;
      requireValid(!keys.has(google), 'Identidad Google duplicada.');
      keys.add(google);
    }
    accounts.set(id, {email, verified, username, restricted, providers, google});
  }
  return accounts;
}

function approvedMapping(source, destination, approvals) {
  const oldAccounts = indexAccounts(source);
  const newAccounts = indexAccounts(destination);
  requireValid(source.project !== destination.project && approvals?.format === 1
    && approvals.source === source.project && approvals.destination === destination.project
    && Array.isArray(approvals.accounts), 'Proyectos o aprobaciones incompatibles.');
  const mapping = new Map();
  const used = new Set();

  for (const {from, to} of approvals.accounts) {
    const old = oldAccounts.get(from);
    const next = newAccounts.get(to);
    requireValid(old && next && !mapping.has(from) && !used.has(to),
      'Vínculo inexistente o duplicado.');
    requireValid(!old.restricted && !next.restricted && old.verified && next.verified,
      'Hay cuentas restringidas o sin verificar. Revisión requerida.');
    requireValid(old.email && old.email === next.email && old.username === next.username,
      'Cambió el correo de acceso o la modalidad de la cuenta.');
    if (old.google) {
      requireValid(old.google === next.google && old.providers === next.providers, 'La identidad Google no coincide.');
    } else {
      requireValid(old.providers === 'email' && next.providers === 'email'
        && (!old.username || /^[a-z0-9][a-z0-9_-]{2,29}@amigo-invisible\.invalid$/.test(old.email)),
      'Modalidad de autenticación fuera del alcance.');
    }
    mapping.set(from, to);
    used.add(to);
  }
  requireValid(mapping.size === oldAccounts.size, 'Faltan aprobaciones de cuentas de origen.');
  return {mapping, newAccounts};
}

function prepare(snapshot, source, destination, approvals) {
  requireValid(snapshot?.format === 1 && sections.every(key => Array.isArray(snapshot[key]))
    && Number.isInteger(snapshot.password_policy?.min_length)
    && snapshot.password_policy.min_length >= 4 && snapshot.password_policy.min_length <= 64
    && snapshot.password_policy.singleton === true
    && typeof snapshot.password_policy.complex === 'boolean', 'Respaldo incompatible.');
  const {mapping, newAccounts} = approvedMapping(source, destination, approvals);

  function rewrite(id, historical = false) {
    if (id === null) return null;
    requireValid(typeof id === 'string' && uuid.test(id), 'Referencia de cuenta inválida.');
    if (mapping.has(id)) return mapping.get(id);
    requireValid(historical && !newAccounts.has(id), 'Referencia faltante o colisión histórica.');
    return id;
  }

  const result = {format: 1, created_at: snapshot.created_at, password_policy: snapshot.password_policy};
  for (const key of sections) {
    result[key] = snapshot[key].map(row => {
      requireValid(row && typeof row === 'object' && !Array.isArray(row), 'Fila inválida.');
      if (Object.hasOwn(direct, key)) {
        const column = direct[key];
        requireValid(row[column] !== null || key === 'support_requests', 'Cuenta obligatoria ausente.');
        return {...row, [column]: rewrite(row[column])};
      }
      if (key === 'audit' || key === 'support_replies') {
        requireValid(Number.isSafeInteger(row.id) && row.id > 0, 'ID numérico fuera de rango.');
      }
      if (key !== 'audit') return row;
      const account = accountTarget.test(row.action);
      requireValid(row.target === null || account || otherTarget.test(row.action),
        'Tipo de destino de auditoría desconocido.');
      return {...row, actor: rewrite(row.actor, true), target: account ? rewrite(row.target, true) : row.target};
    });
  }
  return result;
}

async function rekey(file, phrase, newPhrase, source, destination, approvals) {
  const {decryptBackup, encryptBackup, validBackupPhrase} = await import('../../scripts/backup.js');
  const {snapshot} = await decryptBackup(file, phrase);
  const result = prepare(JSON.parse(snapshot), source, destination, approvals);
  requireValid(newPhrase !== phrase && [...newPhrase].length >= 20
    && validBackupPhrase(newPhrase, result.password_policy), 'Frase nueva inválida o reutilizada.');
  // La UI valida que schema sea texto. El esquema se instala desde Git.
  const sealed = await encryptBackup({schema: '', snapshot: JSON.stringify(result)}, newPhrase);
  return {sealed, counts: Object.fromEntries(sections.map(key => [key, result[key].length]))};
}

async function main() {
  const [backup, source, destination, approvals, output] = process.argv.slice(2);
  requireValid(output && process.argv.length === 7 && !process.stdin.isTTY,
    'Uso: node preparar.cjs respaldo origen.json destino.json aprobaciones.json salida < entrada-privada');
  const [phrase, newPhrase, ...rest] = fs.readFileSync(0, 'utf8').split(/\r?\n/);
  requireValid(phrase && newPhrase && rest.every(line => !line), 'Ingresá dos frases por stdin.');
  const {sealed, counts} = await rekey(new Blob([fs.readFileSync(backup)]), phrase, newPhrase,
    ...[source, destination, approvals].map(path => JSON.parse(fs.readFileSync(path, 'utf8'))));
  fs.writeFileSync(output, Buffer.from(await sealed.arrayBuffer()), {mode: 0o600, flag: 'wx'});
  console.log(JSON.stringify(counts));
}

if (require.main === module) {
  main().catch(error => {
    console.error(error instanceof SyntaxError ? 'JSON inválido.'
      : error.code ? 'Error de E/S al preparar el respaldo.' : error instanceof TypeError
        ? 'Estructura de datos inválida.' : error.message);
    process.exitCode = 1;
  });
}

module.exports = {prepare, rekey};
