// ROCK CHAT trusted sender. Deploy needs Blaze: firebase deploy --only functions
// No secrets in code: Admin SDK uses the project's default service account.
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const admin = require("firebase-admin");
admin.initializeApp();
const db = admin.firestore();

async function privateProfile(uid) {
  const s = await db.doc(`users/${uid}/private/profile`).get();
  return s.exists ? s.data() : {};
}
async function notify(uid, title, body, data) {
  const priv = await privateProfile(uid);
  if (priv.notifPrefs && priv.notifPrefs.messages === false) return;
  await db.collection(`notifications/${uid}/items`).add({
    title, body, data: data || {}, read: false,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  const tokens = Array.isArray(priv.fcmTokens) ? priv.fcmTokens : [];
  if (!tokens.length) return;
  const res = await admin.messaging().sendEachForMulticast({
    tokens, notification: { title, body }, data: data || {},
  });
  const bad = res.responses.map((r, i) => (r.success ? null : tokens[i])).filter(Boolean);
  if (bad.length) await db.doc(`users/${uid}/private/profile`).set(
    { fcmTokens: admin.firestore.FieldValue.arrayRemove(...bad) }, { merge: true });
}

exports.onRoomMessage = onDocumentCreated("rooms/{roomId}/messages/{messageId}", async (event) => {
  const msg = event.data && event.data.data();
  if (!msg || msg.silent || msg.deletedEveryone) return;
  const roomId = event.params.roomId;
  if (roomId === "lobby") return; // avoid spamming every user from the lobby
  const room = (await db.doc(`rooms/${roomId}`).get()).data();
  if (!room || !Array.isArray(room.members)) return;
  const targets = room.members.filter((uid) => uid !== msg.senderId);
  await Promise.all(targets.map(async (uid) => {
    const priv = await privateProfile(uid);
    if (Array.isArray(priv.blocked) && priv.blocked.includes(msg.senderId)) return;
    await notify(uid, msg.senderName || "ROCK CHAT", String(msg.text || "New message").slice(0, 120), { roomId });
  }));
});

exports.cleanupExpiredStatuses = onSchedule("every 60 minutes", async () => {
  const now = admin.firestore.Timestamp.now();
  const snap = await db.collection("statuses").where("expiresAt", "<=", now).limit(400).get();
  const batch = db.batch();
  snap.docs.forEach((d) => batch.delete(d.ref));
  if (!snap.empty) await batch.commit();
});
