// Report-with-screenshot rules (v2.9.95). Run with the Firestore emulator:
// firebase emulators:exec --only firestore "node --test tests/report-screenshot-rules.test.mjs"
import { readFileSync } from "node:fs";
import { test, before, after } from "node:test";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, addDoc, collection, getDocs, serverTimestamp, Timestamp } from "firebase/firestore";

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "rockchat-test",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "admins/root"), { createdAt: Timestamp.now() });
    await setDoc(doc(db, "uploads/shotAlice"), { uid: "alice", name: "report-screenshot.jpg", type: "image/jpeg", size: 3, chunkCount: 1, context: "report" });
    await setDoc(doc(db, "uploads/shotAlice/chunks/00"), { index: 0, data: "aGk=" });
    await setDoc(doc(db, "uploads/profileAlice"), { uid: "alice", name: "p.jpg", type: "image/jpeg", size: 3, chunkCount: 1, context: "profile" });
    await setDoc(doc(db, "reports/rShot"), { reporterId: "alice", reportedUid: "eve", reason: "Spam", screenshotUploadId: "shotAlice" });
  });
});
after(async () => { await env.cleanup(); });

test("report screenshot upload: reporter + Admin read, others cannot", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const root = env.authenticatedContext("root").firestore();
  await assertSucceeds(getDoc(doc(alice, "uploads/shotAlice")));
  await assertSucceeds(getDoc(doc(alice, "uploads/shotAlice/chunks/00")));
  await assertSucceeds(getDoc(doc(root, "uploads/shotAlice")));
  await assertSucceeds(getDoc(doc(root, "uploads/shotAlice/chunks/00")));
  await assertFails(getDoc(doc(bob, "uploads/shotAlice")));
  await assertFails(getDoc(doc(bob, "uploads/shotAlice/chunks/00")));
});

test("report screenshot upload create: image only, own uid only", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await assertSucceeds(addDoc(collection(alice, "uploads"), { uid: "alice", name: "s.jpg", type: "image/jpeg", size: 3, chunkCount: 1, context: "report", createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "uploads"), { uid: "alice", name: "s.txt", type: "text/plain", size: 3, chunkCount: 1, context: "report", createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "uploads"), { uid: "bob", name: "s.jpg", type: "image/jpeg", size: 3, chunkCount: 1, context: "report", createdAt: serverTimestamp() }));
});

test("report may reference only own report-context screenshot", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  await assertSucceeds(addDoc(collection(alice, "reports"), { reporterId: "alice", reportedUid: "eve", reason: "Spam", screenshotUploadId: "shotAlice", createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(bob, "reports"), { reporterId: "bob", reportedUid: "eve", reason: "Spam", screenshotUploadId: "shotAlice", createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "reports"), { reporterId: "alice", reportedUid: "eve", reason: "Spam", screenshotUploadId: "profileAlice", createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "reports"), { reporterId: "alice", reportedUid: "eve", reason: "Spam", screenshotUploadId: "missingUpload", createdAt: serverTimestamp() }));
});

test("own report readable by reporter + Admin; list stays Admin-only", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const root = env.authenticatedContext("root").firestore();
  await assertSucceeds(getDoc(doc(alice, "reports/rShot")));
  await assertSucceeds(getDoc(doc(root, "reports/rShot")));
  await assertFails(getDoc(doc(bob, "reports/rShot")));
  await assertFails(getDocs(collection(alice, "reports")));
  await assertSucceeds(getDocs(collection(root, "reports")));
});
