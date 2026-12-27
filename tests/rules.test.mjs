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
    await setDoc(doc(db, "rooms/dmPrivate/messages/mReact"), { text: "wave", senderId: "alice", reactions: { bob: "❤️" } });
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
  await assertSucceeds(addDoc(collection(alice, "highlights"), { uid: "alice", title: "Trip", text: "beach", sourceStoryId: "story1", closeOnly: false, audience: [], createdAt: serverTimestamp() }));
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

test("sender edits/deletes own, admin moderation-deletes any, normal other member cannot; deliveredBy ticks work", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "rooms/grp1"), { type: "group", members: ["alice", "bob"], createdBy: "alice", title: "G" });
    await setDoc(doc(db, "rooms/grp1/messages/g1"), { text: "hi", senderId: "alice", readBy: ["alice"], deliveredBy: ["alice"], deletedFor: [], deletedEveryone: false });
  });
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const root = env.authenticatedContext("root").firestore();
  // Another person's message (normal member): no delete-for-everyone,
  // no edit, no hard delete.
  await assertFails(updateDoc(doc(bob, "rooms/grp1/messages/g1"), { deletedEveryone: true, text: "" }));
  await assertFails(updateDoc(doc(bob, "rooms/grp1/messages/g1"), { text: "hacked" }));
  await assertFails(deleteDoc(doc(bob, "rooms/grp1/messages/g1")));
  // Delete-for-me: own uid only (hides in own view, message stays for others).
  await assertFails(updateDoc(doc(bob, "rooms/grp1/messages/g1"), { deletedFor: ["alice"] }));
  await assertSucceeds(updateDoc(doc(bob, "rooms/grp1/messages/g1"), { deletedFor: ["bob"] }));
  // Delivered/read receipts: own uid toggle only.
  await assertSucceeds(updateDoc(doc(bob, "rooms/grp1/messages/g1"), { deliveredBy: ["alice", "bob"], readBy: ["alice", "bob"] }));
  // Native send shape with deliveredBy=[sender] is accepted; spoofing is not.
  await assertSucceeds(setDoc(doc(alice, "rooms/grp1/messages/g2"), { text: "yo", senderId: "alice", senderName: "Alice", senderPhoto: "", replyTo: "", reactions: {}, readBy: ["alice"], deliveredBy: ["alice"], deletedFor: [], deletedEveryone: false, forwarded: false, silent: false, createdAt: Timestamp.now() }));
  await assertFails(setDoc(doc(alice, "rooms/grp1/messages/g3"), { text: "yo", senderId: "alice", readBy: ["alice"], deliveredBy: ["alice", "bob"], deletedFor: [], deletedEveryone: false, createdAt: Timestamp.now() }));
  // Sender can delete own message for everyone.
  await assertSucceeds(updateDoc(doc(alice, "rooms/grp1/messages/g1"), { deletedEveryone: true, text: "" }));
  // Admin (not a group member) moderation-deletes another person's
  // message for everyone, and hard-deletes another message doc.
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "rooms/grp1/messages/gAdmin"), { text: "spam", senderId: "alice", readBy: ["alice"], deliveredBy: ["alice"], deletedFor: [], deletedEveryone: false });
    await setDoc(doc(db, "rooms/grp1/messages/gAdminHard"), { text: "spam2", senderId: "bob", deletedEveryone: false });
    await setDoc(doc(db, "posts/pAdmin"), { uid: "alice", name: "Alice", text: "spam post", likes: [] });
    await setDoc(doc(db, "posts/pAdmin/comments/cAdmin"), { uid: "bob", name: "Bob", text: "spam comment" });
    await setDoc(doc(db, "posts/pOwn"), { uid: "alice", name: "Alice", text: "mine", likes: [] });
    await setDoc(doc(db, "statuses/sAdmin"), { uid: "alice", name: "Alice", text: "spam story", closeOnly: false, audience: [] });
    await setDoc(doc(db, "rooms/dmPrivate/messages/eAdmin"), { text: "🔒", senderId: "alice", e2ee: { v: 1, iv: "iv", ct: "ciphertext" }, deletedEveryone: false });
    await setDoc(doc(db, "aiRooms/alice"), { title: "private ai" });
  });
  await assertFails(updateDoc(doc(bob, "rooms/grp1/messages/gAdmin"), { deletedEveryone: true, text: "" }));
  await assertSucceeds(updateDoc(doc(root, "rooms/grp1/messages/gAdmin"), { deletedEveryone: true, text: "", attachment: deleteField(), e2ee: deleteField() }));
  // Admin delete is tombstone-only: editing another person's text fails.
  await assertFails(updateDoc(doc(root, "rooms/grp1/messages/g2"), { text: "hacked by admin" }));
  await assertSucceeds(deleteDoc(doc(root, "rooms/grp1/messages/gAdminHard")));
  // Admin deletes any post/comment/story; normal other user cannot;
  // owner deletes own post.
  await assertFails(deleteDoc(doc(bob, "posts/pAdmin")));
  await assertFails(deleteDoc(doc(alice, "posts/pAdmin/comments/cAdmin")));
  await assertFails(deleteDoc(doc(bob, "statuses/sAdmin")));
  await assertSucceeds(deleteDoc(doc(root, "posts/pAdmin/comments/cAdmin")));
  await assertSucceeds(deleteDoc(doc(root, "posts/pAdmin")));
  await assertSucceeds(deleteDoc(doc(root, "statuses/sAdmin")));
  await assertSucceeds(deleteDoc(doc(alice, "posts/pOwn")));
  // E2EE DM: admin can tombstone the doc (ciphertext dropped) but gains
  // no read of private profile or ROCK AI history.
  await assertFails(getDoc(doc(root, "users/alice/private/profile")));
  await assertFails(getDoc(doc(root, "aiRooms/alice")));
  await assertSucceeds(updateDoc(doc(root, "rooms/dmPrivate/messages/eAdmin"), { deletedEveryone: true, text: "", e2ee: deleteField() }));
  // Typing doc: web/native shape {name, at} only, own doc only.
  await assertSucceeds(setDoc(doc(bob, "rooms/grp1/typing/bob"), { name: "Bob", at: Timestamp.now() }));
  await assertFails(setDoc(doc(bob, "rooms/grp1/typing/bob"), { typing: true, updatedAt: Timestamp.now() }));
  await assertFails(setDoc(doc(bob, "rooms/grp1/typing/alice"), { name: "Bob", at: Timestamp.now() }));
});
