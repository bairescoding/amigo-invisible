const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {stripTypeScriptTypes} = require("node:module");
const {runInNewContext} = require("node:vm");

const functions = join(__dirname,"../supabase/functions");
const shared = readFileSync(join(functions,"_shared/site-origin.ts"),"utf8").replace(/^export /gm,"");
const origin = "https://otra-cuenta.github.io";

for (const name of ["registrar-usuario","restablecer-contrasena","compactar-base"]) {
  const source = readFileSync(join(functions,name,"index.ts"),"utf8").replace(/^import .*\n/gm,"");
  const code = stripTypeScriptTypes(shared + "\n" + source);

  function fixture(configuredOrigin) {
    let handler;
    runInNewContext(code,{
      URL, Response,
      createClient:()=>({}),
      Deno:{
        env:{get:key=>key === "AMIGO_SITE_ORIGIN" ? configuredOrigin : key},
        serve:fn=>{handler=fn;}
      }
    });
    return (requestOrigin, method="OPTIONS") => handler(new Request(origin,{
      method, headers:requestOrigin ? {Origin:requestOrigin} : {}
    }));
  }

  test(name + " solo admite el origen HTTPS configurado",async () => {
    const request = fixture(origin + "/");
    const allowed = await request(origin);
    assert.equal(allowed.status,204);
    assert.equal(allowed.headers.get("Access-Control-Allow-Origin"),origin);
    assert.equal((await request("https://christiangrimberg.github.io","POST")).status,403);
    assert.equal((await request()).status,403);

    for (const invalid of [undefined,"*","http://otra-cuenta.github.io",origin + "/amigo-invisible/"]) {
      const denied = await fixture(invalid)(origin);
      assert.equal(denied.status,403);
      assert.equal(denied.headers.get("Access-Control-Allow-Origin"),null);
    }
  });
}
