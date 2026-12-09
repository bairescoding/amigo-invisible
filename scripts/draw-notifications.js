const messages = {
  joined: "Te uniste al sorteo",
  drawn: "Ya se realizó el sorteo",
  gift: "Llegó la fecha de los regalos"
};
const pageSize = 20;

export function setupDrawNotifications({rpc,getUser,eventLink,errorText}) {
  const el = id => document.getElementById(id);
  const dialog = el("draw-notifications");
  const list = el("draw-notification-list");
  const status = el("draw-notification-status");
  const badge = el("draw-notification-count");
  const menu = el("account-menu");
  const summary = menu.querySelector("summary");
  const previous = el("draw-notification-prev");
  const next = el("draw-notification-next");
  const enableBadge = el("enable-notification-badge");
  let revision = 0;
  let offset = 0;
  let count = 0;
  let loading = false;
  let saving = false;

  function showCount(value) {
    count = value;
    badge.hidden = value === 0;
    badge.textContent = value > 99 ? "99+" : String(value);
    summary.setAttribute("aria-label", value
      ? `Mi cuenta · ${value} ${value === 1 ? "notificación pendiente" : "notificaciones pendientes"}`
      : "Mi cuenta");
    const badgeUpdate = value ? navigator.setAppBadge?.(value) : navigator.clearAppBadge?.();
    badgeUpdate?.catch(() => {});
  }

  function render(rows) {
    list.replaceChildren(...rows.map(item => {
      const row = document.createElement("li");
      const link = document.createElement("a");
      link.href = eventLink(item.event_id);
      link.textContent = `${messages[item.kind]} · ${item.title}`;
      link.addEventListener("click", event => {
        if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) dialog.close();
      });
      const read = document.createElement("button");
      read.type = "button";
      read.className = "secondary";
      read.textContent = "Marcar como leída";
      read.addEventListener("click", () => markRead(item,read));
      row.append(link,read);
      return row;
    }));
    el("draw-notification-pages").hidden = !offset && count <= pageSize;
    previous.disabled = offset === 0;
    next.disabled = offset + pageSize >= count;
    status.textContent = rows.length ? "" : "No tenés notificaciones pendientes.";
  }

  async function refresh(page = dialog.open ? offset : null) {
    const user = getUser();
    if (!user || saving) return;
    const request = ++revision;
    loading = page !== null;
    try {
      const result = await rpc("notification_page",{p_offset:page});
      if (request !== revision || user !== getUser()) return;
      showCount(result.count);
      if (page === null || !dialog.open) return;
      const lastPage = Math.max(0,Math.floor((result.count - 1) / pageSize) * pageSize);
      if (page > lastPage) return refresh(lastPage);
      offset = page;
      render(result.rows);
    } catch (error) {
      if (request === revision && user === getUser() && dialog.open) status.textContent = errorText(error);
    } finally {
      if (request === revision) loading = false;
    }
  }

  async function markRead(item,button) {
    if (saving || loading) return;
    const user = getUser();
    const request = ++revision;
    saving = true;
    button.disabled = true;
    try {
      await rpc("notification_read",{p_event:item.event_id,p_kind:item.kind,p_occurrence:item.occurrence});
      if (request !== revision || user !== getUser()) return;
      button.closest("li").remove();
      showCount(Math.max(0,count - 1));
      saving = false;
      await refresh();
    } catch (error) {
      if (request === revision && user === getUser() && dialog.open) {
        const message = errorText(error);
        saving = false;
        await refresh();
        if (user === getUser() && dialog.open) status.textContent = message;
      }
    } finally {
      if (request === revision) saving = false;
      button.disabled = false;
    }
  }

  previous.addEventListener("click",() => {
    if (!loading) void refresh(offset - pageSize);
  });
  next.addEventListener("click",() => {
    if (!loading) void refresh(offset + pageSize);
  });
  el("open-draw-notifications").addEventListener("click",() => {
    menu.open = false;
    offset = 0;
    list.replaceChildren();
    el("draw-notification-pages").hidden = true;
    status.textContent = "Cargando notificaciones…";
    enableBadge.hidden = !navigator.setAppBadge || globalThis.Notification?.permission !== "default";
    dialog.showModal();
    void refresh(0);
  });
  el("close-draw-notifications").addEventListener("click",() => dialog.close());
  enableBadge.addEventListener("click",async () => {
    try {
      await Notification.requestPermission();
      showCount(count);
    } catch {
      status.textContent = "No pudimos activar el contador de la app.";
    }
    enableBadge.hidden = Notification.permission !== "default";
  });

  return {refresh,reset() {
    revision++;
    saving = false;
    loading = false;
    offset = 0;
    list.replaceChildren();
    if (dialog.open) dialog.close();
    showCount(0);
  }};
}
