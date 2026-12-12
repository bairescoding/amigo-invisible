import { showLoading } from "./loading.js?v=1.19.0";
import { InputValidationError } from "./form-validation.js?v=1.18.33";
import { reactions } from "./opinion.js?v=1.18.17";
import { validBackupPhrase, encryptBackup, decryptBackup, downloadBackup } from "./backup.js?v=1.18.50";
export function adminEditRules(row, close, today) {
  const changed = close !== row.close_date;
  return {
    capacityLocked: !changed && (row.drawn || row.close_date <= today),
    resetRequired: Boolean(row.drawn && changed)
  };
}
const get = id => document.getElementById(id);
const build = (tag,text) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
};
const screenshotExtensions = {"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};

function readScreenshot(file) {
  if (!Object.hasOwn(screenshotExtensions,file.type) || !file.size || file.size > 1024*1024) {
    throw new InputValidationError("Adjuntá una captura JPG, PNG o WebP de hasta 1 MB.");
  }
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reader.onabort = () => reject(new Error("No pudimos leer la captura adjunta."));
    reader.readAsDataURL(file);
  });
}

function downloadScreenshot(data) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if (!match) throw new Error("No pudimos descargar la captura adjunta.");
  const [,type,encoded] = match;
  const bytes = Uint8Array.from(atob(encoded),character => character.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes],{type}));
  const link = build("a");
  link.href = url;
  link.download = "captura-soporte."+screenshotExtensions[type];
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}

const dateTime = new Intl.DateTimeFormat("es-AR",{
  dateStyle:"short",timeStyle:"short",timeZone:"America/Argentina/Buenos_Aires"
});
const stamp = date => date ? dateTime.format(new Date(date)) : "—";
const statuses = {"pendiente":"Pendiente","en revision":"En revisión","resuelto":"Resuelto"};
const auditLabels = {
  "events.insert":"Creó un sorteo","events.update":"Editó un sorteo","events.draw":"Realizó un sorteo",
  "events.delete":"Eliminó un sorteo","members.insert":"Agregó una inscripción",
  "members.manual_update":"Editó una inscripción manual","members.manual_delete":"Quitó una inscripción manual",
  "amigo_profiles.insert":"Creó su perfil","amigo_profiles.update":"Editó su perfil","amigo_profiles.delete":"Eliminó el perfil",
  "amigo_profiles.signup":"Alta de usuario",
  "amigo_profiles.admin_update":"Actualizó un perfil",
  "support_requests.insert":"Envió un pedido","support_requests.update":"Actualizó un pedido",
  "database.restored":"Restauró un respaldo",
  "auth.account_blocked":"Deshabilitó el ingreso",
  "auth.account_unblocked":"Habilitó el ingreso",
  "auth.password_policy_updated":"Actualizó la política de contraseñas",
  "auth.idle_policy_updated":"Cambió el tiempo de inactividad",
  "auth.password_reset_by_admin":"Restableció una contraseña",
  "auth.password_reset_completed":"Completó el restablecimiento de su contraseña",
  "auth.password_changed":"Cambió su contraseña",
  "auth.login":"Inició sesión","auth.logout":"Cerró sesión","auth.user_signedup":"Registró una cuenta","auth.user_deleted":"Eliminó una cuenta"
};
function card(title,detail) {
  const item = build("article");
  item.className = "admin-card";
  item.append(build("h3",title),build("small",detail));
  return item;
}
const columns = {
  feedback:["Fecha","Origen","Sorteo","Reacción","Comentario"],
  users:["Acciones","ID","Usuario","Correo de contacto","Acceso","Alta","Último ingreso"],
  audit:["ID de auditoría","Acción","Fecha","Usuario"],
  active:["Acciones","ID del sorteo","Sorteo","Código del sorteo","Estado","Inscriptos","Cierre","Entrega"],
  history:["ID del sorteo","Sorteo","Código del sorteo","Estado","Inscriptos","Cierre","Entrega"]
};
const emptyAdminLists = {
  support:"No hay pedidos para este filtro.",
  feedback:"Todavía no hay opiniones.",
  users:"No hay usuarios registrados.",
  audit:"Todavía no hay acciones registradas.",
  active:"No hay sorteos vigentes.",
  history:"Todavía no hay sorteos históricos."
};
function dataTable(headers,rows) {
  const scroll = build("div");
  scroll.className = "admin-table-scroll";
  scroll.tabIndex = 0;
  scroll.setAttribute("aria-label","Listado de administración");
  const table = build("table");
  table.className = "admin-table";
  const head = table.createTHead().insertRow();
  for (const label of headers) {
    const cell = build("th",label);
    cell.scope = "col";
    head.append(cell);
  }
  const body = table.createTBody();
  for (const {cells,controls = [],mobile} of rows) {
    const row = body.insertRow();
    const fields = headers.slice(headers.length - cells.length);
    cells.forEach(value => {
      row.insertCell().append(value instanceof Node ? value : document.createTextNode(value ?? "—"));
    });
    const summary = build("button");
    summary.type = "button";
    summary.className = "secondary admin-mobile-summary";
    const [title,...meta] = mobile;
    const summaryText = build("span");
    summaryText.append(typeof title === "string" ? build("strong",title) : title,build("small",meta.join(" · ")));
    summary.append(summaryText,build("span","›"));
    summary.lastChild.setAttribute("aria-hidden","true");
    const mobileCell = row.insertCell();
    mobileCell.className = "admin-mobile-cell";
    mobileCell.colSpan = headers.length;
    mobileCell.append(summary);

    const editor = body.insertRow();
    editor.hidden = true;
    if (!controls.length) editor.className = "admin-mobile-detail-row";
    const area = editor.insertCell();
    area.colSpan = headers.length;
    area.id = "admin-row-detail-" + body.rows.length;
    const mobileFields = build("dl");
    mobileFields.className = "admin-mobile-fields";
    cells.forEach((value,index) => {
      const description = build("dd");
      description.append(value instanceof Node ? value.cloneNode(true) : document.createTextNode(value ?? "—"));
      mobileFields.append(build("dt",fields[index]),description);
    });
    area.append(mobileFields,...controls);

    const toggles = [summary];
    if (controls.length) {
      const button = build("button","Gestionar");
      button.type = "button";
      button.className = "secondary";
      row.insertCell(0).append(button);
      toggles.push(button);
    }
    for (const toggle of toggles) {
      toggle.setAttribute("aria-expanded","false");
      toggle.setAttribute("aria-controls",area.id);
      toggle.addEventListener("click",() => {
        editor.hidden = !editor.hidden;
        for (const trigger of toggles) trigger.setAttribute("aria-expanded",String(!editor.hidden));
        area.querySelectorAll("details").forEach(detail => {
          if (editor.hidden || controls.length === 1) detail.open = !editor.hidden;
        });
      });
    }
  }
  scroll.append(table);
  return scroll;
}

let fieldHintId = 0;
function labeled(form,label,field,hint) {
  const wrap = build("label",label);
  wrap.append(field);
  form.append(wrap);
  if (hint) {
    const description = build("small",hint);
    description.className = "field-hint";
    description.id = "admin-field-help-" + ++fieldHintId;
    field.setAttribute("aria-describedby",description.id);
    form.append(description);
  }
}
function input(type,value) {
  const field = build("input");
  field.type = type;
  field.value = value ?? "";
  return field;
}
function centeredActions(...buttons) {
  const row = build("div");
  row.className = "profile-actions";
  row.append(...buttons);
  return row;
}
function submit(form,label,action,work) {
  const button = build("button",label);
  form.append(centeredActions(button));
  form.addEventListener("submit",event => {
    event.preventDefault();
    action(button,work);
  });
}
function avatarIcon(name,avatar) {
  const initials = build("span",name.split(/\s+/).slice(0,2).map(word => Array.from(word)[0]).join("").toLocaleUpperCase("es-AR"));
  initials.className = "participant-avatar";
  initials.setAttribute("aria-hidden","true");
  if (avatar) {
    const image = build("img");
    image.alt = "";
    image.className = "participant-avatar";
    image.loading = "lazy";
    image.addEventListener("error",() => image.replaceWith(initials),{once:true});
    image.src = avatar;
    return image;
  }
  return initials;
}
function actorBadge(name,avatar,tag = "p") {
  const badge = build(tag);
  badge.className = "admin-actor";
  badge.append(avatarIcon(name,avatar),build("span",name));
  return badge;
}

const numberFormat = new Intl.NumberFormat("es-AR",{maximumFractionDigits:1});
function databaseCard(row,refresh,compact) {
  const used = numberFormat.format(row.used_bytes / 1000000);
  const limit = numberFormat.format(row.limit_bytes / 1000000);
  const percent = 100 * row.used_bytes / row.limit_bytes;
  const item = card("Base de datos de Supabase","Plan "+row.plan+" · "+used+" MB de "+limit+" MB");
  const meter = build("progress");
  meter.max = 100;
  meter.value = Math.min(percent,100);
  meter.setAttribute("aria-label","Espacio usado de la base de datos");
  item.append(meter,build("p",numberFormat.format(percent)+" % de la cuota de la base de datos"));
  const refreshButton = build("button","Actualizar medición");
  refreshButton.type = "button";
  refreshButton.className = "secondary";
  refreshButton.addEventListener("click",() => {
    refreshButton.disabled = true;
    refresh();
  });
  const compactButton = build("button","Ejecutar VACUUM FULL");
  compactButton.type = "button";
  compactButton.addEventListener("click",() => compact(compactButton));
  const actions = build("div");
  actions.className = "database-actions";
  actions.append(compactButton,refreshButton);
  item.append(actions);
  return item;
}

function ticketCard(ticket,compact) {
  const item = compact ? build("article") :
    card(ticket.subject,[statuses[ticket.status],stamp(ticket.created_at),ticket.event].filter(Boolean).join(" · "));
  if (compact && ticket.event) item.append(build("p","Sorteo relacionado: " + ticket.event));
  if (ticket.id) {
    const reference = build("p","ID de soporte ");
    reference.append(build("code",ticket.id));
    item.append(reference);
  }
  if (ticket.author) item.append(actorBadge(ticket.author,ticket.author_avatar));
  const message = build("p",ticket.message);
  message.className = "support-message";
  item.append(message);
  return item;
}

export function setupSupport({rpc,action,feedback,errorText,displayDate,compactDatabase,refreshSupportCount,updateIdleMinutes}) {
  const selectors = {support:"support-tickets",admin:"admin-results"};
  const offsets = {support:0,admin:0};
  const revisions = {support:0,admin:0};
  let adminView = null;
  const adminDialog = get("admin");
  const supportFilter = get("admin-support-status");
  const eventPicker = get("support-event");
  let eventsVersion = "";
  let pickerOffset = 0;
  let selectedOffset = 0;
  eventPicker.addEventListener("change",() => { selectedOffset = pickerOffset; });

  async function load(page,openTicket) {
    const revision = ++revisions[page];
    const view = adminView;
    const adminSupport = page === "admin" && view === "support";
    const audit = page === "admin" && view === "audit";
    const offset = offsets[page];
    const target = get(selectors[page]);
    if (audit) target.replaceChildren();
    const stopLoading = showLoading(target,audit ? "Cargando historial de acciones…"
      : page === "support" ? "Cargando pedidos de soporte…" : "Cargando datos…");
    target.setAttribute("aria-busy","true");
    const paginated = page !== "admin" || !["database","security","backup"].includes(view);
    const adminPagination = get("admin-pagination");
    if (page === "admin") adminPagination.hidden = !paginated || offset === 0;
    get(page+"-prev").hidden = get(page+"-next").hidden = !paginated;
    get(page+"-prev").disabled = get(page+"-next").disabled = true;
    try {
      const loadsPolicy = page === "admin" && ["security","backup"].includes(view);
      const adminFeedback = page === "admin" && view === "feedback";
      const {rows,has_more} = loadsPolicy
        ? {rows:[await rpc("password_policy")],has_more:false}
        : adminFeedback ? await rpc("feedback_admin_page",{p_offset:offset})
        : adminSupport ? await rpc("admin_support_page",{p_status:supportFilter.value,p_offset:offset})
        : await rpc("panel_page",{p_view:page === "support" ? "my_support" : view,p_offset:offset});
      const states = page === "admin" && view === "users" && rows.length
        ? await rpc("admin_account_states",{p_users:rows.map(row => row.id)}) : {};
      if (revision !== revisions[page]) return;
      if (adminSupport && !rows.length && offset) {
        offsets.admin = Math.max(0,offset - 20);
        return load(page,openTicket);
      }
      const rendered = rows.map(row => render(page,view,{...row,access:states[row.id]},openTicket));
      if (!rows.length) target.replaceChildren(build("p",page === "admin"
        ? emptyAdminLists[view] || "No hay registros en esta página." : "No hay registros en esta página."));
      else if (adminSupport) {
        const list = build("ul");
        list.className = "admin-support-list";
        list.append(...rendered);
        target.replaceChildren(list);
      } else if (page === "admin" && columns[view]) target.replaceChildren(dataTable(columns[view],rendered));
      else target.replaceChildren(...rendered);
      get(page+"-page").textContent = paginated ? "Página "+(offset / 20 + 1) : "";
      get(page+"-next").disabled = !has_more;
      if (page === "admin") adminPagination.hidden = !paginated || (offset === 0 && !has_more);
    } catch (error) {
      if (revision === revisions[page]) {
        if (audit) {
          const retry = build("button","Reintentar");
          retry.type = "button";
          retry.className = "secondary";
          retry.addEventListener("click",() => load(page));
          target.replaceChildren(build("p","No pudimos cargar el historial de acciones."),retry);
        } else target.replaceChildren();
        feedback(errorText(error),"error",error);
      }
    } finally {
      stopLoading();
      if (revision === revisions[page]) {
        get(page+"-prev").disabled = offset === 0;
        target.removeAttribute("aria-busy");
      }
    }
  }

  function adminTicket(row,openTicket) {
    const item = build("li");
    const disclosure = build("details");
    const summary = build("summary");
    const meta = build("span");
    meta.className = "admin-support-meta";
    meta.append(build("span",statuses[row.status]),build("time",stamp(row.created_at)));
    meta.lastChild.dateTime = row.created_at;
    summary.append(build("strong",row.subject),meta);
    const content = build("div");
    content.className = "admin-support-content";
    disclosure.append(summary,content);
    item.append(disclosure);
    const revision = revisions.admin;
    let loading = false;
    let loaded = false;
    disclosure.addEventListener("toggle",async () => {
      if (!disclosure.open || loading || loaded || revision !== revisions.admin) return;
      loading = true;
      content.setAttribute("aria-busy","true");
      content.replaceChildren(build("p","Cargando pedido…"));
      try {
        const ticket = await rpc("admin_support_detail",{p_id:row.id});
        if (revision !== revisions.admin) return;
        meta.firstChild.textContent = statuses[ticket.status];
        content.replaceChildren(conversation("admin",{...row,...ticket}));
        loaded = true;
      } catch (error) {
        if (revision === revisions.admin) {
          content.replaceChildren(build("p","No se pudo cargar el detalle. Cerrá el pedido y volvé a abrirlo."));
          feedback(errorText(error),"error",error);
        }
      } finally {
        loading = false;
        content.removeAttribute("aria-busy");
      }
    });
    disclosure.open = row.id === openTicket;
    return item;
  }

  function personalDataControls(page,row) {
    const controls = build("div");
    if (page === "support") {
      const download = build("button","Descargar mis datos");
      download.type = "button";
      download.className = "secondary";
      download.addEventListener("click",() => action(download,async () => {
        const report = await rpc("support_personal_data",{p_id:row.id,p_action:"download"});
        if (!report) {
          feedback("La copia todavía no está disponible en este pedido.","info");
          return;
        }
        const file = new Blob([JSON.stringify(report,null,2)+"\n"],{type:"application/json"});
        downloadBackup(file,"mis-datos-amigo-invisible.json");
      }));
      controls.append(centeredActions(download));
      return controls;
    }

    const preview = build("button","Revisar copia de datos personales");
    const deliver = build("button","Entregar copia al titular");
    const report = build("textarea");
    report.rows = 12;
    report.readOnly = true;
    report.setAttribute("aria-label","Vista previa de la copia de datos personales");
    report.hidden = deliver.hidden = true;
    for (const button of [preview,deliver]) {
      button.type = "button";
      button.className = "secondary";
    }
    let review = null;
    preview.addEventListener("click",() => action(preview,async () => {
      review = null;
      report.value = "";
      report.hidden = deliver.hidden = true;
      const result = await rpc("support_personal_data",{p_id:row.id,p_action:"preview"});
      if (result.delivered) {
        feedback("La copia ya fue entregada.","info");
        return;
      }
      report.value = JSON.stringify(result.report,null,2);
      review = result.review;
      report.hidden = deliver.hidden = false;
    }));
    deliver.addEventListener("click",() => action(deliver,async () => {
      if (!review) return;
      const token = review;
      review = null;
      report.value = "";
      report.hidden = deliver.hidden = true;
      await rpc("support_personal_data",{p_id:row.id,p_action:"deliver",p_review:token});
      void refreshSupportCount();
      if (controls.isConnected) {
        await load("admin",row.id);
        feedback("Copia entregada en el pedido.","success");
      }
    }));
    controls.append(centeredActions(preview),report,centeredActions(deliver));
    return controls;
  }

  function conversation(page,row,openTicket) {
    const item = ticketCard(row,page === "admin");
    const detail = build("details");
    detail.append(build("summary","Conversación"));
    const messages = build("div");
    messages.className = "support-thread";
    messages.setAttribute("aria-live","polite");
    const more = build("button","Ver más mensajes");
    more.type = "button";
    more.className = "secondary";
    more.hidden = true;
    let cursor = 0;
    let loaded = false;

    async function loadMessages() {
      const batch = await rpc("support_thread",{p_id:row.id,p_after:cursor});
      for (const message of batch.slice(0,50)) {
        const entry = build("article");
        entry.append(build("strong",message.from_support ? "Soporte" : "Solicitante"),
          build("small",stamp(message.created_at)),build("p",message.message));
        messages.append(entry);
        cursor = message.id;
      }
      if (!cursor) messages.replaceChildren(build("p","Todavía no hay respuestas."));
      more.hidden = batch.length <= 50;
      loaded = true;
    }
    more.addEventListener("click",() => action(more,loadMessages));
    detail.addEventListener("toggle",() => {
      if (detail.open && !loaded) loadMessages().catch(error => {
        if (detail.isConnected && (page !== "admin" || adminDialog.open)) feedback(errorText(error),"error",error);
      });
    });
    const form = build("form");
    form.className = "nested support-reply";
    const reply = build("textarea");
    reply.rows = 3;
    reply.maxLength = 2000;
    if (page === "admin") {
      const state = build("select");
      for (const [value,label] of Object.entries(statuses)) state.add(new Option(label,value));
      state.value = row.status;
      labeled(form,"Estado",state);
      labeled(form,"Nueva respuesta para el usuario",reply,"Opcional. Hasta 2000 caracteres.");
      submit(form,"Guardar revisión",action,async () => {
        const revision = revisions.admin;
        await rpc("admin_support",{p_id:row.id,p_status:state.value,p_response:reply.value.trim()});
        void refreshSupportCount();
        if (revision === revisions.admin) {
          await load(page,row.id);
          feedback("Pedido actualizado.","success");
        }
      });
    } else {
      reply.required = true;
      labeled(form,"Tu respuesta",reply,"Obligatoria. Hasta 2000 caracteres.");
      submit(form,"Enviar respuesta",action,async () => {
        if (!reply.value.trim()) throw new InputValidationError("Escribí una respuesta.");
        await rpc("support_reply",{p_id:row.id,p_message:reply.value.trim()});
        void refreshSupportCount();
        await load(page,row.id);
        feedback("Respuesta enviada.","success");
      });
    }
    detail.append(messages,centeredActions(more),form);
    detail.open = page !== "admin" && row.id === openTicket;
    if (row.has_attachment) {
      const attachment = build("button","Descargar captura");
      attachment.type = "button";
      attachment.className = "secondary";
      attachment.addEventListener("click",() => action(attachment,async () => {
        downloadScreenshot(await rpc("support_attachment",{p_id:row.id}));
      }));
      item.append(centeredActions(attachment));
    }
    if (row.subject === "Solicitud de datos personales" && row.message === "Solicito una copia de mis datos personales.") {
      item.append(personalDataControls(page,row));
    }
    item.append(detail);
    return item;
  }

  function backupPanel(policy) {
    const panel = build("div");
    const exportForm = build("form");
    exportForm.className = "nested";
    exportForm.append(build("h3","Crear respaldo"),build("p",
      "Descargá el esquema y los datos de la app en un solo archivo cifrado. Para respaldos reales, usá una frase larga y única."));
    const phrase = input("password");
    const repeat = input("password");
    for (const field of [phrase,repeat]) {
      field.required = true;
      field.autocomplete = "new-password";
    }
    labeled(exportForm,"Frase de paso",phrase,"Al menos " + policy.min_length + " caracteres y hasta 72 bytes." +
      (policy.complex ? " Incluí mayúsculas, minúsculas, números y símbolos." : ""));
    labeled(exportForm,"Repetí la frase de paso",repeat,"Ingresá exactamente la misma frase.");
    submit(exportForm,"Descargar respaldo",action,async () => {
      const password = phrase.value;
      if (password !== repeat.value) throw new InputValidationError("Las frases de paso no coinciden.");
      if (!validBackupPhrase(password,policy)) {
        throw new InputValidationError("La frase debe tener al menos " + policy.min_length + " caracteres y hasta 72 bytes" +
          (policy.complex ? ", con mayúsculas, minúsculas, números y símbolos." : "."));
      }
      const [snapshot,response] = await Promise.all([
        rpc("admin_export_backup"),fetch(new URL("../schema.sql?v=1.18.11",import.meta.url),{cache:"no-store"})
      ]);
      if (!response.ok) throw new Error("No pudimos obtener el esquema versionado del sitio.");
      const schema = await response.text();
      if (!schema.startsWith("begin;")) throw new Error("El esquema publicado tiene un formato inválido.");
      downloadBackup(await encryptBackup({schema,snapshot},password),
        "amigo-invisible-" + new Date().toISOString().replace(/[:.]/g,"-") + ".amigobak");
      exportForm.reset();
      feedback("Respaldo cifrado generado.","success");
    });

    const importForm = build("form");
    importForm.className = "nested";
    importForm.append(build("h3","Restaurar respaldo"),build("p",
      "La restauración reemplaza los datos de la app. Las cuentas asociadas deben existir en el proyecto con los mismos identificadores. El archivo no incluye credenciales, sesiones ni secretos de Supabase."));
    const file = input("file");
    file.accept = ".amigobak";
    file.required = true;
    const originalPhrase = input("password");
    originalPhrase.required = true;
    originalPhrase.autocomplete = "off";
    labeled(importForm,"Archivo cifrado",file,"Seleccioná un respaldo de Amigo Invisible con extensión .amigobak.");
    labeled(importForm,"Frase de paso del respaldo",originalPhrase,"Usá la misma frase con la que se creó ese respaldo.");
    const review = build("div");
    let currentBackup;
    function clearReview() {
      currentBackup = undefined;
      review.replaceChildren();
    }
    file.addEventListener("change",clearReview);
    originalPhrase.addEventListener("input",clearReview);
    importForm.addEventListener("reset",clearReview);
    submit(importForm,"Abrir y verificar respaldo",action,async () => {
      clearReview();
      const selected = file.files[0];
      const password = originalPhrase.value;
      const backup = await decryptBackup(selected,password).catch(error => {
        if (error.message === "El archivo no es un respaldo compatible de Amigo Invisible." ||
            error.message === "No pudimos abrir el respaldo. Revisá la frase de paso y que el archivo esté íntegro.") {
          throw new InputValidationError(error.message);
        }
        throw error;
      });
      if (file.files[0] !== selected || originalPhrase.value !== password) return;
      currentBackup = backup;
      const extract = build("button","Descargar esquema SQL");
      extract.type = "button";
      extract.className = "secondary";
      extract.addEventListener("click",() => {
        downloadBackup(new Blob([backup.schema],{type:"text/plain"}),"amigo-invisible-esquema.sql");
      });
      review.append(centeredActions(extract));
      const summary = await rpc("admin_restore_backup",{p_snapshot:backup.snapshot,p_confirmation:"",p_preview:true});
      if (currentBackup !== backup) return;
      const confirmationForm = build("form");
      confirmationForm.className = "nested";
      const confirmation = input("text");
      confirmation.required = true;
      confirmation.pattern = "RESTAURAR";
      confirmation.autocomplete = "off";
      confirmationForm.append(build("p",
        "El respaldo contiene " + summary.events + " sorteos, " + summary.members +
        " inscripciones y " + summary.profiles + " perfiles."));
      confirmation.dataset.format = "Escribí RESTAURAR en mayúsculas y sin espacios.";
      labeled(confirmationForm,"Confirmación",confirmation,confirmation.dataset.format);
      submit(confirmationForm,"Restaurar datos",action,async () => {
        if (currentBackup !== backup) return;
        try {
          await rpc("admin_restore_backup",{p_snapshot:backup.snapshot,p_confirmation:confirmation.value,p_preview:false});
        } catch (error) {
          if (error.code === "21000" && error.message?.includes("requires a WHERE clause")) {
            throw new Error("Supabase rechazó el reemplazo. La restauración se revirtió. Verificá que esté aplicada la última migración.");
          }
          if (error.code === "55P03" || error.code === "40P01") {
            throw new Error("La base está ocupada. La restauración se revirtió. Volvé a intentar en unos minutos.");
          }
          throw error;
        }
        importForm.reset();
        feedback("Respaldo restaurado.","success");
        await load("admin");
      });
      review.append(confirmationForm);
    });
    panel.append(exportForm,importForm,review);
    return panel;
  }

  function render(page,view,row,openTicket) {
    if (page === "support") return conversation(page,row,openTicket);
    if (view === "feedback") {
      const source = row.source === "draw" ? "Sorteo" : "Perfil";
      const reaction = reactions[row.rating - 1] || "—";
      const date = stamp(row.created_at);
      return {
        cells:[date,source,row.title || "—",reaction,row.comment || "—"],
        mobile:[reaction + " " + (row.title || source),date]
      };
    }
    if (view === "support") return adminTicket(row,openTicket);
    if (view === "database") return databaseCard(row,() => load("admin"),
      button => {
        if (!confirm("¿Ejecutar VACUUM FULL en la base de datos? Las tablas procesadas se bloquearán temporalmente.")) return;
        action(button,async () => {
          button.textContent = "Compactando…";
          try {
            const {before,after} = await compactDatabase();
            if (adminView === "database" && adminDialog.open) await load("admin");
            feedback("Compactación terminada. Antes: "+numberFormat.format(before / 1000000)+
              " MB. Después: "+numberFormat.format(after / 1000000)+" MB.","success");
          } finally {
            button.textContent = "Ejecutar VACUUM FULL";
          }
        });
      });
    if (view === "backup") return backupPanel(row);
    if (view === "security") {
      const panel = build("div");
      const form = build("form");
      form.className = "nested";
      const minimum = input("number",row.min_length);
      minimum.min = 4;
      minimum.max = 64;
      minimum.required = true;
      const complexity = input("checkbox");
      complexity.checked = row.complex;
      labeled(form,"Largo mínimo de contraseñas y frases de respaldo",minimum,"Ingresá un número entero entre 4 y 64.");
      labeled(form,"Exigir mayúsculas, minúsculas, números y símbolos",complexity);
      form.append(build("p","La misma política se aplica a las contraseñas de cuentas locales y a las frases de paso de los nuevos respaldos. El mínimo inicial es 8; podés elegir desde 4 para pruebas."));
      submit(form,"Guardar política",action,async () => {
        await rpc("admin_password_policy",{p_min_length:Number(minimum.value),p_complex:complexity.checked});
        feedback("Política guardada.","success");
      });

      const idleForm = build("form");
      idleForm.className = "nested";
      const minutes = input("number",row.idle_minutes);
      minutes.min = 5;
      minutes.max = 120;
      minutes.step = 1;
      minutes.required = true;
      labeled(idleForm,"Cierre por inactividad (minutos)",minutes,
        "Ingresá un número entero entre 5 y 120. Se aplica a todas las cuentas cuando cargan o recargan la app.");
      submit(idleForm,"Guardar tiempo de inactividad",action,async () => {
        const value = Number(minutes.value);
        await rpc("admin_idle_policy",{p_minutes:value});
        if (!idleForm.isConnected) return;
        updateIdleMinutes(value);
        if (idleForm.isConnected) feedback("Tiempo de inactividad guardado.","success");
      });
      panel.append(form,idleForm);
      return panel;
    }
    if (view === "users") {
      const nameLabel = row.name || row.username || "Cuenta";
      const accessLabel = row.access?.blocked ? row.method + " · Deshabilitado" : row.method;
      const cells = [build("code",row.id),actorBadge(nameLabel,row.avatar),
        row.contact_email || "Sin correo",accessLabel,stamp(row.created_at),stamp(row.last_sign_in_at)];
      const mobile = [actorBadge(nameLabel,row.avatar,"span"),accessLabel];
      const edit = build("details");
      edit.append(build("summary","Editar usuario y correo"));
      const profileForm = build("form");
      profileForm.className = "nested";
      const name = input("text",row.name || row.username);
      const email = input("email",row.contact_email);
      name.required = email.required = true;
      name.maxLength = 100;
      email.maxLength = 254;
      labeled(profileForm,"Usuario",name,"Obligatorio. Hasta 100 caracteres.");
      labeled(profileForm,"Correo de contacto",email,"Obligatorio. Usá un correo válido de hasta 254 caracteres.");
      submit(profileForm,"Guardar perfil",action,async () => {
        if (!name.value.trim()) throw new InputValidationError("Ingresá un usuario.");
        try {
          await rpc("admin_profile",{p_id:row.id,p_name:name.value,p_email:email.value});
        } catch (error) {
          if (error.code === "23505" && error.message === "amigo_email_taken") {
            throw new InputValidationError("Ese correo ya está asociado a otra cuenta.");
          }
          if (error.code === "23514") throw new InputValidationError("Ingresá un correo de contacto válido.");
          throw error;
        }
        await load("admin");
        feedback("Perfil actualizado.","success");
      });
      edit.append(profileForm);
      const controls = [edit];
      if (!row.access || row.access.protected) return {cells,controls,mobile};
      const access = build("form");
      access.className = "nested";
      const blocked = row.access.blocked;
      submit(access,blocked ? "Habilitar ingreso" : "Deshabilitar ingreso",action,async () => {
        if (!confirm(blocked ? "¿Habilitar el ingreso a esta cuenta?" : "¿Deshabilitar el ingreso a esta cuenta y liberar su correo para nuevos registros?")) return;
        try {
          await rpc("admin_set_account_access",{p_user:row.id,p_block:!blocked});
        } catch (error) {
          if (error.code === "23514" && error.message === "amigo_reactivation_contact_email_required") {
            edit.open = true;
            throw new InputValidationError("Ingresá un correo de contacto válido en Editar usuario y correo. Guardalo antes de habilitar el ingreso.");
          }
          if (error.code === "23514" && error.message === "amigo_reactivation_login_email_required") {
            throw new InputValidationError("Esta cuenta necesita un correo de inicio de sesión válido y verificado. Cambiar el correo de contacto no modifica el de acceso.");
          }
          if (error.code === "23505" && error.message === "amigo_reactivation_contact_email_taken") {
            edit.open = true;
            throw new InputValidationError("Ese correo ya está asociado a otra cuenta. Cambiá el correo de contacto y volvé a habilitar el ingreso.");
          }
          if (error.code === "23505" && error.message === "amigo_reactivation_login_email_taken") {
            throw new InputValidationError("El correo de inicio de sesión ya está asociado a otra cuenta. Cambiá el correo de acceso antes de habilitar el ingreso.");
          }
          throw error;
        }
        await load("admin");
        feedback(blocked ? "Ingreso habilitado." : "Ingreso deshabilitado.","success");
      });
      controls.push(access);
      if (row.can_reset && !blocked) {
        const details = build("details");
        details.append(build("summary","Restablecer contraseña"));
        const form = build("form");
        form.className = "nested";
        const temporary = build("output");
        temporary.hidden = true;
        temporary.className = "temporary-password";
        details.addEventListener("toggle",() => {
          if (!details.open) {
            temporary.textContent = "";
            temporary.hidden = true;
          }
        });
        submit(form,"Generar contraseña temporal",action,async () => {
          if (!confirm("¿Invalidar la contraseña actual y generar una temporal?")) return;
          const value = await rpc("admin_issue_password",{p_user:row.id});
          temporary.textContent = "Válida por 24 horas y por un solo cambio: " + value;
          temporary.hidden = false;
        });
        form.append(temporary);
        details.append(form);
        controls.push(details);
      }
      return {cells,controls,mobile};
    }
    if (view === "audit") {
      const reference = build("div");
      reference.className = "admin-audit-reference";
      reference.append(build("code",row.entry_id || "—"));
      if (row.target) {
        const target = build("small","Registro afectado ");
        target.append(build("code",row.target));
        reference.append(target);
      }
      const label = auditLabels[row.action] || row.action;
      const actor = row.actor || "Sistema";
      const date = stamp(row.at);
      return {cells:[reference,label,date,actorBadge(actor,row.actor_avatar)],mobile:[label,actor,date]};
    }

    const status = row.drawn ? "Realizado" : "Pendiente";
    const giftDate = displayDate(row.gift_date);
    const mobile = [row.title,status,"Entrega " + giftDate];
    const cells = [build("code",row.id),row.title,row.join_code ? build("code",row.join_code) : "—",status,String(row.count),
      displayDate(row.close_date),giftDate];
    if (view !== "active") return {cells,mobile};
    const deletion = build("details");
    deletion.append(build("summary","Eliminar sorteo"));
    const deleteForm = build("form");
    deleteForm.className = "nested";
    deleteForm.append(build("p","Se eliminarán el sorteo, las inscripciones y las asignaciones."));
    const confirmation = input("text");
    confirmation.required = true;
    confirmation.pattern = "ELIMINAR";
    confirmation.autocomplete = "off";
    confirmation.dataset.format = "Escribí ELIMINAR en mayúsculas y sin espacios.";
    labeled(deleteForm,"Confirmación",confirmation,confirmation.dataset.format);
    submit(deleteForm,"Eliminar sorteo",action,async () => {
      await rpc("delete_event",{p_event:row.id,p_confirmation:confirmation.value});
      await load("admin");
      feedback("Sorteo eliminado.","success");
    });
    deleteForm.querySelector("button").classList.add("danger");
    deletion.append(deleteForm);
    const details = build("details");
    details.append(build("summary","Editar sorteo"));
    const form = build("form");
    form.className = "nested";
    const title = input("text",row.title);
    title.maxLength=100;
    title.required=true;
    const close = input("date",row.close_date);
    const gift = input("date",row.gift_date);
    const cap = input("number",row.capacity);
    cap.min=Math.max(2,row.count);
    cap.max=50;
    const localToday = () => new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Argentina/Buenos_Aires"}).format(new Date());
    const reset = input("checkbox");
    const resetLabel = build("label","Anular las asignaciones y dejar el sorteo pendiente");
    resetLabel.prepend(reset);
    function syncDates() {
      const today = localToday();
      const rules = adminEditRules(row,close.value,today);
      const changed = close.value !== row.close_date;
      close.min = changed || row.close_date >= today ? today : row.close_date;
      gift.min = gift.value !== row.gift_date || row.gift_date >= today ? today : row.gift_date;
      cap.disabled = rules.capacityLocked;
      resetLabel.hidden = !rules.resetRequired;
      reset.required = rules.resetRequired;
      if (resetLabel.hidden) reset.checked = false;
    }
    close.addEventListener("input",syncDates);
    close.addEventListener("change",syncDates);
    gift.addEventListener("input",syncDates);
    gift.addEventListener("change",syncDates);
    syncDates();
    close.required=gift.required=true;
    labeled(form,"Título",title,"Obligatorio. Hasta 100 caracteres.");
    labeled(form,"Cierre",close,"Si lo cambiás, elegí desde hoy y antes de la entrega.");
    labeled(form,"Entrega",gift,"Si la cambiás, elegí desde hoy y después del cierre.");
    labeled(form,"Cupo fijo",cap,"Dejá vacío para que sea ilimitado. Un cupo fijo debe cubrir a los inscriptos y no superar 50.");
    form.append(resetLabel);
    submit(form,"Guardar cambios",action,async () => {
      syncDates();
      if (!form.reportValidity()) return;
      if (!title.value.trim()) throw new InputValidationError("Ingresá un título para el sorteo.");
      if (close.value >= gift.value) throw new InputValidationError("El cierre debe ser anterior a la entrega.");
      if (adminEditRules(row,close.value,localToday()).resetRequired && !reset.checked) {
        throw new InputValidationError("Para modificar el cierre de un sorteo realizado, marcá la opción de anular las asignaciones.");
      }
      if (reset.checked && !confirm("¿Anular las asignaciones actuales? Cuando cierre la inscripción, se podrá volver a sortear.")) return;
      await rpc("admin_reschedule",{p_id:row.id,p_title:title.value,p_close:close.value,p_gift:gift.value,
        p_capacity:cap.disabled ? row.capacity : (cap.value ? Number(cap.value) : null),p_reset:reset.checked});
      await load("admin");
      feedback("Sorteo actualizado.","success");
    });
    details.append(form);
    return {cells,controls:[details,deletion],mobile};
  }

  const supportForm = get("support-form");
  const supportType = get("support-type");
  const supportSubject = get("support-subject");
  const supportMessage = get("support-message");

  function updateSupportFields() {
    const personalData = supportType.value === "personal-data";
    get("support-general-fields").hidden = personalData;
    get("support-personal-data-help").hidden = !personalData;
    supportSubject.required = !personalData;
    supportMessage.required = !personalData;
  }

  supportType.addEventListener("change",updateSupportFields);
  updateSupportFields();
  supportForm.addEventListener("submit",event => {
    event.preventDefault();
    action(event.submitter,async () => {
      const personalData = supportType.value === "personal-data";
      const file = personalData ? null : get("support-attachment").files[0];
      const subject = personalData ? "Solicitud de datos personales" : supportSubject.value.trim();
      const message = personalData ? "Solicito una copia de mis datos personales." : supportMessage.value.trim();
      if (!subject) throw new InputValidationError("Ingresá el asunto del pedido.");
      if (!message) throw new InputValidationError("Contanos qué necesitás en el campo del mensaje.");
      const params = {p_subject:subject,p_message:message,p_event:personalData ? null : (eventPicker.value || null)};
      if (file) {
        params.p_attachment = await readScreenshot(file);
        await rpc("support_create_with_attachment",params);
      } else {
        await rpc("support_create",params);
      }
      void refreshSupportCount();
      supportForm.reset();
      updateSupportFields();
      offsets.support = 0;
      await load("support");
      feedback("Pedido enviado a administración.","success");
    });
  });
  for (const page of ["support","admin"]) {
    for (const [control,delta] of [["prev",-20],["next",20]]) {
      get(page+"-"+control).addEventListener("click",() => {
        offsets[page] = Math.max(0,offsets[page]+delta);
        load(page);
      });
    }
  }
  supportFilter.addEventListener("change",() => {
    if (adminView !== "support" || !adminDialog.open) return;
    offsets.admin = 0;
    get("admin-results").replaceChildren();
    load("admin");
  });
  for (const option of get("admin-dashboard").querySelectorAll("[data-admin-view]")) {
    option.addEventListener("click",() => {
      adminView = option.dataset.adminView;
      offsets.admin = 0;
      supportFilter.value = "open";
      get("admin-support-filter").hidden = adminView !== "support";
      get("admin-title").textContent = option.textContent;
      adminDialog.showModal();
      load("admin");
    });
  }
  adminDialog.addEventListener("close",() => {
    revisions.admin++;
    get("admin-support-filter").hidden = true;
    get("admin-results").replaceChildren();
  });

  return {
    show(target) {
      if (target === "#support") {
        void refreshSupportCount();
        load("support");
      }
    },
    events(rows,current,offset) {
      const key = JSON.stringify([offset,rows]);
      if (eventsVersion === key) return;
      const selected = eventPicker.value || (!eventsVersion && current) || "";
      const previous = eventPicker.selectedOptions[0];
      const options = rows.map(row => new Option(row.title,row.id));
      if (rows.some(row => row.id === selected)) selectedOffset = offset;
      else if (selected && selectedOffset !== offset && previous?.value === selected) {
        options.unshift(new Option(previous.text,selected));
      }
      pickerOffset = offset;
      eventsVersion = key;
      eventPicker.replaceChildren(new Option("Consulta general",""),...options);
      eventPicker.value = options.some(option => option.value === selected) ? selected : "";
    },
    reset() {
      for (const page of ["support","admin"]) {
        revisions[page]++;
        offsets[page] = 0;
        get(selectors[page]).replaceChildren();
      }
      supportForm.reset();
      updateSupportFields();
      adminView = null;
      eventPicker.replaceChildren(new Option("Consulta general",""));
      eventsVersion = "";
    }
  };
}
