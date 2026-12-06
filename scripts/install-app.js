(() => {
  const ua = navigator.userAgent;
  const android = /Android/i.test(ua) || navigator.userAgentData?.platform === "Android";
  const apple = /iPhone|iPad|iPod/i.test(ua) ||
    (/^Mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1);
  if ((!android && !apple) || navigator.standalone ||
      matchMedia("(display-mode: standalone)").matches ||
      matchMedia("(display-mode: minimal-ui)").matches) return;

  const button = document.getElementById("install-app-open");
  const instructions = document.getElementById("install-app-instructions");
  let promptEvent = null;

  instructions.textContent = apple
    ? "En Safari, tocá Compartir → Agregar a Inicio. Si aparece Abrir como app web, activalo y tocá Agregar."
    : "En Chrome, abrí el menú ⋮ y elegí Instalar aplicación o Agregar a la pantalla principal.";
  button.hidden = false;

  function dismiss() {
    button.hidden = true;
    instructions.hidden = true;
  }

  if (android) {
    window.addEventListener("beforeinstallprompt",event => {
      if (button.hidden) return;
      event.preventDefault();
      promptEvent = event;
    });
  }
  window.addEventListener("appinstalled",dismiss);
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
