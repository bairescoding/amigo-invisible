const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {runInNewContext} = require("node:vm");

const app = readFileSync(join(__dirname,"../scripts/app.js"),"utf8");
const avatarSource = app.slice(app.indexOf("  async function avatarData("),app.indexOf("  async function saveProfile("));
const prefix = "data:image/webp;base64,";
const jpeg = "data:image/jpeg;base64,";
const png = "data:image/png;base64,AAAA";
const file = {type:"image/jpeg",size:1024};

function encoder(encode) {
  const attempts = [];
  const draws = [];
  let closed = 0;
  const canvas = {
    getContext: () => ({drawImage: (...args) => draws.push(args.slice(1)),fillRect: () => {}}),
    toDataURL(format,quality) {
      attempts.push(format === "image/webp" ? [this.width,quality] : [this.width,quality,format]);
      return encode(this.width,quality,format);
    }
  };
  const avatarData = runInNewContext(avatarSource+"\navatarData",{
    InputValidationError:class InputValidationError extends Error {},
    document:{createElement: () => canvas},
    createImageBitmap: async () => ({width:400,height:300,close: () => closed++})
  });
  return {avatarData,attempts,draws,closed: () => closed};
}

test("conserva resolución y calidad cuando el WebP entra en el límite",async () => {
  const output = prefix+"A".repeat(45000-prefix.length);
  const fixture = encoder(() => output);
  assert.equal(await fixture.avatarData(file),output);
  assert.deepEqual(fixture.attempts,[[144,.75]]);
  assert.deepEqual(fixture.draws,[[50,0,300,300,0,0,144,144]]);
  assert.equal(fixture.closed(),1);
});

test("reduce primero la calidad y después el tamaño",async () => {
  const fixture = encoder((size,quality) =>
    size === 120 && quality === .6 ? prefix+"AAAA" : prefix+"A".repeat(45000));
  assert.equal(await fixture.avatarData(file),prefix+"AAAA");
  assert.deepEqual(fixture.attempts,[[144,.75],[144,.6],[144,.45],[120,.75],[120,.6]]);
  assert.equal(fixture.draws.length,2);
  assert.equal(fixture.closed(),1);
});

test("guarda como JPG si el navegador devuelve PNG al pedir WebP",async () => {
  const fixture = encoder((size,quality,format) =>
    format === "image/jpeg" && quality === .6 ? jpeg+"AAAA" :
      format === "image/jpeg" ? jpeg+"A".repeat(45000) : png);
  assert.equal(await fixture.avatarData(file),jpeg+"AAAA");
  assert.deepEqual(fixture.attempts,[[144,.75],[144,.75,"image/jpeg"],[144,.6,"image/jpeg"]]);
  assert.equal(fixture.closed(),1);
});

test("prueba JPG si el WebP sigue siendo demasiado pesado",async () => {
  const fixture = encoder((size,quality,format) =>
    format === "image/jpeg" ? jpeg+"AAAA" : prefix+"A".repeat(45000));
  assert.equal(await fixture.avatarData(file),jpeg+"AAAA");
  assert.equal(fixture.attempts.length,10);
});

test("distingue un fallo de conversión de una imagen demasiado pesada",async () => {
  const unsupported = encoder(() => png);
  await assert.rejects(unsupported.avatarData(file),/convertir la foto/);
  assert.equal(unsupported.attempts.length,2);
  assert.equal(unsupported.closed(),1);
  const oversized = encoder((size,quality,format) =>
    (format === "image/jpeg" ? jpeg : prefix)+"A".repeat(45000));
  await assert.rejects(oversized.avatarData(file),/demasiado pesada/);
  assert.equal(oversized.attempts.length,18);
  assert.equal(oversized.closed(),1);
  const rejected = encoder(() => { throw new Error("No debe llegar al conversor"); });
  await assert.rejects(rejected.avatarData({...file,size:5*1024*1024+1}),/supera los 5 MB/);
  assert.equal(rejected.attempts.length,0);
});
