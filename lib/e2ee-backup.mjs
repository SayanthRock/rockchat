// Passphrase-encrypted DM key backup helpers (PBKDF2 + AES-GCM).
// These functions are pure crypto: they never read or write device storage,
// never log, and never return the passphrase. Callers decide whether a
// decrypted key is stored (restore) or only checked (verify-only test).
const b64 = (buf) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let out = "";
  bytes.forEach((b) => { out += String.fromCharCode(b); });
  return btoa(out);
};
const unb64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

async function backupKeyFromPassphrase(passphrase, salt) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 210000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptE2eeBackupKeys(keys, passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await backupKeyFromPassphrase(passphrase, salt);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(keys)));
  return b64(new TextEncoder().encode(JSON.stringify({ v: 1, salt: b64(salt), iv: b64(iv), ct: b64(ct) })));
}

export async function decryptE2eeBackupCode(passphrase, code) {
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(unb64(String(code || "").trim())));
  } catch {
    throw new Error("Backup code ശരിയല്ല / That backup code is not valid.");
  }
  if (data.v !== 1 || !data.salt || !data.iv || !data.ct) {
    throw new Error("Backup code ശരിയല്ല / That backup code is not valid.");
  }
  const key = await backupKeyFromPassphrase(passphrase, unb64(data.salt));
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(data.iv) }, key, unb64(data.ct));
  } catch {
    throw new Error("Passphrase അല്ലെങ്കിൽ backup code തെറ്റാണ് / Wrong passphrase or backup code.");
  }
  let keys;
  try {
    keys = JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new Error("Backup code ശരിയല്ല / That backup code is not valid.");
  }
  if (!keys.priv?.d || !keys.pub?.x || !keys.pub?.y) {
    throw new Error("Backup code ശരിയല്ല / That backup code is not valid.");
  }
  return keys;
}

// Verify-only: decrypts in memory to prove code + passphrase work.
// It does not store, replace, or delete the current key, and it does not
// expose the decrypted key to the caller. `currentKeys` is only compared
// (public part) so the UI can say whether this backup matches this device.
export async function verifyE2eeBackupCode(passphrase, code, currentKeys = null) {
  const keys = await decryptE2eeBackupCode(passphrase, code);
  const matchesCurrent = currentKeys?.pub?.x && currentKeys?.pub?.y
    ? keys.pub.x === currentKeys.pub.x && keys.pub.y === currentKeys.pub.y
    : null;
  return { ok: true, matchesCurrent };
}
