export function isConnectionError(value) {
  return /failed to fetch|network\s*error|load failed|network request failed|no pudimos conectar con el servidor|fetch failed|connection (?:refused|terminated|timed out)|database (?:connection|unavailable)|\bPGRST00[0-3]\b/i.test(value ?? "");
}

export function diagnosticText(value) {
  return String(value ?? "")
    .replace(/\b(?:authorization|bearer|token|(?:access|refresh)[_-]?token|password|contraseña|api[_-]?key|client[_-]?secret|secret|cookie)["']?\s*[:=]\s*(?:bearer\s+)?(?:"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)|[^\s<>"',;]+)/gi,"[credencial omitida]")
    .replace(/\b(?:https?|postgres(?:ql)?|wss?):\/\/[^\s<>"']+/gi,"[URL omitida]")
    .replace(/\b(?:bearer\s+\S+|AI-[a-f0-9]{40}|sb_[\w-]{16,}|[\w-]{20,}(?:\.[\w-]{10,})*)\b/gi,"[identificador omitido]")
    .replace(/[^\s<>()"']+@[^\s<>()"']+/g,"[correo omitido]")
    .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi,"[identificador omitido]")
    .replace(/\b[A-Z0-9]{12}\b/g,"[código omitido]")
    .replace(/\+?\d(?:[ .()-]*\d){6,}/g,"[número omitido]")
    .replace(/\s+/g," ").trim().slice(0,500);
}

export function createErrorReporter({url,key,getSession,getVersion,onCreated,send = fetch}) {
  return (message,location) => {
    if (!message || isConnectionError(message)) return;
    const session = getSession();
    const text = diagnosticText(message);
    const version = getVersion();
    if (!text || !/^v\d+\.\d+\.\d+$/.test(version)) return;
    const headers = {apikey:key,"Content-Type":"application/json"};
    if (session) headers.Authorization = "Bearer " + session.access_token;
    const body = JSON.stringify({
      p_id:crypto.randomUUID(),p_message:text,p_location:location,p_version:version,p_guest:!session
    });
    // El envío queda fuera del flujo de avisos, incluso si falla el propio registro.
    void Promise.resolve().then(() => send(url + "/rest/v1/rpc/amigo_support_report_error",{
      method:"POST",headers,body,keepalive:true
    })).then(async response => {
      if (response.ok && await response.json() === true && session) onCreated(session.user.id);
    }).catch(() => {});
  };
}

export function validationError(field) {
  if (field.validity.customError) return "Los valores ingresados no coinciden o requieren una corrección.";
  if (field.validity.valueMissing) return "Falta completar un campo obligatorio.";
  if (field.validity.typeMismatch || field.validity.patternMismatch) return "Un campo tiene un formato inválido.";
  return "Un campo no cumple con la longitud o el rango permitido.";
}
