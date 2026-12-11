import { createClient } from "npm:@supabase/supabase-js@2.89.0";
import { siteOrigin } from "../_shared/site-origin.ts";

const signupClient = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  {auth:{persistSession:false,autoRefreshToken:false}}
);
function createPasswordClient() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!,
    {auth:{persistSession:false,autoRefreshToken:false}});
}
const headers = {
  ...(siteOrigin ? {"Access-Control-Allow-Origin":siteOrigin} : {}),
  "Access-Control-Allow-Methods":"POST, OPTIONS",
  "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-region, x-sb-client-platform, x-sb-client-platform-version, x-sb-client-runtime, x-sb-client-runtime-version",
  "Cache-Control":"no-store",
  "X-Amigo-Edge-Release": "207e2bc260565b60d04c15f5ee1440fc9943381d",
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
      if (size > 8192) { await reader.cancel(); return respond(413,"invalid_input"); }
      body += decoder.decode(chunk.value,{stream:true});
    }
    input = JSON.parse(body + decoder.decode());
  } catch { return respond(400,"invalid_input"); }

  const displayName = typeof input?.displayName === "string" ? input.displayName.trim() : "";
  const legacyUsername = typeof input?.username === "string" ? input.username.trim().toLowerCase() : "";
  const password = input?.password;
  const contactEmail = typeof input?.contactEmail === "string" ? input.contactEmail.trim().toLowerCase() : "";
  if (contactEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail) || contactEmail.endsWith(".invalid")) {
    return respond(400,"invalid_input");
  }
  if (input?.action === "login") return signIn(contactEmail,password,input.nextPassword);
  if ((!displayName && !/^[a-z0-9][a-z0-9_-]{2,29}$/.test(legacyUsername)) || displayName.length > 100 ||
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
    email:(displayName ? crypto.randomUUID().replaceAll("-","").slice(0,30) : legacyUsername) + "@amigo-invisible.invalid",
    ...credentials,
    email_confirm:true,
    app_metadata:{amigo_auth:"username"},
    user_metadata:{amigo_signup_email:contactEmail,amigo_display_name:displayName}
  });
  if (!error) return respond(201,"created");
  if (["email_exists","user_already_exists"].includes(error.code ?? "")) return respond(409,displayName ? "email_taken" : "username_taken");
  if (error.code === "weak_password") return respond(400,"weak_password");
  const {data:claimed} = await signupClient.rpc("amigo_email_in_use",{p_email:contactEmail});
  if (claimed) return respond(409,"email_taken");
  return respond(503,"temporarily_unavailable");
});

async function signIn(contactEmail:string,password:unknown,nextPassword:unknown) {
  if (typeof password !== "string" || !password || new TextEncoder().encode(password).length > 72) {
    return respond(400,"invalid_credentials");
  }
  const {data:alias,error:lookupError} = await signupClient.rpc("amigo_local_login_alias",{p_email:contactEmail});
  if (lookupError) return respond(503,"temporarily_unavailable");
  const client = createPasswordClient();
  let effectivePassword = password;
  if (nextPassword !== undefined) {
    if (typeof alias !== "string" || !/^AI-(?:[a-f0-9]{40}|[A-Za-z0-9_-]{9})$/.test(password)) return respond(401,"invalid_credentials");
    if (typeof nextPassword !== "string" || new TextEncoder().encode(nextPassword).length > 72) {
      return respond(400,"weak_password");
    }
    const {data:valid,error:validationError} = await signupClient.rpc("amigo_check_registration_password",{p_password:nextPassword});
    if (validationError) return respond(503,"temporarily_unavailable");
    if (!valid) return respond(400,"weak_password");
    const {data:changed,error:resetError} = await client.rpc("amigo_finish_password_reset",{
      p_username:alias.split("@")[0],p_temporary:password,p_password:nextPassword
    });
    if (resetError) return respond(503,"temporarily_unavailable");
    if (!changed) return respond(401,"invalid_credentials");
    effectivePassword = nextPassword;
  }
  // Keep failed attempts on GoTrue's normal password flow, including unknown addresses.
  const {data,error} = await client.auth.signInWithPassword({
    email:alias ?? `unknown-${crypto.randomUUID()}@amigo-invisible.invalid`,password:effectivePassword
  });
  if (error?.status === 429) return respond(429,"login_limit");
  if (error?.code === "user_banned") return respond(403,"user_banned");
  if (error && error.code !== "invalid_credentials") return respond(503,"temporarily_unavailable");
  if (!alias || !data.session) return respond(401,"invalid_credentials");
  return Response.json({
    code:"signed_in",access_token:data.session.access_token,refresh_token:data.session.refresh_token
  },{headers});
}
