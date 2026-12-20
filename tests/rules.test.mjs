// Run: firebase emulators:exec --only firestore "node --test tests/rules.test.mjs"
// Needs: npm i -D @firebase/rules-unit-testing firebase (emulator only, no prod data)
import { readFileSync } from "node:fs";
import { test, before, after } from "node:test";
import assert from "node:assert";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, addDoc, collection, serverTimestamp, Timestamp } from "firebase/firestore";

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "rockchat-test",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users/alice"), { displayName: "Alice" });
    await setDoc(doc(db, "users/alice/private/profile"), { email: "a@example.com", closeFriends: ["bob"] });
    await setDoc(doc(db, "admins/root"), { createdAt: Timestamp.now() });
    await setDoc(doc(db, "bannedUsers/eve"), { bannedBy: "root" });
    await setDoc(doc(db, "reports/r1"), { reporterId: "bob", reportedUid: "eve" });
    await setDoc(doc(db, "statuses/s1"), { uid: "alice", name: "Alice", text: "hi", closeOnly: true, audience: ["bob"], expiresAt: Timestamp.fromMillis(Date.now() + 3600e3) });
  });
});
after(async () => { await env.cleanup(); });

test("private profile is owner-only", async () => {
  const bob = env.authenticatedContext("bob").firestore();
  const alice = env.authenticatedContext("alice").firestore();
  await assertFails(getDoc(doc(bob, "users/alice/private/profile")));
  await assertSucceeds(getDoc(doc(alice, "users/alice/private/profile")));
});
test("public profile rejects private fields", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await assertFails(setDoc(doc(alice, "users/alice"), { displayName: "A", email: "a@example.com" }, { merge: true }));
});
test("close-friends status only for audience", async () => {
  const bob = env.authenticatedContext("bob").firestore();
  const eve = env.authenticatedContext("eve").firestore();
  await assertSucceeds(getDoc(doc(bob, "statuses/s1")));
  await assertFails(getDoc(doc(eve, "statuses/s1")));
  assert.ok(true);
});

test("admin reads reports, non-admin cannot; banned user blocked", async () => {
  const root = env.authenticatedContext("root").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const eve = env.authenticatedContext("eve").firestore();
  await assertSucceeds(getDoc(doc(root, "reports/r1")));
  await assertFails(getDoc(doc(bob, "reports/r1")));
  await assertFails(getDoc(doc(eve, "users/alice")));
  await assertFails(setDoc(doc(bob, "admins/bob"), {}));
});
