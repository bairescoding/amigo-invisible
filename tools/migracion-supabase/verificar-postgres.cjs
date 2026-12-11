'use strict';

const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const {PGlite} = require('@electric-sql/pglite');
const {pgcrypto} = require('@electric-sql/pglite/contrib/pgcrypto');
const {prepare} = require('./preparar.cjs');

const root = path.resolve(__dirname, '../..');
const installer = path.join(root, 'supabase/instalar.cjs');
const schema = execFileSync(process.execPath, [installer], {encoding: 'utf8'});
const baseline = execFileSync(process.execPath, [installer, '--baseline'], {encoding: 'utf8'});
const attachmentMigration = fs.readFileSync(path.join(root,
  'supabase/migrations/20261208010500_adjuntos_soporte.sql'), 'utf8');
const inventory = fs.readFileSync(path.join(__dirname, 'inventario.sql'), 'utf8');
const id = number => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const owner = id(1);
const google = id(2);
const admin = id(3);
const newOwner = id(11);
const newGoogle = id(12);
const newAdmin = id(13);
const event = id(21);
const first = id(22);
const second = id(23);
const ticket = id(24);
const deleted = id(25);
const screenshot = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5d0AAAAASUVORK5CYII=';

// Reproduce el contrato SQL de Auth con identidades sintéticas. OAuth y GoTrue no intervienen.
const authFixture = `
  create role anon;
  create role authenticated;
  create role service_role;
  create schema auth;
  create schema extensions;
  create table auth.users (
    id uuid primary key, email text unique, email_confirmed_at timestamptz,
    raw_app_meta_data jsonb, raw_user_meta_data jsonb, encrypted_password text,
    banned_until timestamptz, deleted_at timestamptz, is_anonymous boolean default false,
    email_change text, email_change_token_new text, email_change_token_current text,
    recovery_token text, confirmation_token text, reauthentication_token text,
    updated_at timestamptz, created_at timestamptz default now(), last_sign_in_at timestamptz
  );
  create table auth.identities (
    id uuid primary key default gen_random_uuid(), user_id uuid references auth.users,
    provider text, provider_id text, identity_data jsonb,
    created_at timestamptz, updated_at timestamptz, last_sign_in_at timestamptz,
    unique (provider, provider_id)
  );
  create table auth.sessions (id uuid primary key, user_id uuid references auth.users, not_after timestamptz);
  create table auth.audit_log_entries (id uuid primary key, created_at timestamptz, payload jsonb);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
`;

async function scalar(db, sql, params = []) {
  const {rows} = await db.query(sql, params);
  return Object.values(rows[0])[0];
}

async function login(db, uid) {
  await db.exec('set role authenticated');
  await scalar(db, "select set_config('request.jwt.claim.sub', $1, false)", [uid]);
}

async function verifyBootstrap(db, adminId) {
  const bootstrap = fs.readFileSync(path.join(root, 'supabase/ci/inicializar-administrador.sql'), 'utf8');
  const expected = ['admin@example.test'];
  assert.equal(Number(await scalar(db, 'select count(*) from amigo.global_admin_config')), 0);
  await db.query(bootstrap, expected);
  await db.query(bootstrap, expected);
  await db.query(bootstrap, ['otro@example.test']);
  assert.equal(Number(await scalar(db, 'select count(*) from amigo.global_admin_config')), 1);
  assert.equal(await scalar(db, 'select email from amigo.global_admin_config'), expected[0]);

  await login(db, adminId);
  assert.equal(await scalar(db, 'select public.amigo_is_admin()'), true);
  await assert.rejects(db.query(bootstrap, expected), /permission denied/);
  await db.exec('reset role');
  await db.query("update auth.users set email_confirmed_at=null where id=$1", [adminId]);
  await login(db, adminId);
  assert.equal(await scalar(db, 'select public.amigo_is_admin()'), false);
  await db.exec('reset role');
  await db.query("update auth.users set email_confirmed_at=now() where id=$1", [adminId]);
  await login(db, adminId);
  await scalar(db, "select set_config('request.jwt.claim.sub', '', false)");
  assert.equal(await scalar(db, 'select public.amigo_is_admin()'), false);
  await db.exec('reset role');
}

async function seedAccounts(db, ids, installSql = schema) {
  await db.exec(authFixture);
  await db.exec(installSql);
  await db.query(`insert into auth.users (id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
    values ($1,'local@amigo-invisible.invalid',now(),'{"amigo_auth":"username"}','{"amigo_signup_email":"contacto@example.test"}'),
           ($2,'google@example.test',now(),'{}','{}'),
           ($3,'admin@example.test',now(),'{}','{}')`, ids);
  await db.query(`insert into auth.identities (user_id,provider,provider_id)
    values ($1,'email',$1::uuid::text), ($2,'google','987654321'), ($3,'email',$3::uuid::text)`, ids);
  await verifyBootstrap(db, ids[2]);
}

async function verifyEnrollmentTotals(db) {
  const open = id(150);
  const full = id(151);
  const historical = id(152);
  await db.query(`insert into amigo.events (id,owner_id,title,gift_date,close_date,capacity,drawn_at)
    values ($1,$4,'Abierto',amigo.today()+10,amigo.today()+3,null,null),
           ($2,$4,'Cupo completo',amigo.today()+11,amigo.today()+3,2,null),
           ($3,$4,'Histórico',amigo.today(),amigo.today()-1,null,now())`, [open,full,historical,newOwner]);
  await db.query(`insert into amigo.events (owner_id,title,gift_date,close_date)
    select $1,'Página ' || n,amigo.today()+12,amigo.today()+3 from generate_series(1,19) n`, [newOwner]);
  await db.query(`insert into amigo.members (event_id,full_name,phone,email)
    values ($1,'Cuenta Google','12345678','google@example.test'),
           ($1,'Persona Manual','12345678','manual@example.test'),
           ($2,'Persona Histórica','12345678','historico@example.test')`, [full,historical]);
  const list = (view, offset = 0) => scalar(db, 'select public.amigo_list_page($1,$2)', [view,offset]);

  await login(db, newOwner);
  const first = await list('workspace');
  assert.equal(first.has_more,true);
  assert.equal(first.rows.length,20);
  assert.deepEqual(first.rows.slice(0,2).map(row => [row.id,row.total,row.open]),
    [[open,0,true],[full,2,false]]);
  const last = await list('workspace',20);
  assert.equal(last.has_more,false);
  assert.equal(last.rows.length,1);
  assert.equal(last.rows[0].total,0);
  assert.ok(!first.rows.some(row => row.id === last.rows[0].id));
  assert.deepEqual((await list('history')).rows.map(row => [row.id,row.total,row.open]),
    [[historical,1,false]]);
  assert.deepEqual((await list('support')).rows[0],{id:open,title:'Abierto'});

  await login(db, newGoogle);
  assert.deepEqual((await list('workspace')).rows.map(row => [row.id,row.total]),[[full,2]]);
  assert.deepEqual((await list('history')).rows,[]);
  await login(db, newAdmin);
  assert.deepEqual((await list('workspace')).rows,[]);
  await db.exec('reset role');
  await db.query('delete from amigo.events where owner_id=$1',[newOwner]);
}

async function verifyReleasedEmails(db) {
  const privateDraw = id(120);
  const originalLocalMember = id(121);
  const originalGoogleMember = id(122);
  const replacementLocal = id(123);
  const replacementGoogle = id(124);
  const formerContactMember = id(125);
  const googleFromLocalAddress = id(126);
  const localAddress = 'contacto@example.test';
  const googleAddress = 'google@example.test';
  const setAccess = (user, blocked) => scalar(db,
    'select public.amigo_admin_set_account_access($1,$2)', [user, blocked]);
  const list = () => scalar(db, "select public.amigo_list_page('workspace',0)");
  const openDraw = () => scalar(db, 'select public.amigo_get($1)', [privateDraw]);
  const reveal = () => scalar(db, 'select public.amigo_recipient($1)', [privateDraw]);

  await db.query(`insert into amigo.events (id,owner_id,title,gift_date,close_date,drawn_at,link_enrollment)
    values ($1,$2,'Sorteo privado',amigo.today()+10,amigo.today()-1,now(),false)`, [privateDraw,newAdmin]);
  await db.query(`insert into amigo.members (event_id,id,full_name,phone,email,recipient) values
    ($1,$2,'Cuenta Local','12345678','local@amigo-invisible.invalid',$3),
    ($1,$3,'Cuenta Google','12345678',$4,$2),
    ($1,$5,'Contacto Manual','12345678',$6,null)`,
    [privateDraw,originalLocalMember,originalGoogleMember,googleAddress,formerContactMember,localAddress]);
  await login(db, newGoogle);
  assert.equal((await openDraw()).joined,true);
  await login(db, newOwner);
  assert.equal((await openDraw()).joined,true);
  await assert.rejects(setAccess(newGoogle,true), /No podés cambiar el acceso/);

  await login(db, newAdmin);
  await setAccess(newOwner,true);
  await setAccess(newGoogle,true);
  await db.exec('reset role');
  assert.equal(await scalar(db,'select count(*)::integer from public.amigo_email_claims where email in ($1,$2)',
    [localAddress,googleAddress]),0);
  assert.equal(await scalar(db,'select count(*)::integer from auth.identities where user_id=$1',[newGoogle]),0);
  assert.equal(await scalar(db,'select recipient from amigo.members where id=$1',[originalGoogleMember]),originalLocalMember);

  await db.query(`insert into auth.users (id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
    values ($1,'replacement@amigo-invisible.invalid',now(),'{"amigo_auth":"username"}',
              jsonb_build_object('amigo_signup_email',$3::text)),
           ($2,$4,now(),'{"provider":"google"}','{}')`, [replacementLocal,replacementGoogle,localAddress,googleAddress]);
  await db.query("insert into auth.identities (user_id,provider,provider_id) values ($1,'google','987654321')",
    [replacementGoogle]);

  for (const account of [replacementLocal,replacementGoogle]) {
    await login(db, account);
    assert.deepEqual((await list()).rows,[]);
    await assert.rejects(openDraw(), /No encontramos el sorteo/);
    assert.equal(await reveal(),null);
  }
  await login(db, newAdmin);
  await assert.rejects(setAccess(newOwner,false), /amigo_reactivation_contact_email_taken/);
  await assert.rejects(setAccess(newGoogle,false), /amigo_reactivation_login_email_taken/);
  await db.exec('reset role');
  await db.query('delete from public.amigo_profiles where user_id=$1', [newOwner]);
  await login(db, newAdmin);
  await assert.rejects(setAccess(newOwner,false), /amigo_reactivation_contact_email_required/);
  await scalar(db, 'select public.amigo_admin_profile($1,$2,$3)', [newOwner,'Cuenta Local','alternativo@example.test']);
  await setAccess(newOwner,false);
  await setAccess(replacementGoogle,true);
  await db.exec('reset role');
  await db.query('update auth.users set email_confirmed_at=null where id=$1', [newGoogle]);
  await login(db, newAdmin);
  await assert.rejects(setAccess(newGoogle,false), /amigo_reactivation_login_email_required/);
  await db.exec('reset role');
  await db.query('update auth.users set email_confirmed_at=now() where id=$1', [newGoogle]);
  await login(db, newAdmin);
  await setAccess(newGoogle,false);

  await login(db, newOwner);
  assert.equal((await openDraw()).joined,true);
  await login(db, newGoogle);
  assert.equal((await openDraw()).recipient,true);
  assert.equal((await reveal()).name,'Cuenta Local');
  await db.exec('reset role');
  assert.equal(await scalar(db,"select user_id from auth.identities where provider='google' and provider_id='987654321'"),
    newGoogle);

  await login(db, newAdmin);
  await setAccess(replacementLocal,true);
  await db.exec('reset role');
  await db.query(`insert into auth.users (id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
    values ($1,$2,now(),'{"provider":"google"}','{}')`, [googleFromLocalAddress,localAddress]);
  await db.query("insert into auth.identities (user_id,provider,provider_id) values ($1,'google','123456789')",
    [googleFromLocalAddress]);
  await login(db, googleFromLocalAddress);
  assert.deepEqual((await list()).rows,[]);
  await assert.rejects(openDraw(), /No encontramos el sorteo/);
  assert.equal(await reveal(),null);
  await db.exec('reset role');
}

async function verifyPasswordRecovery(db) {
  const recover = email => scalar(db, 'select public.amigo_request_password_recovery($1)', [email]);

  await login(db,newOwner);
  await assert.rejects(recover('contacto@example.test'), /permission denied/);
  await db.exec('reset role; set role anon');
  await scalar(db, "select set_config('request.jwt.claim.sub','',false)");
  assert.equal(await recover('correo inválido'),'invalid_email');
  assert.equal(await recover('ausente@example.test'),'not_found');
  assert.equal(await recover('google@example.test'),'google');
  assert.equal(await recover(' CONTACTO@example.test '),'requested');
  assert.equal(await recover('contacto@example.test'),'pending');
  await db.exec('reset role');

  const {rows} = await db.query(`select user_id,status,subject,message from amigo.support_requests
    where source='password_recovery'`);
  assert.equal(rows.length,1);
  assert.equal(rows[0].user_id,newOwner);
  assert.equal(rows[0].status,'pendiente');
  assert.match(rows[0].message,/pantalla de ingreso/);
  assert.match(rows[0].message,/contacto@example\.test/);

  await db.exec('update amigo.password_recovery_quota set minute_attempts=60,minute_at=date_trunc(\'minute\',now())');
  await db.exec('set role anon');
  assert.equal(await recover('ausente@example.test'),'rate_limited');
  await db.exec('reset role');
}

async function verifyOwnPassword(db) {
  const activeSession = id(80);
  const otherSession = id(81);
  const googleSession = id(82);
  const change = password => scalar(db, 'select public.amigo_change_own_password($1)', [password]);
  const setSession = session => scalar(db, "select set_config('request.jwt.claims',$1,false)",
    [JSON.stringify({session_id:session})]);
  const password = 'Nueva-Clave-123!';
  await db.query('insert into auth.sessions(id,user_id) values ($1,$2),($3,$2),($4,$5)',
    [activeSession,newOwner,otherSession,googleSession,newGoogle]);
  await db.exec('set role anon');
  await assert.rejects(change(password), /permission denied/);
  await db.exec('reset role');
  await login(db,newGoogle);
  await setSession(googleSession);
  assert.equal(await change(password),'session_required');
  await login(db,newOwner);
  assert.equal(await change(password),'session_required');
  await setSession(activeSession);
  assert.equal(await change('abc'),'weak_password');
  assert.equal(await change(password),'changed');
  assert.equal(await change(password),'same_password');
  await setSession(otherSession);
  assert.equal(await change('Otra-Clave-567!'),'session_required');
  await db.exec('reset role');
  assert.equal(await scalar(db,'select id from auth.sessions where user_id=$1',[newOwner]),activeSession);
  assert.equal(await scalar(db,
    'select encrypted_password=extensions.crypt($1,encrypted_password) from auth.users where id=$2',
    [password,newOwner]),true);
  assert.equal(await scalar(db,"select count(*)::int from amigo.audit where action='auth.password_changed'"),1);
}

async function verifyTemporaryPassword(db) {
  const alias = await scalar(db, "select split_part(email,'@',1) from auth.users where id=$1", [newOwner]);
  const issue = () => scalar(db, 'select public.amigo_admin_issue_password($1)', [newOwner]);
  const redeem = temporary => scalar(db, 'select public.amigo_finish_password_reset($1,$2,$3)',
    [alias,temporary,'Clave-Definitiva-248!']);
  await login(db,newAdmin);
  const temporary = await issue();
  assert.match(temporary,/^AI-[A-Za-z0-9_-]{9}$/);
  await db.exec('reset role');
  assert.equal(await scalar(db,
    "select expires_at between now()+interval '23 hours 59 minutes' and now()+interval '24 hours' from amigo.password_resets where user_id=$1",
    [newOwner]),true);
  const completions = () => scalar(db, `select count(*)::int from amigo.audit
    where action='auth.password_reset_completed' and actor=$1 and target=$1`, [newOwner]);
  assert.equal(await completions(),0);
  await db.exec('set role anon');
  assert.equal(await redeem(temporary),true);
  assert.equal(await redeem(temporary),false);
  await db.exec('reset role');

  assert.equal(await completions(),1);

  const legacy = 'AI-' + 'a'.repeat(40);
  await db.query(`insert into amigo.password_resets(user_id,secret_hash,expires_at)
    values ($1,extensions.digest($2::text,'sha256'),now()-interval '1 second')`, [newOwner,legacy]);
  assert.equal(await redeem(legacy),false);
  assert.equal(await completions(),1);
  await db.query("update amigo.password_resets set expires_at=now()+interval '1 hour' where user_id=$1", [newOwner]);
  assert.equal(await redeem(legacy),true);
  assert.equal(await completions(),2);
}

async function verifyFeedback(db) {
  await db.query(`insert into amigo.events (id,owner_id,title,gift_date,close_date)
    values ($1,$2,'Feedback de prueba',amigo.today()+10,amigo.today()-1)`, [event,newOwner]);
  await db.query(`insert into amigo.members (event_id,id,full_name,phone,email)
    values ($1,$2,'Persona Dos','12345678','google@example.test')`, [event,second]);
  const next = () => scalar(db,"select public.amigo_feedback_next()");
  const page = offset => scalar(db,"select public.amigo_feedback_admin_page($1)",[offset]);
  const answer = (response,draw) => db.query(
    "select public.amigo_feedback_submit($1,$2,4::smallint,null)",[response,draw]);

  await login(db,newOwner);
  assert.equal(await next(),null);
  await db.exec('reset role');
  await db.query('update amigo.events set drawn_at=now() where id=$1',[event]);

  await login(db,newAdmin);
  assert.equal(await next(),null);
  assert.deepEqual(await page(0),{rows:[],has_more:false});

  await login(db,newOwner);
  const draw = await next();
  assert.equal(draw.title,'Feedback de prueba');
  assert.equal(await next(),null);
  await answer(id(400),draw.id);
  await answer(id(401),draw.id);
  await assert.rejects(page(0),/reservado/);

  await login(db,newGoogle);
  assert.deepEqual(await next(),draw);
  assert.equal(await next(),null);
  await db.query('select public.amigo_feedback_opt_out()');
  await db.exec('reset role');
  await db.query("update amigo.events set drawn_at=drawn_at+interval '1 second' where id=$1",[event]);

  await login(db,newGoogle);
  assert.equal(await next(),null);
  await answer(id(402),null);

  await login(db,newOwner);
  const redraw = await next();
  assert.notEqual(redraw.id,draw.id);
  for (let i = 403; i < 424; i++) await answer(id(i),null);
  await db.exec('reset role');

  await login(db,newAdmin);
  const firstPage = await page(0);
  const lastPage = await page(20);
  assert.equal(firstPage.rows.length,20);
  assert.equal(firstPage.has_more,true);
  assert.equal(lastPage.rows.length,3);
  assert.equal(lastPage.has_more,false);
  assert.equal(lastPage.rows.filter(row => row.source === 'draw' && row.comment === null).length,1);
  await db.exec('reset role');
  await db.query('delete from amigo.feedback_responses');
  await db.query('delete from amigo.feedback_preferences');
  await db.query('delete from amigo.events where id=$1',[event]);
}

async function verifyAdminSupport(db) {
  const page = (status,offset=0) => scalar(db,"select public.amigo_admin_support_page($1,$2)",[status,offset]);
  const detail = ticketId => scalar(db,"select public.amigo_admin_support_detail($1)",[ticketId]);

  await login(db,newAdmin);
  assert.deepEqual(await page("open"),{rows:[],has_more:false});
  await db.exec('reset role');
  await db.query(`insert into amigo.support_requests (id,user_id,subject,message,status,created_at)
    select lpad(n::text,32,'0')::uuid,$1,'Prueba '||n,'Detalle '||n,
      case when n>23 then 'resuelto' when n>20 then 'en revision' else 'pendiente' end,
      '2026-12-09T00:00:00Z'::timestamptz
    from generate_series(1,25) n`,[newOwner]);

  await db.exec('set role anon');
  await assert.rejects(page("open"),/permission denied/);
  await db.exec('reset role');
  await login(db,newOwner);
  await assert.rejects(page("open"),/reservado/);
  await assert.rejects(detail(id(99)),/reservado/);

  await login(db,newAdmin);
  const first = await page("open");
  const last = await page("open",20);
  assert.equal(first.rows.length,20);
  assert.equal(first.has_more,true);
  assert.equal(last.rows.length,3);
  assert.equal(last.has_more,false);
  assert.equal(first.rows[0].subject,"Prueba 23");
  assert.equal(last.rows.at(-1).subject,"Prueba 1");
  assert.equal(new Set([...first.rows,...last.rows].map(row=>row.id)).size,23);
  assert.deepEqual(Object.keys(first.rows[0]).sort(),["created_at","id","status","subject"]);
  for (const [status,count] of [["pendiente",20],["en revision",3],["resuelto",2]]) {
    const filtered = await page(status);
    assert.equal(filtered.rows.length,count);
    assert.equal(filtered.has_more,false);
    assert.ok(filtered.rows.every(row=>row.status===status));
  }
  assert.equal((await page("all",20)).rows.length,5);
  assert.equal((await detail(first.rows[0].id)).message,"Detalle 23");
  await assert.rejects(detail(id(99)),/No encontramos/);
  await assert.rejects(page("unknown"),/inválido/);
  await db.query("select public.amigo_admin_support($1,'resuelto',null)",[first.rows[0].id]);
  assert.equal((await page("open",20)).rows.length,2);
  assert.equal((await page("resuelto")).rows.length,3);

  await db.exec('reset role');
  await db.query("delete from amigo.support_requests where subject like 'Prueba %'");
}

async function verifyPersonalDataDelivery(db) {
  const operation = (ticket,action,review=null) =>
    scalar(db,'select public.amigo_support_personal_data($1,$2,$3)',[ticket,action,review]);
  const create = (subject,message) =>
    scalar(db,'select public.amigo_support_create($1,$2,null)',[subject,message]);

  await login(db,newOwner);
  const ticket = await create('Solicitud de datos personales','Solicito una copia de mis datos personales.');
  const general = await create('Consulta general','Texto que puede mencionar a otra persona.');
  assert.equal(await operation(ticket,'download'),null);
  await assert.rejects(operation(ticket,'preview'),/reservado/);
  await login(db,newAdmin);
  await assert.rejects(operation(general,'preview'),/solicitud de datos válida/);
  const preview = await operation(ticket,'preview');
  assert.equal(preview.report.pedidos_de_soporte.length,2);
  assert.doesNotMatch(JSON.stringify(preview.report),/Texto que puede mencionar|encrypted_password|recipient/);
  await assert.rejects(operation(ticket,'deliver','invalid'),/Volvé a generar/);
  assert.deepEqual(await operation(ticket,'deliver',preview.review),{delivered:true});
  assert.deepEqual(await operation(ticket,'deliver',preview.review),{delivered:true});
  assert.equal(await operation(ticket,'download'),null);
  await login(db,newGoogle);
  assert.equal(await operation(ticket,'download'),null);
  await login(db,newOwner);
  const delivered = await operation(ticket,'download');
  assert.ok(delivered.fecha_de_entrega);
  delete delivered.fecha_de_entrega;
  assert.deepEqual(delivered,preview.report);
  await db.exec('reset role');
  assert.equal(await scalar(db,'select status from amigo.support_requests where id=$1',[ticket]),'resuelto');
  assert.equal(Number(await scalar(db,'select count(*) from amigo.support_replies where ticket_id=$1',[ticket])),1);
  await db.query('delete from amigo.support_requests where id in ($1,$2)',[ticket,general]);
  assert.equal(Number(await scalar(db,'select count(*) from amigo.personal_data_deliveries where ticket_id=$1',[ticket])),0);
}

async function verifyIdlePolicy(db) {
  const policy = () => scalar(db,"select public.amigo_password_policy()");
  const setIdle = minutes => scalar(db,"select public.amigo_admin_idle_policy($1)",[minutes]);

  await db.exec("set role anon");
  assert.equal((await policy()).idle_minutes,30);
  await assert.rejects(setIdle(5),/permission denied/);
  await db.exec("reset role");
  await login(db,newOwner);
  await assert.rejects(setIdle(5),/reservado/);

  await login(db,newAdmin);
  const original = await policy();
  for (const value of [4,121,null]) await assert.rejects(setIdle(value),/entre 5 y 120/);
  for (const value of [5,120,30]) {
    await setIdle(value);
    assert.deepEqual(await policy(),{...original,idle_minutes:value});
  }
  await db.exec("reset role");
  assert.equal(await scalar(db,"select count(*)::int from amigo.audit where action='auth.idle_policy_updated'"),3);
}

async function run() {
  const source = new PGlite({extensions: {pgcrypto}});
  const destination = new PGlite({extensions: {pgcrypto}});
  try {
    await seedAccounts(source, [owner, google, admin], baseline);
    await seedAccounts(destination, [newOwner, newGoogle, newAdmin]);
    await verifyEnrollmentTotals(destination);
    await verifyFeedback(destination);
    await verifyAdminSupport(destination);
    await verifyPersonalDataDelivery(destination);
    await verifyIdlePolicy(destination);
    await source.query(`insert into amigo.events (id,owner_id,title,gift_date,close_date,drawn_at,link_enrollment)
      values ($1,$2,'Sorteo de prueba', amigo.today()+10,amigo.today()-1,now(),true)`, [event, owner]);
    await source.query(`insert into amigo.members (event_id,id,full_name,phone,email,recipient)
      values ($1,$2,'Persona Uno','12345678','local@amigo-invisible.invalid',$3),
             ($1,$3,'Persona Dos','12345678','google@example.test',$2)`, [event, first, second]);
    await source.query(`insert into amigo.support_requests (id,user_id,event_id,subject,message)
      values ($1,$2,$3,'Consulta','Mensaje')`, [ticket, google, event]);
    await source.query(`insert into amigo.support_replies (ticket_id,from_support,message)
      values ($1,true,'Respuesta')`, [ticket]);
    await source.query("insert into amigo.audit(actor,action,target) values ($1,'amigo_profiles.update',$2)",
      [deleted, owner]);

    await source.exec(attachmentMigration);
    await login(source, google);
    const createWithAttachment = 'select public.amigo_support_create_with_attachment($1,$2,null,$3)';
    await assert.rejects(scalar(source, createWithAttachment,
      ['Captura','Formato inválido','data:image/png;base64,SG9sYQ==']), /Adjuntá una captura/);
    await assert.rejects(scalar(source, createWithAttachment,
      ['Captura','Tamaño inválido','data:image/png;base64,'+'A'.repeat(1398132)]), /hasta 1 MB/);
    const screenshotTicket = await scalar(source, createWithAttachment, ['Captura','Imagen adjunta',screenshot]);
    const getAttachment = 'select public.amigo_support_attachment($1)';
    assert.equal(await scalar(source, getAttachment, [screenshotTicket]), screenshot);
    assert.equal(await scalar(source, getAttachment, [ticket]), null);
    const ownTickets = await scalar(source, 'select public.amigo_support_mine()');
    assert.equal(ownTickets.length, 2);
    assert.equal(ownTickets.find(row => row.id === screenshotTicket).has_attachment, true);
    assert.equal(ownTickets.find(row => row.id === ticket).has_attachment, false);
    assert.ok(ownTickets.every(row => !Object.hasOwn(row, 'attachment')));
    await login(source, owner);
    assert.equal(await scalar(source, getAttachment, [screenshotTicket]), null);
    await login(source, admin);
    assert.equal(await scalar(source, getAttachment, [screenshotTicket]), screenshot);
    const supportRows = await scalar(source, "select public.amigo_admin_data('support')");
    assert.equal(supportRows.find(row => row.id === screenshotTicket).has_attachment, true);
    assert.ok(supportRows.every(row => !Object.hasOwn(row, 'attachment')));

    await source.exec("reset role");
    const projectA = 'a'.repeat(20);
    const projectB = 'b'.repeat(20);
    const from = await scalar(source, inventory.replace(":'project_ref'", '$1::text'), [projectA]);
    const to = await scalar(destination, inventory.replace(":'project_ref'", '$1::text'), [projectB]);
    const approvals = {format: 1, source: projectA, destination: projectB, accounts: [
      {from: owner, to: newOwner}, {from: google, to: newGoogle}, {from: admin, to: newAdmin}
    ]};
    await login(source, admin);
    const snapshot = JSON.parse(await scalar(source, 'select public.amigo_admin_export_backup()'));
    const mapped = prepare(snapshot, from, to, approvals);
    const restore = 'select public.amigo_admin_restore_backup($1,$2,$3)';
    await login(destination, newAdmin);
    await assert.rejects(scalar(destination, restore, [JSON.stringify(snapshot), '', true]), /mismo ID/);
    const preview = await scalar(destination, restore, [JSON.stringify(mapped), '', true]);
    assert.equal(preview.members, 2);
    assert.equal(preview.support_replies, 1);
    assert.deepEqual(await scalar(destination, restore, [JSON.stringify(mapped), 'RESTAURAR', false]), preview);

    await destination.exec('reset role');
    assert.equal(await scalar(destination, 'select owner_id from amigo.events'), newOwner);
    assert.equal(await scalar(destination, 'select recipient from amigo.members where id=$1', [first]), second);
    assert.equal(await scalar(destination, 'select user_id from amigo.support_requests where id=$1', [ticket]), newGoogle);
    assert.equal(await scalar(destination, getAttachment, [screenshotTicket]), screenshot);
    assert.equal(await scalar(destination, 'select ticket_id from amigo.support_replies'), ticket);
    assert.equal(await scalar(destination, 'select user_id from public.amigo_email_claims where email=$1',
      ['contacto@example.test']), newOwner);
    assert.equal(await scalar(destination, 'select target from amigo.audit where actor=$1', [deleted]), newOwner);
    assert.equal(await scalar(destination, "select actor from amigo.audit where action='database.restored'"), newAdmin);
    assert.equal(Number(await scalar(destination,
      "insert into amigo.support_replies(ticket_id,from_support,message) values ($1,true,'Nueva') returning id",
      [ticket])), snapshot.support_replies[0].id + 1);

    const getEvent = 'select public.amigo_get($1)';
    const getDetail = 'select public.amigo_event_detail($1)';
    const getRecipient = 'select public.amigo_recipient($1)';
    for (const [uid, isOwner, ownRecipient] of [
      [newOwner, true, 'Persona Dos'],
      [newGoogle, false, 'local'],
      [newAdmin, false, null],
    ]) {
      await login(destination, uid);
      assert.equal((await scalar(destination, getEvent, [event])).owner, isOwner);
      for (const sql of [getEvent, getDetail]) {
        const result = await scalar(destination, sql, [event]);
        assert.equal(result.recipient, Boolean(ownRecipient));
        assert.equal(result.pairs, null);
      }
      assert.equal((await scalar(destination, getRecipient, [event]))?.name ?? null, ownRecipient);
      await assert.rejects(destination.query('select recipient from amigo.members'), /permission denied/);
    }

    await destination.exec('reset role; set role anon');
    for (const sql of [getEvent, getDetail, getRecipient]) {
      await assert.rejects(destination.query(sql, [event]), /permission denied/);
    }
    await destination.exec('reset role');
    await destination.query(
      "insert into public.amigo_profiles (user_id,display_name,contact_email) values ($1,'Sol','google@example.test')", [newGoogle]);
    await login(destination, newOwner);
    assert.equal((await scalar(destination, getRecipient, [event])).name, 'Sol');
    await destination.exec('reset role');
    await destination.query(
      "update public.amigo_profiles set display_name='Sole' where user_id=$1", [newGoogle]);
    await login(destination, newOwner);
    assert.equal((await scalar(destination, getRecipient, [event])).name, 'Sole');
    await destination.exec('reset role');
    await destination.query('delete from public.amigo_profiles where user_id=$1', [newGoogle]);
    await destination.query('update amigo.events set gift_date=amigo.today() where id=$1', [event]);
    for (const [uid, canSeePairs] of [[newOwner, true], [newGoogle, true], [newAdmin, false]]) {
      await login(destination, uid);
      for (const sql of [getEvent, getDetail]) {
        const result = await scalar(destination, sql, [event]);
        assert.deepEqual(result.pairs, canSeePairs
          ? [['Persona Dos', 'Persona Uno'], ['Persona Uno', 'Persona Dos']]
          : null);
      }
    }
    await login(destination, newGoogle);
    await assert.rejects(scalar(destination, restore, [JSON.stringify(mapped), '', true]), /permiso/);
    await login(destination, newAdmin);
    mapped.members[0].email = mapped.members[1].email;
    await assert.rejects(scalar(destination, restore, [JSON.stringify(mapped), 'RESTAURAR', false]), /duplicate key/);
    await destination.exec('reset role');
    assert.equal(Number(await scalar(destination, 'select count(*) from amigo.members')), 2);
    assert.equal(Number(await scalar(destination, 'select count(*) from amigo.support_replies')), 2);
    const avatarMigration = fs.readFileSync(path.join(root,
      'supabase/migrations/20261208142000_avatar_jpeg.sql'), 'utf8');
    const webpAvatar = 'data:image/webp;base64,AAAA';
    const jpegAvatar = 'data:image/jpeg;base64,AAAA';
    const saveAvatar = `insert into public.amigo_profiles(user_id,display_name,avatar,contact_email)
      values ($1,'Avatar de prueba',$2,'contacto@example.test')
      on conflict (user_id) do update set avatar=excluded.avatar returning avatar`;
    await source.exec('reset role');
    assert.equal(await scalar(source, saveAvatar, [owner, webpAvatar]), webpAvatar);
    await source.exec(avatarMigration);
    assert.equal(await scalar(source, 'select avatar from public.amigo_profiles where user_id=$1', [owner]), webpAvatar);
    for (const [db, user] of [[source, owner], [destination, newOwner]]) {
      await login(db, user);
      assert.equal(await scalar(db, saveAvatar, [user, jpegAvatar]), jpegAvatar);
      await assert.rejects(scalar(db, saveAvatar, [user, screenshot]), /amigo_profiles_avatar_check/);
      await assert.rejects(scalar(db, saveAvatar, [user, jpegAvatar + 'A'.repeat(45000)]), /amigo_profiles_avatar_check/);
      await db.exec('reset role');
    }
    await verifyOwnPassword(destination);
    await verifyTemporaryPassword(destination);
    await verifyPasswordRecovery(destination);
    await verifyReleasedEmails(destination);
    console.log('Instalación, administrador y migración SQL verificados en dos bases PostgreSQL efímeras.');
  } finally {
    await Promise.all([source.close(), destination.close()]);
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
