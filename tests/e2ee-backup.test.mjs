// Run: node --test tests/e2ee-backup.test.mjs
// Test data only: a throwaway key pair and a made-up passphrase. No real
// backup code or passphrase is used, printed, or stored by these tests.
import { test } from "node:test";
import assert from "node:assert";
import {
  encryptE2eeBackupKeys,
  decryptE2eeBackupCode,
  verifyE2eeBackupCode,
} from "../lib/e2ee-backup.mjs";

async function throwawayKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
  return {
    priv: await crypto.subtle.exportKey("jwk", pair.privateKey),
    pub: await crypto.subtle.exportKey("jwk", pair.publicKey),
  };
}

test("create then restore-decrypt returns the same key (existing flow preserved)", async () => {
  const keys = await throwawayKeys();
  const code = await encryptE2eeBackupKeys(keys, "test-passphrase-1");
  const restored = await decryptE2eeBackupCode("test-passphrase-1", code);
  assert.deepEqual(restored, keys);
});

test("verify-only accepts the correct code and leaves the current key unchanged", async () => {
  const keys = await throwawayKeys();
  const current = structuredClone(keys);
  const before = JSON.stringify(current);
  const code = await encryptE2eeBackupKeys(keys, "test-passphrase-2");
  const result = await verifyE2eeBackupCode("test-passphrase-2", code, current);
  assert.equal(result.ok, true);
  assert.equal(result.matchesCurrent, true);
  assert.equal(JSON.stringify(current), before);
});

test("verify-only rejects a wrong passphrase and leaves the current key unchanged", async () => {
  const keys = await throwawayKeys();
  const current = structuredClone(keys);
  const before = JSON.stringify(current);
  const code = await encryptE2eeBackupKeys(keys, "test-passphrase-3");
  await assert.rejects(() => verifyE2eeBackupCode("wrong-passphrase", code, current));
  assert.equal(JSON.stringify(current), before);
});

test("verify-only rejects a damaged code and reports a different-device backup honestly", async () => {
  const keys = await throwawayKeys();
  const other = await throwawayKeys();
  const code = await encryptE2eeBackupKeys(keys, "test-passphrase-4");
  await assert.rejects(() => verifyE2eeBackupCode("test-passphrase-4", "not-a-backup-code", keys));
  const result = await verifyE2eeBackupCode("test-passphrase-4", code, other);
  assert.equal(result.ok, true);
  assert.equal(result.matchesCurrent, false);
});
