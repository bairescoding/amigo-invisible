const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {runInNewContext}=require("node:vm");
const {join}=require("node:path");
const app=readFileSync(join(__dirname,"../scripts/app.js"),"utf8");
const html=readFileSync(join(__dirname,"../index.html"),"utf8");
test("WhatsApp sin destinatario y con texto y enlace codificados",()=>{
 const calls=[]; const ctx={window:{open:(...args)=>calls.push(args)}};
 runInNewContext(app.slice(app.indexOf("function whatsappUrl("),app.indexOf("const siteMessage")),ctx);
 const url="https://example.org/fork/?s=ABC&x=1"; const message="Sorteo: Año nuevo";
 ctx.shareWhatsApp(message,url);
 const parsed=new URL(calls[0][0]);
 assert.equal(parsed.origin,"https://wa.me"); assert.equal(parsed.pathname,"/");
 assert.equal(parsed.searchParams.get("text"),message+"\n\n"+url);
 assert.deepEqual(calls[0].slice(1),["_blank","noopener,noreferrer"]);
});
test("los avisos comparten fechas y distinguen pendientes, resultados y nuevos sorteos", () => {
  const calls = [];
  const ctx = {localDate:()=> "2026-12-05",window:{open:url => calls.push(new URL(url).searchParams.get("text"))}};
  runInNewContext(app.slice(app.indexOf("function whatsappUrl("),app.indexOf("const siteMessage")) +
    app.slice(app.indexOf("function drawMailto("),app.indexOf("const dateFmt")),ctx);
  const link = "https://example.org/?s=DBEE045B3179";
  const pending = {title:"Fiesta",join_code:"DBEE045B3179",close:"2026-12-08",gift:"2026-12-20"};
  const drawn = {...pending,drawn:true,draw_date:"2026-12-05"};
  ctx.shareDrawWhatsApp(pending,link);
  ctx.shareDrawWhatsApp(drawn,link);
  ctx.shareDrawWhatsApp({...drawn,redrawn:true},link);
  ctx.shareDrawWhatsApp({...drawn,gift:"2026-12-05"},link);
  assert.equal(calls.length,3);
  assert.match(calls[0],/Cierre de inscripción: 8 de diciembre de 2026/);
  assert.match(calls[1],/Fecha del sorteo: 5 de diciembre de 2026/);
  assert.match(calls[2],/El sorteo se hizo de nuevo/);
  for (const call of calls) assert.match(call,/Entrega de regalos: 20 de diciembre de 2026/);
  const mail = new URL(ctx.drawMailto({...drawn,redrawn:true,emails:["a@example.org"]},link));
  assert.match(mail.searchParams.get("body"),/El sorteo se hizo de nuevo/);
  assert.match(mail.searchParams.get("body"),/Entrega de regalos: 20 de diciembre de 2026/);
});

test("accesos públicos y de invitación presentes",()=>{
 assert.equal((html.match(/id="whatsapp-site"/g) ?? []).length, 1);
 assert.match(html, /id="whatsapp-site"[^>]*aria-label="Compartir sitio por WhatsApp"/);
 assert.doesNotMatch(html, /id="whatsapp-(login|guest)"/);
 assert.match(html, /id="whatsapp-invite"/);
 assert.ok(app.includes("shareWhatsApp(siteMessage, root.href)"));
 assert.ok(app.includes("shareActions.append(share, whatsapp)"));
 assert.ok(app.includes("if (!shown?.owner || !current || isHistoricalNotice(shown)) return null;"));
 assert.ok(app.includes("shareDrawWhatsApp(event, link.href)"));
 assert.ok(app.includes('shareDrawWhatsApp(draw.event,draw.url)'));
 assert.match(html, /id="share-invite"[^\n]*gift-icon/);
 assert.doesNotMatch(html, /id="(?:invite|copy)"/);
});

const floatingShare = readFileSync(join(__dirname, "../scripts/floating-share.js"), "utf8");

function setupButton(storage = new Map(), reducedMotion = false) {
  const button = new EventTarget();
  const window = new EventTarget();
  const document = new EventTarget();
  const slides = [];
  window.matchMedia = () => ({matches:reducedMotion});
  button.animate = (frames, options) => {
    slides.push({frames, options});
    return {cancel() {}};
  };
  let shares = 0;
  let opacity = "1";
  window.getComputedStyle = () => ({opacity});
  let modal = false;
  document.documentElement = {clientWidth:360, clientHeight:600};
  document.querySelector = selector => selector === "dialog[open]" && modal;
  button.style = {};
  button.getBoundingClientRect = () => ({
    left:parseFloat(button.style.left ?? 288), top:parseFloat(button.style.top ?? 500),
    width:56, height:56
  });
  button.setPointerCapture = () => {};
  const attributes = new Map();
  button.setAttribute = (name, value) => attributes.set(name, value);
  button.removeAttribute = name => attributes.delete(name);
  button.hasAttribute = name => attributes.has(name);
  const localStorage = {getItem:key => storage.get(key) ?? null, setItem:(key,value) => storage.set(key,value)};
  runInNewContext(floatingShare.replace("export ", "") + "\nsetupFloatingShare(button, share);", {
    button, document, window, localStorage, location:{pathname:"/fork/"}, share:() => shares++
  });

  function send(type, props = {}) {
    const event = Object.assign(new Event(type, {cancelable:true}), props);
    button.dispatchEvent(event);
    return event;
  }

  function point(type, clientX, clientY, pointerType) {
    send(type, {clientX, clientY, pointerType, pointerId:1, isPrimary:true, button:0});
  }

  return {
    button, point, send, slides, shares:() => shares,
    setOpacity:value => { opacity = value; },
    showModal:() => { modal = true; },
    closeModal:() => { modal = false; document.dispatchEvent(new Event("close")); },
    resize:width => {
      document.documentElement.clientWidth = width;
      window.dispatchEvent(new Event("resize"));
    }
  };
}

test("mouse y touch distinguen el arrastre del clic y respetan los límites", () => {
  for (const pointerType of ["mouse", "touch"]) {
    const {button, point, send, shares} = setupButton();
    point("pointerdown", 305, 515, pointerType);
    assert.equal(button.hasAttribute("data-pressed"), true);
    point("pointermove", 308, 518, pointerType);
    point("pointerup", 308, 518, pointerType);
    assert.equal(button.hasAttribute("data-pressed"), false);
    send("click", {detail:1});
    assert.equal(shares(), 1);
    assert.equal(button.style.left, undefined);

    point("pointerdown", 305, 515, pointerType);
    point("pointermove", -40, 800, pointerType);
    point("pointerup", -40, 800, pointerType);
    send("click", {detail:1});
    assert.equal(shares(), 1);
    assert.equal(button.style.left, "8px");
    assert.equal(button.style.top, "536px");
    send("click", {detail:0});
    assert.equal(shares(), 2);
  }
});

test("las flechas mueven el botón y su posición se restaura al recargar y al cerrar un diálogo", () => {
  const storage = new Map();
  const first = setupButton(storage);
  assert.equal(first.send("keydown", {key:"ArrowLeft"}).defaultPrevented, true);
  assert.equal(first.button.style.left, "264px");

  const second = setupButton(storage);
  assert.equal(second.button.style.left, "264px");
  second.showModal();
  second.resize(220);
  assert.equal(second.button.style.left, "264px");
  second.closeModal();
  assert.equal(second.button.style.left, "156px");
  second.resize(360);
  assert.equal(second.button.style.left, "264px");
});


test("al soltar se guarda el borde lateral más cercano y se conserva la altura", () => {
  for (const [target, edge, left] of [[138, "left", 8], [258, "right", 296]]) {
    const storage = new Map();
    const {button, point, slides} = setupButton(storage);
    point("pointerdown", 305, 515, "mouse");
    point("pointermove", target + 17, 295, "mouse");
    assert.equal(button.style.left, target + "px");
    point("pointerup", target + 17, 295, "mouse");
    assert.equal(button.style.left, left + "px");
    assert.equal(button.style.top, "280px");
    assert.equal(slides[0].frames[0].transform, `translateX(${target - left}px)`);
    assert.equal(JSON.parse(storage.values().next().value).edge, edge);

    const restored = setupButton(storage);
    assert.equal(restored.button.style.left, left + "px");
    assert.equal(restored.button.style.top, "280px");
    restored.resize(480);
    assert.equal(restored.button.style.left, edge === "left" ? "8px" : "416px");
    assert.equal(restored.slides.length, 0);
  }
});

test("movimiento reducido acopla el botón sin animarlo y cancelar el gesto evita el deslizamiento", () => {
  const {button, point, slides} = setupButton(new Map(), true);
  point("pointerdown", 305, 515, "touch");
  point("pointermove", 155, 295, "touch");
  point("pointerup", 155, 295, "touch");
  assert.equal(button.style.left, "8px");
  assert.equal(slides.length, 0);

  point("pointerdown", 25, 295, "touch");
  point("pointermove", 155, 295, "touch");
  point("pointercancel", 155, 295, "touch");
  assert.equal(button.style.left, "138px");
});


test("el primer toque sobre el botón atenuado lo reactiva y el siguiente comparte", () => {
  const {button, point, send, shares, setOpacity} = setupButton();
  setOpacity("0.7");
  point("pointerdown", 305, 515, "touch");
  assert.equal(button.hasAttribute("data-pressed"), true);
  point("pointerup", 305, 515, "touch");
  send("click", {detail:1});
  assert.equal(shares(), 0);

  setOpacity("1");
  point("pointerdown", 305, 515, "touch");
  point("pointerup", 305, 515, "touch");
  send("click", {detail:2});
  assert.equal(shares(), 1);

  setOpacity("0.7");
  point("pointerdown", 305, 515, "mouse");
  point("pointerup", 305, 515, "mouse");
  send("click", {detail:1});
  send("click", {detail:0});
  assert.equal(shares(), 3);
});

