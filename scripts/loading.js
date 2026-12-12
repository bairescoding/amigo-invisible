const pending = new WeakMap();
const gift = new URL("../assets/story/gift.svg",import.meta.url);

export function showLoading(anchor,message) {
  pending.get(anchor)?.();

  const status = document.createElement("div");
  status.className = "app-loading";
  status.setAttribute("role","status");
  anchor.before(status);

  const timer = setTimeout(() => {
    const icon = document.createElement("img");
    icon.src = gift.href;
    icon.alt = "";
    icon.width = icon.height = 32;
    status.append(icon,message);
  },160);

  function stop() {
    clearTimeout(timer);
    status.remove();
    if (pending.get(anchor) === stop) pending.delete(anchor);
  }

  pending.set(anchor,stop);
  return stop;
}
