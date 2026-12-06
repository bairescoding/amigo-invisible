(() => {
  const footerVersion = document.getElementById("site-version").textContent.trim();
  const notice = document.getElementById("app-update");
  const message = document.getElementById("app-update-message");
  const notes = document.getElementById("app-update-notes");
  const list = document.getElementById("app-update-list");
  const validVersion = /^\d+\.\d+\.\d+$/;
  const installedVersion = footerVersion.replace(/^v/,"");
  if (!validVersion.test(installedVersion)) return;
  let latest = null;
  let dismissed = null;
  let checking = false;

  function compareVersions(left,right) {
    const a = left.split(".").map(Number);
    const b = right.split(".").map(Number);
    return a[0]-b[0] || a[1]-b[1] || a[2]-b[2];
  }

  async function checkVersion() {
    if (checking || document.hidden) return;
    checking = true;
    try {
      const url = new URL("./version.json",location.href);
      url.searchParams.set("_",String(Date.now()));
      const response = await fetch(url,{cache:"no-store"});
      if (!response.ok) return;
      const update = await response.json();
      if (typeof update?.version !== "string" || !validVersion.test(update.version) ||
          compareVersions(update.version,installedVersion) <= 0 ||
          (latest && compareVersions(update.version,latest) <= 0)) return;
      latest = update.version;
      if (latest === dismissed) return;
      const items = Array.isArray(update.notes)
        ? update.notes.filter(item => typeof item === "string" && item.trim()).slice(0,20)
        : [];
      list.replaceChildren(...items.map(item => {
        const li = document.createElement("li");
        li.textContent = item;
        return li;
      }));
      notes.open = false;
      notes.hidden = items.length === 0;
      message.textContent = "Amigo Invisible v" + latest + " está disponible.";
      notice.hidden = false;
    } catch {
      // Una consulta fallida no afecta al resto de la app.
    } finally {
      checking = false;
    }
  }

  document.getElementById("app-update-now").addEventListener("click",() => {
    if (!latest) return;
    const url = new URL(location.href);
    if (url.searchParams.get("v") === latest) url.searchParams.set("_actualizacion",String(Date.now()));
    url.searchParams.set("v",latest);
    location.replace(url.href);
  });
  document.getElementById("app-update-later").addEventListener("click",() => {
    dismissed = latest;
    notice.hidden = true;
  });
  document.addEventListener("visibilitychange",checkVersion);
  window.addEventListener("pageshow",event => { if (event.persisted) checkVersion(); });
  checkVersion();
})();
