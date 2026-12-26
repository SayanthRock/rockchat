// Run: firebase emulators:exec --only firestore "node --test tests/rules.test.mjs"
// Needs: npm i -D @firebase/rules-unit-testing firebase (emulator only, no prod data)
import { readFileSync } from "node:fs";
import { test, before, after } from "node:test";
import assert from "node:assert";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, deleteField, addDoc, collection, query, where, getDocs, serverTimestamp, Timestamp } from "firebase/firestore";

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
    await setDoc(doc(db, "users/legacy"), { displayName: "Legacy", email: "l@example.com", oldField: 1 });
    await setDoc(doc(db, "users/priv"), { displayName: "Priv", accountPrivacy: "private", profilePicVisibility: "friends", followers: [] });
    await setDoc(doc(db, "users/pub"), { displayName: "Pub", accountPrivacy: "public", followers: [] });
    await setDoc(doc(db, "rooms/dm1"), { members: ["alice", "bob"] }); // legacy DM: no type/createdBy
    await setDoc(doc(db, "rooms/chan1"), { type: "channel", members: ["alice"], createdBy: "alice", title: "Chan" });
    await setDoc(doc(db, "rooms/chan1/messages/m1"), { text: "hi", senderId: "alice" });
    await setDoc(doc(db, "rooms/dmPrivate"), { type: "dm", members: ["alice", "bob"], createdBy: "alice" });
    await setDoc(doc(db, "statuses/s2"), { uid: "alice", name: "Alice", text: "pub", closeOnly: false, audience: [], expiresAt: Timestamp.fromMillis(Date.now() + 3600e3) });
    await setDoc(doc(db, "highlights/h1"), { uid: "alice", title: "H", text: "pub", closeOnly: false, audience: [] });
    await setDoc(doc(db, "statuses/s1"), { uid: "alice", name: "Alice", text: "hi", closeOnly: true, audience: ["bob"], expiresAt: Timestamp.fromMillis(Date.now() + 3600e3) });
    await setDoc(doc(db, "uploads/upRoom"), { uid: "alice", name: "a.txt", type: "text/plain", size: 3, chunkCount: 1, context: "room", roomId: "dmPrivate" });
    await setDoc(doc(db, "uploads/upRoom/chunks/00"), { index: 0, data: "aGk=" });
    await setDoc(doc(db, "uploads/upStory"), { uid: "alice", name: "s.jpg", type: "image/jpeg", size: 3, chunkCount: 1, context: "story", closeOnly: true, audience: ["bob"] });
    await setDoc(doc(db, "uploads/upStory/chunks/00"), { index: 0, data: "aGk=" });
    await setDoc(doc(db, "uploads/upProfile"), { uid: "alice", name: "p.jpg", type: "image/jpeg", size: 3, chunkCount: 1, context: "profile" });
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

test("legacy profile: presence + migration delete allowed, private set denied", async () => {
  const legacy = env.authenticatedContext("legacy").firestore();
  await assertSucceeds(updateDoc(doc(legacy, "users/legacy"), { online: true }));
  await assertSucceeds(updateDoc(doc(legacy, "users/legacy"), { email: deleteField(), oldField: deleteField() }));
  await assertFails(updateDoc(doc(legacy, "users/legacy"), { email: "x@example.com" }));
});
test("legacy DM without createdBy: lastMessage update allowed", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await assertSucceeds(updateDoc(doc(alice, "rooms/dm1"), { lastMessage: "hi" }));
  // The reported bug: sending a DM message in a legacy room.
  await assertSucceeds(addDoc(collection(alice, "rooms/dm1/messages"), { text: "hello", senderId: "alice", senderName: "Alice", senderPhoto: "", readBy: ["alice"], createdAt: serverTimestamp() }));
  const eve = env.authenticatedContext("mallory").firestore();
  await assertFails(addDoc(collection(eve, "rooms/dm1/messages"), { text: "x", senderId: "mallory" }));
});
test("channel preview readable before joining, posting denied", async () => {
  const bob = env.authenticatedContext("bob").firestore();
  await assertSucceeds(getDoc(doc(bob, "rooms/chan1/messages/m1")));
  await assertFails(addDoc(collection(bob, "rooms/chan1/messages"), { text: "x", senderId: "bob" }));
});
test("split status/highlight queries are provable", async () => {
  const bob = env.authenticatedContext("bob").firestore();
  await assertSucceeds(getDocs(query(collection(bob, "statuses"), where("closeOnly", "==", false))));
  await assertSucceeds(getDocs(query(collection(bob, "statuses"), where("audience", "array-contains", "bob"))));
  await assertSucceeds(getDocs(query(collection(bob, "highlights"), where("closeOnly", "==", false))));
});

test("opening a new DM: get on absent room succeeds, existing private DM stays member-only", async () => {
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  // The Lobby permission toast: tapping a sender name getDoc()s a DM room
  // that does not exist yet; resource.data on the missing doc denied it.
  const snap = await assertSucceeds(getDoc(doc(bob, "rooms/alice_bob")));
  assert.equal(snap.exists(), false);
  await assertSucceeds(getDoc(doc(bob, "rooms/saved_bob")));
  await assertFails(getDoc(doc(mallory, "rooms/dmPrivate")));
  // Lobby send for a non-admin signed-in user.
  await assertSucceeds(addDoc(collection(bob, "rooms/lobby/messages"), { text: "hi lobby", senderId: "bob", senderName: "Bob", senderPhoto: "", readBy: ["bob"], createdAt: serverTimestamp() }));
});

test("free Firestore uploads: room/story/profile read scope + create limits", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  await assertSucceeds(getDoc(doc(bob, "uploads/upRoom")));
  await assertSucceeds(getDoc(doc(bob, "uploads/upRoom/chunks/00")));
  await assertFails(getDoc(doc(mallory, "uploads/upRoom")));
  await assertFails(getDoc(doc(mallory, "uploads/upRoom/chunks/00")));
  await assertSucceeds(getDoc(doc(bob, "uploads/upStory/chunks/00")));
  await assertFails(getDoc(doc(mallory, "uploads/upStory/chunks/00")));
  await assertSucceeds(getDoc(doc(mallory, "uploads/upProfile")));
  await assertSucceeds(addDoc(collection(alice, "uploads"), { uid: "alice", name: "x.txt", type: "text/plain", size: 10, chunkCount: 1, context: "room", roomId: "dmPrivate", createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(mallory, "uploads"), { uid: "mallory", name: "x.txt", type: "text/plain", size: 10, chunkCount: 1, context: "room", roomId: "dmPrivate", createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "uploads"), { uid: "alice", name: "big.bin", type: "text/plain", size: 5242881, chunkCount: 10, context: "feed", createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "uploads"), { uid: "alice", name: "x.svg", type: "image/svg+xml", size: 10, chunkCount: 1, context: "feed", createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(bob, "uploads/upRoom/chunks/01"), { index: 1, data: "aGk=" }));
});

test("account privacy: follow requests and followers guard", async () => {
  const carol = env.authenticatedContext("carol").firestore();
  const priv = env.authenticatedContext("priv").firestore();
  const dave = env.authenticatedContext("dave").firestore();
  // Carol can request to follow the private account (own requesterUid, fixed id).
  await assertSucceeds(setDoc(doc(carol, "followRequests/priv_carol"),
    { targetUid: "priv", requesterUid: "carol", status: "pending", createdAt: Timestamp.now() }));
  // She cannot forge a request for someone else, nor read others' requests.
  await assertFails(setDoc(doc(carol, "followRequests/priv_dave"),
    { targetUid: "priv", requesterUid: "dave", status: "pending", createdAt: Timestamp.now() }));
  await assertFails(getDoc(doc(dave, "followRequests/priv_carol")));
  await assertSucceeds(getDoc(doc(priv, "followRequests/priv_carol")));
  // No self-adding to a private account's followers (accept is owner's).
  await assertFails(updateDoc(doc(carol, "users/priv"), { followers: ["carol"] }));
  // Owner accepts: adds requester to own followers, deletes the request.
  await assertSucceeds(updateDoc(doc(priv, "users/priv"), { followers: ["carol"] }));
  await assertSucceeds(deleteDoc(doc(priv, "followRequests/priv_carol")));
  // Public account: instant follow = add own uid only, never someone else's.
  await assertSucceeds(updateDoc(doc(carol, "users/pub"), { followers: ["carol"] }));
  await assertFails(updateDoc(doc(carol, "users/pub"), { followers: ["carol", "dave"] }));
  // Privacy field values are validated; strangers cannot flip them.
  await assertFails(updateDoc(doc(priv, "users/priv"), { accountPrivacy: "hidden" }));
  await assertFails(updateDoc(doc(carol, "users/priv"), { accountPrivacy: "public" }));
  await assertSucceeds(updateDoc(doc(priv, "users/priv"), { profilePicVisibility: "everyone" }));
});
