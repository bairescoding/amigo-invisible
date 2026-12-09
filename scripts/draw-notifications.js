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
      const text = document.createElement("span");
      text.textContent = `${messages[item.kind]} · ${item.title}`;
      link.title = text.textContent;
      link.append(text);
      link.addEventListener("click",event => {
        if (event.defaultPrevented || event.button !== 0) return;
        const sameTab = !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
        if (sameTab) event.preventDefault();
        void openNotification(item,link.href,sameTab);
      });
      link.addEventListener("auxclick",event => {
        if (!event.defaultPrevented && event.button === 1) void openNotification(item,link.href,false);
      });
      row.append(link);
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

  async function openNotification(item,href,sameTab) {
    const user = getUser();
    if (!user || saving) return;
    const request = ++revision;
    saving = true;
    loading = false;
    status.textContent = "";
    try {
      await rpc("notification_read",{p_event:item.event_id,p_kind:item.kind,p_occurrence:item.occurrence});
      if (request !== revision || user !== getUser()) return;
      showCount(Math.max(0,count - 1));
      if (sameTab) {
        dialog.close();
        location.assign(href);
      }
    } catch (error) {
      if (request === revision && user === getUser() && dialog.open) status.textContent = errorText(error);
      return;
    } finally {
      if (request === revision) saving = false;
    }
    if (!sameTab) await refresh();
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
