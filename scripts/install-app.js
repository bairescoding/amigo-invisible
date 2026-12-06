(() => {
  const ua = navigator.userAgent;
  const android = /Android/i.test(ua) || navigator.userAgentData?.platform === "Android";
  const apple = /iPhone|iPad|iPod/i.test(ua) ||
    (/^Mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1);
  if ((!android && !apple) || navigator.standalone ||
      matchMedia("(display-mode: standalone)").matches ||
      matchMedia("(display-mode: minimal-ui)").matches) return;

  const banner = document.getElementById("install-app");
  const button = document.getElementById("install-app-open");
  const instructions = document.getElementById("install-app-instructions");
  const storageKey = "amigo-install-dismissed";
  let dismissed = false;
  let promptEvent = null;
  try { dismissed = sessionStorage.getItem(storageKey) === "1"; } catch {}
  if (dismissed) return;

  instructions.textContent = apple
    ? "En Safari, tocá Compartir → Agregar a Inicio. Si aparece Abrir como app web, activalo y tocá Agregar."
    : "En Chrome, abrí el menú ⋮ y elegí Instalar aplicación o Agregar a la pantalla principal.";
  banner.hidden = false;

  function dismiss() {
    banner.hidden = true;
    try { sessionStorage.setItem(storageKey,"1"); } catch {}
  }

  if (android) {
    window.addEventListener("beforeinstallprompt",event => {
      if (banner.hidden) return;
      event.preventDefault();
      promptEvent = event;
    });
  }
  window.addEventListener("appinstalled",dismiss);
  document.getElementById("install-app-later").addEventListener("click",dismiss);
  button.addEventListener("click",async () => {
    if (promptEvent) {
      const request = promptEvent;
      promptEvent = null;
      try {
        await request.prompt();
        const {outcome} = await request.userChoice;
        if (outcome === "accepted") {
          dismiss();
          return;
        }
      } catch {}
    }
    instructions.hidden = !instructions.hidden;
    button.setAttribute("aria-expanded",String(!instructions.hidden));
  });
})();
