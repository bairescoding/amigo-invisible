const {test} = require("node:test");
const assert = require("node:assert/strict");
const backupModule = import("../scripts/backup.js");

test("el respaldo aplica el mínimo y la complejidad configurados", async () => {
  const {validBackupPhrase} = await backupModule;
  assert.equal(validBackupPhrase("abcd",{min_length:4,complex:false}),true);
  assert.equal(validBackupPhrase("abc",{min_length:4,complex:false}),false);
  assert.equal(validBackupPhrase("abcd",{min_length:4,complex:true}),false);
  assert.equal(validBackupPhrase("Ab1!",{min_length:4,complex:true}),true);
  assert.equal(validBackupPhrase("é".repeat(37),{min_length:4,complex:false}),false);
});

test("el archivo único cifra esquema y registros y detecta alteraciones", async () => {
  const {encryptBackup,decryptBackup} = await backupModule;
  const payload = {schema:"begin; select 1; commit;",snapshot:'{"format":1,"events":[]}'};
  const phrase = "Ab1! frase de prueba";
  const archive = await encryptBackup(payload,phrase);
  assert.doesNotMatch(await archive.text(),/begin;|events/);
  assert.deepEqual(await decryptBackup(archive,phrase),payload);
  await assert.rejects(decryptBackup(archive,"otra frase"),/frase de paso/);
  const altered = new Uint8Array(await archive.arrayBuffer());
  altered[altered.length-1] ^= 1;
  await assert.rejects(decryptBackup(new Blob([altered]),phrase),/íntegro/);
});
