const configuredOrigin = Deno.env.get("AMIGO_SITE_ORIGIN")?.trim();
let origin: string | undefined;

if (configuredOrigin) {
  try {
    const url = new URL(configuredOrigin);
    if (url.protocol === "https:" && (configuredOrigin === url.origin || configuredOrigin === url.origin + "/")) {
      origin = url.origin;
    }
  } catch {
    // Una configuración inválida deja la función cerrada a todos los orígenes.
  }
}

export const siteOrigin = origin;
