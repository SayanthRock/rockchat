// Run: firebase emulators:exec --only firestore "node --test tests/rules.test.mjs"
// Needs: npm i -D @firebase/rules-unit-testing firebase (emulator only, no prod data)
import { readFileSync } from "node:fs";
import { test, before, after } from "node:test";
import assert from "node:assert";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, deleteField, addDoc, collection, query, where, getDocs, serverTimestamp, Timestamp, writeBatch } from "firebase/firestore";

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
    await setDoc(doc(db, "rooms/dmPrivate/messages/mReact"), { text: "wave", senderId: "alice", reactions: { bob: "❤️" } });
    await setDoc(doc(db, "rooms/grp1"), { type: "group", title: "Team", members: ["alice", "bob", "carol"], admins: ["alice"], createdBy: "alice" });
    await setDoc(doc(db, "rooms/pubGroup"), { type: "group", groupVisibility: "public", members: ["alice","bob"], admins: ["alice"], createdBy: "alice", title: "Public" });
    await setDoc(doc(db, "rooms/pubGroup/messages/m1"), { text: "secret", senderId: "alice" });
    await setDoc(doc(db, "rooms/privGroup"), { type: "group", groupVisibility: "private", members: ["alice","bob"], admins: ["alice"], createdBy: "alice", title: "Private" });
    await setDoc(doc(db, "rooms/privGroup/messages/m1"), { text: "secret", senderId: "alice" });
    await setDoc(doc(db, "rooms/legacyGroup"), { type: "group", members: ["alice","bob"], admins: ["alice"], createdBy: "alice", title: "Legacy" });
    await setDoc(doc(db, "rooms/group1"), { type: "group", members: ["alice", "bob"], admins: ["alice"], createdBy: "alice", title: "G", coverURL: "" });
    await setDoc(doc(db, "statuses/s2"), { uid: "alice", name: "Alice", text: "pub", closeOnly: false, audience: [], expiresAt: Timestamp.fromMillis(Date.now() + 3600e3) });
    await setDoc(doc(db, "highlights/h1"), { uid: "alice", title: "H", text: "pub", closeOnly: false, audience: [] });
    await setDoc(doc(db, "statuses/s1"), { uid: "alice", name: "Alice", text: "hi", closeOnly: true, audience: ["bob"], expiresAt: Timestamp.fromMillis(Date.now() + 3600e3) });
    await setDoc(doc(db, "rooms/grp1"), { type: "group", members: ["alice", "bob"], admins: ["alice"], createdBy: "alice", title: "G", groupStatusPermission: "admins" });
    await setDoc(doc(db, "rooms/grp2"), { type: "group", members: ["alice", "bob"], admins: ["alice"], createdBy: "alice", title: "G2" });
    await setDoc(doc(db, "uploads/upRoom"), { uid: "alice", name: "a.txt", type: "text/plain", size: 3, chunkCount: 1, context: "room", roomId: "dmPrivate" });
    await setDoc(doc(db, "uploads/upRoom/chunks/00"), { index: 0, data: "aGk=" });
    await setDoc(doc(db, "uploads/upStory"), { uid: "alice", name: "s.jpg", type: "image/jpeg", size: 3, chunkCount: 1, context: "story", closeOnly: true, audience: ["bob"] });
    await setDoc(doc(db, "uploads/upStory/chunks/00"), { index: 0, data: "aGk=" });
    await setDoc(doc(db, "uploads/upProfile"), { uid: "alice", name: "p.jpg", type: "image/jpeg", size: 3, chunkCount: 1, context: "profile" });
    await setDoc(doc(db, "communities/c1"), { name: "Town", description: "Our town", photoURL: "", createdBy: "alice", members: ["alice", "bob"], admins: ["alice"], groupIds: ["g1"], groupRefs: [{ id: "g1", title: "G1", photoURL: "" }], createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
    await setDoc(doc(db, "communities/c1/announcements/a1"), { text: "Hello all", senderId: "alice", senderName: "Alice", senderPhoto: "", createdAt: Timestamp.now() });
    await setDoc(doc(db, "rooms/g1"), { type: "group", title: "G1", members: ["alice"], admins: ["alice"], createdBy: "alice", communityId: "c1" });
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
  // Chunk id must be the zero-padded index: extra/mismatched ids would let
  // one upload hold up to 100 chunk docs despite chunkCount <= 10.
  await assertFails(setDoc(doc(alice, "uploads/upRoom/chunks/99"), { index: 0, data: "aGk=" }));
  await assertFails(setDoc(doc(alice, "uploads/upRoom/chunks/01"), { index: 0, data: "aGk=" }));
});

test("verified badge is admin-only; owner can deactivate but not self-verify", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const root = env.authenticatedContext("root").firestore();
  await assertFails(updateDoc(doc(alice, "users/alice"), { verified: true }));
  await assertSucceeds(updateDoc(doc(root, "users/alice"), { verified: true }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { verified: false }));
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { online: true }));
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { deactivated: true, online: false }));
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { deactivated: false }));
});

test("follow notification: actor writes only own follow doc", async () => {
  const bob = env.authenticatedContext("bob").firestore();
  const alice = env.authenticatedContext("alice").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  await assertSucceeds(setDoc(doc(bob, "notifications/alice/items/follow_bob"), { type: "follow", actorId: "bob", actorName: "Bob", actorUsername: "bob", read: false, createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(mallory, "notifications/alice/items/follow_bob"), { type: "follow", actorId: "bob", actorName: "Bob", actorUsername: "", read: false, createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(bob, "notifications/alice/items/spam1"), { type: "follow", actorId: "bob", actorName: "Bob", actorUsername: "", read: false, createdAt: serverTimestamp() }));
  // Legacy unlimited title/body shape and future-dated pinning are denied.
  await assertFails(addDoc(collection(bob, "notifications/alice/items"), { type: "follow", senderId: "bob", title: "Admin", body: "spam", read: false, createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(bob, "notifications/alice/items/follow_bob"), { type: "follow", actorId: "bob", actorName: "Bob", actorUsername: "bob", read: false, createdAt: Timestamp.fromMillis(Date.now() + 86400e3) }, { merge: true }));
  await assertSucceeds(getDoc(doc(alice, "notifications/alice/items/follow_bob")));
  await assertFails(getDoc(doc(mallory, "notifications/alice/items/follow_bob")));
  await assertSucceeds(updateDoc(doc(alice, "notifications/alice/items/follow_bob"), { read: true }));
});

test("profile views: viewer writes own, only owner reads count collection", async () => {
  const bob = env.authenticatedContext("bob").firestore();
  const alice = env.authenticatedContext("alice").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  await assertSucceeds(setDoc(doc(bob, "users/alice/profileViews/bob"), { viewerId: "bob", seenAt: serverTimestamp() }, { merge: true }));
  await assertFails(setDoc(doc(bob, "users/alice/profileViews/mallory"), { viewerId: "mallory", seenAt: serverTimestamp() }));
  await assertFails(setDoc(doc(alice, "users/alice/profileViews/alice"), { viewerId: "alice", seenAt: serverTimestamp() }));
  await assertSucceeds(getDocs(collection(alice, "users/alice/profileViews")));
  await assertFails(getDocs(collection(mallory, "users/alice/profileViews")));
});

test("username registry is unique; muted/saved private fields owner-only", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  await assertSucceeds(setDoc(doc(alice, "usernames/alice_rock"), { uid: "alice", createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(bob, "usernames/alice_rock"), { uid: "bob", createdAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(alice, "users/alice/private/profile"), { mutedUsers: ["bob"], savedPosts: [{ id: "p1" }] }, { merge: true }));
  await assertFails(getDoc(doc(bob, "users/alice/private/profile")));
});

test("follows edge: only follower creates/deletes own edge", async () => {
  const bob = env.authenticatedContext("bob").firestore();
  const alice = env.authenticatedContext("alice").firestore();
  await assertSucceeds(setDoc(doc(bob, "follows/bob_alice"), { followerId: "bob", followingId: "alice", createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(alice, "follows/bob_carol"), { followerId: "bob", followingId: "carol", createdAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(alice, "follows/bob_alice")));
  await assertSucceeds(getDoc(doc(alice, "follows/bob_alice")));
  // No self-minted edge to a private account (followers list / call gate).
  await assertFails(setDoc(doc(bob, "follows/bob_priv"), { followerId: "bob", followingId: "priv", createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(bob, "follows/bob_priv"), { followerId: "bob", targetId: "priv", createdAt: serverTimestamp() }));
});

test("call privacy gate: dnd/nobody/following enforced in rules", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  const call = (db, caller, callee) => addDoc(collection(db, "calls"), { caller, callerName: caller, callee, roomId: "dm1", video: false, status: "ringing", offer: { type: "offer", sdp: "x" }, createdAt: serverTimestamp() });
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { dnd: true }));
  await assertFails(call(bob, "bob", "alice"));
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { dnd: false, callPrivacy: "following" }));
  await assertFails(call(mallory, "mallory", "alice"));
  // alice follows bob (edge alice_bob) -> bob may call alice
  await assertSucceeds(setDoc(doc(alice, "follows/alice_bob"), { followerId: "alice", followingId: "bob", createdAt: serverTimestamp() }));
  await assertSucceeds(call(bob, "bob", "alice"));
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { callPrivacy: "everyone" }));
  // Native field names are enforced too (callWho/doNotDisturb).
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { doNotDisturb: true }));
  await assertFails(call(bob, "bob", "alice"));
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { doNotDisturb: false, callWho: "nobody" }));
  await assertFails(call(bob, "bob", "alice"));
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { callWho: "following" }));
  await assertFails(call(mallory, "mallory", "alice"));
  await assertSucceeds(call(bob, "bob", "alice"));
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { callWho: "everyone" }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { callWho: "friends" }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { doNotDisturb: "yes" }));
  // Blocked caller cannot ring, in either direction.
  await assertSucceeds(setDoc(doc(alice, "users/alice/private/profile"), { blocked: ["mallory"] }, { merge: true }));
  await assertFails(call(mallory, "mallory", "alice"));
  await assertSucceeds(setDoc(doc(alice, "users/alice/private/profile"), { blocked: [] }, { merge: true }));
  await assertSucceeds(setDoc(doc(mallory, "users/mallory/private/profile"), { blocked: ["alice"] }, { merge: true }));
  await assertFails(call(mallory, "mallory", "alice"));
  await assertSucceeds(setDoc(doc(mallory, "users/mallory/private/profile"), { blocked: [] }, { merge: true }));
});

test("frame/birthday opt-in/chat theme/AI reaction rules", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { frame: "rainbow" }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { frame: "diamond" }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { birthdayPublic: "01-01", showBirthday: false }));
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { birthdayPublic: "01-01", showBirthday: true }));
  await assertSucceeds(setDoc(doc(alice, "users/alice/private/profile"), { birthday: "01-01" }, { merge: true }));
  await assertFails(getDoc(doc(bob, "users/alice/private/profile")));
  await assertSucceeds(setDoc(doc(alice, "users/alice/chatPrefs/dm1"), { bgColor: "#0b1026", bgImage: "" }, { merge: true }));
  await assertFails(setDoc(doc(bob, "users/alice/chatPrefs/dm1"), { bgColor: "#000000" }, { merge: true }));
  await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), "aiRooms/alice/messages/m1"), { text: "hi", senderId: "rock-ai", mode: "chat" }); });
  await assertSucceeds(updateDoc(doc(alice, "aiRooms/alice/messages/m1"), { reactions: "❤️" }));
  await assertFails(updateDoc(doc(alice, "aiRooms/alice/messages/m1"), { text: "changed" }));
  await assertFails(updateDoc(doc(bob, "aiRooms/alice/messages/m1"), { reactions: "👍" }));
});

test("highlight + poll + pin logic in rules", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  await assertSucceeds(addDoc(collection(alice, "highlights"), { uid: "alice", title: "Trip", text: "beach", closeOnly: true, audience: ["bob"], createdAt: serverTimestamp() }));
  await assertSucceeds(getDocs(query(collection(bob, "highlights"), where("audience", "array-contains", "bob"))));
  await assertFails(addDoc(collection(alice, "highlights"), { uid: "bob", title: "x", text: "y", closeOnly: false, audience: [], createdAt: serverTimestamp() }));
  // poll message + vote + pin in a DM both members share
  const pollRef = await assertSucceeds(addDoc(collection(alice, "rooms/dm1/messages"), { text: "Lunch?", senderId: "alice", senderName: "Alice", poll: { question: "Lunch?", options: ["Yes", "No"], votes: {} }, createdAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(bob, "rooms/dm1/messages", pollRef.id), { "poll.votes.bob": 0 }));
  await assertSucceeds(updateDoc(doc(bob, "rooms/dm1/messages", pollRef.id), { pinned: true }));
  await assertFails(updateDoc(doc(mallory, "rooms/dm1/messages", pollRef.id), { pinned: true }));
  // Pinned starts clean: no self-pin on send.
  await assertFails(addDoc(collection(alice, "rooms/dm1/messages"), { text: "pin me", senderId: "alice", senderName: "Alice", pinned: true, createdAt: serverTimestamp() }));
  // View-once/Zap can never be pinned (pinned bar would leak caption/file
  // name after the one view); unpinning a legacy pin still works.
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "rooms/dm1/messages/vo1"), { text: "secret caption", senderId: "alice", viewOnce: true, viewedBy: [], attachment: { name: "s.jpg", url: "firestore-upload:x", type: "image/jpeg", size: 1, path: "uploads/alice/firestore/x" } });
    await setDoc(doc(db, "rooms/dm1/messages/zap1"), { text: "", senderId: "alice", zap: true, viewedBy: [], pinned: true, attachment: { name: "z.jpg", url: "firestore-upload:y", type: "image/jpeg", size: 1, path: "uploads/alice/firestore/y" } });
  });
  await assertFails(updateDoc(doc(bob, "rooms/dm1/messages/vo1"), { pinned: true }));
  await assertSucceeds(updateDoc(doc(bob, "rooms/dm1/messages/zap1"), { pinned: false }));
});

test("group events: member create/RSVP own only, outsider denied, admin moderates", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const carol = env.authenticatedContext("carol").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  const root = env.authenticatedContext("root").firestore();
  const startsAtMs = Date.now() + 86400000;
  const ev = await assertSucceeds(addDoc(collection(bob, "rooms/grp1/events"), {
    title: "Team meet", description: "Bring notes", place: "Kochi",
    startsAtMs, endsAtMs: startsAtMs + 3600000, reminderMins: 60,
    createdBy: "bob", createdByName: "Bob", cancelled: false,
    rsvps: { bob: "going" }, rsvpNames: { bob: "Bob" },
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
  // Member RSVPs own entry only; cannot forge another member's RSVP or edit title.
  await assertSucceeds(updateDoc(doc(carol, "rooms/grp1/events", ev.id), { "rsvps.carol": "maybe", "rsvpNames.carol": "Carol" }));
  await assertFails(updateDoc(doc(carol, "rooms/grp1/events", ev.id), { "rsvps.alice": "going" }));
  await assertFails(updateDoc(doc(carol, "rooms/grp1/events", ev.id), { title: "Hijacked" }));
  await assertFails(updateDoc(doc(carol, "rooms/grp1/events", ev.id), { "rsvps.carol": "surely" }));
  // Outsider cannot read or create; DM room cannot hold group events.
  await assertFails(getDoc(doc(mallory, "rooms/grp1/events", ev.id)));
  await assertFails(addDoc(collection(mallory, "rooms/grp1/events"), {
    title: "Spam", startsAtMs, createdBy: "mallory", cancelled: false, rsvps: {}, rsvpNames: {},
  }));
  await assertFails(addDoc(collection(alice, "rooms/dmPrivate/events"), {
    title: "Nope", startsAtMs, createdBy: "alice", cancelled: false, rsvps: {}, rsvpNames: {},
  }));
  // Group admin (alice) and app Admin (root) can moderate; plain member cannot delete.
  await assertSucceeds(updateDoc(doc(alice, "rooms/grp1/events", ev.id), { place: "Ernakulam" }));
  await assertFails(deleteDoc(doc(carol, "rooms/grp1/events", ev.id)));
  await assertSucceeds(updateDoc(doc(root, "rooms/grp1/events", ev.id), { cancelled: true }));
  await assertSucceeds(deleteDoc(doc(root, "rooms/grp1/events", ev.id)));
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

test("post create: fake likes denied, zero likes ok; highlight sourceStoryId", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await assertFails(addDoc(collection(alice, "posts"), { uid: "alice", name: "Alice", username: "", text: "hi", likes: ["bob", "carol"], createdAt: serverTimestamp() }));
  await assertSucceeds(addDoc(collection(alice, "posts"), { uid: "alice", name: "Alice", username: "", text: "hi", likes: [], createdAt: serverTimestamp() }));
  await assertSucceeds(addDoc(collection(alice, "highlights"), { uid: "alice", title: "Trip", text: "beach", sourceStoryId: "s1", closeOnly: false, audience: [], createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "highlights"), { uid: "alice", title: "Trip", text: "beach", sourceStoryId: 42, closeOnly: false, audience: [], createdAt: serverTimestamp() }));
});

test("private follow accept creates follows edge; approved follower can call", async () => {
  const priv = env.authenticatedContext("priv").firestore();
  const dave = env.authenticatedContext("dave").firestore();
  const carol = env.authenticatedContext("carol").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  await assertSucceeds(setDoc(doc(dave, "followRequests/priv_dave"),
    { targetUid: "priv", requesterUid: "dave", status: "pending", createdAt: Timestamp.now() }));
  // Nobody can invent an edge for a person who never requested.
  await assertFails(setDoc(doc(priv, "follows/erin_priv"), { followerId: "erin", followingId: "priv", createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(mallory, "follows/dave_priv"), { followerId: "dave", followingId: "priv", createdAt: serverTimestamp() }));
  // Owner accept: followers array + follows edge, then delete the request.
  // (One added follower per accept, matching web/native; bulk-adding
  // followers with no pending request is denied below.)
  await assertFails(updateDoc(doc(priv, "users/priv"), { followers: ["carol", "dave", "mallory"] }));
  await assertSucceeds(updateDoc(doc(priv, "users/priv"), { followers: ["carol", "dave"] }));
  await assertSucceeds(setDoc(doc(priv, "follows/dave_priv"), { followerId: "dave", followingId: "priv", createdAt: serverTimestamp() }));
  await assertSucceeds(deleteDoc(doc(priv, "followRequests/priv_dave")));
  // callPrivacy 'following': approved follower carol may call, mallory may not.
  await assertSucceeds(updateDoc(doc(priv, "users/priv"), { callPrivacy: "following" }));
  const call = (db, caller) => addDoc(collection(db, "calls"), { caller, callerName: caller, callee: "priv", roomId: "dm1", video: false, status: "ringing", offer: { type: "offer", sdp: "x" }, createdAt: serverTimestamp() });
  await assertSucceeds(call(carol, "carol"));
  await assertFails(call(mallory, "mallory"));
  await assertSucceeds(updateDoc(doc(priv, "users/priv"), { callPrivacy: "everyone" }));
});

test("message reactions: members can set or clear only their own reaction", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  const message = "rooms/dmPrivate/messages/mReact";

  await assertFails(updateDoc(doc(alice, message), { "reactions.bob": "🔥" }));
  await assertFails(updateDoc(doc(bob, message), { "reactions.alice": "🔥" }));
  await assertSucceeds(updateDoc(doc(bob, message), { "reactions.bob": "😂" }));
  await assertSucceeds(updateDoc(doc(alice, message), { "reactions.alice": "🔥" }));
  await assertFails(updateDoc(doc(mallory, message), { "reactions.mallory": "🔥" }));
  await assertSucceeds(updateDoc(doc(alice, message), { "reactions.alice": deleteField() }));
  await assertSucceeds(updateDoc(doc(bob, message), { "reactions.bob": deleteField() }));
});

test("message create: no fake reactions, read receipts, or poll votes", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const base = { text: "hi", senderId: "alice", senderName: "Alice", senderPhoto: "", readBy: ["alice"], createdAt: serverTimestamp() };
  // Clean starts (web shape and native shape) still succeed.
  await assertSucceeds(addDoc(collection(alice, "rooms/lobby/messages"), { ...base, reactions: {}, deletedFor: [], deletedEveryone: false }));
  await assertSucceeds(addDoc(collection(alice, "rooms/lobby/messages"), { ...base, poll: { question: "Lunch?", options: ["Yes", "No"], votes: {} } }));
  // Fake other-person state is denied.
  await assertFails(addDoc(collection(alice, "rooms/lobby/messages"), { ...base, reactions: { bob: "🔥" } }));
  await assertFails(addDoc(collection(alice, "rooms/lobby/messages"), { ...base, readBy: ["alice", "bob"] }));
  await assertFails(addDoc(collection(alice, "rooms/lobby/messages"), { ...base, deletedFor: ["bob"] }));
  await assertFails(addDoc(collection(alice, "rooms/lobby/messages"), { ...base, poll: { question: "Lunch?", options: ["Yes", "No"], votes: { bob: 0 } } }));
  await assertFails(addDoc(collection(alice, "rooms/lobby/messages"), { ...base, poll: { question: "Lunch?", options: ["Yes"], votes: {} } }));
});

test("message update: sender cannot fake other people's read/viewed/deleted/poll state", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const ref = await assertSucceeds(addDoc(collection(alice, "rooms/lobby/messages"), {
    text: "Lunch?", senderId: "alice", senderName: "Alice", senderPhoto: "",
    readBy: ["alice"], viewedBy: [], deletedFor: [], deletedEveryone: false,
    poll: { question: "Lunch?", options: ["Yes", "No"], votes: {} },
    createdAt: serverTimestamp(),
  }));
  const path = `rooms/lobby/messages/${ref.id}`;
  // Sender faking bob's state is denied (previously allowed).
  await assertFails(updateDoc(doc(alice, path), { readBy: ["alice", "bob"] }));
  await assertFails(updateDoc(doc(alice, path), { viewedBy: ["bob"] }));
  await assertFails(updateDoc(doc(alice, path), { deletedFor: ["bob"] }));
  await assertFails(updateDoc(doc(alice, path), { "poll.votes.bob": 0 }));
  await assertFails(updateDoc(doc(alice, path), { "poll.question": "Changed?" }));
  await assertFails(updateDoc(doc(alice, path), { "poll.options": ["Only"] }));
  // Own state and a real vote still work for both sides.
  await assertSucceeds(updateDoc(doc(bob, path), { "poll.votes.bob": 1 }));
  await assertSucceeds(updateDoc(doc(alice, path), { "poll.votes.alice": 0 }));
  await assertSucceeds(updateDoc(doc(alice, path), { deletedFor: ["alice"] }));
  await assertSucceeds(updateDoc(doc(bob, path), { readBy: ["alice", "bob"], viewedBy: ["bob"] }));
  // Delete-for-everyone may still remove the whole poll (web shape).
  await assertSucceeds(updateDoc(doc(alice, path), {
    text: "", poll: deleteField(), deletedEveryone: true,
  }));
});

test("group slow mode: member must stamp, second message too soon denied, admin exempt", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "rooms/slow1"), { type: "group", members: ["alice", "bob"], admins: ["alice"], createdBy: "alice", title: "Slow", slowModeSeconds: 60 });
  });
  const msg = (uid) => ({ text: "hi", senderId: uid, senderName: uid, senderPhoto: "", readBy: [uid], createdAt: serverTimestamp() });
  // No stamp in batch -> denied for non-admin member.
  await assertFails(addDoc(collection(bob, "rooms/slow1/messages"), msg("bob")));
  // First stamped message ok.
  const b1 = writeBatch(bob);
  b1.set(doc(collection(bob, "rooms/slow1/messages")), msg("bob"));
  b1.set(doc(bob, "rooms/slow1/slowMode/bob"), { lastAt: serverTimestamp() });
  await assertSucceeds(b1.commit());
  // Second one immediately -> stamp update denied, whole batch denied.
  const b2 = writeBatch(bob);
  b2.set(doc(collection(bob, "rooms/slow1/messages")), msg("bob"));
  b2.set(doc(bob, "rooms/slow1/slowMode/bob"), { lastAt: serverTimestamp() });
  await assertFails(b2.commit());
  // Group admin/creator exempt, no stamp needed, twice in a row.
  await assertSucceeds(addDoc(collection(alice, "rooms/slow1/messages"), msg("alice")));
  await assertSucceeds(addDoc(collection(alice, "rooms/slow1/messages"), msg("alice")));
  // Only group admin can change the setting; member cannot, bad value denied.
  await assertFails(updateDoc(doc(bob, "rooms/slow1"), { slowModeSeconds: 0 }));
  await assertFails(updateDoc(doc(alice, "rooms/slow1"), { slowModeSeconds: 99999 }));
  await assertSucceeds(updateDoc(doc(alice, "rooms/slow1"), { slowModeSeconds: 0 }));
  await assertSucceeds(addDoc(collection(bob, "rooms/slow1/messages"), msg("bob")));
});

test("profile music: owner sets valid trim, bad trim/source and other user denied, remove ok", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const music = { title: "Song", artist: "Artist", streamUrl: "https://example.com/s.mp3", pageUrl: "https://www.jamendo.com/track/1", startSec: 10, endSec: 40, source: "jamendo" };
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { profileMusic: music }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { profileMusic: { ...music, endSec: 12 } }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { profileMusic: { ...music, endSec: 100 } }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { profileMusic: { ...music, source: "label" } }));
  await assertFails(updateDoc(doc(bob, "users/alice"), { profileMusic: music }));
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { profileMusic: deleteField() }));
});

test("zap: camera media shape + 24h expiry cap enforced, opened-by is own-entry only", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  const zap = (over = {}) => ({
    text: "", senderId: "alice", senderName: "Alice", senderPhoto: "", readBy: ["alice"],
    attachment: { name: "zap.jpg", url: "firestore-upload:zap1", type: "image/jpeg", size: 100, path: "uploads/alice/firestore/zap1" },
    zap: true, viewedBy: [], expiresAtMs: Date.now() + 24 * 3600 * 1000, createdAt: serverTimestamp(), ...over,
  });
  const ref = await assertSucceeds(addDoc(collection(alice, "rooms/dmPrivate/messages"), zap()));
  // Expiry beyond ~24h, caption text, non-media attachment and a
  // pre-filled viewedBy are all denied.
  await assertFails(addDoc(collection(alice, "rooms/dmPrivate/messages"), zap({ expiresAtMs: Date.now() + 48 * 3600 * 1000 })));
  await assertFails(addDoc(collection(alice, "rooms/dmPrivate/messages"), zap({ text: "hi" })));
  await assertFails(addDoc(collection(alice, "rooms/dmPrivate/messages"), zap({ attachment: { name: "zap.pdf", url: "firestore-upload:zap2", type: "application/pdf", size: 100, path: "uploads/alice/firestore/zap2" } })));
  await assertFails(addDoc(collection(alice, "rooms/dmPrivate/messages"), zap({ viewedBy: ["bob"] })));
  await assertFails(addDoc(collection(alice, "rooms/lobby/messages"), zap()));
  // Receiver marks only themself as having opened it; outsiders cannot.
  await assertSucceeds(updateDoc(doc(bob, "rooms/dmPrivate/messages", ref.id), { viewedBy: ["bob"] }));
  await assertFails(updateDoc(doc(mallory, "rooms/dmPrivate/messages", ref.id), { viewedBy: ["bob", "mallory"] }));
  // A Zap cannot be edited into a permanent message.
  await assertFails(updateDoc(doc(alice, "rooms/dmPrivate/messages", ref.id), { zap: false }));
  await assertFails(updateDoc(doc(alice, "rooms/dmPrivate/messages", ref.id), { expiresAtMs: Date.now() + 365 * 24 * 3600 * 1000 }));
});

test("disappearing: expiresAtMs must be near-future, not past or far-future", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const msg = (over = {}) => ({
    text: "secret", senderId: "alice", senderName: "Alice", senderPhoto: "",
    readBy: ["alice"], createdAt: serverTimestamp(), ...over,
  });
  // Web disappearing = now + 1h: allowed.
  await assertSucceeds(addDoc(collection(alice, "rooms/grp1/messages"),
    msg({ expiresAtMs: Date.now() + 3600 * 1000 })));
  // Born-expired (invisible but sets preview/unread) and fake-disappearing
  // (badge shown, never expires) are both denied.
  await assertFails(addDoc(collection(alice, "rooms/grp1/messages"),
    msg({ expiresAtMs: Date.now() - 1000 })));
  await assertFails(addDoc(collection(alice, "rooms/grp1/messages"),
    msg({ expiresAtMs: Date.now() + 365 * 24 * 3600 * 1000 })));
  await assertFails(addDoc(collection(alice, "rooms/grp1/messages"),
    msg({ expiresAtMs: "tomorrow" })));
});

test("group public/private: discover+join public, private invite request + admin approve only", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const carol = env.authenticatedContext("carol").firestore();
  const dave = env.authenticatedContext("dave").firestore();
  // Public metadata is discoverable/listable; messages stay member-only.
  await assertSucceeds(getDoc(doc(carol, "rooms/pubGroup")));
  await assertSucceeds(getDocs(query(collection(carol, "rooms"), where("type", "==", "group"), where("groupVisibility", "==", "public"))));
  await assertFails(getDoc(doc(carol, "rooms/pubGroup/messages/m1")));
  // Public self-join appends only self; then messages open.
  await assertFails(updateDoc(doc(carol, "rooms/pubGroup"), { members: ["alice", "bob", "carol", "dave"] }));
  await assertSucceeds(updateDoc(doc(carol, "rooms/pubGroup"), { members: ["alice", "bob", "carol"] }));
  await assertSucceeds(getDoc(doc(carol, "rooms/pubGroup/messages/m1")));
  // Private + legacy (no field = private): no read, no self-join, no messages.
  await assertFails(getDoc(doc(dave, "rooms/privGroup")));
  await assertFails(getDoc(doc(dave, "rooms/legacyGroup")));
  await assertFails(updateDoc(doc(dave, "rooms/privGroup"), { members: ["alice", "bob", "dave"] }));
  await assertFails(getDoc(doc(dave, "rooms/privGroup/messages/m1")));
  // Invite request: own only, cannot list others or request for someone else.
  await assertSucceeds(setDoc(doc(dave, "rooms/privGroup/joinRequests/dave"), { uid: "dave", name: "Dave", createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(dave, "rooms/privGroup/joinRequests/carol"), { uid: "carol", name: "Carol", createdAt: serverTimestamp() }));
  await assertFails(getDocs(collection(dave, "rooms/privGroup/joinRequests")));
  await assertFails(getDoc(doc(carol, "rooms/privGroup/joinRequests/dave")));
  // Non-admin member cannot approve; group admin can list + approve.
  const bob = env.authenticatedContext("bob").firestore();
  await assertFails(getDocs(collection(bob, "rooms/privGroup/joinRequests")));
  await assertSucceeds(getDocs(collection(alice, "rooms/privGroup/joinRequests")));
  await assertSucceeds(updateDoc(doc(alice, "rooms/privGroup"), { members: ["alice", "bob", "dave"] }));
  await assertSucceeds(deleteDoc(doc(alice, "rooms/privGroup/joinRequests/dave")));
  await assertSucceeds(getDoc(doc(dave, "rooms/privGroup/messages/m1")));
  // Visibility change is group-admin only and value-validated.
  await assertFails(updateDoc(doc(bob, "rooms/privGroup"), { groupVisibility: "public" }));
  await assertFails(updateDoc(doc(alice, "rooms/privGroup"), { groupVisibility: "hidden" }));
  await assertSucceeds(updateDoc(doc(alice, "rooms/privGroup"), { groupVisibility: "public" }));
});

test("group cover: group admin/global admin can set+remove, member cannot", async () => {
  const alice = env.authenticatedContext("alice").firestore(); // creator/admin
  const bob = env.authenticatedContext("bob").firestore(); // plain member
  const root = env.authenticatedContext("root").firestore(); // global admin
  await assertFails(updateDoc(doc(bob, "rooms/group1"), { coverURL: "firestore-upload:x" }));
  await assertSucceeds(updateDoc(doc(alice, "rooms/group1"), { coverURL: "firestore-upload:x" }));
  await assertSucceeds(updateDoc(doc(alice, "rooms/group1"), { coverURL: "" }));
  await assertSucceeds(updateDoc(doc(root, "rooms/group1"), { coverURL: "firestore-upload:y" }));
  await assertSucceeds(updateDoc(doc(root, "rooms/group1"), { coverURL: "" }));
});

test("community: create own, join/leave self only, owner cannot leave", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  await assertSucceeds(setDoc(doc(alice, "communities/cNew"), { name: "New", description: "", photoURL: "", createdBy: "alice", members: ["alice"], admins: ["alice"], groupIds: [], groupRefs: [], createdAt: Timestamp.now(), updatedAt: Timestamp.now() }));
  // Cannot create a community owned by / pre-filled with someone else.
  await assertFails(setDoc(doc(mallory, "communities/cFake"), { name: "Fake", description: "", photoURL: "", createdBy: "alice", members: ["alice"], admins: ["alice"], groupIds: [], groupRefs: [] }));
  await assertFails(setDoc(doc(mallory, "communities/cFake2"), { name: "Fake", description: "", photoURL: "", createdBy: "mallory", members: ["mallory", "alice"], admins: ["mallory"], groupIds: [], groupRefs: [] }));
  // Discoverable: signed-in non-member can read the community doc.
  await assertSucceeds(getDoc(doc(mallory, "communities/c1")));
  // Join self ok; adding someone else or self-promoting to admin denied.
  await assertSucceeds(updateDoc(doc(bob, "communities/cNew"), { members: ["alice", "bob"] }));
  await assertFails(updateDoc(doc(mallory, "communities/cNew"), { members: ["alice", "bob", "carol"] }));
  await assertFails(updateDoc(doc(mallory, "communities/cNew"), { members: ["alice", "bob", "mallory"], admins: ["alice", "mallory"] }));
  // Leave self ok; owner cannot leave.
  await assertSucceeds(updateDoc(doc(bob, "communities/cNew"), { members: ["alice"] }));
  await assertFails(updateDoc(doc(alice, "communities/cNew"), { members: ["bob"], admins: ["bob"] }));
});

test("community announcements: member read, admin-only post, own/admin delete", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  const root = env.authenticatedContext("root").firestore();
  await assertSucceeds(getDoc(doc(bob, "communities/c1/announcements/a1")));
  await assertFails(getDoc(doc(mallory, "communities/c1/announcements/a1")));
  // Plain member cannot post; owner and global Admin can.
  await assertFails(addDoc(collection(bob, "communities/c1/announcements"), { text: "hi", senderId: "bob", senderName: "Bob", senderPhoto: "", createdAt: Timestamp.now() }));
  await assertSucceeds(addDoc(collection(alice, "communities/c1/announcements"), { text: "owner post", senderId: "alice", senderName: "Alice", senderPhoto: "", createdAt: Timestamp.now() }));
  const rootPost = await assertSucceeds(addDoc(collection(root, "communities/c1/announcements"), { text: "admin post", senderId: "root", senderName: "Admin", senderPhoto: "", createdAt: Timestamp.now() }));
  // Member cannot delete another's announcement; global Admin can.
  await assertFails(deleteDoc(doc(bob, "communities/c1/announcements/a1")));
  await assertSucceeds(deleteDoc(doc(root, `communities/c1/announcements/${rootPost.id}`)));
});

test("community manage: owner/admin/global Admin only, owner protected", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const root = env.authenticatedContext("root").firestore();
  // Plain member cannot edit or manage.
  await assertFails(updateDoc(doc(bob, "communities/c1"), { name: "Hacked" }));
  await assertFails(updateDoc(doc(bob, "communities/c1"), { admins: ["alice", "bob"] }));
  // Owner makes bob a community admin; then bob can post announcements.
  await assertSucceeds(updateDoc(doc(alice, "communities/c1"), { admins: ["alice", "bob"] }));
  await assertSucceeds(addDoc(collection(bob, "communities/c1/announcements"), { text: "bob admin post", senderId: "bob", senderName: "Bob", senderPhoto: "", createdAt: Timestamp.now() }));
  // Even a community admin cannot remove the owner.
  await assertFails(updateDoc(doc(bob, "communities/c1"), { members: ["bob"], admins: ["bob"] }));
  // Global Admin can do everything: edit + add a member.
  await assertSucceeds(updateDoc(doc(root, "communities/c1"), { name: "Town (admin edit)", members: ["alice", "bob", "mallory"] }));
});

test("community group: member self-joins listed group only", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  const carol = env.authenticatedContext("carol").firestore();
  // carol is not a community member: cannot self-join the group.
  await assertFails(updateDoc(doc(carol, "rooms/g1"), { members: ["alice", "carol"] }));
  // bob is a community member: self-join succeeds, adding others fails.
  await assertFails(updateDoc(doc(bob, "rooms/g1"), { members: ["alice", "bob", "carol"] }));
  await assertSucceeds(updateDoc(doc(bob, "rooms/g1"), { members: ["alice", "bob"] }));
  // Group owner links/unlinks the group (communityId) — plain member cannot.
  await assertFails(updateDoc(doc(bob, "rooms/g1"), { communityId: "cNew" }));
  // After the group is removed from the community, self-join is revoked
  // even though communityId is still on the room.
  await assertSucceeds(updateDoc(doc(alice, "communities/c1"), { groupIds: [], groupRefs: [] }));
  await assertFails(updateDoc(doc(mallory, "rooms/g1"), { members: ["alice", "bob", "mallory"] }));
});

test("community delete: owner or global Admin only", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const root = env.authenticatedContext("root").firestore();
  await assertFails(deleteDoc(doc(bob, "communities/c1")));
  await assertSucceeds(setDoc(doc(alice, "communities/cDel"), { name: "Del", description: "", photoURL: "", createdBy: "alice", members: ["alice"], admins: ["alice"], groupIds: [], groupRefs: [] }));
  await assertSucceeds(deleteDoc(doc(alice, "communities/cDel")));
  await assertSucceeds(setDoc(doc(alice, "communities/cRoot"), { name: "RootDel", description: "", photoURL: "", createdBy: "alice", members: ["alice"], admins: ["alice"], groupIds: [], groupRefs: [] }));
  await assertSucceeds(deleteDoc(doc(root, "communities/cRoot")));
});

test("community: no future-dated pinning, no duplicate members", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const carol = env.authenticatedContext("carol").firestore();
  const future = Timestamp.fromMillis(Date.now() + 365 * 24 * 3600 * 1000);
  // Future createdAt would pin atop the limit-50 discovery/board lists.
  await assertFails(setDoc(doc(alice, "communities/cFuture"), { name: "Future", description: "", photoURL: "", createdBy: "alice", members: ["alice"], admins: ["alice"], groupIds: [], groupRefs: [], createdAt: future, updatedAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "communities/c1/announcements"), { text: "pinned", senderId: "alice", senderName: "Alice", senderPhoto: "", createdAt: future }));
  await assertSucceeds(addDoc(collection(alice, "communities/c1/announcements"), { text: "now", senderId: "alice", senderName: "Alice", senderPhoto: "", createdAt: serverTimestamp() }));
  // Joining while padding duplicates of existing members is denied;
  // a clean self-join still works, and the owner cannot duplicate either.
  await assertSucceeds(setDoc(doc(alice, "communities/cDup"), { name: "Dup", description: "", photoURL: "", createdBy: "alice", members: ["alice"], admins: ["alice"], groupIds: [], groupRefs: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(carol, "communities/cDup"), { members: ["alice", "alice", "carol"] }));
  await assertSucceeds(updateDoc(doc(carol, "communities/cDup"), { members: ["alice", "carol"] }));
  await assertFails(updateDoc(doc(alice, "communities/cDup"), { members: ["alice", "carol", "carol"] }));
});

test("broadcast lists are owner-only with name/member caps", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const root = env.authenticatedContext("root").firestore();
  const listRef = await assertSucceeds(addDoc(collection(alice, "users/alice/broadcastLists"),
    { name: "Family", memberUids: ["bob", "carol"], createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertSucceeds(getDoc(doc(alice, "users/alice/broadcastLists", listRef.id)));
  await assertSucceeds(getDocs(collection(alice, "users/alice/broadcastLists")));
  await assertFails(getDoc(doc(bob, "users/alice/broadcastLists", listRef.id)));
  await assertFails(getDocs(collection(bob, "users/alice/broadcastLists")));
  await assertFails(getDoc(doc(root, "users/alice/broadcastLists", listRef.id)));
  await assertFails(updateDoc(doc(bob, "users/alice/broadcastLists", listRef.id), { name: "Hacked" }));
  await assertFails(deleteDoc(doc(bob, "users/alice/broadcastLists", listRef.id)));
  await assertFails(addDoc(collection(bob, "users/alice/broadcastLists"),
    { name: "Forged", memberUids: ["bob"], createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(alice, "users/alice/broadcastLists", listRef.id),
    { name: "Family and class", memberUids: ["bob"], updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(alice, "users/alice/broadcastLists", listRef.id), { memberUids: [] }));
  await assertFails(addDoc(collection(alice, "users/alice/broadcastLists"),
    { name: "", memberUids: ["bob"], createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "users/alice/broadcastLists"),
    { name: "x".repeat(61), memberUids: ["bob"], createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "users/alice/broadcastLists"),
    { name: "Too many", memberUids: Array.from({ length: 51 }, (_, i) => `u${i}`), createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "users/alice/broadcastLists"),
    { name: "Dupes", memberUids: ["bob", "bob"], createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "users/alice/broadcastLists"),
    { name: "Self", memberUids: ["alice"], createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "users/alice/broadcastLists"),
    { name: "Extra", memberUids: ["bob"], message: "stored text", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertSucceeds(deleteDoc(doc(alice, "users/alice/broadcastLists", listRef.id)));
});

test("DM block works in either direction (broadcast uses the same DM path)", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users/frank"), { displayName: "Frank" });
    await setDoc(doc(db, "users/grace"), { displayName: "Grace" });
    await setDoc(doc(db, "users/frank/private/profile"), { blocked: ["grace"] });
    await setDoc(doc(db, "rooms/frank_grace"), { type: "dm", members: ["frank", "grace"], createdBy: "frank" });
  });
  const frank = env.authenticatedContext("frank").firestore();
  const grace = env.authenticatedContext("grace").firestore();
  const e2eeMsg = (senderId) => ({ text: "🔒", e2ee: { v: 1, iv: "aXY=", ct: "Y2lwaGVy" }, senderId, senderName: senderId, senderPhoto: "", readBy: [senderId], createdAt: serverTimestamp() });
  await assertFails(addDoc(collection(grace, "rooms/frank_grace/messages"), e2eeMsg("grace")));
  await assertFails(getDoc(doc(grace, "users/frank/private/profile")));
  await assertFails(addDoc(collection(frank, "rooms/frank_grace/messages"), e2eeMsg("frank")));
  await env.withSecurityRulesDisabled(async (ctx) => { await deleteDoc(doc(ctx.firestore(), "rooms/frank_grace")); });
  await assertFails(setDoc(doc(grace, "rooms/frank_grace"), { type: "dm", members: ["frank", "grace"], createdBy: "grace", createdAt: serverTimestamp() }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users/frank/private/profile"), { blocked: [] });
    await setDoc(doc(db, "rooms/frank_grace"), { type: "dm", members: ["frank", "grace"], createdBy: "frank" });
  });
  await assertSucceeds(addDoc(collection(grace, "rooms/frank_grace/messages"), e2eeMsg("grace")));
  await assertFails(addDoc(collection(grace, "rooms/frank_grace/messages"),
    { text: "plaintext", senderId: "grace", senderName: "Grace", senderPhoto: "", readBy: ["grace"], createdAt: serverTimestamp() }));
});

test("group status: admin-only posting, members view and react", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const eve = env.authenticatedContext("eve2").firestore();
  const base = { name: "X", text: "gs", closeOnly: true, audience: ["alice", "bob"], groupId: "grp1", groupName: "G", createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 3600e3) };
  await assertFails(addDoc(collection(bob, "statuses"), { ...base, uid: "bob" }));
  const ref = await assertSucceeds(addDoc(collection(alice, "statuses"), { ...base, uid: "alice" }));
  await assertSucceeds(getDoc(doc(bob, "statuses", ref.id)));
  await assertSucceeds(updateDoc(doc(bob, "statuses", ref.id), { "reactions.bob": "❤️" }));
  await assertFails(updateDoc(doc(bob, "statuses", ref.id), { "reactions.alice": "👍" }));
  await assertFails(getDoc(doc(eve, "statuses", ref.id)));
  await assertSucceeds(addDoc(collection(bob, "statuses"), { ...base, uid: "bob", groupId: "grp2", groupName: "G2" }));
  await assertFails(updateDoc(doc(bob, "rooms/grp2"), { groupStatusPermission: "admins" }));
  await assertSucceeds(updateDoc(doc(alice, "rooms/grp2"), { groupStatusPermission: "admins" }));
  await assertFails(updateDoc(doc(alice, "rooms/grp2"), { groupStatusPermission: "nobody" }));
});

test("profile identity: username must be an owned claim; fields typed; no fake followers", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  await assertSucceeds(setDoc(doc(bob, "users/bob"), { displayName: "Bob", followers: [] }));
  // alice_rock was claimed by alice in the registry test above.
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { username: "alice_rock" }));
  // Impersonation: bob cannot put alice's handle, a reserved handle, an
  // uppercase lookalike, or a non-string on his own profile.
  await assertFails(updateDoc(doc(bob, "users/bob"), { username: "alice_rock" }));
  await assertFails(updateDoc(doc(bob, "users/bob"), { username: "admin" }));
  await assertFails(updateDoc(doc(bob, "users/bob"), { username: "Alice_Rock" }));
  await assertFails(updateDoc(doc(bob, "users/bob"), { username: { x: 1 } }));
  // Claim first (web order) or in the same batch (native transaction), then set.
  await assertSucceeds(setDoc(doc(bob, "usernames/bob_rock"), { uid: "bob", createdAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(bob, "users/bob"), { username: "bob_rock" }));
  const batch = writeBatch(mallory);
  batch.set(doc(mallory, "usernames/mallory_rock"), { uid: "mallory", createdAt: serverTimestamp() });
  batch.set(doc(mallory, "users/mallory"), { displayName: "Mallory", username: "mallory_rock", followers: [] });
  await assertSucceeds(batch.commit());
  // Typed/bounded identity fields; future lastSeen cannot fake online.
  await assertFails(updateDoc(doc(alice, "users/alice"), { displayName: { x: 1 } }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { bio: "x".repeat(1001) }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { online: "yes" }));
  await assertFails(updateDoc(doc(alice, "users/alice"),
    { online: true, lastSeen: Timestamp.fromMillis(Date.now() + 86400e3) }));
  await assertSucceeds(updateDoc(doc(alice, "users/alice"),
    { online: true, lastSeen: serverTimestamp() }));
  // No minting followers: bulk add, add-without-request, and a new profile
  // born with followers are all denied; removals stay free.
  await assertFails(updateDoc(doc(alice, "users/alice"), { followers: ["fan1", "fan2"] }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { followers: ["fan1"] }));
  const newbie = env.authenticatedContext("newbie").firestore();
  await assertFails(setDoc(doc(newbie, "users/newbie"), { displayName: "N", followers: ["fan1"] }));
  await assertSucceeds(setDoc(doc(newbie, "users/newbie"), { displayName: "N", followers: [] }));
});

test("profileViewsCount: +1 only with own view stamp, once per 24h", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  // Bare increment (the old loop) and self-increment are denied.
  await assertFails(updateDoc(doc(bob, "users/alice"), { profileViewsCount: 1 }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { profileViewsCount: 1 }));
  // Paired batch: stamp own view doc + increment. bob already has a view
  // doc from the earlier test with a fresh seenAt, so use mallory first.
  const ok = writeBatch(mallory);
  ok.set(doc(mallory, "users/alice/profileViews/mallory"),
    { viewerId: "mallory", seenAt: serverTimestamp() });
  ok.update(doc(mallory, "users/alice"), { profileViewsCount: 1 });
  await assertSucceeds(ok.commit());
  // Immediate repeat (same viewer, <24h) is denied even paired.
  const again = writeBatch(mallory);
  again.set(doc(mallory, "users/alice/profileViews/mallory"),
    { viewerId: "mallory", seenAt: serverTimestamp() });
  again.update(doc(mallory, "users/alice"), { profileViewsCount: 2 });
  await assertFails(again.commit());
  // Viewer cannot delete their stamp to reset the gate; owner can.
  await assertFails(deleteDoc(doc(mallory, "users/alice/profileViews/mallory")));
  await assertSucceeds(deleteDoc(doc(alice, "users/alice/profileViews/mallory")));
  // Backdated/future seenAt stamps are denied.
  await assertFails(setDoc(doc(bob, "users/alice/profileViews/bob"),
    { viewerId: "bob", seenAt: Timestamp.fromMillis(Date.now() - 86400e3) }, { merge: true }));
});

test("story/feed times: no permanent or future-pinned story, post, comment, highlight", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const story = { uid: "alice", name: "Alice", text: "hi", closeOnly: false, audience: [], createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 24 * 3600e3) };
  await assertSucceeds(addDoc(collection(alice, "statuses"), story));
  const { expiresAt, ...noExpiry } = story;
  await assertFails(addDoc(collection(alice, "statuses"), noExpiry));
  await assertFails(addDoc(collection(alice, "statuses"),
    { ...story, expiresAt: Timestamp.fromMillis(Date.now() + 365 * 86400e3) }));
  await assertFails(addDoc(collection(alice, "statuses"),
    { ...story, createdAt: Timestamp.fromMillis(Date.now() + 86400e3) }));
  await assertFails(addDoc(collection(alice, "statuses"),
    { ...story, name: "x".repeat(81) }));
  // Story view stamp must be server time.
  await assertFails(setDoc(doc(bob, "statuses/s2/views/bob"),
    { uid: "bob", name: "Bob", seenAt: Timestamp.fromMillis(Date.now() + 86400e3) }));
  await assertSucceeds(setDoc(doc(bob, "statuses/s2/views/bob"),
    { uid: "bob", name: "Bob", seenAt: serverTimestamp() }));
  // Posts/comments/highlights: server createdAt, no blanks, parent exists.
  await assertFails(addDoc(collection(alice, "posts"),
    { uid: "alice", name: "Alice", username: "", text: "hi", likes: [], createdAt: Timestamp.fromMillis(Date.now() + 86400e3) }));
  await assertFails(addDoc(collection(alice, "posts"),
    { uid: "alice", name: "Alice", username: "", text: "", likes: [], createdAt: serverTimestamp() }));
  const post = await assertSucceeds(addDoc(collection(alice, "posts"),
    { uid: "alice", name: "Alice", username: "", text: "hi", likes: [], createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(bob, "posts", post.id, "comments"),
    { uid: "bob", name: "Bob", text: "", createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(bob, "posts", "no-such-post", "comments"),
    { uid: "bob", name: "Bob", text: "hi", createdAt: serverTimestamp() }));
  await assertSucceeds(addDoc(collection(bob, "posts", post.id, "comments"),
    { uid: "bob", name: "Bob", text: "hi", createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(bob, "highlights"),
    { uid: "bob", title: "T", text: "x", sourceStoryId: "s1", closeOnly: false, audience: [], createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "highlights"),
    { uid: "alice", title: "T", text: "x", closeOnly: false, audience: [], createdAt: Timestamp.fromMillis(Date.now() + 86400e3) }));
});

test("room preview/typing/join/event times are server time, text bounded", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const carol = env.authenticatedContext("carol").firestore();
  const future = Timestamp.fromMillis(Date.now() + 86400e3);
  await assertFails(updateDoc(doc(alice, "rooms/dm1"),
    { lastMessage: "hi", lastAt: future }));
  await assertFails(updateDoc(doc(alice, "rooms/dm1"),
    { lastMessage: "x".repeat(201), lastAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(alice, "rooms/dm1"),
    { lastMessage: "hi", lastAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "rooms"), {
    type: "group", title: "x".repeat(81), members: ["alice", "bob"],
    admins: ["alice"], groupVisibility: "private", createdBy: "alice",
    createdAt: serverTimestamp(), lastMessage: "", lastAt: serverTimestamp(),
  }));
  await assertFails(addDoc(collection(alice, "rooms"), {
    type: "group", title: "Ok", members: ["alice", "bob"],
    admins: ["alice"], groupVisibility: "private", createdBy: "alice",
    createdAt: serverTimestamp(), lastMessage: "", lastAt: future,
  }));
  await assertFails(setDoc(doc(alice, "rooms/dm1/typing/alice"),
    { name: "Alice", at: future }));
  await assertFails(setDoc(doc(alice, "rooms/dm1/typing/alice"),
    { name: "x".repeat(201), at: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(alice, "rooms/dm1/typing/alice"),
    { name: "Alice", at: serverTimestamp() }));
  await assertFails(setDoc(doc(carol, "rooms/legacyGroup/joinRequests/carol"),
    { uid: "carol", name: "Carol", createdAt: future }));
  await assertSucceeds(setDoc(doc(carol, "rooms/legacyGroup/joinRequests/carol"),
    { uid: "carol", name: "Carol", createdAt: serverTimestamp() }));
  const ev = {
    title: "Meet", description: "", place: "",
    startsAtMs: Date.now() + 86400e3, endsAtMs: 0, reminderMins: 60,
    createdBy: "alice", createdByName: "Alice", cancelled: false,
    rsvps: { alice: "going" }, rsvpNames: { alice: "Alice" },
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  };
  await assertFails(addDoc(collection(alice, "rooms/grp1/events"),
    { ...ev, createdAt: future }));
  await assertFails(addDoc(collection(alice, "rooms/grp1/events"),
    { ...ev, rsvps: { alice: "definitely" } }));
  const evRef = await assertSucceeds(
    addDoc(collection(alice, "rooms/grp1/events"), ev));
  await assertFails(updateDoc(doc(bob, "rooms/grp1/events", evRef.id), {
    "rsvps.bob": "going", "rsvpNames.bob": "x".repeat(81),
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(doc(bob, "rooms/grp1/events", evRef.id), {
    "rsvps.bob": "going", "rsvpNames.bob": "Bob",
    updatedAt: serverTimestamp(),
  }));
});

test("call signalling: server time, lifecycle, callee-only answer, bounded SDP", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const future = Timestamp.fromMillis(Date.now() + 86400e3);
  const base = { caller: "alice", callerName: "Alice", callee: "bob", roomId: "dm1",
    video: false, status: "ringing", offer: { type: "offer", sdp: "x" } };
  // Future createdAt rang forever and hid real incoming calls (limit 20).
  await assertFails(addDoc(collection(alice, "calls"), { ...base, createdAt: future }));
  await assertFails(addDoc(collection(alice, "calls"),
    { ...base, callerName: "x".repeat(201), createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "calls"),
    { ...base, offer: { type: "offer", sdp: "x".repeat(30001) }, createdAt: serverTimestamp() }));
  const ref = await assertSucceeds(addDoc(collection(alice, "calls"),
    { ...base, createdAt: serverTimestamp() }));
  // Caller cannot fake the callee's answer / acceptance.
  await assertFails(updateDoc(doc(alice, "calls", ref.id),
    { answer: { type: "answer", sdp: "x" }, status: "connected" }));
  await assertSucceeds(updateDoc(doc(bob, "calls", ref.id),
    { answer: { type: "answer", sdp: "x" }, status: "connected" }));
  await assertSucceeds(addDoc(collection(alice, "calls", ref.id, "callerCandidates"),
    { candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0 }));
  await assertFails(addDoc(collection(alice, "calls", ref.id, "callerCandidates"),
    { candidate: "x".repeat(1001) }));
  await assertSucceeds(updateDoc(doc(alice, "calls", ref.id), { status: "ended" }));
  // Ended calls cannot be resurrected to ringing.
  await assertFails(updateDoc(doc(alice, "calls", ref.id), { status: "ringing" }));
});

test("group call: room members only, server time, no resurrection", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const future = Timestamp.fromMillis(Date.now() + 86400e3);
  const base = { roomId: "grp1", title: "G", host: "alice", hostName: "Alice",
    video: false, status: "active", members: ["alice", "bob"] };
  await assertFails(addDoc(collection(alice, "groupCalls"), { ...base, createdAt: future }));
  // mallory is not a grp1 member and cannot be invited into the call.
  await assertFails(addDoc(collection(alice, "groupCalls"),
    { ...base, members: ["alice", "mallory"], createdAt: serverTimestamp() }));
  const ref = await assertSucceeds(addDoc(collection(alice, "groupCalls"),
    { ...base, createdAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(bob, "groupCalls", ref.id, "participants", "bob"),
    { name: "Bob", left: false, joinedAt: serverTimestamp() }));
  await assertFails(addDoc(collection(alice, "groupCalls", ref.id, "signals"),
    { from: "alice", to: "bob", type: "offer",
      sdp: { type: "offer", sdp: "x".repeat(30001) }, createdAt: serverTimestamp() }));
  await assertSucceeds(addDoc(collection(alice, "groupCalls", ref.id, "signals"),
    { from: "alice", to: "bob", type: "offer",
      sdp: { type: "offer", sdp: "x" }, createdAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(alice, "groupCalls", ref.id), { status: "ended" }));
  await assertFails(updateDoc(doc(alice, "groupCalls", ref.id), { status: "active" }));
  // No signalling into an ended call.
  await assertFails(addDoc(collection(alice, "groupCalls", ref.id, "signals"),
    { from: "alice", to: "bob", type: "offer",
      sdp: { type: "offer", sdp: "x" }, createdAt: serverTimestamp() }));
});

test("per-user state: typed/bounded private, chatPrefs, starred, settings", async () => {
  const me = env.authenticatedContext("statey").firestore();
  const priv = doc(me, "users/statey/private/profile");
  // Honest shapes (web + native fields) still work.
  await assertSucceeds(setDoc(priv,
    { blocked: ["bob"], muted: ["carol"], mutedUsers: ["carol"],
      savedPosts: [{ id: "p1", uid: "bob", name: "Bob", text: "hi", savedAtMs: 1 }, "p2"],
      updatedAt: serverTimestamp() }, { merge: true }));
  // Non-list blocked errored the `in` block check and denied every
  // DM/call involving this user; oversized lists were unbounded.
  await assertFails(setDoc(priv, { blocked: "bob" }, { merge: true }));
  await assertFails(setDoc(priv, { mutedUsers: 7 }, { merge: true }));
  await assertFails(setDoc(priv,
    { savedPosts: Array.from({ length: 201 }, (_, i) => "p" + i) }, { merge: true }));
  await assertFails(setDoc(priv, { email: "x".repeat(321) }, { merge: true }));
  await assertFails(setDoc(priv, { bgKind: "evil" }, { merge: true }));
  await assertFails(setDoc(priv, { notifPrefs: { evil: true } }, { merge: true }));
  // chatPrefs: booleans and bounded strings only.
  const pref = doc(me, "users/statey/chatPrefs/dm1");
  await assertSucceeds(setDoc(pref,
    { pinned: true, archived: false, muted: true, folder: "Work",
      bgColor: "#0b1026", themeColor: "#0b1026", bgImage: "", themeImageUrl: "" },
    { merge: true }));
  await assertFails(setDoc(pref, { pinned: "yes" }, { merge: true }));
  await assertFails(setDoc(pref, { folder: "x".repeat(41) }, { merge: true }));
  await assertFails(setDoc(pref, { themeImageUrl: "x".repeat(501) }, { merge: true }));
  // Starred: web shape only, server time, bounded text, matching id.
  const star = doc(me, "users/statey/starred/dm1_m1");
  await assertSucceeds(setDoc(star,
    { roomId: "dm1", messageId: "m1", text: "hi", senderName: "Bob",
      at: serverTimestamp() }));
  await assertFails(setDoc(doc(me, "users/statey/starred/dm1_m2"),
    { roomId: "dm1", messageId: "m2", text: "x".repeat(501), senderName: "Bob",
      at: serverTimestamp() }));
  await assertFails(setDoc(doc(me, "users/statey/starred/dm1_m3"),
    { roomId: "dm1", messageId: "m3", text: "hi", senderName: "Bob",
      at: Timestamp.fromMillis(Date.now() + 86400e3) }));
  await assertFails(setDoc(doc(me, "users/statey/starred/other"),
    { roomId: "dm1", messageId: "m9", text: "hi", senderName: "Bob",
      at: serverTimestamp() }));
  // user_settings typing.
  const settings = doc(me, "user_settings/statey");
  await assertSucceeds(setDoc(settings,
    { wallpaper: "sunset", notifPrefs: { enabled: true, preview: false },
      updatedAt: serverTimestamp() }, { merge: true }));
  await assertFails(setDoc(settings, { wallpaper: 5 }, { merge: true }));
  await assertFails(setDoc(settings, { notifPrefs: { evil: true } }, { merge: true }));
});

test("five features: post pin owner-only; comment like own-uid toggle only", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "posts/pinPost"), { uid: "alice", name: "Alice", username: "", text: "pin me", likes: [], createdAt: Timestamp.now() });
    await setDoc(doc(db, "posts/pinPost/comments/c1"), { uid: "bob", name: "Bob", text: "nice", createdAt: Timestamp.now() });
  });
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  await assertFails(updateDoc(doc(bob, "posts/pinPost"), { pinned: true, pinnedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(alice, "posts/pinPost"), { pinned: true, text: "sneaky" }));
  await assertFails(updateDoc(doc(alice, "posts/pinPost"), { pinned: "yes" }));
  await assertSucceeds(updateDoc(doc(alice, "posts/pinPost"), { pinned: true, pinnedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(alice, "posts/pinPost"), { pinned: false, pinnedAt: deleteField() }));
  await assertFails(addDoc(collection(bob, "posts/pinPost/comments"), { uid: "bob", name: "Bob", text: "x", likes: ["alice"], createdAt: serverTimestamp() }));
  await assertSucceeds(addDoc(collection(bob, "posts/pinPost/comments"), { uid: "bob", name: "Bob", text: "x", likes: [], createdAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(bob, "posts/pinPost/comments/c1"), { likes: ["alice"] }));
  await assertFails(updateDoc(doc(bob, "posts/pinPost/comments/c1"), { likes: ["bob", "bob"] }));
  await assertFails(updateDoc(doc(bob, "posts/pinPost/comments/c1"), { text: "edited" }));
  await assertSucceeds(updateDoc(doc(bob, "posts/pinPost/comments/c1"), { likes: ["bob"] }));
  await assertFails(updateDoc(doc(alice, "posts/pinPost/comments/c1"), { likes: [] }));
  await assertSucceeds(updateDoc(doc(bob, "posts/pinPost/comments/c1"), { likes: [] }));
});

test("five features: group topics member create, manager rename/close, closed blocks", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users/bob"), { displayName: "Bob" });
    await setDoc(doc(db, "users/carol"), { displayName: "Carol" });
    await setDoc(doc(db, "rooms/fiveGroup"), { type: "group", title: "Five", members: ["alice", "bob", "carol"], admins: ["alice"], createdBy: "alice" });
  });
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const carol = env.authenticatedContext("carol").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  const topicRef = await assertSucceeds(addDoc(collection(bob, "rooms/fiveGroup/topics"), { title: "സിനിമ", createdBy: "bob", closed: false, lastMessage: "", createdAt: serverTimestamp(), lastAt: serverTimestamp() }));
  await assertFails(addDoc(collection(mallory, "rooms/fiveGroup/topics"), { title: "Hack", createdBy: "mallory", closed: false, lastMessage: "", createdAt: serverTimestamp(), lastAt: serverTimestamp() }));
  await assertFails(getDoc(doc(mallory, "rooms/fiveGroup/topics", topicRef.id)));
  await assertSucceeds(addDoc(collection(carol, "rooms/fiveGroup/messages"), { text: "topic hi", senderId: "carol", senderName: "Carol", senderPhoto: "", readBy: ["carol"], topicId: topicRef.id, createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(carol, "rooms/fiveGroup/messages"), { text: "bad", senderId: "carol", senderName: "Carol", senderPhoto: "", readBy: ["carol"], topicId: "missing", createdAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(carol, "rooms/fiveGroup/topics", topicRef.id), { title: "Nope" }));
  await assertSucceeds(updateDoc(doc(bob, "rooms/fiveGroup/topics", topicRef.id), { title: "Cinema" }));
  await assertSucceeds(updateDoc(doc(alice, "rooms/fiveGroup/topics", topicRef.id), { closed: true }));
  await assertFails(addDoc(collection(bob, "rooms/fiveGroup/messages"), { text: "late", senderId: "bob", senderName: "Bob", senderPhoto: "", readBy: ["bob"], topicId: topicRef.id, createdAt: serverTimestamp() }));
  await assertSucceeds(addDoc(collection(bob, "rooms/fiveGroup/messages"), { text: "general hi", senderId: "bob", senderName: "Bob", senderPhoto: "", readBy: ["bob"], createdAt: serverTimestamp() }));
});

test("five features: group bot admin-manage, exact welcome/keyword text, no retrigger", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  const botData = { name: "Helper Bot", welcomeText: "Welcome {name} to {group}!", keyword: "hello bot", keywordReply: "Hi {name}, welcome to {group}", enabled: true, createdBy: "alice", createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
  // Only group admin manages bots.
  await assertFails(addDoc(collection(bob, "rooms/fiveGroup/bots"), { ...botData, createdBy: "bob" }));
  const botRef = await assertSucceeds(addDoc(collection(alice, "rooms/fiveGroup/bots"), botData));
  await assertFails(getDoc(doc(mallory, "rooms/fiveGroup/bots", botRef.id)));
  await assertFails(updateDoc(doc(bob, "rooms/fiveGroup/bots", botRef.id), { enabled: false, updatedAt: serverTimestamp() }));
  const botMsg = (over) => ({ text: "Welcome Bob to Five!", senderId: `bot:${botRef.id}`, senderName: "Helper Bot", senderPhoto: "", readBy: ["bob"], createdAt: serverTimestamp(), botId: botRef.id, botKind: "welcome", botForUid: "bob", botForName: "Bob", botTriggerId: "", ...over });
  // Fake bot text / fake name / wrong deterministic id all fail.
  await assertFails(setDoc(doc(bob, "rooms/fiveGroup/messages", `bot_${botRef.id}_welcome_bob`), botMsg({ text: "fake welcome" })));
  await assertFails(setDoc(doc(bob, "rooms/fiveGroup/messages", `bot_${botRef.id}_welcome_bob`), botMsg({ botForName: "Alice", text: "Welcome Alice to Five!" })));
  await assertFails(setDoc(doc(bob, "rooms/fiveGroup/messages", "random-id"), botMsg({})));
  // Exact welcome succeeds once; a second create (update) fails.
  await assertSucceeds(setDoc(doc(bob, "rooms/fiveGroup/messages", `bot_${botRef.id}_welcome_bob`), botMsg({})));
  await assertFails(setDoc(doc(bob, "rooms/fiveGroup/messages", `bot_${botRef.id}_welcome_bob`), botMsg({})));
  // Keyword: trigger message first, then exact reply once.
  const trig = await assertSucceeds(addDoc(collection(bob, "rooms/fiveGroup/messages"), { text: "Hello Bot please", senderId: "bob", senderName: "Bob", senderPhoto: "", readBy: ["bob"], createdAt: serverTimestamp() }));
  const kw = (over) => ({ text: "Hi Bob, welcome to Five", senderId: `bot:${botRef.id}`, senderName: "Helper Bot", senderPhoto: "", readBy: ["bob"], createdAt: serverTimestamp(), botId: botRef.id, botKind: "keyword", botForUid: "bob", botForName: "Bob", botTriggerId: trig.id, ...over });
  await assertFails(setDoc(doc(bob, "rooms/fiveGroup/messages", `bot_${botRef.id}_${trig.id}`), kw({ text: "spoofed reply" })));
  await assertSucceeds(setDoc(doc(bob, "rooms/fiveGroup/messages", `bot_${botRef.id}_${trig.id}`), kw({})));
  await assertFails(setDoc(doc(bob, "rooms/fiveGroup/messages", `bot_${botRef.id}_${trig.id}`), kw({})));
  // Bot message can never be the trigger (no retrigger), even with keyword text.
  await assertFails(setDoc(doc(bob, "rooms/fiveGroup/messages", `bot_${botRef.id}_bot_${botRef.id}_${trig.id}`),
    kw({ botTriggerId: `bot_${botRef.id}_${trig.id}` })));
  // Non-matching trigger cannot spawn a reply.
  const trig2 = await assertSucceeds(addDoc(collection(bob, "rooms/fiveGroup/messages"), { text: "unrelated", senderId: "bob", senderName: "Bob", senderPhoto: "", readBy: ["bob"], createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(bob, "rooms/fiveGroup/messages", `bot_${botRef.id}_${trig2.id}`), kw({ botTriggerId: trig2.id })));
  // Disabled bot posts nothing.
  await assertSucceeds(updateDoc(doc(alice, "rooms/fiveGroup/bots", botRef.id), { enabled: false, updatedAt: serverTimestamp() }));
  const trig3 = await assertSucceeds(addDoc(collection(bob, "rooms/fiveGroup/messages"), { text: "hello bot again", senderId: "bob", senderName: "Bob", senderPhoto: "", readBy: ["bob"], createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(bob, "rooms/fiveGroup/messages", `bot_${botRef.id}_${trig3.id}`), kw({ botTriggerId: trig3.id })));
});

test("five features: admin tombstone-delete any, edit owner-only, private stays owner-only", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "rooms/fiveGroup/messages/spam1"), { text: "spam", senderId: "alice", senderName: "Alice", deletedEveryone: false });
    await setDoc(doc(db, "rooms/dmPrivate/messages/eAdmin"), { text: "🔒", senderId: "alice", e2ee: { v: 1, iv: "iv", ct: "ciphertext" }, deletedEveryone: false });
    await setDoc(doc(db, "aiRooms/alice"), { title: "private ai" });
    await setDoc(doc(db, "posts/pAdmin2"), { uid: "alice", name: "Alice", text: "spam post", likes: [] });
    await setDoc(doc(db, "posts/pAdmin2/comments/cAdmin2"), { uid: "bob", name: "Bob", text: "spam comment" });
    await setDoc(doc(db, "statuses/sAdmin2"), { uid: "alice", name: "Alice", text: "spam story", closeOnly: false, audience: [] });
  });
  const bob = env.authenticatedContext("bob").firestore();
  const root = env.authenticatedContext("root").firestore();
  // Normal other member: no delete-for-everyone, no edit, no hard delete.
  await assertFails(updateDoc(doc(bob, "rooms/fiveGroup/messages/spam1"), { deletedEveryone: true, text: "" }));
  await assertFails(updateDoc(doc(bob, "rooms/fiveGroup/messages/spam1"), { text: "hacked" }));
  await assertFails(deleteDoc(doc(bob, "rooms/fiveGroup/messages/spam1")));
  await assertFails(deleteDoc(doc(bob, "posts/pAdmin2")));
  await assertFails(deleteDoc(doc(bob, "statuses/sAdmin2")));
  // Admin tombstone only: editing another person's text still fails.
  await assertFails(updateDoc(doc(root, "rooms/fiveGroup/messages/spam1"), { text: "hacked by admin" }));
  await assertSucceeds(updateDoc(doc(root, "rooms/fiveGroup/messages/spam1"), { deletedEveryone: true, text: "", attachment: deleteField(), e2ee: deleteField(), replyTo: deleteField(), poll: deleteField() }));
  // Admin deletes any post/comment/story.
  await assertSucceeds(deleteDoc(doc(root, "posts/pAdmin2/comments/cAdmin2")));
  await assertSucceeds(deleteDoc(doc(root, "posts/pAdmin2")));
  await assertSucceeds(deleteDoc(doc(root, "statuses/sAdmin2")));
  // E2EE DM: admin tombstones the doc unread; private profile and
  // ROCK AI history stay owner-only even for admin.
  await assertFails(getDoc(doc(root, "users/alice/private/profile")));
  await assertFails(getDoc(doc(root, "aiRooms/alice")));
  await assertSucceeds(updateDoc(doc(root, "rooms/dmPrivate/messages/eAdmin"), { deletedEveryone: true, text: "", e2ee: deleteField() }));
});
