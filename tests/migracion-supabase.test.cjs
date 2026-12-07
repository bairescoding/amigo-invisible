'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {prepare, rekey} = require('../tools/migracion-supabase/preparar.cjs');

function fixture() {
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const [local, google, localNew, googleNew, deleted, event, member, recipient, ticket] =
    Array.from({length: 9}, (_, n) => id(n + 1));
  const base = {verified: true, restricted: false};
  const accounts = [
    {...base, id: local, username: true, email: 'prueba@amigo-invisible.invalid',
      identities: [{provider: 'email', subject: null}]},
    {...base, id: google, username: false, email: 'oauth@example.test',
      identities: [{provider: 'google', subject: '123456'}]}
  ];
  const source = {format: 1, project: 'a'.repeat(20), accounts};
  const destination = {format: 1, project: 'b'.repeat(20), accounts: structuredClone(accounts)};
  destination.accounts[0].id = localNew;
  destination.accounts[1].id = googleNew;
  const approvals = {format: 1, source: source.project, destination: destination.project,
    accounts: [{from: local, to: localNew}, {from: google, to: googleNew}]};
  const snapshot = {format: 1, events: [{id: event, owner_id: local}],
    members: [{id: member, event_id: event, recipient, email: 'oauth@example.test'}],
    profiles: [{user_id: google}], support_requests: [{id: ticket, user_id: null, event_id: event}],
    support_replies: [{id: 1, ticket_id: ticket}],
    password_policy: {singleton: true, min_length: 12, complex: true},
    audit: [
      {id: 1, actor: local, action: 'amigo_profiles.update', target: google},
      {id: 2, actor: deleted, action: 'events.draw', target: event},
      {id: 3, actor: null, action: 'amigo_profiles.insert', target: deleted},
      {id: 4, actor: google, action: 'auth.account_blocked', target: local}
    ]};
  return {input: [snapshot, source, destination, approvals], localNew, googleNew, deleted};
}

test('remapea cuentas y auditoría sin tocar las referencias de sorteos ni los datos de entrada', () => {
  const {input, localNew, googleNew, deleted} = fixture();
  const [snapshot] = input;
  const original = structuredClone(snapshot);
  const result = prepare(...input);
  assert.equal(result.events[0].owner_id, localNew);
  assert.equal(result.profiles[0].user_id, googleNew);
  assert.equal(result.support_requests[0].user_id, null);
  assert.equal(result.audit[0].actor, localNew);
  assert.equal(result.audit[0].target, googleNew);
  assert.equal(result.audit[1].actor, deleted);
  assert.equal(result.audit[1].target, snapshot.events[0].id);
  assert.equal(result.audit[2].target, deleted);
  assert.equal(result.audit[3].target, localNew);
  assert.deepEqual(result.members, snapshot.members);
  assert.deepEqual(result.support_replies, snapshot.support_replies);
  assert.deepEqual(snapshot, original);
});

const failures = [
  ['aprobaciones incompletas', ([,,, plan]) => plan.accounts.pop(), /Faltan aprobaciones/],
  ['vínculo duplicado', ([,,, plan]) => plan.accounts.push(plan.accounts[0]), /duplicado/],
  ['dos cuentas al mismo destino', ([,,, plan]) => {plan.accounts[1].to = plan.accounts[0].to;}, /duplicado/],
  ['proyecto incorrecto', ([,,, plan]) => {plan.destination = 'c'.repeat(20);}, /Proyectos/],
  ['Google con igual correo y otro subject', ([,, dest]) => {
    dest.accounts[1].identities[0].subject = '456';
  }, /Google/],
  ['Google con correo cambiado', ([,, dest]) => {dest.accounts[1].email = 'nuevo@example.test';}, /correo/],
  ['cuenta local bloqueada', ([, source]) => {source.accounts[0].restricted = true;}, /restringidas/],
  ['cuenta destino sin verificar', ([,, dest]) => {dest.accounts[1].verified = false;}, /verificar/],
  ['colisión histórica con otra cuenta destino', ([,, dest], deleted) => {
    dest.accounts.push({...dest.accounts[0], id: deleted});
  }, /colisión histórica/],
  ['propietario sin cuenta', ([snapshot], deleted) => {snapshot.events[0].owner_id = deleted;}, /faltante/],
  ['tipo de auditoría no clasificado', ([snapshot]) => {snapshot.audit[0].action = 'unknown.action';}, /desconocido/],
  ['ID de auditoría sin precisión', ([snapshot]) => {snapshot.audit[0].id = 9007199254740992;}, /rango/]
];

for (const [name, edit, error] of failures) {
  test(`rechaza ${name}`, () => {
    const {input, deleted} = fixture();
    edit(input, deleted);
    assert.throws(() => prepare(...input), error);
  });
}

test('genera un respaldo que abre el cifrado original y rechaza una frase incorrecta', async () => {
  const {input, localNew} = fixture();
  const [snapshot, ...inventories] = input;
  const {encryptBackup, decryptBackup} = await import('../scripts/backup.js');
  const oldPhrase = 'Frase Origen Sintética 123!';
  const newPhrase = 'Frase Destino Sintética 456!';
  const backup = await encryptBackup({schema: 'SQL de prueba', snapshot: JSON.stringify(snapshot)}, oldPhrase);
  const {sealed, counts} = await rekey(backup, oldPhrase, newPhrase, ...inventories);
  assert.equal(counts.audit, 4);
  assert.equal(JSON.parse((await decryptBackup(sealed, newPhrase)).snapshot).events[0].owner_id, localNew);
  await assert.rejects(decryptBackup(sealed, oldPhrase));
});

test('acepta una transferencia con UUID conservados y una cuenta local por correo', () => {
  const {input} = fixture();
  const [snapshot, source, destination, approvals] = input;
  destination.accounts = structuredClone(source.accounts);
  for (const inventory of [source, destination]) {
    Object.assign(inventory.accounts[0], {email: 'local@example.test', username: false});
  }
  approvals.accounts.forEach(link => {link.to = link.from;});
  const result = prepare(...input);
  assert.deepEqual(result.events, snapshot.events);
  assert.deepEqual(result.audit, snapshot.audit);
});

test('rechaza una cuenta Google que perdió el acceso por contraseña', () => {
  const {input} = fixture();
  input[1].accounts[1].identities.push({provider: 'email', subject: null});
  assert.throws(() => prepare(...input), /Google/);
});

test('procesa el inventario completo y permite un destino sin cuentas por migrar', () => {
  const [snapshot, source, destination, approvals] = fixture().input;
  for (const key of ['events', 'profiles', 'members', 'support_requests', 'support_replies', 'audit']) {
    snapshot[key] = [];
  }
  source.accounts = [];
  approvals.accounts = [];
  assert.deepEqual(prepare(snapshot, source, destination, approvals).events, []);
  for (let i = 100; i < 350; i++) {
    const from = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    const to = `00000000-0000-4000-8000-${String(i + 1000).padStart(12, '0')}`;
    const local = {verified: true, restricted: false, username: true,
      email: `persona${i}@amigo-invisible.invalid`, identities: [{provider: 'email', subject: null}]};
    source.accounts.push({...local, id: from});
    destination.accounts.push({...local, id: to});
    approvals.accounts.push({from, to});
    snapshot.profiles.push({user_id: from});
  }
  const result = prepare(snapshot, source, destination, approvals);
  assert.equal(result.profiles.length, 250);
  assert.equal(result.profiles.at(-1).user_id, approvals.accounts.at(-1).to);
});
