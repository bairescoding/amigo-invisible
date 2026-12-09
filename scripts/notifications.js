const types = {
  info: {title:"Información",icon:"ℹ",time:5000},
  success: {title:"Éxito",icon:"✓",time:5000},
  validation: {title:"Revisá los datos",icon:"!",time:8000},
  error: {title:"Error",icon:"!",time:8000}
};

export function createNotifier(notice,onError) {
  const icon = notice.querySelector(".notice-icon");
  const announcement = notice.querySelector(".notice-text");
  const close = notice.querySelector(".notice-close");
  const heading = notice.querySelector("strong");
  const message = notice.querySelector("p");
  let timer;
  let previousFocus;
  function dismiss() {
    clearTimeout(timer);
    const restoreFocus = document.activeElement === close && previousFocus?.isConnected;
    if (notice.hidePopover && notice.matches(":popover-open")) notice.hidePopover();
    notice.hidden = true;
    if (restoreFocus) previousFocus.focus();
  }
  close.addEventListener("click",dismiss);
  return (text,type = "info",error) => {
    dismiss();
    if (!text) return;
    previousFocus = document.activeElement;
    const style = types[type];
    const dialogs = document.querySelectorAll("dialog[open]");
    (dialogs[dialogs.length - 1] ?? document.body).append(notice);
    notice.dataset.type = type;
    announcement.setAttribute("role",type === "error" || type === "validation" ? "alert" : "status");
    icon.textContent = style.icon;
    heading.textContent = style.title;
    message.textContent = text;
    notice.hidden = false;
    notice.showPopover?.();
    timer = setTimeout(dismiss,style.time);
    if (type === "error") onError?.(text,dialogs[dialogs.length - 1],error);
  };
}
