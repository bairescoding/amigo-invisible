import { InputValidationError, isInputValidation, fieldValidationMessage } from "./form-validation.js?v=1.18.33";
import { createErrorReporter, isConnectionError, errorDiagnostic } from "./error-support.js?v=1.18.51";
import { createNotifier } from "./notifications.js?v=1.18.34";
import { setupSupport } from "./support.js?v=1.19.0";
import { showLoading } from "./loading.js?v=1.19.0";
import { setupOpinion } from "./opinion.js?v=1.18.31";
import { setupDrawNotifications } from "./draw-notifications.js?v=1.18.27";
import { setupFloatingShare } from "./floating-share.js?v=1.8.2";
const el = id => document.getElementById(id);
const slides = [
  ["¿Y si jugamos al amigo invisible?","Armá un sorteo de regalos en familia o con amigos. Elegí la fecha y sumá al grupo.","gifts"],
  ["La invitación va al grupo","Compartí el código en el chat familiar o en el grupo de amigos para que todos se sumen.","draw"],
  ["Te tocó alguien que conocés","Descubrí en secreto a quién te tocó y elegí un regalo para sorprender a esa persona.","secret"],
  ["«¡Sabía que eras vos!»","Júntense a intercambiar los regalos y descubran quién fue el amigo invisible de cada uno.","party"]
];
let slideIndex = 0;
const slideButtons = [...document.querySelectorAll("[data-slide]")];
function showSlide(index) {
  slideIndex = (index + slides.length) % slides.length;
  const [title, description, scene] = slides[slideIndex];
  el("hero-slide-title").textContent = title;
  el("hero-description").textContent = description;
  el("hero-scene").dataset.scene = scene;
  el("story-photo").src = "./assets/story/" + scene + ".webp";
  slideButtons.forEach((button,i) => {
    if (i === slideIndex) button.setAttribute("aria-current","true");
    else button.removeAttribute("aria-current");
  });
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    for (const item of [el("hero-copy"),el("hero-scene")]) {
      item.getAnimations().forEach(animation => animation.cancel());
      item.animate([{opacity:.35,transform:"translateY(6px)"},{opacity:1,transform:"translateY(0)"}],
        {duration:230,easing:"ease-out"});
    }
  }
}
el("hero-prev").addEventListener("click",() => showSlide(slideIndex-1));
el("hero-next").addEventListener("click",() => showSlide(slideIndex+1));
slideButtons.forEach(button => button.addEventListener("click",() => showSlide(Number(button.dataset.slide))));
const hero = el("hero-title").closest(".hero");
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
let rotation;
function scheduleRotation() {
  clearInterval(rotation);
  if (!hero.hidden && !document.hidden && !motionPreference.matches && !hero.contains(document.activeElement)) {
    rotation = setInterval(() => showSlide(slideIndex + 1),5000);
  }
}
hero.addEventListener("focusin",scheduleRotation);
hero.addEventListener("focusout",() => queueMicrotask(scheduleRotation));
document.addEventListener("visibilitychange",scheduleRotation);
motionPreference.addEventListener("change",scheduleRotation);
let adminAllowed = null;
let supportUI;
let activeView;
let enterDrawList;
const quickNav = el("quick-nav");
const eventDialog = el("event");
const adminDialog = el("admin");
let eventFromList = false;
function showDrawView() {
  const hash = location.hash;
  const routes = ["#history","#create-panel","#workspace","#support"];
  if (adminAllowed) routes.push("#admin");
  const target = routes.includes(hash) ? hash : "#workspace";
  const showAdmin = signedIn && target === "#admin";

  el("admin-dashboard").hidden = !showAdmin;
  for (const id of ["workspace","history","create-panel","support"]) {
    el(id).hidden = !signedIn || target !== "#" + id;
  }
  if (!showAdmin && adminDialog.open) adminDialog.close();
  adminDialog.hidden = !showAdmin;
  const showEvent = !showAdmin && signedIn && shown && (eventFromList || !routes.includes(hash));
  if (showEvent && !eventDialog.open) eventDialog.showModal();
  if (!showEvent && eventDialog.open) eventDialog.close();
  if (signedIn && target !== activeView) supportUI?.show(target);
  const changed = target !== activeView;
  activeView = signedIn ? target : null;
  if (signedIn && changed) enterDrawList?.();
  for (const link of viewLinks) {
    if (signedIn && link.hash === target) link.setAttribute("aria-current","location");
    else link.removeAttribute("aria-current");
  }
}
const viewLinks = [...quickNav.querySelectorAll("a"), el("support-link"), el("admin-link")];
const viewFocus = {
  "#history":"history-title", "#workspace":"mine-title", "#support":"support-title",
  "#admin":"admin-dashboard-title", "#create-panel":"title"
};
let focusOnHash;

function explainAdminAccess() {
  if (location.hash !== "#admin") return;
  if (!signedIn) {
    feedback("Iniciá sesión con una cuenta administradora para abrir Administración.","info");
  } else if (adminAllowed === false) {
    history.replaceState(null,"","#workspace");
    feedback("Tu cuenta no tiene permisos para abrir Administración.","info");
  }
}

function syncHashView() {
  eventFromList = false;
  explainAdminAccess();
  showDrawView();
  if (focusOnHash === location.hash && activeView === location.hash) {
    el(viewFocus[activeView]).focus();
  }
  focusOnHash = null;
}

for (const link of viewLinks) {
  link.addEventListener("click",event => {
    if (event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    el("account-menu").open = false;
    focusOnHash = link.hash;
    if (location.hash === link.hash) syncHashView();
    else location.hash = link.hash;
  });
}
window.addEventListener("hashchange",syncHashView);
el("close-support").addEventListener("click",() => {
  focusOnHash = "#workspace";
  location.hash = "#workspace";
});
el("close-admin").addEventListener("click",() => adminDialog.close());
const root = new URL("./", location.href);
function whatsappUrl(message, url) {
  return "https://wa.me/?text=" + encodeURIComponent(message + "\n\n" + url);
}
function shareWhatsApp(message, url) {
  window.open(whatsappUrl(message, url), "_blank", "noopener,noreferrer");
}
function isHistoricalNotice(event) {
  return Boolean(event.historical || (event.drawn && event.gift && event.gift <= localDate()));
}
function drawNoticeLines(event) {
  const format = date => new Intl.DateTimeFormat("es-AR",{dateStyle:"long",timeZone:"UTC"}).format(new Date(date + "T00:00:00Z"));
  const lines = ["Amigo Invisible: " + event.title];
  if (event.drawn) {
    lines.push(event.redrawn ? "El sorteo se hizo de nuevo." : "El sorteo ya se realizó.");
    if (event.draw_date) lines.push("Fecha del sorteo: " + format(event.draw_date));
  } else {
    lines.push("El sorteo todavía está pendiente.");
    if (event.close) lines.push("Cierre de inscripción: " + format(event.close) + ". A partir de esa fecha se puede sortear.");
  }
  if (event.gift) lines.push("Entrega de regalos: " + format(event.gift));
  const code = event.join_code ?? event.notice_code ?? event.code;
  if (code) lines.push("Código del sorteo: " + code);
  lines.push(event.drawn ? "Iniciá sesión para ver en privado a quién te tocó." : "Ingresá a Amigo Invisible para ver el sorteo.");
  return lines;
}
function shareDrawWhatsApp(event, url) {
  if (isHistoricalNotice(event)) return;
  shareWhatsApp(drawNoticeLines(event).join("\n"), url);
}
const siteMessage = "¡Conocé Amigo Invisible! Organizá sorteos con tus amigos y familia.";
setupFloatingShare(el("whatsapp-site"), () => shareWhatsApp(siteMessage, root.href));
const params = new URLSearchParams(location.search);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
function normalizeDrawCode(value) {
  const code = (value ?? "").replace(/[\s-]/g,"").toUpperCase();
  return /^[0-9A-F]{12}$/.test(code) ? code : null;
}
function invitationKey(value) {
  return uuid.test(value ?? "") ? value : normalizeDrawCode(value);
}
const invitation = invitationKey(params.get("s") ?? params.get("sorteo"));
const eventLink = id => new URL((uuid.test(id) ? "?sorteo=" : "?s=") + id, root).href;
function drawMailto(info,link) {
  const to = info.emails.map(email => encodeURIComponent(email).replace("%40","@")).join(",");
  const topic = info.redrawn ? "Nuevo resultado" : info.drawn ? "Resultado" : "Aviso";
  const subject = topic + " de Amigo Invisible · " + info.title.replace(/\s+/g," ").trim();
  const body = [...drawNoticeLines(info),"Enlace: " + link].join("\r\n\r\n");
  return "mailto:" + to + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
}

const dateFmt = new Intl.DateTimeFormat("es-AR", {dateStyle:"medium", timeZone:"UTC"});
const ms = 86400000;
const dateTime = date => Date.parse(date + "T00:00:00Z");
const displayDate = date => dateFmt.format(dateTime(date));
const localDate = () => new Intl.DateTimeFormat("sv-SE", {
  timeZone:"America/Argentina/Buenos_Aires", year:"numeric", month:"2-digit", day:"2-digit"
}).format();
const daysBetween = (date,today) => Math.round((dateTime(date)-dateTime(today))/ms);
const until = (date,today) => {
  const days = daysBetween(date,today);
  if (days < 0) return displayDate(date) + " · Fecha cumplida";
  if (days === 0) return displayDate(date) + " · Hoy";
  return displayDate(date) + (days === 1 ? " · Falta 1 día" : " · Faltan " + days + " días");
};

const accountMenu = el("account-menu");
const profileDialog = el("profile-dialog");
el("open-profile").addEventListener("click",() => {
  accountMenu.open = false;

  profileDialog.showModal();
});
el("open-opinion").addEventListener("click",() => {
  accountMenu.open = false;
  accountMenu.querySelector("summary").focus();
});
el("close-profile").addEventListener("click",() => profileDialog.close());
profileDialog.addEventListener("close",() => {
  if (!accountMenu.hidden) accountMenu.querySelector("summary").focus();
});
document.addEventListener("click", event => {
  for (const menu of [accountMenu]) {
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  }
});
for (const menu of [accountMenu]) menu.addEventListener("keydown", event => {
  if (event.key !== "Escape" || !menu.open) return;
  event.preventDefault();
  menu.open = false;
  menu.querySelector("summary").focus();
});

const errorLocations = {
  "login-dialog":"Acceso o registro","join-code-dialog":"Ingreso por código","profile-dialog":"Mi cuenta",
  "opinion-dialog":"Opiniones","event":"Detalle del sorteo","admin":"Administración",
  "date-picker":"Selector de fechas","workspace":"Mis sorteos","history":"Histórico",
  "create-panel":"Crear sorteo","support":"Soporte","admin-dashboard":"Administración"
};
const loadedJsVersion = "1.19.0";
let reportError;
function reportVisibleError(message,dialog,error) {
  if (isInputValidation(error)) return;
  const screen = location.hash.slice(1);
  const area = dialog && Object.hasOwn(errorLocations,dialog.id) ? errorLocations[dialog.id]
    : signedIn && Object.hasOwn(errorLocations,screen) ? errorLocations[screen]
    : signedIn ? "Mis sorteos" : "Portada";
  reportError?.(errorDiagnostic(message,error,loadedJsVersion),area);
}
const feedback = createNotifier(el("site-notice"),reportVisibleError);
let invalidFieldPending = false;
document.addEventListener("invalid",event => {
  const field = event.target;
  if (!field.getClientRects().length) return;
  event.preventDefault();
  if (invalidFieldPending) return;
  invalidFieldPending = true;
  field.focus();
  feedback(fieldValidationMessage(field),"validation");
  queueMicrotask(() => { invalidFieldPending = false; });
},true);
const shiftDate = (date,days) => new Date(dateTime(date) + days * ms).toISOString().slice(0,10);
function validCreateDates(close,gift,today) {
  return Boolean(close && gift && close > today && close < gift);
}
function syncCapacity() {
  const linked = el("link-enrollment").checked;
  const fixed = !linked && el("mode").value === "fixed";
  el("manual-capacity").hidden = linked;
  el("cap-field").hidden = !fixed;
  el("cap").disabled = !fixed;
}
el("mode").addEventListener("change",syncCapacity);
el("link-enrollment").addEventListener("change",syncCapacity);
syncCapacity();

let current = invitation;
let signedIn = false;
let currentUser = null;
let shown = null;
const usernameDomain = "@amigo-invisible.invalid";

const loginDialog = el("login-dialog");
let registering = false;
function setLoginMode(createAccount) {
  registering = createAccount;
  el("login-title").textContent = createAccount ? "Crear una cuenta" : "Iniciar sesión";
  el("email-submit").textContent = createAccount ? "Registrarme" : "Iniciar sesión";
  el("auth-mode").textContent = createAccount ? "Ya tengo cuenta" : "Crear una cuenta";
  const password = el("login-password");
  password.value = "";
  password.autocomplete = createAccount ? "new-password" : "current-password";
  password.minLength = createAccount ? 4 : 0;
  setTemporaryPasswordMode(false);
  el("signup-name-field").hidden = !createAccount;
  const displayName = el("signup-name");
  displayName.disabled = !createAccount;
  displayName.required = createAccount;
  if (!createAccount) displayName.value = "";
  const repeat = el("repeat-password");
  repeat.value = "";
  repeat.setCustomValidity("");
  repeat.disabled = !createAccount;
  repeat.required = createAccount;
  el("repeat-password-field").hidden = !createAccount;
  el("login-email-help").hidden = createAccount;
  el("password-recovery-open").hidden = createAccount;
  const hint = el("password-policy-hint");
  hint.hidden = !createAccount;
  hint.textContent = createAccount ? "La contraseña debe cumplir la política de seguridad de la app. Máximo 72 bytes." : "";
}
function setTemporaryPasswordMode(active) {
  el("temporary-password-fields").hidden = !active;
  for (const id of ["temporary-new-password","temporary-repeat-password"]) {
    const field = el(id);
    field.disabled = !active;
    field.required = active;
    field.value = "";
  }
  if (active) {
    el("email-submit").textContent = "Cambiar contraseña e iniciar sesión";
    el("password-policy-hint").hidden = false;
    el("password-policy-hint").textContent = "La nueva contraseña debe cumplir la política de seguridad de la app. Máximo 72 bytes.";
  }
}
el("open-login").addEventListener("click",() => loginDialog.showModal());
const pendingCreateKey = "amigo-create-draw";
el("create-draw-guest").addEventListener("click",() => {
  sessionStorage.setItem(pendingCreateKey,"1");
  loginDialog.showModal();
});
el("close-login").addEventListener("click",() => loginDialog.close());
el("auth-mode").addEventListener("click",() => setLoginMode(!registering));
function validateRepeatedPassword() {
  const repeat = el("repeat-password");
  repeat.setCustomValidity(registering && repeat.value !== el("login-password").value
    ? "Las contraseñas no coinciden." : "");
  return repeat.reportValidity();
}
for (const field of ["login-password","repeat-password"]) {
  el(field).addEventListener("input",() => el("repeat-password").setCustomValidity(""));
}
loginDialog.addEventListener("close",() => {
  if (!signedIn) sessionStorage.removeItem(pendingCreateKey);
  el("login-form").reset();
  setLoginMode(false);
});
let backendConfigured = false;
let startupStage = "cargar_cliente";
let reportSession = null;
try {
  const {supabaseUrl, supabasePublishableKey} = await import("../config.js");
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(supabaseUrl) ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(supabasePublishableKey) ||
      supabasePublishableKey === "sb_publishable_REEMPLAZAR") {
    throw new Error("Configuración de Supabase incompleta");
  }
  backendConfigured = true;
  reportError = createErrorReporter({
    url:supabaseUrl,key:supabasePublishableKey,getSession:() => reportSession,
    getVersion:() => el("site-version").textContent.trim(),
    onCreated:user => { if (user === currentUser) void refreshSupportCount(); }
  });
  const {createClient} = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm");
  const client = createClient(
    supabaseUrl,
    supabasePublishableKey,
    { auth: { flowType: "pkce", detectSessionInUrl: true } }
  );
  const sessionReads = new Set([
    "event_detail","feedback_next","is_admin","list_page","notification_page",
    "panel_page","resolve_code","support_open_count"
  ]);
  let sessionRevision = 0;
  let sessionCheck;

  function readSession() {
    if (!sessionCheck) {
      const pending = client.auth.getSession().finally(() => {
        if (sessionCheck === pending) sessionCheck = null;
      });
      sessionCheck = pending;
    }
    return sessionCheck;
  }

  async function readWithSession(request,operation) {
    const user = currentUser;
    const revision = sessionRevision;
    for (let attempt = 0; attempt < 2; attempt++) {
      const {data,error} = await readSession();
      if (user !== currentUser || revision !== sessionRevision) return;
      if (error && error.name !== "AuthSessionMissingError") {
        throw Object.assign(error,{operation});
      }
      const session = data?.session;
      if (!session?.access_token || session.user?.id !== user) {
        endSession();
        return;
      }

      const result = await request().setHeader("Authorization","Bearer " + session.access_token);
      if (user !== currentUser || revision !== sessionRevision) return;
      if (result.status === 401 && attempt === 0) continue;
      if (result.error) throw Object.assign(result.error,{operation});
      return result.data;
    }
  }

  const rpc = async (name,args) => {
    const operation = "rpc_" + name;
    const request = () => client.rpc("amigo_" + name,args);
    if (currentUser && sessionReads.has(name)) return readWithSession(request,operation);
    const {data,error} = await request();
    if (error) throw Object.assign(error,{operation});
    return data;
  };

  const supportLink = el("support-link");
  const supportCount = el("support-count");
  let countRevision = 0;
  function showSupportCount(count) {
    supportCount.hidden = count === 0;
    supportCount.textContent = count > 99 ? "99+" : String(count);
    const label = count === 0 ? "Soporte" : "Soporte · " + count + (count === 1 ? " pedido abierto" : " pedidos abiertos");
    supportLink.setAttribute("aria-label",label);
    supportLink.title = label;
  }
  async function refreshSupportCount() {
    const user = currentUser;
    if (!user) return;
    const revision = ++countRevision;
    try {
      const count = await rpc("support_open_count");
      if (user === currentUser && revision === countRevision) showSupportCount(count);
    } catch {
      // Un error del contador no genera otro aviso de soporte.
    }
  }
  startupStage = "preparar_interfaz";
  const drawNotifications = setupDrawNotifications({rpc,getUser:() => currentUser,eventLink,errorText});
  const opinion = setupOpinion({rpc,getUser:() => currentUser,notify:feedback,errorText,reportVisibleError});

  const calendarFormat = new Intl.DateTimeFormat("es-AR", {month:"long", year:"numeric", timeZone:"UTC"});
  function calendarMonthLabel(month) {
    const label = calendarFormat.formatToParts(month)
      .filter(part => part.type === "month" || part.type === "year")
      .map(part => part.value).join(" ");
    return label[0].toLocaleUpperCase("es-AR") + label.slice(1);
  }

  function calendarRows(month,renderDay) {
    const monthKey = month.toISOString().slice(0,7);
    const offset = (month.getUTCDay() + 6) % 7;
    const rows = [];
    for (let index = 0; ; index++) {
      const day = new Date(month);
      day.setUTCDate(index - offset + 1);
      const date = day.toISOString().slice(0,10);
      if (index % 7 === 0) {
        if (date.slice(0,7) > monthKey) break;
        rows.push(document.createElement("tr"));
      }
      const cell = document.createElement("td");
      rows.at(-1).append(cell);
      if (date.slice(0,7) !== monthKey) continue;
      renderDay(cell,date,day);
    }
    return rows;
  }

  let calendarMonth = null;

  function renderEventCalendar(event, step = 0) {
    calendarMonth ??= (event.today < event.close ? event.close :
      event.today > event.gift ? event.gift : event.today).slice(0,7);
    const month = new Date(dateTime(calendarMonth + "-01"));
    month.setUTCMonth(month.getUTCMonth() + step);
    calendarMonth = month.toISOString().slice(0,7);
    el("calendar-month").textContent = calendarMonthLabel(month);

    const milestones = [
      [event.close,"◷","Cierre de inscripción","close"],
      [event.draw_date ?? (event.drawn ? null : event.close),"↻",
        event.drawn ? "Sorteo realizado" : "Primera fecha posible para sortear","draw"],
      [event.gift,"✦","Entrega del regalo","gift"]
    ];
    const rows = calendarRows(month,(cell,date,day) => {
      if (date >= event.close && date <= event.gift) {
        cell.className = "calendar-in-range";
        if (date === event.close) cell.classList.add("calendar-range-start");
        if (date === event.gift) cell.classList.add("calendar-range-end");
      }
      const number = document.createElement("time");
      number.dateTime = date;
      number.textContent = day.getUTCDate();
      if (date === event.today) number.setAttribute("aria-current","date");
      cell.append(number);
      for (const [,icon,label,kind] of milestones.filter(([when]) => when === date)) {
        const marker = document.createElement("span");
        marker.className = "calendar-marker calendar-" + kind;
        marker.title = label;
        marker.setAttribute("role","img");
        marker.setAttribute("aria-label",label);
        marker.textContent = icon;
        cell.append(marker);
      }
    });
    el("calendar-days").replaceChildren(...rows);
  }
  for (const [id,step] of [["calendar-prev",-1],["calendar-next",1]]) {
    el(id).addEventListener("click",() => {
      if (shown) renderEventCalendar(shown,step);
    });
  }

  const datePicker = el("date-picker");
  const createDateFields = {
    gift: {input:"gift", button:"gift-pick", label:"gift-label", value:"gift-value"},
    close: {input:"close-date", button:"close-pick", label:"close-label", value:"close-value"}
  };
  let editingDate;
  let pickerMonth;
  function showDatePicker(step = 0) {
    const field = createDateFields[editingDate];
    const today = localDate();
    const close = el("close-date").value;
    const gift = el("gift").value;
    const min = editingDate === "close" ? shiftDate(today,1) :
      shiftDate(close > today ? close : today,close > today ? 1 : 2);
    const max = editingDate === "close" && gift ? shiftDate(gift,-1) : null;
    const selected = el(field.input).value;
    pickerMonth ??= (selected >= min && (!max || selected <= max) ? selected : min).slice(0,7);
    const month = new Date(dateTime(pickerMonth + "-01"));
    month.setUTCMonth(month.getUTCMonth() + step);
    pickerMonth = month.toISOString().slice(0,7);
    el("date-picker-month").textContent = calendarMonthLabel(month);
    el("date-picker-prev").disabled = pickerMonth <= min.slice(0,7);
    el("date-picker-next").disabled = Boolean(max && pickerMonth >= max.slice(0,7));
    el("date-picker-clear").hidden = !selected;
    const rows = calendarRows(month,(cell,date,day) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "calendar-day secondary";
      button.textContent = day.getUTCDate();
      button.setAttribute("aria-label",displayDate(date));
      button.setAttribute("aria-pressed",String(date === selected));
      button.disabled = date < min || Boolean(max && date > max);
      if (close && gift && date >= close && date <= gift) cell.className = "calendar-in-range";
      button.addEventListener("click",() => saveCreateDate(date));
      cell.append(button);
    });
    el("date-picker-days").replaceChildren(...rows);
  }

  function saveCreateDate(date) {
    const field = createDateFields[editingDate];
    el(field.input).value = date;
    el(field.value).textContent = date ? displayDate(date) : "Elegir fecha";
    datePicker.close();
    el(field.button).focus();
  }
  for (const [key,field] of Object.entries(createDateFields)) {
    el(field.button).addEventListener("click",() => {
      editingDate = key;
      pickerMonth = null;
      el("date-picker-title").textContent = el(field.label).textContent;
      showDatePicker();
      datePicker.showModal();
    });
  }
  el("date-picker-prev").addEventListener("click",() => showDatePicker(-1));
  el("date-picker-next").addEventListener("click",() => showDatePicker(1));
  el("date-picker-cancel").addEventListener("click",() => datePicker.close());
  el("date-picker-clear").addEventListener("click",() => saveCreateDate(""));

  function peopleEditor(prefix,listId,{save,remove}) {
    const field = name => el(prefix + "-" + name);
    const editor = field("editor");
    const add = field("add");
    const removeButton = field("remove");
    const self = field("self");
    const keys = ["email","name","phone"];
    let selected = null;
    let saving = false;
    let editorRevision = 0;

    function reset() {
      editorRevision++;
      selected = null;
      for (const key of keys) field(key).value = "";
      removeButton.hidden = true;
      editor.hidden = true;
      add.setAttribute("aria-expanded","false");
    }

    function open(person = null) {
      if (saving) return;
      selected = person;
      for (const key of keys) field(key).value = person?.[key] ?? "";
      removeButton.hidden = !person;
      editor.hidden = false;
      add.setAttribute("aria-expanded","true");
      field("email").focus();
    }

    function setEnrolled(enrolled) {
      self.hidden = enrolled;
    }

    function render(people) {
      el(listId).replaceChildren(...people.map(person => {
        const item = document.createElement("li");
        const card = document.createElement("button");
        card.type = "button";
        card.className = "secondary participant-editor-card";
        const displayName = person.display_name ?? person.name;
        const label = participantLabel(displayName,person.display_email);
        card.setAttribute("aria-label","Editar a " + displayName);
        card.setAttribute("aria-controls",editor.id);
        if (person.editable === false) {
          const identity = document.createElement("span");
          identity.className = "participant-editor-card";
          identity.append(participantAvatar(displayName,person.avatar),label);
          item.append(identity);
          return item;
        }
        card.append(participantAvatar(displayName,person.avatar),label);
        card.addEventListener("click",() => open(person));
        item.append(card);
        return item;
      }));
    }

    async function run(button,work) {
      if (saving) return;
      saving = true;
      try {
        await action(button,async () => {
          const active = selected;
          await work();
          if (!editor.hidden && active === selected) {
            reset();
            add.focus();
          }
        });
      } finally {
        saving = false;
      }
    }

    add.addEventListener("click",() => open());
    self.addEventListener("click",() => {
      if (saving) return;
      if (!editor.hidden) {
        feedback("Confirmá o cancelá la persona que estás cargando antes de inscribirte.","validation");
        return;
      }
      const revision = editorRevision;
      return run(self,async () => {
        const person = await ownEnrollment();
        if (person && revision === editorRevision) await save(null,person,true);
      });
    });
    field("cancel").addEventListener("click",() => {
      if (saving) return;
      reset();
      add.focus();
    });
    field("save").addEventListener("click",() => run(field("save"),async () => {
      const name = field("name").value.trim().replace(/\s+/g," ");
      const email = field("email").value.trim().toLowerCase();
      const phone = field("phone").value.trim();
      const errors = enrollmentErrors(name,phone,email).filter(key => key !== "phone" || phone);
      if (errors.length || (email.endsWith(".invalid") && email !== selected?.email)) {
        throw new InputValidationError(enrollmentMessages[errors[0] ?? "email"]);
      }
      await save(selected,{name,email,phone});
    }));
    removeButton.addEventListener("click",() => {
      const person = selected;
      if (saving || !person || !confirm("¿Eliminar a " + (person.display_name ?? person.name) + " de la lista?")) return;
      return run(removeButton,() => remove(person));
    });
    editor.addEventListener("keydown",event => {
      if (event.key !== "Enter" || event.target.tagName !== "INPUT") return;
      event.preventDefault();
      field("save").click();
    });
    return {render,reset,setEnrolled,isSaving:() => saving,hasPending:() => !editor.hidden};
  }

  const draftPeople = [];
  const draftEditor = peopleEditor("draft","draft-people",{
    save(person,data,selfEnrollment = false) {
      if (draftPeople.some(item => item !== person && item.email === data.email)) {
        throw new InputValidationError("Ese correo ya está en la lista.");
      }
      if (person) Object.assign(person,data);
      else draftPeople.push(data);
      renderDraftPeople();
      if (selfEnrollment) feedback("Te agregaste a la lista. La inscripción se guarda al crear el sorteo.","success");
    },
    remove(person) {
      draftPeople.splice(draftPeople.indexOf(person),1);
      renderDraftPeople();
    }
  });

  function renderDraftPeople() {
    draftEditor.render(draftPeople);
    draftEditor.setEnrolled(draftPeople.some(person => person.email === accountUser?.email?.toLowerCase()));
  }

  const manualPanel = el("manual-members");
  let manualEvent = null;
  const manualEditor = peopleEditor("manual-member","manual-member-list",{
    async save(person,{name,email,phone},selfEnrollment = false) {
      const id = manualEvent;
      await rpc("save_manual_member",{p_event:id,p_member:person?.id ?? null,p_name:name,p_email:email,p_phone:phone});
      if (manualEvent !== id || current !== id) return;
      await Promise.all([loadEvent(),loadMine()]);
      feedback(selfEnrollment ? "Inscripción confirmada." : person ? "Participante actualizado." : "Participante agregado.","success");
    },
    async remove(person) {
      const id = manualEvent;
      await rpc("remove_manual_member",{p_event:id,p_member:person.id});
      if (manualEvent !== id || current !== id) return;
      await Promise.all([loadEvent(),loadMine()]);
      feedback("Participante eliminado.","success");
    }
  });

  function renderManualMembers(event) {
    const canManage = Boolean(event?.owner && event.can_add);
    const nextEvent = canManage ? current : null;
    if (nextEvent !== manualEvent) {
      manualEditor.reset();
      manualPanel.open = true;
      manualEvent = nextEvent;
    }
    manualPanel.hidden = !canManage;
    manualEditor.setEnrolled(Boolean(event?.joined));
    if (canManage) el("manual-members-title").textContent = `Participantes (${event.total})`;
    manualEditor.render(canManage ? event.manual_members ?? [] : []);
  }

  function eventMilestoneStatuses(event) {
    const pending = daysBetween(event.close,event.today);
    const draw = event.drawn
      ? "Sorteo realizado" + (event.draw_date ? " · " + displayDate(event.draw_date) : "")
      : pending > 0 ? "Pendiente · " + until(event.close,event.today)
      : event.total < 2 ? "Pendiente · se requieren dos personas" : "Pendiente de realizar";
    return {
      close: (event.open ? "Inscripción abierta" : "Inscripción cerrada") + " · " + until(event.close,event.today),
      draw,
      historical: event.drawn && event.gift <= event.today
    };
  }

  function renderParticipants(event) {
    const participants = event.participant_profiles ?? event.participants?.map(name => ({name}));
    const list = el("participants");
    if (list.hidden && Array.isArray(participants)) list.open = true;
    list.hidden = !Array.isArray(participants) || Boolean(event.owner && event.can_add);
    el("participants-title").textContent = "Participantes" + (participants ? " (" + participants.length + ")" : "");
    el("participants-empty").hidden = participants?.length !== 0;
    el("participants-list").replaceChildren(...(participants ?? []).map(({name,avatar,email}) => {
      const item = document.createElement("li");
      item.append(participantAvatar(name,avatar),participantLabel(name,email));
      return item;
    }));
  }

  function participantLabel(name,email) {
    const label = document.createElement("span");
    label.className = "participant-label";
    const title = document.createElement("span");
    title.textContent = name;
    label.append(title);
    if (email) {
      const address = document.createElement("small");
      address.className = "participant-email";
      address.textContent = email;
      label.append(address);
    }
    return label;
  }

  function participantAvatar(name,avatar) {
    const initials = document.createElement("span");
    initials.className = "participant-avatar";
    initials.textContent = name.trim().split(/\s+/).slice(0,2)
      .map(word => Array.from(word)[0]).join("").toLocaleUpperCase("es-AR") || "?";
    initials.setAttribute("aria-hidden","true");
    if (avatar) {
      const image = document.createElement("img");
      image.className = "participant-avatar";
      image.alt = "";
      image.loading = "lazy";
      image.addEventListener("error",() => image.replaceWith(initials),{once:true});
      image.src = avatar;
      return image;
    }
    return initials;
  }

  function render(event) {
    const previousRecipient = shown?.recipient;
    const changedDraw = shown?.draw_version !== event.draw_version;
    if (changedDraw) closeReveal();
    renderEventCalendar(event);
    shown = event;
    el("event-title").textContent = event.title;
    const statuses = eventMilestoneStatuses(event);
    el("close-status").textContent = statuses.close;
    el("draw-status").textContent = statuses.draw;
    el("gift-status").textContent = until(event.gift,event.today);
    el("event-historical").hidden = !statuses.historical;
    el("delete-draw").hidden = !event.owner || statuses.historical;
    el("draw-actions").hidden = !(event.can_draw || event.can_redraw || !el("delete-draw").hidden);
    if (el("delete-draw").hidden) resetDeleteDraw();
    const count = event.capacity ? event.total + " de " + event.capacity : String(event.total);
    el("enrollment").textContent = (event.joined ? "Ya estás inscripto. " : "") +
      (event.open ? "Inscripción abierta" : "Inscripción cerrada") + " · " + count + " inscriptos";
    renderParticipants(event);
    const canChooseExclusions = event.joined && !event.drawn && event.total >= 3;
    el("draw-exclusion-actions").hidden = !canChooseExclusions;
    if (!canChooseExclusions) closeExclusions();
    el("share").hidden = !event.owner || statuses.historical;
    const inviteCode = event.join_code ?? event.notice_code;
    el("invite-code-line").hidden = !inviteCode;
    el("invite-code").textContent = inviteCode ?? "";
    el("run").hidden = !event.can_draw;
    el("redraw").hidden = !event.can_redraw;
    if (changedDraw || !event.can_redraw) resetRedraw();
    renderManualMembers(event);
    el("join").hidden = !(!event.owner && event.link_enrollment !== false && event.open && !event.joined && event.email);
    el("personal").hidden = !event.recipient;
    if (changedDraw || previousRecipient !== event.recipient || !el("personal").firstChild) {
      el("personal").replaceChildren(...(event.recipient ? [revealControl(current,event.drawn && event.gift > event.today,event.draw_version)] : []));
    }
    el("all").hidden = !event.pairs;
    el("pairs").replaceChildren(...(event.pairs ?? []).map(([giver,receiver]) => {
      const li = document.createElement("li");
      li.textContent = giver + " → " + receiver;
      return li;
    }));
    showDrawView();
  }

  let eventRequest = 0;

  async function loadEvent() {
    const id = current;
    const user = currentUser;
    if (!signedIn || !id) return;
    const request = ++eventRequest;
    const eventId = uuid.test(id) ? id : await rpc("resolve_code",{p_code:id});
    if (request !== eventRequest || !signedIn || current !== id || currentUser !== user) return;
    if (!eventId) throw new InputValidationError("No encontramos un sorteo con ese código.");
    const event = await rpc("event_detail",{p_event:eventId});
    if (request !== eventRequest || !signedIn || current !== id || currentUser !== user) return;
    current = eventId;
    if (event.join_code && !eventFromList) {
      const url = new URL(eventLink(event.join_code));
      url.hash = location.hash;
      if (url.href !== location.href) history.replaceState(null,"",url.href);
    }
    render(event);
  }
  const svgIcon = paths => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");
    svg.setAttribute("aria-hidden","true");
    for (const d of paths) {
      const path = document.createElementNS(svg.namespaceURI,"path");
      path.setAttribute("d",d);
      svg.append(path);
    }
    return svg;
  };

  let closeReveal = () => {};

  function celebrate() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
    const rain = document.createElement("div");
    rain.className = "confetti-rain";
    rain.setAttribute("aria-hidden","true");
    const colors = ["#4fa9eb","#f5bf4e","#fff","#184e83","#a7ddff"];
    for (let i=0;i<45;i++) {
      const piece = document.createElement("i");
      piece.style.setProperty("--x",Math.random()*100+"%");
      piece.style.setProperty("--delay",Math.random()*-4+"s");
      piece.style.setProperty("--duration",2.6+Math.random()*1.9+"s");
      piece.style.setProperty("--drift",(Math.random()-.5)*15+"vw");
      piece.style.setProperty("--confetti-color",colors[i%colors.length]);
      rain.append(piece);
    }
    (eventDialog.open ? eventDialog : document.body).append(rain);
    return rain;
  }

  const seenAssignments = new Set();
  function revealControl(eventId, highlight, version) {
    const seenKey = "amigo-assignment-seen:" + currentUser + ":" + eventId + (version ? ":" + version : "");
    let seen = seenAssignments.has(seenKey);
    try { seen ||= localStorage.getItem(seenKey) === "1"; } catch {}

    const box = document.createElement("div");
    box.className = "gift-secret";
    const eye = document.createElement("button");
    eye.type = "button";
    eye.className = "secondary gift-reveal-button";
    if (highlight && !seen) eye.dataset.unseenAssignment = seenKey;
    eye.append(svgIcon(["M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z","M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"]),"Presioná acá para ver quién te tocó");
    const caption = document.createElement("div");
    caption.className = "secret-name";
    caption.setAttribute("role","status");
    eye.addEventListener("click",async () => {
      closeReveal();
      const user = currentUser;
      let active = true;
      let timer;
      let rain;
      closeReveal = () => {
        active = false;
        clearTimeout(timer);
        rain?.remove();
        caption.replaceChildren();
        box.classList.remove("is-revealed");
        eye.disabled = false;
        eye.hidden = false;
        closeReveal = () => {};
      };
      eye.disabled = true;
      caption.textContent = "Abriendo…";
      try {
        const recipient = await rpc("recipient",{p_event:eventId});
        if (!active || currentUser !== user || !box.isConnected || box.closest("[hidden]")) {
          if (active) closeReveal();
          return;
        }
        if (!recipient?.name) throw new Error("Asignación no disponible");
        seenAssignments.add(seenKey);
        try { localStorage.setItem(seenKey,"1"); } catch {}
        for (const button of document.querySelectorAll("[data-unseen-assignment]")) {
          if (button.dataset.unseenAssignment === seenKey) delete button.dataset.unseenAssignment;
        }
        const avatar = document.createElement(recipient.avatar ? "img" : "span");
        avatar.className = "recipient-avatar";
        if (recipient.avatar) {
          avatar.src = recipient.avatar;
          avatar.alt = "";
        } else {
          avatar.textContent = Array.from(recipient.name.trim())[0]?.toLocaleUpperCase("es-AR") || "♥";
          avatar.setAttribute("aria-hidden","true");
        }
        const text = document.createElement("div");
        const label = document.createElement("span");
        label.textContent = "Te toca regalarle a";
        const name = document.createElement("strong");
        name.textContent = recipient.name;
        text.append(label,name);
        caption.replaceChildren(avatar,text);
        box.classList.add("is-revealed");
        eye.hidden = true;
        rain = celebrate();
        timer = setTimeout(() => closeReveal(),10000);
      } catch (error) {
        if (!active) return;
        closeReveal();
        feedback("No pudimos mostrar la asignación. Volvé a intentar.","error",error);
      }
    });
    box.append(eye,caption);
    return box;
  }

  window.addEventListener("hashchange",() => closeReveal());
  document.addEventListener("visibilitychange",() => { if (document.hidden) closeReveal(); });

  function dismissEvent() {
    closeExclusions();
    closeReveal();
    if (!eventFromList) history.replaceState(null,"",new URL("#workspace",root));
    eventFromList = false;
    current = null;
    shown = null;
    renderManualMembers(null);
    calendarMonth = null;
    eventRequest++;
    resetDeleteDraw();
    el("participants").hidden = true;
    el("join").hidden = true;
    feedback("");
    showDrawView();
  }

  function resetDeleteDraw() {
    el("delete-draw-form").reset();
    el("delete-draw-form").hidden = true;
    el("delete-draw").setAttribute("aria-expanded","false");
  }

  el("delete-draw").addEventListener("click",() => {
    if (!shown?.owner || isHistoricalNotice(shown)) return;
    resetRedraw();
    el("delete-draw-form").hidden = false;
    el("delete-draw").setAttribute("aria-expanded","true");
    el("delete-draw-confirm").focus();
  });
  el("cancel-delete-draw").addEventListener("click",() => {
    resetDeleteDraw();
    el("delete-draw").focus();
  });
  el("delete-draw-form").addEventListener("submit",event => {
    event.preventDefault();
    const id = current;
    const confirmation = el("delete-draw-confirm").value;
    if (!id || !shown?.owner || isHistoricalNotice(shown) || confirmation !== "ELIMINAR") return;
    action(event.submitter,async () => {
      await rpc("delete_event",{p_event:id,p_confirmation:confirmation});
      if (current === id) dismissEvent();
      await loadMine();
      feedback("Sorteo eliminado.","success");
    });
  });
  el("close-event").addEventListener("click",dismissEvent);
  eventDialog.addEventListener("cancel",event => {
    event.preventDefault();
    dismissEvent();
  });

  function setupDrawShare(button,getDraw) {
    button.append(svgIcon(["M12 15V3m-4 4 4-4 4 4","M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"]));
    button.addEventListener("click",async () => {
      const draw = getDraw();
      if (!draw || isHistoricalNotice(draw.event)) return;
      const {event,url} = draw;
      try {
        if (navigator.share) await navigator.share({title:event.title,url});
        else {
          await navigator.clipboard.writeText(url);
          feedback("Enlace copiado.","success");
        }
      } catch (error) {
        if (error.name !== "AbortError") feedback("No pudimos compartir el enlace.","error");
      }
    });
  }

  function drawCard(event) {
    const card = document.createElement("li");
    card.className = "gift-card";
    const heading = document.createElement("h3");
    const link = document.createElement("a");
    link.href = eventLink(event.join_code ?? event.notice_code ?? event.id);
    link.textContent = event.title;
    heading.append(link);
    link.addEventListener("click",click => {
      if (click.defaultPrevented || click.button !== 0 || click.metaKey || click.ctrlKey ||
          click.shiftKey || click.altKey) return;
      click.preventDefault();
      closeReveal();
      closeExclusions();
      feedback("");
      current = event.id;
      shown = null;
      renderManualMembers(null);
      calendarMonth = null;
      el("participants").hidden = true;
      eventFromList = true;
      const stopLoading = showLoading(header,"Abriendo sorteo…");
      loadEvent().catch(problem => showProblem(problem)).finally(stopLoading);
      void opinion.check();
    });

    const share = document.createElement("button");
    share.type = "button";
    share.className = "secondary gift-icon";
    share.setAttribute("aria-label","Compartir enlace de " + event.title);
    setupDrawShare(share,() => ({event,url:link.href}));

    const header = document.createElement("div");
    header.className = "gift-card-heading";
    const whatsapp = document.createElement("button");
    whatsapp.type = "button";
    whatsapp.className = "secondary gift-icon whatsapp-share";
    whatsapp.setAttribute("aria-label", "Compartir por WhatsApp: " + event.title);
    whatsapp.title = "Compartir por WhatsApp";
    whatsapp.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.7 15L2 22l5.2-1.3A10 10 0 1 0 12 2zm0 2a8 8 0 0 1 0 16 8 8 0 0 1-4.4-1.3l-2.8.7.7-2.8A8 8 0 0 1 12 4zm-3 3c-.5 0-1.5.7-1.5 2.1 0 2.8 3.6 6.5 6.8 7.2 1.4.3 2.7-.6 2.9-1.5.1-.5 0-.7-.4-.9l-2-1c-.4-.2-.6 0-.9.4l-.6.7c-1.5-.6-2.8-1.8-3.5-3.2l.6-.7c.2-.3.3-.5.1-.9l-.9-2c-.1-.2-.3-.2-.6-.2z"/></svg>';
    whatsapp.addEventListener("click", () => shareDrawWhatsApp(event, link.href));
    const shareActions = document.createElement("div");
    shareActions.className = "gift-share-actions";
    shareActions.append(share, whatsapp);
    if (event.owner) {
      const email = document.createElement("button");
      email.type = "button";
      email.className = "secondary gift-icon";
      email.setAttribute("aria-label","Avisar por correo: " + event.title);
      email.title = "Avisar por correo";
      email.append(svgIcon(["M3 5h18v14H3z","m3 6 9 7 9-7"]));
      email.addEventListener("click",() => openDrawEmail(event,event.id,email));
      shareActions.append(email);
    }
    header.append(heading);
    if ((event.owner || event.link_enrollment !== false) && !isHistoricalNotice(event)) header.append(shareActions);
    const badges = document.createElement("ul");
    badges.className = "gift-card-status";
    const statuses = [
      [event.open ? "Inscripción abierta" : "Inscripción cerrada", event.open ? "open" : "closed",event.open ? "◷" : "⌑"],
      [event.drawn ? "Sorteo realizado" : "Sorteo pendiente",event.drawn ? "done" : "pending",event.drawn ? "✓" : "↻"],
      [event.gift && event.today ? until(event.gift,event.today) : "Fecha de entrega","date","✦"]
    ];
    if (Number.isInteger(event.total) && event.total >= 0) {
      const people = svgIcon(["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3-3.9a4 4 0 0 1 0 7.8"]);
      const count = event.total + (event.total === 1 ? " inscripto" : " inscriptos");
      statuses.splice(1,0,[event.open ? count : "Total de inscriptos · " + event.total,"enrollment",people]);
    }
    for (const [label,kind,symbol] of statuses) {
      const badge = document.createElement("li");
      badge.dataset.kind = kind;
      const mark = document.createElement("span");
      mark.className = "badge-icon";
      mark.setAttribute("aria-hidden","true");
      mark.append(symbol);
      badge.append(mark,label);
      badges.append(badge);
    }
    card.append(header,badges);
    if (event.has_recipient) card.append(revealControl(event.id,event.drawn && !event.historical,event.draw_version));
    return card;
  }

  let listVersion = "";
  let listRequest = 0;

  const drawViews = ["workspace","history","support"];
  const pageSize = 20;
  let drawOffset = 0;
  let changingPage = false;

  async function loadMine(offset = drawOffset) {
    const view = activeView?.slice(1);
    if (!signedIn || !drawViews.includes(view)) return;
    const user = currentUser;
    const request = ++listRequest;
    const isCurrent = () => request === listRequest && currentUser === user &&
      signedIn && activeView === "#" + view;
    let page;
    try {
      page = await rpc("list_page",{p_view:view,p_offset:offset});
    } catch (error) {
      if (isCurrent()) throw error;
      return;
    }
    if (!isCurrent()) return;
    const {rows,has_more} = page;
    if (!rows.length && offset) return loadMine(0);
    drawOffset = offset;
    el(view+"-draw-pages").hidden = !offset && !has_more;
    el(view+"-draw-prev").disabled = !offset;
    el(view+"-draw-next").disabled = !has_more;
    const version = JSON.stringify([view,offset,rows]);
    if (version === listVersion) return;
    listVersion = version;
    if (view === "support") {
      supportUI.events(rows,current,offset);
      return;
    }
    closeReveal();
    const history = view === "history";
    el(history ? "history-empty" : "mine-empty").hidden = rows.length !== 0;
    el(history ? "past" : "mine").replaceChildren(...rows.map(drawCard));
  }

  enterDrawList = () => {
    drawOffset = 0;
    changingPage = false;
    listRequest++;
    const list = activeView === "#history" ? el("past") : activeView === "#workspace" ? el("mine") : null;
    const stopLoading = list ? showLoading(list,"Cargando sorteos…") : undefined;
    loadMine().catch(problem => showProblem(problem)).finally(stopLoading);
  };
  for (const view of drawViews) {
    for (const [direction,delta] of [["prev",-pageSize],["next",pageSize]]) {
      el(view+"-draw-"+direction).addEventListener("click",async () => {
        if (changingPage) return;
        changingPage = true;
        try { await loadMine(Math.max(0,drawOffset+delta)); }
        catch (problem) { showProblem(problem); }
        finally { changingPage = false; }
      });
    }
  }
  const enrollmentMessages = {
    "full-name":"Ingresá un usuario de hasta 120 caracteres.",
    phone:"Ingresá un celular con 6 a 20 dígitos. Podés usar +, espacios, paréntesis, puntos o guiones.",
    email:"Ingresá un correo válido, por ejemplo nombre@dominio.com."
  };
  function enrollmentErrors(name,phone,email) {
    const fields = [];
    if (!/\S/.test(name) || name.length > 120) fields.push("full-name");
    const digits = phone.replace(/[^0-9]/g,"").length;
    if (!/^[+0-9 ().-]{6,35}$/.test(phone) || digits < 6 || digits > 20) fields.push("phone");
    if (!/^[^\s@]+@[^\s@]+[.][^\s@]+$/.test(email) || email.length > 254) fields.push("email");
    return fields;
  }

  function enrollmentField(error) {
    if (error.code !== "23514") return null;
    const constraints = {
      members_full_name_check:"full-name", members_phone_check:"phone", members_email_check:"email"
    };
    return Object.keys(constraints).map(key => error.message?.includes(key) ? constraints[key] : null)
      .find(Boolean) ?? null;
  }

  function permissionHttpCode(status) {
    return status === 401 ? "unauthorized" : status === 403 ? "forbidden" : undefined;
  }

  function errorText(error) {
    if (error.code === "P0001" && error.message === "La nueva contraseña no cumple la política de seguridad.") {
      return error.message + " " + el("password-policy-hint").textContent;
    }
    if (error.code === "PGRST202") return "El servicio de sorteos todavía no está configurado.";
    const field = enrollmentField(error);
    if (field) return enrollmentMessages[field];
    if (error.code === "23514" || error.code === "23502") {
      return "Un dato no pasó la validación. Revisá los campos y, si el aviso continúa, contactá a Soporte.";
    }
    if (["42501","PGRST301","PGRST302","PGRST303"].includes(error.code)) return "Tu sesión no tiene permiso para esta acción. Volvé a iniciar sesión.";
    if (isConnectionError(error.message) || ["PGRST000","PGRST001","PGRST002","PGRST003","08000","08001","08003","08004","08006","57P01","57P02","57P03"].includes(error.code)) {
      return "No pudimos conectar con el servidor. Revisá tu conexión y volvé a intentar.";
    }
    return error.operation === "edge_compact_database" || error.code === "P0001" || !error.code && error instanceof Error
      ? error.message : "No pudimos completar la operación. Volvé a intentar.";
  }
  function showProblem(error) {
    feedback(errorText(error),isInputValidation(error) || enrollmentField(error) ? "validation" : "error",error);
  }

  async function action(button, work) {
    if (button.disabled) return;
    button.disabled = true;
    feedback("");
    const user = currentUser;
    try { await work(); } catch (error) {
      if (currentUser === user) showProblem(error);
    }
    finally { button.disabled = false; }
  }

  const joinCodeDialog = el("join-code-dialog");
  for (const id of ["join-code-menu","join-code-guest"]) {
    el(id).addEventListener("click",() => {

      joinCodeDialog.showModal();
    });
  }
  el("close-join-code").addEventListener("click",() => joinCodeDialog.close());
  el("join-code-form").addEventListener("submit",async event => {
    event.preventDefault();
    const code = normalizeDrawCode(el("join-code").value);
    const button = event.submitter;

    if (!code) {
      feedback("Ingresá los 12 caracteres del código del sorteo. Usá números del 0 al 9 y letras de la A a la F.","validation");
      return;
    }
    if (button.disabled) return;
    button.disabled = true;
    try {
      if (signedIn && !await rpc("resolve_code",{p_code:code})) {
        throw new InputValidationError("No encontramos un sorteo con ese código.");
      }
      location.assign(eventLink(code));
    } catch (error) {
      showProblem(error);
    } finally {
      button.disabled = false;
    }
  });

  el("cancel-create").addEventListener("click",() => {
    el("create").reset();
    el("gift").value = "";
    el("close-date").value = "";
    el("gift-value").textContent = "Elegir fecha";
    el("close-value").textContent = "Elegir fecha";
    draftPeople.length = 0;
    draftEditor.reset();
    renderDraftPeople();
    syncCapacity();
    feedback("");
    focusOnHash = "#workspace";
    location.hash = "#workspace";
  });
  el("create").addEventListener("submit",async event => {
    event.preventDefault();
    el("cancel-create").disabled = true;
    await action(el("create-submit"),async () => {
      const close = el("close-date").value;
      const gift = el("gift").value;
      const linked = el("link-enrollment").checked;
      const fixed = !linked && el("mode").value === "fixed";
      if (draftEditor.hasPending() || draftEditor.isSaving()) {
        throw new InputValidationError("Confirmá o cancelá la persona que estás cargando antes de crear el sorteo.");
      }
      const title = el("title").value.trim();
      if (!title) throw new InputValidationError("Ingresá un nombre para el sorteo.");
      const capacity = Number(el("cap").value);
      if (!validCreateDates(close,gift,localDate())) throw new InputValidationError("Elegí un cierre posterior a hoy y anterior a la entrega.");
      if (fixed && (!Number.isInteger(capacity) || capacity < 2 || capacity > 50)) {
        throw new InputValidationError("Ingresá un cupo de 2 a 50 personas.");
      }
      if (fixed && draftPeople.length > capacity) {
        throw new InputValidationError("La lista de participantes supera el cupo del sorteo.");
      }
      const id = await rpc("create_with_people",{
        p_title:title, p_gift:gift, p_close:close,
        p_capacity:fixed ? capacity : null,
        p_link_enrollment:linked,p_people:draftPeople.map(({name,email,phone}) => ({name,email,phone}))
      });
      location.assign(eventLink(id));
    });
    el("cancel-create").disabled = false;
  });
  el("join-submit").addEventListener("click",event => {
    const id = current;
    action(event.currentTarget,async () => {
      const person = await ownEnrollment();
      if (!person || current !== id || shown?.owner || el("join").hidden) return;
      await rpc("join",{p_event:id,p_name:person.name,p_phone:null,p_email:person.email,p_manual:false});
      if (current !== id) return;
      await Promise.all([loadEvent(),loadMine()]);
      void drawNotifications.refresh();
      feedback("Inscripción confirmada.","success");
    });
  });
  const exclusionForm = el("draw-exclusion-form");
  const exclusionButton = el("draw-exclusions");
  const exclusionChoice = el("draw-exclusion-choice");
  const exclusionSave = el("draw-exclusion-save");
  const exclusionPrevious = el("draw-exclusion-prev");
  const exclusionNext = el("draw-exclusion-next");
  const exclusionPageSize = 20;
  let exclusionRequest = 0;
  let exclusionOffset = 0;
  let chosenExclusion = null;

  function closeExclusions() {
    exclusionRequest++;
    exclusionForm.hidden = true;
    exclusionButton.setAttribute("aria-expanded","false");
    exclusionChoice.replaceChildren();
    chosenExclusion = null;
  }

  exclusionChoice.addEventListener("change",() => {
    chosenExclusion = exclusionChoice.value
      ? {id:exclusionChoice.value,name:exclusionChoice.selectedOptions[0].textContent}
      : null;
  });

  async function loadExclusionPage(offset, initial = false) {
    const id = current;
    const user = currentUser;
    const request = ++exclusionRequest;
    const page = await rpc("draw_exclusion_page",{p_event:id,p_offset:offset});
    if (request !== exclusionRequest || current !== id || currentUser !== user || !eventDialog.open) return;
    if (!page.available) {
      closeExclusions();
      await loadEvent();
      return;
    }
    if (initial) chosenExclusion = page.selected;
    exclusionOffset = offset;
    const options = [...page.rows];
    if (chosenExclusion && !options.some(person => person.id === chosenExclusion.id)) {
      options.unshift(chosenExclusion);
    }
    exclusionChoice.replaceChildren(new Option("Sin exclusión",""),
      ...options.map(person => new Option(person.name,person.id)));
    exclusionChoice.value = chosenExclusion?.id ?? "";
    exclusionPrevious.hidden = offset === 0;
    exclusionNext.hidden = !page.has_more;
    exclusionForm.hidden = false;
    exclusionButton.setAttribute("aria-expanded","true");
    exclusionChoice.focus();
  }

  exclusionButton.addEventListener("click",() => {
    if (exclusionForm.hidden) action(exclusionButton,() => loadExclusionPage(0,true));
    else closeExclusions();
  });
  exclusionPrevious.addEventListener("click",() =>
    action(exclusionPrevious,() => loadExclusionPage(exclusionOffset-exclusionPageSize)));
  exclusionNext.addEventListener("click",() =>
    action(exclusionNext,() => loadExclusionPage(exclusionOffset+exclusionPageSize)));
  el("draw-exclusion-cancel").addEventListener("click",() => {
    closeExclusions();
    exclusionButton.focus();
  });
  eventDialog.addEventListener("close",closeExclusions);
  exclusionForm.addEventListener("submit",event => {
    event.preventDefault();
    const id = current;
    const user = currentUser;
    action(exclusionSave,async () => {
      await rpc("save_draw_exclusion",{p_event:id,p_excluded:chosenExclusion?.id ?? null});
      if (current !== id || currentUser !== user || exclusionForm.hidden) return;
      closeExclusions();
      exclusionButton.focus();
      feedback("Preferencias guardadas.","success");
    });
  });

  function resetRedraw() {
    el("redraw-form").reset();
    el("redraw-form").hidden = true;
    el("redraw").setAttribute("aria-expanded","false");
  }

  el("redraw").addEventListener("click",() => {
    if (!shown?.can_redraw) return;
    resetDeleteDraw();
    el("redraw-form").hidden = false;
    el("redraw").setAttribute("aria-expanded","true");
    el("redraw-confirm").focus();
  });
  el("cancel-redraw").addEventListener("click",() => {
    resetRedraw();
    el("redraw").focus();
  });
  el("redraw-form").addEventListener("submit",event => {
    event.preventDefault();
    if (!shown?.can_redraw || el("redraw-confirm").value !== "SORTEAR") return;
    const id = current;
    const version = shown.draw_version;
    action(event.submitter,async () => {
      await rpc("redraw",{p_event:id,p_confirmation:"SORTEAR",p_expected:version});
      if (current !== id) return;
      closeReveal();
      resetRedraw();
      await Promise.all([loadEvent(),loadMine()]);
      void drawNotifications.refresh();
      feedback("Sorteo realizado de nuevo.","success");
      void opinion.check();
    });
  });

  el("run").addEventListener("click",() => {
    if (!shown?.can_draw || !confirm("¿Hacer el sorteo con las personas inscriptas?")) return;
    action(el("run"),async () => {
      await rpc("draw",{p_event:current});
      await loadEvent();
      void drawNotifications.refresh();
      feedback("Sorteo realizado.","success");
      void opinion.check();
    });
  });
  function openDrawEmail(event,id,button) {
    if (!event?.owner || isHistoricalNotice(event)) return;
    const user = currentUser;
    return action(button,async () => {
      const info = await rpc("draw_email_info",{p_event:id});
      if (currentUser !== user) return;
      if (!info.emails.length) throw new Error("No hay participantes con un correo de contacto disponible.");
      const href = drawMailto(info,eventLink(info.code));
      if (info.missing) feedback("Hay participantes sin correo de contacto disponible. Revisá los destinatarios del borrador.","info");
      location.assign(href);
    });
  }

  el("email-draw").addEventListener("click",() => openDrawEmail(shown,current,el("email-draw")));
  function currentDrawShare() {
    if (!shown?.owner || !current || isHistoricalNotice(shown)) return null;
    return {event:shown,url:eventLink(shown.join_code ?? shown.notice_code ?? current)};
  }

  setupDrawShare(el("share-invite"),currentDrawShare);
  el("whatsapp-invite").addEventListener("click", () => {
    const draw = currentDrawShare();
    if (draw) shareDrawWhatsApp(draw.event,draw.url);
  });

  const pendingKey = "amigo-invitation";
  const oauthParams = new URLSearchParams(location.hash.slice(1));
  const oauthError = params.has("error") || oauthParams.has("error");
  const oauthCode = params.get("error_code") ?? oauthParams.get("error_code");
  startupStage = "recuperar_sesion";
  const [{data,error},sessionPolicy] = await Promise.all([
    client.auth.getSession(),rpc("password_policy").catch(() => null)
  ]);
  startupStage = "procesar_retorno";
  if (params.has("code") || oauthError) {
    const pending = sessionStorage.getItem(pendingKey);
    if (invitationKey(pending)) current = invitationKey(pending);
    history.replaceState(null,"",current ? eventLink(current) : root.href);
    sessionStorage.removeItem(pendingKey);
  }

  startupStage = "preparar_interfaz";
  let profile = null;
  let accountUser = null;
  let profileLoad = null;
  let inactivityTimer;
  let activityKey;
  let lastWrite = 0;
  let idleMinutes = sessionPolicy?.idle_minutes ?? 30;

  async function ownEnrollment() {
    const user = accountUser;
    await profileLoad;
    if (!user || user.id !== currentUser) return null;
    const email = user.email?.trim().toLowerCase() ?? "";
    const username = user.app_metadata?.amigo_auth === "username" && email.endsWith(usernameDomain)
      ? email.slice(0,-usernameDomain.length) : null;
    const name = (profile?.display_name || user.user_metadata?.full_name || user.user_metadata?.name ||
      username || email.split("@")[0]).trim().replace(/\s+/g," ").slice(0,120);
    if (enrollmentErrors(name,"",email).some(field => field !== "phone")) {
      throw new InputValidationError("Revisá los datos de tu perfil y volvé a intentar.");
    }
    return {name,email,phone:"",avatar:profile?.avatar};
  }

  function renderProfile(user, saved) {
    const googleName = user.user_metadata?.full_name || user.user_metadata?.name;
    const username = user.app_metadata?.amigo_auth === "username" && user.email?.endsWith(usernameDomain)
      ? user.email.slice(0,-usernameDomain.length) : null;
    const email = username === null ? user.email || "" : "";
    const display = saved?.display_name || googleName || username || email || "Mi cuenta";
    el("profile-name").textContent = display;
    el("profile-email").textContent = saved?.contact_email || (username ? "@" + username : email);
    el("profile-contact").value = saved?.contact_email || email;
    el("profile-contact-note").textContent = username
      ? "Usás este correo para iniciar sesión. Si lo cambiás, ingresá con el nuevo."
      : "Para iniciar sesión con Google, usá el correo de tu cuenta de Google.";
    el("profile-display").value = display.slice(0,100);
    const picture = el("avatar-picture");
    picture.hidden = !saved?.avatar;
    if (saved?.avatar) picture.src = saved.avatar;
    else picture.removeAttribute("src");
    el("avatar-initial").hidden = Boolean(saved?.avatar);
    el("avatar-initial").textContent = Array.from(display.trim())[0]?.toLocaleUpperCase("es-AR") || "?";
    const headerAvatar = el("header-avatar");
    headerAvatar.hidden = picture.hidden;
    if (saved?.avatar) headerAvatar.src = saved.avatar;
    else headerAvatar.removeAttribute("src");
    el("header-initial").hidden = !picture.hidden;
    el("header-initial").textContent = el("avatar-initial").textContent;
  }

  async function loadProfile(user) {
    const data = await readWithSession(
      () => client.from("amigo_profiles").select("display_name,avatar,contact_email")
        .eq("user_id",user.id).maybeSingle(),
      "cargar_perfil"
    );
    if (currentUser !== user.id || data === undefined) return;
    profile = data;
    renderProfile(user,profile);
  }

  async function avatarData(file) {
    if (file.size > 5*1024*1024) {
      throw new InputValidationError("La foto supera los 5 MB. Elegí una más liviana o reducí su tamaño antes de subirla.");
    }
    if (!["image/png","image/jpeg","image/webp"].includes(file.type)) {
      throw new InputValidationError("Para el avatar, elegí una foto JPG, PNG o WebP.");
    }
    if (typeof createImageBitmap !== "function") {
      throw new Error("Este navegador no puede preparar el avatar. Abrí Amigo Invisible en un navegador actualizado.");
    }
    const image = await createImageBitmap(file).catch(() => {
      throw new Error("No pudimos abrir la foto. Probá con otra imagen o guardala como JPG y volvé a subirla.");
    });
    try {
      const canvas = document.createElement("canvas");
      const edge = Math.min(image.width,image.height);
      const left = (image.width-edge)/2;
      const top = (image.height-edge)/2;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Este navegador no pudo preparar la foto del avatar.");
      let encoded = false;
      formats: for (const format of ["image/webp","image/jpeg"]) {
        for (const size of [144,120,96]) {
          canvas.width = canvas.height = size;
          if (format === "image/jpeg") {
            context.fillStyle = "#fff";
            context.fillRect(0,0,size,size);
          }
          context.drawImage(image,left,top,edge,edge,0,0,size,size);
          for (const quality of [.75,.6,.45]) {
            const data = canvas.toDataURL(format,quality);
            if (!data.startsWith("data:" + format + ";base64,")) continue formats;
            encoded = true;
            if (data.length <= 45000) return data;
          }
        }
      }
      if (!encoded) throw new Error("Este navegador no pudo convertir la foto a WebP ni a JPG.");
      throw new Error("La foto procesada sigue siendo demasiado pesada para el avatar. Probá con otra más liviana o recortala antes de subirla.");
    } finally { image.close(); }
  }

  async function saveProfile(removeAvatar) {
    const {data:{user},error} = await client.auth.getUser();
    if (error) throw Object.assign(error,{operation:"auth_get_user"});
    if (!user || user.id !== currentUser) throw new Error("Volvé a iniciar sesión.");
    const displayName = el("profile-display").value.trim();
    if (!displayName) throw new InputValidationError("Ingresá un nombre para mostrar.");
    const emailField = el("profile-contact");
    if (!emailField.reportValidity()) return;
    const contactEmail = emailField.value.trim().toLowerCase();
    const file = el("avatar-file").files[0];
    const avatar = removeAvatar ? null : file ? await avatarData(file) : profile?.avatar ?? null;
    const {error: writeError} = await client.from("amigo_profiles")
      .upsert({user_id:user.id,display_name:displayName,avatar,contact_email:contactEmail});
    if (writeError?.code === "23505" && writeError.message === "amigo_email_taken") {
      emailField.focus();
      throw new InputValidationError("Ese correo ya está asociado a otra cuenta.");
    }
    if (writeError?.code === "23514") throw new InputValidationError("Ingresá un correo de contacto válido.");
    if (writeError) throw Object.assign(writeError,{operation:"profile_update"});
    if (currentUser !== user.id) return;
    profile = {display_name:displayName,avatar,contact_email:contactEmail};
    el("avatar-file").value = "";
    renderProfile(user,profile);
    feedback("Perfil guardado.","success");
  }

  function checkIdle() {
    clearTimeout(inactivityTimer);
    if (!signedIn || !activityKey) return false;
    const remaining = idleMinutes * 60 * 1000 - (Date.now() - Number(localStorage.getItem(activityKey)));
    if (remaining <= 0) {
      localStorage.removeItem(activityKey);
      refreshSession(null);
      feedback("Sesión cerrada por inactividad.","info");
      client.auth.signOut({scope:"local"}).catch(() => {});
      return false;
    }
    inactivityTimer = setTimeout(checkIdle,remaining + 20);
    return true;
  }
  function noteActivity(event) {
    if (!event.isTrusted || document.hidden || !checkIdle()) return;
    const now = Date.now();
    if (now - lastWrite < 1000) return;
    lastWrite = now;
    localStorage.setItem(activityKey,String(now));
    checkIdle();
  }
  for (const event of ["pointerdown","keydown","input","scroll"]) {
    window.addEventListener(event,noteActivity,{passive:true,capture:true});
  }
  window.addEventListener("storage",event => { if (event.key === activityKey) checkIdle(); });
  document.addEventListener("visibilitychange",() => { if (!document.hidden) checkIdle(); });

  el("profile-form").addEventListener("submit",event => {
    event.preventDefault();
    action(event.submitter,() => saveProfile(false));
  });
  el("avatar-remove").addEventListener("click",() => action(el("avatar-remove"),() => saveProfile(true)));
  const passwordForm = el("profile-password-form");
  const passwordOpen = el("profile-password-open");
  const newPassword = el("profile-new-password");
  const repeatPassword = el("profile-repeat-password");
  const passwordStatus = el("profile-password-status");
  const deleteForm = el("account-delete");
  const deleteOpen = el("account-delete-open");
  let passwordRequest = 0;
  let passwordPolicy = sessionPolicy;

  function passwordMessage(message) {
    passwordStatus.hidden = !message;
    passwordStatus.textContent = message;
  }

  function showPasswordForm(open) {
    passwordRequest++;
    passwordForm.reset();
    repeatPassword.setCustomValidity("");
    passwordMessage("");
    passwordForm.hidden = !open;
    passwordOpen.setAttribute("aria-expanded", String(open));
  }

  function showDeleteForm(open) {
    deleteForm.reset();
    deleteForm.hidden = !open;
    deleteOpen.setAttribute("aria-expanded", String(open));
    el("delete-account").disabled = true;
  }

  function isLocalAccount(user) {
    return user?.app_metadata?.amigo_auth === "username" && user.email?.endsWith(usernameDomain);
  }

  passwordOpen.addEventListener("click", () => {
    if (!accountUser) return;
    if (!isLocalAccount(accountUser)) {
      const google = accountUser.app_metadata?.provider === "google" ||
        accountUser.app_metadata?.providers?.includes("google") ||
        accountUser.identities?.some(identity => identity.provider === "google");
      if (google) window.open("https://myaccount.google.com/signinoptions/password", "_blank", "noopener,noreferrer");
      else passwordMessage("El proveedor con el que ingresaste administra tu contraseña.");
      return;
    }
    const open = passwordForm.hidden;
    showDeleteForm(false);
    showPasswordForm(open);
    if (!open) return;
    const request = passwordRequest;
    function showPolicy(policy) {
      if (!policy) return;
      newPassword.minLength = policy.min_length;
      el("profile-password-hint").textContent = passwordHint(policy);
    }
    showPolicy(passwordPolicy);
    newPassword.focus();
    rpc("password_policy").then(policy => {
      if (request !== passwordRequest) return;
      passwordPolicy = policy;
      showPolicy(policy);
    }).catch(() => {});
  });

  for (const input of [newPassword, repeatPassword]) {
    input.addEventListener("input", () => repeatPassword.setCustomValidity(""));
  }
  passwordForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = el("profile-password-save");
    if (button.disabled || !isLocalAccount(accountUser) || passwordForm.hidden) return;
    const password = newPassword.value;
    if (password !== repeatPassword.value) {
      repeatPassword.setCustomValidity("Las contraseñas no coinciden.");
      repeatPassword.reportValidity();
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      passwordMessage("La contraseña puede tener hasta 72 bytes.");
      newPassword.focus();
      return;
    }
    const request = passwordRequest;
    button.disabled = true;
    passwordMessage("");
    try {
      const outcome = await rpc("change_own_password", {p_password:password});
      if (request !== passwordRequest) return;
      if (outcome === "changed") {
        showPasswordForm(false);
        passwordOpen.focus();
        passwordMessage("Contraseña actualizada.");
      } else if (outcome === "same_password") {
        passwordMessage("Elegí una contraseña distinta de la actual.");
        newPassword.focus();
      } else if (outcome === "weak_password") {
        passwordMessage("La contraseña no cumple la política de seguridad. " + el("profile-password-hint").textContent);
        newPassword.focus();
      } else {
        showPasswordForm(false);
        passwordOpen.focus();
        passwordMessage("Volvé a iniciar sesión para cambiar tu contraseña.");
      }
    } catch {
      if (request === passwordRequest) passwordMessage("No pudimos confirmar el cambio. Volvé a intentar.");
    } finally {
      button.disabled = false;
    }
  });

  deleteOpen.addEventListener("click", () => {
    const open = deleteForm.hidden;
    showPasswordForm(false);
    showDeleteForm(open);
    if (open) el("delete-confirm").focus();
  });
  profileDialog.addEventListener("close", () => {
    showPasswordForm(false);
    showDeleteForm(false);
  });
  el("delete-confirm").addEventListener("input",() => {
    el("delete-account").disabled = el("delete-confirm").value.trim() !== "ELIMINAR";
  });
  deleteForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (deleteForm.hidden || el("delete-confirm").value.trim() !== "ELIMINAR") return;
    deleteOpen.disabled = true;
    try {
      await action(el("delete-account"), async () => {
        await rpc("delete_account");
        if (activityKey) localStorage.removeItem(activityKey);
        refreshSession(null);
        await client.auth.signOut({scope:"local"});
        location.replace(root.href);
      });
    } finally {
      deleteOpen.disabled = false;
      el("delete-account").disabled = el("delete-confirm").value.trim() !== "ELIMINAR";
    }
  });

  async function compactDatabase() {
    const {data,error} = await client.functions.invoke("compactar-base",{method:"POST"});
    if (error) {
      const response = await error.context?.json?.().catch(() => null);
      const messages = {
        forbidden:"Solo el administrador global puede compactar la base.",
        unauthorized:"Volvé a iniciar sesión.",
        in_progress:"Ya hay una compactación en curso. Esperá y actualizá la medición.",
        interrupted:"PostgreSQL interrumpió la compactación por tiempo de espera o un bloqueo. Actualizá la medición antes de volver a intentar."
      };
      const problem = new Error(messages[response?.code] || "No pudimos confirmar la compactación. Actualizá la medición antes de volver a intentar.");
      throw Object.assign(problem,{
        code:response?.code ?? permissionHttpCode(error.context?.status),operation:"edge_compact_database"
      });
    }
    if (data?.code !== "completed" || !Number.isFinite(data.before) || !Number.isFinite(data.after)) {
      throw new Error("No pudimos confirmar el resultado. Actualizá la medición.");
    }
    return data;
  }
  supportUI = setupSupport({rpc,action,feedback,errorText,displayDate,compactDatabase,refreshSupportCount,
    updateIdleMinutes(minutes) {
      idleMinutes = minutes;
      checkIdle();
    }
  });

  function refreshSession(session) {
    const nextUser = session?.user?.id ?? null;
    if (nextUser !== currentUser) {
      sessionRevision++;
      sessionCheck = null;
    }
    if (nextUser !== currentUser || !nextUser) {
      closeReveal();
      closeExclusions();
      if (eventDialog.open) eventDialog.close();
      eventFromList = false;
      el("personal").textContent = "";
      el("pairs").replaceChildren();
      el("participants").hidden = true;
      el("participants").open = false;
      el("participants-list").replaceChildren();
      calendarMonth = null;
      el("mine").replaceChildren();
      el("past").replaceChildren();
      listVersion = "";
      drawOffset = 0;
      activeView = null;
      for (const view of drawViews) el(view+"-draw-pages").hidden = true;
      listRequest++;
      eventRequest++;
      adminAllowed = null;
      el("admin-link").hidden = true;
      countRevision++;
      showSupportCount(0);
      supportUI.reset();
      drawNotifications.reset();
      opinion.reset();
      accountMenu.open = false;
      draftPeople.length = 0;
      draftEditor.reset();
      renderDraftPeople();
      resetDeleteDraw();
      shown = null;
      renderManualMembers(null);
      feedback("");
    }
    if (nextUser !== currentUser) {
      clearTimeout(inactivityTimer);
      profile = null;
      profileLoad = null;

      el("profile-form").reset();
      if (profileDialog.open) profileDialog.close();

      showPasswordForm(false);
      showDeleteForm(false);
      el("profile-email").textContent = "";
      el("profile-name").textContent = "";
      el("avatar-picture").removeAttribute("src");
      activityKey = nextUser ? "amigo-idle-" + nextUser : null;
      lastWrite = 0;
      if (activityKey && (params.has("code") || localStorage.getItem(activityKey) === null)) {
        localStorage.setItem(activityKey,String(Date.now()));
      }
    }
    reportSession = session;
    currentUser = nextUser;
    accountUser = session?.user ?? null;
    signedIn = Boolean(session);
    if (signedIn && !checkIdle()) return;
    hero.hidden = signedIn;
    el("public-guide").hidden = signedIn;
    scheduleRotation();
    accountMenu.hidden = !signedIn;
    showDrawView();
    el("profile").hidden = !signedIn;
    if (signedIn && sessionStorage.getItem(pendingCreateKey) === "1") {
      sessionStorage.removeItem(pendingCreateKey);
      focusOnHash = "#create-panel";
      if (location.hash === focusOnHash) syncHashView();
      else location.hash = focusOnHash;
    }
    if (session) {
      renderProfile(session.user,null);
      profileLoad = new Promise(resolve => setTimeout(resolve,0))
        .then(() => currentUser === nextUser ? loadProfile(session.user) : undefined)
        .catch(problem => { if (currentUser === nextUser) showProblem(problem); });
    }
    el("open-login").hidden = signedIn;
    if (signedIn && loginDialog.open) loginDialog.close();
    el("google-logout").hidden = !signedIn;
    if (signedIn) setTimeout(() => {
      if (!signedIn) return;
      const user = currentUser;
      void refreshSupportCount();
      void drawNotifications.refresh();
      rpc("is_admin").then(allowed => {
        if (currentUser !== user) return;
        adminAllowed = allowed === true;
        el("admin-link").hidden = !adminAllowed;
        explainAdminAccess();
        showDrawView();
      }).catch(() => {});
      loadEvent().catch(problem => { if (currentUser === user) showProblem(problem); });
    },0);
  }
  function endSession() {
    if (!signedIn) return;
    refreshSession(null);
    feedback("La sesión se cerró. Volvé a iniciar sesión para continuar.","info");
  }

  startupStage = "aplicar_sesion";
  refreshSession(data.session);
  startupStage = "habilitar_acceso";
  el("create-draw-guest").disabled = false;
  el("join-code-guest").disabled = false;
  if (!signedIn && (oauthError || error)) {
    const diagnostic = error ? Object.assign(error,{operation:"auth_get_session"}) :
      {code:oauthCode,operation:"auth_google_callback"};
    feedback("No se pudo completar el acceso. Volvé a intentar.","error",diagnostic);
  } else if (!data.session && location.hash === "#admin") {
    explainAdminAccess();
  } else if (!data.session && !signedIn && normalizeDrawCode(current)) {
    loginDialog.showModal();
    feedback("Iniciá sesión para abrir el sorteo e inscribirte si hay lugar.","info");
  }
  client.auth.onAuthStateChange((event,session) => {
    if (event === "INITIAL_SESSION") return;
    if (event === "SIGNED_OUT") {
      endSession();
      return;
    }
    if ((session?.user?.id ?? null) !== currentUser) refreshSession(session);
    else reportSession = session;
  });

  function passwordHint(policy) {
    return "Usá al menos " + policy.min_length + " caracteres" +
      (policy.complex ? ", con mayúsculas, minúsculas, números y símbolos." : ".") + " Máximo 72 bytes.";
  }

  async function loadPasswordHint() {
    const policy = await rpc("password_policy");
    if (!registering && el("temporary-password-fields").hidden) return;
    const hint = passwordHint(policy);
    el("password-policy-hint").textContent = hint;
    el("login-password").minLength = registering ? policy.min_length : 0;
    el("temporary-new-password").minLength = policy.min_length;
    return hint;
  }
  el("auth-mode").addEventListener("click",() => {
    if (registering) loadPasswordHint().catch(() => {});
  });

  const loginForm = el("login-form");
  const recoveryForm = el("password-recovery-form");
  const recoveryEmail = el("password-recovery-email");
  const recoveryStatus = el("password-recovery-status");
  const recoverySubmit = el("password-recovery-submit");
  let recoveryRequest = 0;

  function showPasswordRecovery(open) {
    recoveryRequest++;
    recoveryForm.reset();
    recoveryStatus.textContent = "";
    recoverySubmit.disabled = false;
    recoveryEmail.readOnly = false;
    loginForm.hidden = open;
    recoveryForm.hidden = !open;
    if (open) {
      recoveryEmail.value = el("login-email").value.trim();
      el("login-password").value = "";
      el("login-title").textContent = "Recuperar contraseña";
      recoveryEmail.focus();
    } else if (loginDialog.open) {
      setLoginMode(false);
      el("password-recovery-open").focus();
    }
  }

  el("password-recovery-open").addEventListener("click", () => showPasswordRecovery(true));
  el("password-recovery-back").addEventListener("click", () => showPasswordRecovery(false));
  loginDialog.addEventListener("close", () => {
    if (!recoveryForm.hidden) {
      showPasswordRecovery(false);
      setLoginMode(false);
    }
  });
  recoveryEmail.addEventListener("input", () => { recoveryStatus.textContent = ""; });
  recoveryForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (recoverySubmit.disabled || recoveryForm.hidden) return;
    const email = recoveryEmail.value.trim().toLowerCase();
    const request = ++recoveryRequest;
    recoverySubmit.disabled = true;
    recoveryEmail.readOnly = true;
    recoveryStatus.textContent = "";
    try {
      const result = await rpc("request_password_recovery", {p_email:email});
      if (request !== recoveryRequest) return;
      if (result === "google") {
        location.assign("https://accounts.google.com/signin/recovery");
        return;
      }
      const messages = {
        invalid_email:"Ingresá una dirección de correo válida.",
        not_found:"Ese correo no está registrado en Amigo Invisible. Revisá la dirección y volvé a intentar.",
        requested:"Cargamos un pedido en Soporte. Aguardá a que Administración te contacte por correo con una contraseña temporal.",
        pending:"Ya hay un pedido registrado para este correo. Aguardá a que Administración te contacte por correo con una contraseña temporal.",
        rate_limited:"Hay muchos intentos de recuperación. Esperá unos minutos y volvé a intentar."
      };
      recoveryStatus.textContent = messages[result] ?? "No pudimos procesar el pedido. Volvé a intentar.";
      if (result === "not_found" || result === "invalid_email") recoveryEmail.focus();
    } catch {
      if (request === recoveryRequest) recoveryStatus.textContent = "No pudimos procesar el pedido. Volvé a intentar.";
    } finally {
      if (request === recoveryRequest) {
        recoverySubmit.disabled = false;
        recoveryEmail.readOnly = false;
      }
    }
  });

  loginForm.addEventListener("submit",event => {
    event.preventDefault();
    const isRegistration = registering;
    if (isRegistration && !validateRepeatedPassword()) return;
    const contactEmail = el("login-email").value.trim().toLowerCase();
    const displayName = el("signup-name").value.trim();
    const password = el("login-password").value;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail) || contactEmail.endsWith(".invalid")) {
      el("login-email").focus();
      feedback("Ingresá un correo válido, por ejemplo nombre@dominio.com.","validation");
      return;
    }
    if (isRegistration && !displayName) {
      el("signup-name").focus();
      feedback("Ingresá el nombre que querés mostrar en los sorteos.","validation");
      return;
    }
    const temporary = !isRegistration && /^AI-(?:[a-f0-9]{40}|[A-Za-z0-9_-]{9})$/.test(password);
    if (temporary && el("temporary-password-fields").hidden) {
      setTemporaryPasswordMode(true);
      loadPasswordHint().catch(() => {});
      el("temporary-new-password").focus();
      return;
    }
    const changingPassword = !el("temporary-password-fields").hidden;
    const nextPassword = el("temporary-new-password").value;
    if (changingPassword && nextPassword !== el("temporary-repeat-password").value) {
      el("temporary-repeat-password").focus();
      feedback("Las contraseñas nuevas no coinciden.","validation");
      return;
    }
    if ((isRegistration || changingPassword) && new TextEncoder().encode(changingPassword ? nextPassword : password).length > 72) {
      el(changingPassword ? "temporary-new-password" : "login-password").focus();
      feedback("La contraseña admite hasta 72 bytes. Si usás emojis o caracteres acentuados, elegí una más corta.","validation");
      return;
    }
    action(event.submitter,async () => {
      const switchMode = el("auth-mode");
      switchMode.disabled = true;
      try {
        if (isRegistration) {
          const {data,error} = await client.functions.invoke("registrar-usuario",{body:{displayName,password,contactEmail}});
          if (error || data?.code !== "created") {
            const result = await error?.context?.json?.().catch(() => null);
            const messages = {
              email_taken:"Ese correo ya está asociado a una cuenta. Usá otro o iniciá sesión.",
              signup_limit:"Hay muchas altas en este momento. Volvé a intentar en un minuto.",
              weak_password:el("password-policy-hint").textContent,
              invalid_input:"Revisá el nombre de usuario, el correo y las contraseñas."
            };
            if (messages[result?.code]) throw new InputValidationError(messages[result.code]);
            feedback("No pudimos crear la cuenta. Volvé a intentar.","error",{
              message:error?.message,code:result?.code ?? permissionHttpCode(error?.context?.status),operation:"edge_register_user"
            });
            return;
          }
          setLoginMode(false);
          el("login-password").focus();
          feedback("Cuenta creada. Ingresá con tu correo y contraseña.","success");
        } else {
          const {data,error} = await client.functions.invoke("registrar-usuario",{
            body:{action:"login",contactEmail,password,...(changingPassword ? {nextPassword} : {})}
          });
          if (error || data?.code !== "signed_in") {
            const result = await error?.context?.json?.().catch(() => null);
            if (result?.code === "invalid_credentials") {
              throw new InputValidationError(changingPassword
                ? "Revisá el correo y la contraseña temporal. Si venció, consultá a Administración."
                : "No pudimos iniciar sesión. Revisá el correo y la contraseña.");
            }
            if (result?.code === "user_banned") throw new InputValidationError("El ingreso a esta cuenta está deshabilitado.");
            if (result?.code === "weak_password") throw new InputValidationError(el("password-policy-hint").textContent);
            if (result?.code === "login_limit") throw new InputValidationError("Hubo muchos intentos. Esperá un momento y volvé a probar.");
            throw Object.assign(error || new Error("No pudimos iniciar sesión."),{operation:"auth_password_login"});
          }
          const {error:sessionError} = await client.auth.setSession({
            access_token:data.access_token,refresh_token:data.refresh_token
          });
          if (sessionError) throw Object.assign(sessionError,{operation:"auth_password_login"});
        }
      } finally { switchMode.disabled = false; }
    });
  });
  el("google-login").addEventListener("click",() => action(el("google-login"),async () => {
    if (current) sessionStorage.setItem(pendingKey,current);
    else sessionStorage.removeItem(pendingKey);
    const {error: signInError} = await client.auth.signInWithOAuth({
      provider:"google",options:{redirectTo:root.href}
    });
    if (signInError) throw Object.assign(signInError,{operation:"auth_google_login"});
  }));
  el("google-logout").addEventListener("click",() => action(el("google-logout"),async () => {
    const key = activityKey;
    const {error: signOutError} = await client.auth.signOut({scope:"local"});
    if (signOutError) throw Object.assign(signOutError,{operation:"auth_logout"});
    if (key) localStorage.removeItem(key);
  }));
  setInterval(() => { if (!document.hidden) void refreshSupportCount(); },30000);
  function refreshVisibleDraws() {
    if (!signedIn || document.hidden) return;
    // Cada vista refresca únicamente su página actual.
    // Supabase determina los estados según la fecha de Argentina.
    if (!changingPage) loadMine().catch(() => {});
    if (current) loadEvent().catch(() => {});
    void opinion.check();
  }
  setInterval(refreshVisibleDraws,30000);
  document.addEventListener("visibilitychange",() => {
    refreshVisibleDraws();
    if (!document.hidden) void drawNotifications.refresh();
  });
  window.addEventListener("pageshow",event => {
    if (!event.persisted) return;
    refreshVisibleDraws();
    void drawNotifications.refresh();
  });
} catch (error) {
  hero.hidden = false;
  el("public-guide").hidden = false;
  scheduleRotation();
  if (!backendConfigured) {
    el("join-code-guest").disabled = true;
    el("setup-note").hidden = false;
  } else {
    feedback("El inicio de sesión no está disponible en este momento.","error",{
      message:error?.message,code:error?.code,name:error?.name,operation:startupStage
    });
  }
}
