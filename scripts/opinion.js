export const reactions = ["😞","😐","🙂","😍"];

export function setupOpinion({rpc,getUser,notify,errorText,reportVisibleError}) {
  const get = id => document.getElementById(id);
  const dialog = get("opinion-dialog");
  const form = get("opinion-form");
  const status = get("opinion-status");
  const send = get("opinion-send");
  const close = get("close-opinion");
  const optOut = get("opinion-opt-out");
  let request = null;
  let pending = null;
  let active = null;

  function available() {
    return getUser() && !document.hidden && !dialog.open &&
      !document.querySelector("dialog[open]:not(#event)");
  }

  function open(draw) {
    active = {draw,user:getUser(),id:crypto.randomUUID(),busy:false};
    form.reset();
    send.disabled = true;
    close.disabled = optOut.disabled = false;
    status.textContent = "";
    get("opinion-context").textContent = draw ? "Sorteo: " + draw.title : "";
    optOut.hidden = !draw;
    dialog.showModal();
  }

  async function check() {
    if (!available() || request) return;
    if (pending) {
      const draw = pending;
      pending = null;
      open(draw);
      return;
    }
    const user = getUser();
    const task = rpc("feedback_next");
    request = task;
    try {
      const draw = await task;
      if (request === task && getUser() === user && draw) pending = draw;
    } catch {
      // Una interrupción se vuelve a intentar con el próximo refresco.
    } finally {
      if (request === task) request = null;
    }
    if (pending && available()) void check();
  }

  async function submit(save,message) {
    if (!active || active.busy) return;
    const entry = active;
    entry.busy = true;
    send.disabled = close.disabled = optOut.disabled = true;
    status.textContent = "";
    try {
      await save(entry);
      if (active !== entry || getUser() !== entry.user) return;
      dialog.close();
      notify(message,"success");
    } catch (error) {
      if (active === entry) {
        status.textContent = errorText(error);
        reportVisibleError(status.textContent,dialog,error);
      }
    } finally {
      if (active === entry) {
        entry.busy = false;
        send.disabled = !form.elements.rating.value;
        close.disabled = optOut.disabled = false;
      }
    }
  }

  get("open-opinion").addEventListener("click",() => {
    if (getUser() && !dialog.open) open(null);
  });
  close.addEventListener("click",() => dialog.close());
  dialog.addEventListener("cancel",event => {
    if (active?.busy) event.preventDefault();
  });
  dialog.addEventListener("close",() => { if (!dialog.open) active = null; });
  form.addEventListener("change",() => {
    send.disabled = active?.busy || !form.elements.rating.value;
  });
  form.addEventListener("submit",event => {
    event.preventDefault();
    const rating = Number(form.elements.rating.value);
    if (!rating) return;
    void submit(entry => rpc("feedback_submit",{
      p_id:entry.id,p_draw:entry.draw?.id ?? null,p_rating:rating,
      p_comment:get("opinion-comment").value.trim()
    }),"¡Gracias por compartir tu opinión!");
  });
  optOut.addEventListener("click",() => {
    void submit(() => rpc("feedback_opt_out"),"Se desactivaron las invitaciones de opinión.");
  });
  return {
    check,
    reset() {
      request = pending = active = null;
      if (dialog.open) dialog.close();
      form.reset();
    }
  };
}
