const { execFileSync } = require("node:child_process");
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {runInNewContext} = require("node:vm");
const {join} = require("node:path");

const app = readFileSync(join(__dirname,"../scripts/app.js"),"utf8");
const html = execFileSync("python3", [join(__dirname,"../tools/ensamblar-sitio.py")], { encoding: "utf8" });

function between(start,end) {
  const first = app.indexOf(start);
  const last = app.indexOf(end,first+start.length);
  assert.ok(first >= 0 && last > first, "Se encontró el bloque del código real");
  return app.slice(first,last);
}

function node() {
  return {
    hidden: true,
    showModal() { this.open = true; },
    close() { this.open = false; },
    children: [], attributes: new Map(),
    setAttribute(name,value) { this.attributes.set(name,value); },
    removeAttribute(name) { this.attributes.delete(name); },
    replaceChildren(...items) { this.children = items; },
    matches() { return !this.hidden; },
    focus() { this.focused = true; },
    addEventListener(name,handler) { this[name] = handler; }
  };
}

function fixture() {
  const nodes = Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(([,id])=>[id,node()]));
  const links = [...html.matchAll(/<a[^>]*href="(#[^"]+)"/g)]
    .filter(([,hash])=>["#history","#workspace","#create-panel","#admin","#support"].includes(hash))
    .map(([,hash])=>Object.assign(hash === "#support" ? nodes["support-link"] : node(),{hash}));
  nodes["quick-nav"].querySelectorAll = () => links.filter(link=>!["#support","#admin"].includes(link.hash));
  nodes["admin-link"].hash = "#admin";
  const window = node();
  const document = node();
  document.hidden = false;
  const views = [];
  const calls = [];
  const notices = [];
  const ctx = {
    window, document, location:{hash:""}, el:id=>nodes[id],
    uuid:/^[0-9a-f-]{36}$/i,
    signedIn:true, adminAllowed:false, current:null, shown:null, currentUser:"A",
    activeView:"#workspace", supportUI:{show:view=>views.push(view),events(){}},
    feedback:(message,type)=>notices.push({message,type}),
    history:{replaceState(_state,_title,hash) { ctx.location.hash = hash; }},
    opinion:{check(){}}, drawNotifications:{refresh(){}},
    rpc(name,args) {
      return new Promise((resolve,reject)=>calls.push({name,args,resolve,reject}));
    },
    drawCard: event => ({id:event.id,historical:event.historical}),
    closeReveal(){}, render(){},
    showLoading() { return () => {}; },
    setInterval(fn,ms){ this.interval = {fn,ms}; }
  };
  ctx.setInterval = (fn,ms) => {ctx.interval={fn,ms};};
  runInNewContext([
    between('const quickNav =','const root ='),
    between('  let eventRequest =','  const svgIcon ='),
    between('  let listVersion =','  function errorText'),
    between('  function refreshVisibleDraws()','\n} catch ')
  ].join("\n"),ctx);
  const take = name => {
    const index = calls.findIndex(call=>call.name===name);
    assert.notEqual(index,-1,"Se llamó RPC "+name);
    return calls.splice(index,1)[0];
  };
  return {ctx,nodes,links,views,calls,notices,take,window,document};
}

test("el hash gobierna el enlace directo, la navegación y Atrás",()=>{
  const {ctx,nodes,links,views,window} = fixture();
  ctx.location.hash="#history";
  window.hashchange();
  assert.equal(nodes.history.hidden,false);
  assert.equal(nodes.workspace.hidden,true);
  const help=links.find(link=>link.hash==="#support");
  help.click({button:0,preventDefault(){}});
  assert.equal(ctx.location.hash,"#support");
  assert.equal(nodes.history.hidden,false,"la vista cambia a través de hashchange");
  window.hashchange();
  assert.equal(nodes.support.hidden,false);
  assert.equal(nodes.history.hidden,true);
  assert.equal(nodes["support-title"].focused,true);
  assert.equal(help.attributes.get("aria-current"),"location");
  ctx.location.hash="#history";
  window.hashchange();
  assert.equal(nodes.history.hidden,false);
  assert.equal(nodes.support.hidden,true);
  assert.equal(help.attributes.has("aria-current"),false);
  assert.deepEqual(views,["#history","#support","#history"]);
});

test("el enlace de Administración distingue invitado, usuario sin permisos y administrador",()=>{
  const {ctx,nodes,notices,window} = fixture();
  ctx.location.hash="#admin";
  ctx.adminAllowed=null;
  window.hashchange();
  assert.equal(notices.length,0,"se espera la respuesta de autorización");
  assert.equal(nodes.admin.hidden,true);
  ctx.adminAllowed=false;
  window.hashchange();
  assert.deepEqual(notices.pop(),{message:"Tu cuenta no tiene permisos para abrir Administración.",type:"info"});
  assert.equal(ctx.location.hash,"#workspace");
  assert.equal(nodes.workspace.hidden,false);
  ctx.location.hash="#admin";
  ctx.adminAllowed=true;
  window.hashchange();
  assert.equal(nodes['admin-dashboard'].hidden,false);
  assert.equal(notices.length,0);
  ctx.signedIn=false;
  window.hashchange();
  assert.equal(nodes.admin.hidden,true);
  assert.equal(nodes.workspace.hidden,true);
  assert.deepEqual(notices.pop(),{message:"Iniciá sesión con una cuenta administradora para abrir Administración.",type:"info"});
});

const flush = () => new Promise(resolve=>setImmediate(resolve));
test("cada vista solicita su filtro y el refresco conserva la página",async ()=>{
  const {ctx,nodes,take,window} = fixture();
  ctx.interval.fn();
  const first = take("list_page");
  assert.equal(first.args.p_view,"workspace");
  first.resolve({rows:Array.from({length:20},(_,id)=>({id})),has_more:true});
  await flush();
  nodes["workspace-draw-next"].click();
  const next = take("list_page");
  assert.equal(next.args.p_offset,20);
  next.resolve({rows:[{id:"último"}],has_more:false});
  await flush();
  assert.equal(nodes["workspace-draw-next"].disabled,true);
  ctx.interval.fn();
  const refresh = take("list_page");
  assert.equal(refresh.args.p_offset,20);
  for (const view of ["history","support"]) {
    ctx.location.hash="#"+view;
    window.hashchange();
    const call = take("list_page");
    assert.equal(call.args.p_view,view);
    assert.equal(call.args.p_offset,0);
    call.resolve({rows:[],has_more:false});
    await flush();
    assert.equal(nodes[view+"-draw-pages"].hidden,true);
  }
  refresh.resolve({rows:[{id:"tardío"}],has_more:false});
  await flush();
  assert.equal(nodes.mine.children[0].id,"último");
});

test("volver a la pestaña reconsulta la lista y el detalle",async ()=>{
  const {ctx,document,take,calls,nodes} = fixture();
  ctx.current="2f214674-e609-4b38-907f-ae1b5e499686";
  document.hidden=true;
  ctx.interval.fn();
  assert.equal(calls.length,0);
  document.hidden=false;
  document.visibilitychange();
  take("event_detail").resolve({});
  take("list_page").resolve({rows:[{id:"entrega",historical:true}],has_more:false});
  await flush();
  assert.equal(nodes.mine.children[0].id,"entrega");
});

test("una respuesta vieja no revierte el histórico ni pinta datos tras cerrar sesión",async ()=>{
  const {ctx,take,nodes} = fixture();
  ctx.interval.fn();
  const old=take("list_page");
  ctx.interval.fn();
  take("list_page").resolve({rows:[{id:"entrega",historical:true}],has_more:false});
  await flush();
  old.resolve({rows:[{id:"anterior"}],has_more:false});
  await flush();
  assert.equal(nodes.mine.children[0].id,"entrega");
  ctx.interval.fn();
  ctx.signedIn=false;
  ctx.currentUser=null;
  take("list_page").resolve({rows:[{id:"dato-tardio",historical:true}],has_more:false});
  await flush();
  assert.equal(nodes.mine.children[0].id,"entrega");
});

test("un error tardío del listado se descarta al cerrar sesión",async ()=>{
  const {ctx,take} = fixture();
  const load = runInNewContext("loadMine",ctx);
  const active = load();
  take("list_page").reject({code:"42501"});
  await assert.rejects(active,{code:"42501"});

  const expired = load();
  ctx.signedIn = false;
  ctx.currentUser = null;
  take("list_page").reject({code:"42501"});
  await expired;
});

test("la sesión inactiva se comprueba antes de iniciar la carga de sorteos",()=>{
  const calls = [];
  const ctx = {
    session:{user:{id:"A"}}, signedIn:false,
    nextUser:"A", reportSession:null, currentUser:null, accountUser:null,
    checkIdle() { calls.push("inactividad"); return false; },
    hero:{}, scheduleRotation() {}, accountMenu:{},
    showDrawView() { calls.push("carga"); },
    el:()=>({})
  };
  const sessionSetup = between("    reportSession = session;","    if (signedIn && sessionStorage");
  runInNewContext(`(() => {${sessionSetup}})()`,ctx);
  assert.deepEqual(calls,["inactividad"]);
});

test("al vencer el tiempo configurado en Administración se informa el cierre sin error",()=>{
  const {ctx,nodes,notices,window} = fixture();
  ctx.location.hash="#admin";
  ctx.adminAllowed=true;
  window.hashchange();
  assert.equal(nodes["admin-dashboard"].hidden,false);
  nodes.admin.open = true;
  let now = 0;
  let logout = 0;
  let scheduled = 0;
  Object.assign(ctx,{
    Date:{now:()=>now}, localStorage:{getItem:()=> "0",removeItem(){}},
    idleMinutes:5, inactivityTimer:null, activityKey:"actividad",
    clearTimeout(){}, setTimeout(_callback,ms) { scheduled=ms; return 1; },
    refreshSession(session) {
      assert.equal(session,null);
      ctx.signedIn=false;
      runInNewContext("showDrawView()",ctx);
    },
    client:{auth:{signOut(){ logout++; return Promise.resolve(); }}}
  });
  const checkIdle = runInNewContext(between("  function checkIdle()","  function noteActivity")+"\ncheckIdle",ctx);
  now = 299_999;
  assert.equal(checkIdle(),true);
  assert.equal(scheduled,21);
  now = 300_000;
  assert.equal(checkIdle(),false);
  assert.equal(logout,1);
  assert.equal(nodes.admin.open,false);
  assert.deepEqual(notices,[{message:"Sesión cerrada por inactividad.",type:"info"}]);
});

test("el calendario alinea las semanas de lunes a domingo y marca los hitos", () => {
  const nodes = Object.fromEntries(
    ["calendar-month","calendar-days","calendar-prev","calendar-next"].map(id => [id,node()])
  );
  const event = {today:"2026-11-29", close:"2026-11-29", gift:"2026-12-25", drawn:true, draw_date:"2026-11-29"};
  const ctx = {
    el: id => nodes[id],
    shown: event,
    document: {createElement() {
      return Object.assign(node(), {classList: new Set(), append(...items) { this.children.push(...items); }});
    }}
  };
  runInNewContext([
    between('const dateFmt =','const localDate ='),
    between('  const calendarFormat =','  const datePicker ='),
    'renderEventCalendar(shown);'
  ].join("\n"),ctx);
  assert.equal(nodes["calendar-month"].textContent,"Noviembre 2026");
  const rows = () => nodes["calendar-days"].children;
  const day = date => rows().flatMap(row => row.children).find(cell => cell.children[0]?.dateTime === date);
  assert.equal(rows()[0].children[6].children[0].dateTime,"2026-11-01");
  assert.ok(rows().every(row => row.children.length === 7));
  const today = day(event.today);
  assert.equal(day("2026-11-28").className,undefined);
  assert.equal(today.className,"calendar-in-range");
  assert.ok(today.classList.has("calendar-range-start"));
  assert.equal(today.children[0].attributes.get("aria-current"),"date");
  assert.deepEqual(today.children.slice(1).map(marker => marker.title),["Cierre de inscripción","Sorteo realizado"]);
  nodes["calendar-next"].click();
  assert.equal(nodes["calendar-month"].textContent,"Diciembre 2026");
  assert.equal(day("2026-12-01").className,"calendar-in-range");
  assert.ok(day(event.gift).classList.has("calendar-range-end"));
  assert.equal(day("2026-12-26").className,undefined);
  assert.equal(day(event.gift).children[1].title,"Entrega del regalo");
  nodes["calendar-prev"].click();
  assert.equal(day(event.today).children.length,3);
});

test("el menú muestra las etiquetas nuevas y copiar tiene un nombre accesible", () => {
  assert.match(html, /href="#workspace"[^>]*>[^]*?<img[^>]*>Mis sorteos<\/a>/);
  assert.match(html, /href="#create-panel"[^>]*>[^]*?<img[^>]*>Nuevo<\/a>/);
  assert.match(html, /id="share-invite"[^>]*aria-label="Compartir enlace"[^]*?id="whatsapp-invite"[^]*?id="email-draw"/);
});

test("el detalle distingue inscripción cerrada, sorteo realizado e histórico", () => {
  const ctx = {event:{today:"2026-11-29",close:"2026-11-29",gift:"2026-12-25",open:false,total:2,drawn:true,draw_date:"2026-11-29"}};
  runInNewContext([
    between('const dateFmt =','const localDate ='),
    app.match(/const daysBetween =[\s\S]*?\n};/)[0],
    between('  function eventMilestoneStatuses(event)','  function render(event)'),
    'this.status = () => eventMilestoneStatuses(event);'
  ].join("\n"),ctx);
  assert.match(ctx.status().close,/Inscripción cerrada.*Hoy/);
  assert.match(ctx.status().draw,/Sorteo realizado/);
  assert.equal(ctx.status().historical,false);
  ctx.event.today = "2026-12-25";
  assert.equal(ctx.status().historical,true);
  ctx.event.drawn = false;
  assert.equal(ctx.status().historical,false);
  assert.match(ctx.status().draw,/Pendiente/);
});

test("la lista usa el avatar guardado, ofrece iniciales y limpia los datos al ocultarse", () => {
  const nodes = Object.fromEntries(
    ["participants","participants-title","participants-empty","participants-list"].map(id => [id,node()])
  );
  const ctx = {
    el: id => nodes[id],
    document: {createElement(tag) {
      return Object.assign(node(), {tag, append(...items) { this.children.push(...items); }});
    }}
  };
  runInNewContext(between('  function renderParticipants(event)','  function render(event)') +
    "\nthis.render = renderParticipants;",ctx);
  ctx.render({participant_profiles:[{name:"Ana Pérez",avatar:"data:image/webp;base64,AA==",email:"ana@example.com"},{name:"Érica Gómez"}]});
  assert.equal(nodes.participants.open,true);
  nodes.participants.open = false;
  ctx.render({participants:["Ana Pérez","Érica Gómez"]});
  assert.equal(nodes.participants.open,false);
  ctx.render({participant_profiles:[{name:"Ana Pérez",avatar:"data:image/webp;base64,AA==",email:"ana@example.com"},{name:"Érica Gómez"}]});
  const [first,second] = nodes["participants-list"].children;
  assert.equal(first.children[0].tag,"img");
  assert.equal(first.children[1].children[0].textContent,"Ana Pérez");
  assert.equal(first.children[1].children[1].textContent,"ana@example.com");
  assert.equal(second.children[1].children.length,1);
  assert.equal(second.children[0].textContent,"ÉG");
  ctx.render({participants:null,participant_profiles:null});
  assert.equal(nodes.participants.hidden,true);
  assert.equal(nodes["participants-list"].children.length,0);
  ctx.render({participants:Array(11).fill("Ana Pérez")});
  assert.equal(nodes.participants.open,true);
  ctx.render({participants:null});
  ctx.render({participants:Array(10).fill("Ana Pérez")});
  assert.equal(nodes.participants.open,true);
});

test("el detalle muestra las acciones y los participantes arriba del calendario", () => {
  assert.match(html, /id="event-title"[\s\S]*?id="share"[\s\S]*?id="personal"[\s\S]*?id="participants"[\s\S]*?class="event-calendar"/);
});

test("los códigos escritos a mano se normalizan y conservan los enlaces UUID", () => {
  const ctx = {
    URL, URLSearchParams,
    location:{href:"https://example.test/amigo-invisible/?s=abcdef-123456",search:"?s=abcdef-123456"}
  };
  runInNewContext(between('const root =','function whatsappUrl') + between('const params =','const dateFmt =') +
    "\nthis.links = {eventLink,invitation,invitationKey,normalizeDrawCode};",ctx);
  const {eventLink,invitation,invitationKey,normalizeDrawCode} = ctx.links;
  const legacy = "2f214674-e609-4b38-907f-ae1b5e499686";
  assert.equal(invitation,"ABCDEF123456");
  assert.equal(normalizeDrawCode(" abcd ef-123456 "),"ABCDEF123456");
  assert.equal(normalizeDrawCode("ABCDEF12345Z"),null);
  assert.equal(invitationKey(legacy),legacy);
  assert.equal(eventLink(invitation),"https://example.test/amigo-invisible/?s=ABCDEF123456");
  assert.equal(eventLink(legacy),"https://example.test/amigo-invisible/?sorteo="+legacy);
});

test("la invitación corta se resuelve antes de consultar el detalle", async () => {
  const {ctx,take} = fixture();
  ctx.current = "ABCDEF123456";
  const id = "2f214674-e609-4b38-907f-ae1b5e499686";
  const loading = ctx.interval.fn();
  take("list_page").resolve({rows:[],has_more:false});
  take("resolve_code").resolve(id);
  await flush();
  take("event_detail").resolve({});
  await loading;
  await flush();
  assert.equal(ctx.current,id);
});

test("el cierre debe ser posterior a hoy y anterior a la entrega", () => {
  const ctx = {};
  runInNewContext(between('function validCreateDates','el("mode").addEventListener') +
    "\nthis.valid = validCreateDates;",ctx);
  assert.equal(ctx.valid("2026-11-30","2026-12-01","2026-11-29"),true);
  assert.equal(ctx.valid("2026-11-29","2026-12-01","2026-11-29"),false);
  assert.equal(ctx.valid("2026-12-01","2026-12-01","2026-11-29"),false);
  assert.equal(ctx.valid("2026-12-02","2026-12-01","2026-11-29"),false);
  assert.equal(ctx.valid("","2026-12-01","2026-11-29"),false);
});

test("el sorteo directo abre el detalle modal con Mis sorteos detrás", () => {
  const {ctx,nodes,window} = fixture();
  ctx.current = "2f214674-e609-4b38-907f-ae1b5e499686";
  ctx.shown = {};
  window.hashchange();
  assert.equal(nodes.event.open,true);
  assert.equal(nodes.workspace.hidden,false);
  ctx.location.hash = "#history";
  window.hashchange();
  assert.equal(nodes.event.open,false);
  assert.equal(nodes.history.hidden,false);
});

test("la inscripción informa por separado los errores de nombre y celular", () => {
  const ctx = {};
  runInNewContext(between('  function enrollmentErrors','  function errorText') +
    "\nthis.validate = enrollmentErrors; this.field = enrollmentField;",ctx);
  assert.equal(ctx.validate("Pepa","123","bad").join(","),"phone,email");
  assert.equal(ctx.validate(" ","123456","test@example.org").join(","),"full-name");
  assert.equal(ctx.validate("Juana Pérez","+54 9 11 1234 5678","pepa@amigo-invisible.invalid").length,0);
  assert.equal(ctx.field({code:"23514",message:"members_phone_check"}),"phone");
  assert.equal(ctx.field({code:"P0001",message:"El cupo ya se completó."}),null);
});


test("la autoinscripción usa la identidad de la sesión y descarta una sesión que cambia", async () => {
  const ctx = {
    usernameDomain: "@amigo-invisible.invalid",
    accountUser: {id:"current",email:"PEPA@amigo-invisible.invalid",app_metadata:{amigo_auth:"username"}},
    currentUser: "current",
    profile: {display_name:"  Pepa   Ruiz ",contact_email:"pepa@example.org",avatar:"avatar"},
    profileLoad: Promise.resolve()
  };
  runInNewContext(between("  function enrollmentErrors","  function errorText") +
    between("  async function ownEnrollment","  function renderProfile") +
    "\nthis.enroll = ownEnrollment;",ctx);
  assert.deepEqual({...await ctx.enroll()},{
    name:"Pepa Ruiz",email:"pepa@amigo-invisible.invalid",phone:"",avatar:"avatar"
  });
  ctx.profile = null;
  assert.equal((await ctx.enroll()).name,"pepa");
  const pending = ctx.enroll();
  ctx.currentUser = "another";
  assert.equal(await pending,null);
});

test("crear y editar ofrecen Inscribirme junto a Agregar persona, sin formulario de autoinscripción", () => {
  for (const prefix of ["draft","manual-member"]) {
    const add = html.indexOf('id="' + prefix + '-add"');
    const self = html.indexOf('id="' + prefix + '-self"');
    const editor = html.indexOf('id="' + prefix + '-editor"');
    assert.ok(add >= 0 && add < self && self < editor);
  }
  assert.doesNotMatch(html,/<form id="join"/);
  assert.match(html,/<button id="join-submit" type="button">Inscribirme<\/button>/);
});

test("la portada pública mantiene un H1 estable y una sola ayuda antes de cargar la sesión",()=>{
  assert.match(html,/<section class="hero" aria-labelledby="hero-title">/);
  assert.match(html,/<h1 id="hero-title">Sorteo de amigo invisible online<\/h1>/);
  assert.match(html,/<p id="hero-tagline">Invitaciones, exclusiones y resultados privados.<\/p>/);
  assert.equal((html.match(/<dialog id="how-it-works"/g) || []).length,1);
  assert.doesNotMatch(html,/public-guide/);
  assert.match(html,/id="create-draw-guest" disabled/);
  assert.match(html,/id="join-code-guest" disabled/);
  const nodes = Object.fromEntries(["hero-title","hero-slide-title","hero-description","hero-scene","story-photo"]
    .map(id=>[id,{textContent:id==="hero-title"?"Sorteo de amigo invisible online":"",dataset:{}}]));
  const ctx={el:id=>nodes[id],document:{querySelectorAll:()=>[]},matchMedia:()=>({matches:true})};
  runInNewContext(between("const slides =","el(\"hero-prev\")") + "\nshowSlide(1);",ctx);
  assert.equal(nodes["hero-title"].textContent,"Sorteo de amigo invisible online");
  assert.equal(nodes["hero-slide-title"].textContent,"La invitación va al grupo");
  assert.doesNotMatch(app,/public-guide/);
});
