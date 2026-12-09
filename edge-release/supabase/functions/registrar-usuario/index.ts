import { createClient } from "npm:@supabase/supabase-js@2.89.0";
import { siteOrigin } from "../_shared/site-origin.ts";

const signupClient = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  {auth:{persistSession:false,autoRefreshToken:false}}
);
const headers = {
  ...(siteOrigin ? {"Access-Control-Allow-Origin":siteOrigin} : {}),
  "Access-Control-Allow-Methods":"POST, OPTIONS",
  "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-region, x-sb-client-platform, x-sb-client-platform-version, x-sb-client-runtime, x-sb-client-runtime-version",
  "Cache-Control":"no-store",
  "X-Amigo-Edge-Release": "fe40466374b0dcd49443bc7de85f43924421908b",
  "Vary":"Origin"
};
function respond(status:number,code:string) {
  return Response.json({code},{status,headers});
}

Deno.serve(async request => {
  if (!siteOrigin || request.headers.get("Origin") !== siteOrigin) return respond(403,"forbidden");
  if (request.method === "OPTIONS") return new Response(null,{status:204,headers});
  if (request.method !== "POST") return respond(405,"method_not_allowed");
  const reader = request.body?.getReader();
  if (!reader) return respond(400,"invalid_input");
  const decoder = new TextDecoder();
  let body = "";
  let size = 0;
  let input;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 1024) { await reader.cancel(); return respond(413,"invalid_input"); }
      body += decoder.decode(chunk.value,{stream:true});
    }
    input = JSON.parse(body + decoder.decode());
  } catch { return respond(400,"invalid_input"); }

  const username = typeof input?.username === "string" ? input.username.trim().toLowerCase() : "";
  const password = input?.password;
  const contactEmail = typeof input?.contactEmail === "string" ? input.contactEmail.trim().toLowerCase() : "";
  if (contactEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail) || contactEmail.endsWith(".invalid")) {
    return respond(400,"invalid_input");
  }
  if (!/^[a-z0-9][a-z0-9_-]{2,29}$/.test(username) ||
      typeof password !== "string" || password.length < 4 || new TextEncoder().encode(password).length > 72) {
    return respond(400,"invalid_input");
  }
  const {data:allowed,error:budgetError} = await signupClient.rpc("amigo_signup_budget");
  if (budgetError) return respond(503,"temporarily_unavailable");
  if (!allowed) return respond(429,"signup_limit");
  const {data:validPassword,error:policyError} = await signupClient.rpc("amigo_check_registration_password",{p_password:password});
  if (policyError) return respond(503,"temporarily_unavailable");
  if (!validPassword) return respond(400,"weak_password");
  const {data:inUse,error:lookupError} = await signupClient.rpc("amigo_email_in_use",{p_email:contactEmail});
  if (lookupError) return respond(503,"temporarily_unavailable");
  if (inUse) return respond(409,"email_taken");
  // Esta dirección interna nunca corresponde a un buzón ni a una identidad de Google.
  // Auth puede exigir un mínimo propio. Para 4 o 5 caracteres, ya validados
  // por la política de la app, usamos su flujo de importación de bcrypt.
  let credentials: {password:string} | {password_hash:string} = {password};
  if ([...password].length < 6) {
    const {data:hash,error:hashError} = await signupClient.rpc("amigo_registration_password_hash",{p_password:password});
    if (hashError) return respond(503,"temporarily_unavailable");
    if (typeof hash !== "string") return respond(400,"weak_password");
    credentials = {password_hash:hash};
  }
  const {error} = await signupClient.auth.admin.createUser({
    email:username + "@amigo-invisible.invalid",
    ...credentials,
    email_confirm:true,
    app_metadata:{amigo_auth:"username"},
    user_metadata:{amigo_signup_email:contactEmail}
  });
  if (!error) return respond(201,"created");
  if (["email_exists","user_already_exists"].includes(error.code ?? "")) return respond(409,"username_taken");
  if (error.code === "weak_password") return respond(400,"weak_password");
  const {data:claimed} = await signupClient.rpc("amigo_email_in_use",{p_email:contactEmail});
  if (claimed) return respond(409,"email_taken");
  return respond(503,"temporarily_unavailable");
});
