const encoder = new TextEncoder();
const decoder = new TextDecoder();
const signature = encoder.encode("AMIGO-RESPALDO-1\n");
const iterations = 600_000;
const saltBytes = 16;
const ivBytes = 12;

export function validBackupPhrase(phrase, policy) {
  return [...phrase].length >= policy.min_length && encoder.encode(phrase).length <= 72 &&
    !/^AI-(?:[a-f0-9]{40}|[A-Za-z0-9_-]{9})$/.test(phrase) && (!policy.complex ||
      (/[A-Z]/.test(phrase) && /[a-z]/.test(phrase) && /[0-9]/.test(phrase) &&
        /[^\p{L}\p{N}\p{White_Space}]/u.test(phrase)));
}

async function keyFor(phrase, salt, usage) {
  const password = await crypto.subtle.importKey("raw",encoder.encode(phrase),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations,hash:"SHA-256"},password,
    {name:"AES-GCM",length:256},false,[usage]);
}

export async function encryptBackup(backup, phrase) {
  const salt = crypto.getRandomValues(new Uint8Array(saltBytes));
  const iv = crypto.getRandomValues(new Uint8Array(ivBytes));
  const key = await keyFor(phrase,salt,"encrypt");
  const ciphertext = await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:signature},key,
    encoder.encode(JSON.stringify(backup)));
  return new Blob([signature,salt,iv,ciphertext],{type:"application/octet-stream"});
}

export async function decryptBackup(file, phrase) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const endOfSalt = signature.length + saltBytes;
  const endOfIv = endOfSalt + ivBytes;
  if (bytes.length <= endOfIv + 16 || !signature.every((byte,index) => bytes[index] === byte)) {
    throw new Error("El archivo no es un respaldo compatible de Amigo Invisible.");
  }
  try {
    const salt = bytes.subarray(signature.length,endOfSalt);
    const iv = bytes.subarray(endOfSalt,endOfIv);
    const key = await keyFor(phrase,salt,"decrypt");
    const clear = await crypto.subtle.decrypt({name:"AES-GCM",iv,additionalData:signature},key,bytes.subarray(endOfIv));
    const backup = JSON.parse(decoder.decode(clear));
    if (typeof backup.schema !== "string" || typeof backup.snapshot !== "string") throw new Error();
    return backup;
  } catch {
    throw new Error("No pudimos abrir el respaldo. Revisá la frase de paso y que el archivo esté íntegro.");
  }
}

export function downloadBackup(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),60_000);
}
