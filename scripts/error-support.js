export function isConnectionError(value) {
  return /failed to fetch|network\s*error|load failed|network request failed|no pudimos conectar con el servidor|fetch failed|connection (?:refused|terminated|timed out)|database (?:connection|unavailable)|\bPGRST00[0-3]\b/i.test(value ?? "");
}

export function diagnosticText(value) {
  return String(value ?? "")
    .replace(/\b(?:authorization|bearer|token|(?:access|refresh)[_-]?token|password|contraseña|api[_-]?key|client[_-]?secret|secret|cookie)["']?\s*[:=]\s*(?:bearer\s+)?(?:"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)|[^\s<>"',;]+)/gi,"[credencial omitida]")
    .replace(/\b(?:https?|postgres(?:ql)?|wss?):\/\/[^\s<>"']+/gi,"[URL omitida]")
    .replace(/\bAI-(?:[a-f0-9]{40}|[A-Za-z0-9_-]{9})(?![\w-])|\b(?:bearer\s+\S+|sb_[\w-]{16,}|[\w-]{20,}(?:\.[\w-]{10,})*)\b/gi,"[identificador omitido]")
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

const permissionCodes = new Set([
  "42501","PGRST301","PGRST302","PGRST303","bad_jwt","no_authorization",
  "session_expired","session_not_found","access_denied","user_banned","forbidden","unauthorized"
]);

const knownErrorCodes = new Set([
  ...permissionCodes,
  "invalid_credentials","over_request_rate_limit","request_timeout","unexpected_failure",
  "validation_failed","bad_code_verifier","flow_state_expired","flow_state_not_found",
  "refresh_token_not_found","refresh_token_already_used","provider_disabled",
  "email_exists","23505","23503","23502","P0001","PGRST116","PGRST202","PGRST204"
]);

const knownErrorNames = new Map([
  ["TypeError","TypeError"], ["ReferenceError","ReferenceError"], ["RangeError","RangeError"],
  ["SyntaxError","SyntaxError"], ["SecurityError","SecurityError"], ["QuotaExceededError","StorageQuota"],
  ["AbortError","AbortError"], ["NotAllowedError","NotAllowedError"], ["InvalidStateError","InvalidStateError"]
]);

export function errorDiagnostic(message,error,loadedJsVersion) {
  if (isConnectionError(message) || isConnectionError(error?.message) || isConnectionError(error?.code)) return "";
  const stage = /^[a-z][a-z0-9_-]{0,63}$/.test(error?.operation ?? "")
    ? error.operation.replace(/[_-]/g," ") : "sin etapa específica";
  const code = knownErrorCodes.has(error?.code) ? error.code.replace(/_/g," ")
    : knownErrorNames.get(error?.name) ?? "sin código reconocido";
  const version = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(loadedJsVersion ?? "")
    ? "v" + loadedJsVersion : "desconocida";
  const detail = "Etapa: " + stage + ". Código: " + code + ". JavaScript: " + version + ".";
  return diagnosticText(message).slice(0,500 - detail.length - 1) + " " + detail;
}
